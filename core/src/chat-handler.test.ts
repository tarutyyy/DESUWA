import { test } from "node:test";
import assert from "node:assert/strict";
import { countChars, createChatHandler, DEFAULT_MAX_CHARS, MAX_CHAT_BODY_BYTES } from "./chat-handler.ts";
import type { ChatMessage } from "./chat-handler.ts";

function setup(over: { maxChars?: number; throws?: boolean } = {}) {
  const got: ChatMessage[] = [];
  const logs: string[] = [];
  const h = createChatHandler({
    maxChars: over.maxChars,
    log: (m) => logs.push(m),
    onMessage: (m) => { if (over.throws) throw new Error("boom"); got.push(m); },
  });
  const post = (body: unknown, method = "POST") =>
    h.handle({ method, body: Buffer.from(typeof body === "string" ? body : JSON.stringify(body)) }).status;
  const say = (text: string) => post({ parts: [{ type: "text", text }] });
  return { h, got, logs, post, say };
}

test("正しい発言は、202 で受け付けて、そのまま渡される", () => {
  const { got, say } = setup();
  assert.equal(say("こんにちは"), 202);
  assert.deepEqual(got, [{ parts: [{ type: "text", text: "こんにちは" }] }]);
});

test("既定の上限は 65,536字。ちょうどなら通り、1字超えたら 413", () => {
  const { say, got } = setup();
  assert.equal(DEFAULT_MAX_CHARS, 65_536);
  assert.equal(say("あ".repeat(65_536)), 202);
  assert.equal(say("あ".repeat(65_537)), 413);
  assert.equal(got.length, 1);
});

test("字は Unicode の1文字で数える。絵文字は1字(JavaScript の length では2)", () => {
  const { say } = setup({ maxChars: 3 });
  assert.equal(countChars("😀😀😀"), 3);
  assert.equal("😀😀😀".length, 6);
  assert.equal(say("😀😀😀"), 202);
  assert.equal(say("😀😀😀😀"), 413);
});

test("上限は設定で変えられ、配る値も同じ", () => {
  const { h, say } = setup({ maxChars: 10 });
  assert.deepEqual(h.limits(), { maxChars: 10 });
  assert.equal(say("1234567890"), 202);
  assert.equal(say("12345678901"), 413);
  assert.deepEqual(setup().h.limits(), { maxChars: 65_536 });
});

test("上限いっぱいの発言(4バイト文字+改行)が、通信量の安全網で断られない", () => {
  const { post, got } = setup();
  const text = "😀".repeat(65_000) + "\n".repeat(536); // ちょうど 65,536字。改行は JSON で \\n と2バイトになる
  const body = JSON.stringify({ parts: [{ type: "text", text }] });
  assert.ok(Buffer.byteLength(body) < MAX_CHAT_BODY_BYTES);
  assert.equal(post(body), 202);
  assert.equal(got.length, 1);
});

test("通信量が安全網を超えたら、中身を見ずに 413", () => {
  const { post, got } = setup();
  assert.equal(post("x".repeat(MAX_CHAT_BODY_BYTES + 1)), 413);
  assert.equal(got.length, 0);
});

test("POST 以外は 405", () => {
  const { post } = setup();
  for (const m of ["GET", "PUT", "DELETE"]) assert.equal(post({ parts: [{ type: "text", text: "a" }] }, m), 405);
});

test("壊れた JSON、形の違うもの、空の発言は 400", () => {
  const { post, say, got } = setup();
  for (const bad of ["", "{", "null", "[]", "123", '"x"', {}, { parts: [] }, { parts: "a" }, { parts: {} }, { parts: [null] }, { parts: [[]] }]) {
    assert.equal(post(bad), 400, JSON.stringify(bad));
  }
  assert.equal(say(""), 400);
  assert.equal(say("   \n\t　"), 400); // 空白だけ(全角も)
  assert.equal(post({ parts: [{ type: "text", text: 5 }] }), 400);
  assert.equal(post({ parts: [{ type: "text" }] }), 400);
  assert.equal(got.length, 0);
});

test("知らない部品・余計な項目・部品が複数あるものは 400(黙って捨てない)", () => {
  const { post, got } = setup();
  assert.equal(post({ parts: [{ type: "image", url: "x" }] }), 400);
  assert.equal(post({ parts: [{ type: "image", text: "a" }] }), 400);
  assert.equal(post({ parts: [{ type: "text", text: "a", extra: 1 }] }), 400);
  assert.equal(post({ parts: [{ type: "text", text: "a" }], extra: 1 }), 400);
  assert.equal(post({ text: "a" }), 400);
  assert.equal(post({ parts: [{ type: "text", text: "a" }, { type: "text", text: "b" }] }), 400);
  assert.equal(got.length, 0);
});

test("渡し先が失敗したら、ログに残して 500(202 と偽らない)", () => {
  const { say, logs } = setup({ throws: true });
  assert.equal(say("a"), 500);
  assert.match(logs[0]!, /boom/);
});
