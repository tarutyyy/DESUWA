import assert from "node:assert/strict";
import { test } from "node:test";
import { createTts, MAX_TTS_CHARS, speakable } from "./tts.ts";

const post = (text: unknown) => ({ method: "POST", body: Buffer.from(JSON.stringify({ text })) });
const wav = () => new Response(new Uint8Array([82, 73, 70, 70]));

test("speakable: 記号・URL・コードを落として、長ければ切る", () => {
  assert.equal(speakable("**こんにちは**  https://example.com ですわ"), "こんにちは ですわ");
  assert.equal(speakable("```js\nx\n```ほら"), "ほら");
  const long = "あ。".repeat(300);
  assert.ok(speakable(long).length <= MAX_TTS_CHARS);
  assert.ok(speakable(long).endsWith("。"));
});

test("合成して wav を返し、同じ文字はもう一度合成しない", async () => {
  let calls = 0;
  const tts = createTts({ baseUrl: "http://t", instructions: "上品な女性", fetch: (async (_u: unknown, init: RequestInit) => {
    calls++;
    const b = JSON.parse(init.body as string);
    assert.equal(b.text, "ごきげんよう");
    assert.equal(b.instructions, "上品な女性");
    return wav();
  }) as typeof fetch });
  const a = await tts.handle(post("ごきげんよう"));
  assert.equal(a.status, 200);
  const b = await tts.handle(post("ごきげんよう"));
  assert.equal(b.status, 200);
  assert.equal(calls, 1);
});

test("合成は同時に1つだけ", async () => {
  let running = 0, peak = 0;
  const tts = createTts({ baseUrl: "http://t", fetch: (async () => {
    peak = Math.max(peak, ++running);
    await new Promise((r) => setTimeout(r, 10));
    running--;
    return wav();
  }) as typeof fetch });
  await Promise.all([tts.handle(post("い")), tts.handle(post("ろ")), tts.handle(post("は"))]);
  assert.equal(peak, 1);
});

test("入力の誤り・合成の失敗", async () => {
  const bad = createTts({ baseUrl: "http://t", fetch: (async () => new Response("", { status: 500 })) as typeof fetch });
  assert.equal((await bad.handle({ method: "GET", body: Buffer.alloc(0) })).status, 405);
  assert.equal((await bad.handle({ method: "POST", body: Buffer.from("{") })).status, 400);
  assert.equal((await bad.handle(post(1))).status, 400);
  assert.equal((await bad.handle(post("  "))).status, 400);
  assert.equal((await bad.handle({ method: "POST", body: Buffer.alloc(9000) })).status, 413);
  assert.equal((await bad.handle(post("はい"))).status, 502);
});
