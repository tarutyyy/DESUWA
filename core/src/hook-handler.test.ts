import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { makeClassifier } from "./engine/kinds.ts";
import type { EngineEvent } from "./engine/types.ts";
import { createHookHandler, MAX_REMEMBERED_DELIVERIES } from "./hook-handler.ts";
import type { HookRequest } from "./hook-handler.ts";

const SECRET = "test-secret";
const sign = (body: Buffer, secret = SECRET) => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");

function setup(opts: { maxBodyBytes?: number } = {}) {
  const events: EngineEvent[] = [];
  const logs: string[] = [];
  const h = createHookHandler({
    secret: SECRET, tools: makeClassifier(), onEvent: (e) => events.push(e), log: (m) => logs.push(m), ...opts,
  });
  const req = (json: unknown, over: Partial<HookRequest> = {}): HookRequest => {
    const body = Buffer.from(typeof json === "string" ? json : JSON.stringify(json));
    return { body, signature: sign(body), eventName: "pre_tool_call", deliveryId: undefined, ...over };
  };
  return { h, events, logs, req };
}
const pre = (id = "c1", name = "read_file") => ({ tool_name: name, extra: { tool_call_id: id } });

test("正しい通知は 204 で、出来事がエンジンへ渡る", () => {
  const { h, events, req } = setup();
  assert.equal(h.handle(req(pre())).status, 204);
  assert.deepEqual(events, [{ type: "tool.started", id: "c1", kind: "research" }]);
});

test("署名が無い・違う・秘密が違うときは 401 で、何も渡らない", () => {
  const { h, events, req } = setup();
  const r = req(pre());
  assert.equal(h.handle({ ...r, signature: undefined }).status, 401);
  assert.equal(h.handle({ ...r, signature: "sha256=00" }).status, 401);
  assert.equal(h.handle({ ...r, signature: sign(r.body, "other") }).status, 401);
  assert.deepEqual(events, []);
});

test("大きすぎる本文は 413", () => {
  const { h, events, req } = setup({ maxBodyBytes: 50 });
  assert.equal(h.handle(req({ ...pre(), pad: "x".repeat(100) })).status, 413);
  assert.deepEqual(events, []);
});

test("署名は正しいが JSON として読めないときは 400", () => {
  const { h, req } = setup();
  assert.equal(h.handle(req("{not json")).status, 400);
});

test("同じ配信番号の再送は、2回目を無視する(204 は返す)", () => {
  const { h, events, req } = setup();
  const r = req(pre(), { deliveryId: "d1" });
  assert.equal(h.handle(r).status, 204);
  assert.equal(h.handle(r).status, 204);
  assert.equal(events.length, 1);
  h.handle(req(pre("c2"), { deliveryId: "d2" }));
  assert.equal(events.length, 2);
});

test("配信番号が無い通知は、再送の判定をせずに通す", () => {
  const { h, events, req } = setup();
  h.handle(req(pre())); h.handle(req(pre()));
  assert.equal(events.length, 2);
});

test("署名が合わない通知の配信番号は、覚えない", () => {
  const { h, events, req } = setup();
  const r = req(pre(), { deliveryId: "d1" });
  h.handle({ ...r, signature: "sha256=00" });
  assert.equal(h.handle(r).status, 204);
  assert.equal(events.length, 1);
});

test("覚える配信番号は上限まで。古いものから忘れる", () => {
  const { h, events, req } = setup();
  for (let i = 0; i < MAX_REMEMBERED_DELIVERIES + 1; i++) h.handle(req(pre(`c${i}`), { deliveryId: `d${i}` }));
  const n = events.length;
  h.handle(req(pre("x"), { deliveryId: `d${MAX_REMEMBERED_DELIVERIES}` })); // 新しい方は覚えている
  assert.equal(events.length, n);
  h.handle(req(pre("y"), { deliveryId: "d0" })); // 一番古いものは忘れている
  assert.equal(events.length, n + 1);
});

test("使わない通知・壊れた形は 204 で、数えるだけ。理由は初回だけログに出る", () => {
  const { h, events, logs, req } = setup();
  for (let i = 0; i < 3; i++) assert.equal(h.handle(req({ session_id: "s" }, { eventName: "on_session_start" })).status, 204);
  assert.equal(h.handle(req({ tool_name: "x" })).status, 204); // extra が無い
  assert.deepEqual(events, []);
  assert.equal(h.ignoredCounts().get("使わない通知"), 3);
  assert.equal(logs.filter((l) => l.includes("使わない通知")).length, 1);
});

test("知らないツール名は、1回だけログに出る(作業として渡る)", () => {
  const { h, events, logs, req } = setup();
  h.handle(req(pre("a", "brand_new")));
  h.handle(req(pre("b", "brand_new")));
  h.handle(req(pre("c", "read_file")));
  assert.equal(logs.filter((l) => l.includes("brand_new")).length, 1);
  assert.equal(logs.filter((l) => l.includes("read_file")).length, 0);
  assert.equal((events[0] as any).kind, "task");
});

test("エンジン側で例外が出ても、204 を返す", () => {
  const logs: string[] = [];
  const h = createHookHandler({ secret: SECRET, tools: makeClassifier(), onEvent: () => { throw new Error("boom"); }, log: (m) => logs.push(m) });
  const body = Buffer.from(JSON.stringify(pre()));
  assert.equal(h.handle({ body, signature: sign(body), eventName: "pre_tool_call", deliveryId: undefined }).status, 204);
  assert.ok(logs.some((l) => l.includes("boom")));
});

test("ログに、本文の中身は出ない", () => {
  const { h, logs, req } = setup();
  h.handle(req({ tool_name: "secret_tool_ひみつ", tool_input: { x: "ひみつ" }, extra: { tool_call_id: "c1" } }));
  h.handle(req({ tool_input: "ひみつ" }));
  assert.ok(logs.every((l) => !l.includes("ひみつ") || l.includes("secret_tool_ひみつ")));
});
