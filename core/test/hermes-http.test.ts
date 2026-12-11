// 本物の通信での試験(3-10)。偽の Hermes サーバー(test/fake-hermes.ts)へ、本物の fetch でつなぐ。Docker は要らない。
// 通信の関数を偽物に差し替えた単体の試験(src/*.test.ts)では見えない、ヘッダー・ソケットの切断・区切りを確かめる。
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { DEFAULT_CONFIG } from "../src/engine/config.ts";
import { createHermesClient } from "../src/hermes-client.ts";
import type { HermesRunEvent } from "../src/hermes-client.ts";
import { createSseParser } from "../src/sse-parse.ts";
import { startFakeHermes } from "./fake-hermes.ts";
import type { FakeRun } from "./fake-hermes.ts";
import { fakeClock } from "./fake-clock.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (cond: () => boolean) => { for (let i = 0; !cond() && i < 300; i++) await wait(10); assert.ok(cond(), "条件が満たされませんでした"); };

async function clientFor(over: Partial<Parameters<typeof createHermesClient>[0]> = {}, fake?: Awaited<ReturnType<typeof startFakeHermes>>) {
  const f = fake ?? (await startFakeHermes());
  const waits: number[] = [];
  const logs: string[] = [];
  const client = createHermesClient({
    baseUrl: f.url, apiKey: f.apiKey, sleep: async (ms) => { waits.push(ms); }, log: (m) => logs.push(m), ...over,
  });
  return { f, client, waits, logs };
}
const follow = (client: ReturnType<typeof createHermesClient>, runId: string) => {
  const events: HermesRunEvent[] = [];
  return { events, done: client.followRun(runId, (e) => events.push(e)) };
};

// ================= 通信の層(hermes-client)=================

test("run の開始: 正しい宛先・鍵・キー・本文が、本物の通信で届く", async () => {
  const { f, client } = await clientFor();
  try {
    const r = await client.startRun({ input: "こんにちは", sessionId: "desuwa-s1" });
    assert.deepEqual(r, { ok: true, runId: "run_1" });
    const req = f.requests[0]!;
    assert.equal(req.method, "POST");
    assert.equal(req.path, "/v1/runs");
    assert.equal(req.headers.authorization, `Bearer ${f.apiKey}`);
    assert.match(String(req.headers["idempotency-key"]), /^[\x21-\x7e]{1,255}$/); // 見える ASCII だけ
    assert.equal(f.runs[0]!.input, "こんにちは");
    assert.equal(f.runs[0]!.sessionId, "desuwa-s1");
  } finally { await f.close(); }
});

test("鍵が違うと 401(auth)。やり直さない", async () => {
  const f = await startFakeHermes();
  const { client, waits } = await clientFor({ apiKey: "wrong" }, f);
  try {
    assert.deepEqual(await client.startRun({ input: "a", sessionId: "s" }), { ok: false, reason: "auth", status: 401, code: "gateway_auth_failed" });
    assert.equal(f.requests.length, 1);
    assert.deepEqual(waits, []);
  } finally { await f.close(); }
});

test("503 + Retry-After は、待って1回だけやり直す。同じキーで頼むので、run は1つしかできない", async () => {
  const { f, client, waits } = await clientFor();
  try {
    f.failNextStarts({ status: 503, code: "gateway_draining", retryAfter: "2" });
    assert.deepEqual(await client.startRun({ input: "a", sessionId: "s" }), { ok: true, runId: "run_1" });
    assert.deepEqual(waits, [2000]);
    assert.equal(f.requests.length, 2);
    assert.equal(f.requests[0]!.headers["idempotency-key"], f.requests[1]!.headers["idempotency-key"]);
    assert.equal(f.runs.length, 1);
  } finally { await f.close(); }
});

test("503 が2回続いたら諦める(unavailable)。やり直しは1回だけ", async () => {
  const { f, client } = await clientFor();
  try {
    f.failNextStarts({ status: 503, retryAfter: "1" }, { status: 503, retryAfter: "1" });
    const r = await client.startRun({ input: "a", sessionId: "s" });
    assert.deepEqual(r, { ok: false, reason: "unavailable", status: 503, code: "failed" });
    assert.equal(f.requests.length, 2);
    assert.equal(f.runs.length, 0);
  } finally { await f.close(); }
});

test("Hermes は run を作ったのに、返事が届かなかったとき: やり直しても run は二重にならない(同じキー)", async () => {
  const { f, client, waits } = await clientFor();
  try {
    f.dropNextStartResponse();
    assert.deepEqual(await client.startRun({ input: "ひとつだけ", sessionId: "s" }), { ok: true, runId: "run_1" });
    assert.deepEqual(waits, [1000]);
    assert.equal(f.requests.length, 2);
    assert.equal(f.runs.length, 1); // 二重に頼まれていない
  } finally { await f.close(); }
});

test("つながらない(サーバーが止まっている)ときは、1回やり直して network", async () => {
  const f = await startFakeHermes();
  const { client, waits } = await clientFor({}, f);
  await f.close();
  assert.deepEqual(await client.startRun({ input: "a", sessionId: "s" }), { ok: false, reason: "network" });
  assert.deepEqual(waits, [1000]);
});

test("返事の流れ: 言葉が届いた順に1件ずつ渡り、終わりの印で閉じる。生存確認と open は読み飛ばす", async () => {
  const { f, client } = await clientFor();
  try {
    f.onRun((run) => { setTimeout(() => { run.delta("ごきげん"); run.delta("よう"); run.complete("ごきげんよう"); }, 20); });
    const r = await client.startRun({ input: "a", sessionId: "s" });
    assert.ok(r.ok);
    const { events, done } = follow(client, r.runId);
    assert.deepEqual(await done, { ok: true });
    assert.deepEqual(events.map((e) => e.delta ?? e.event), ["ごきげん", "よう", "run.completed"]);
    assert.deepEqual(events.map((e) => e.seq), [0, 1, 2]);
  } finally { await f.close(); }
});

test("返事の流れ: 通信の区切りが日本語の文字の途中に入っても、言葉は壊れない", async () => {
  const f = await startFakeHermes({ chunkBytes: 2 });
  const { client } = await clientFor({}, f);
  try {
    f.onRun((run) => { setTimeout(() => { run.delta("ごきげんよう、お嬢様ですわ"); run.complete(); }, 20); });
    const r = await client.startRun({ input: "a", sessionId: "s" });
    assert.ok(r.ok);
    const { events, done } = follow(client, r.runId);
    assert.deepEqual(await done, { ok: true });
    assert.equal(events[0]!.delta, "ごきげんよう、お嬢様ですわ");
  } finally { await f.close(); }
});

test("返事の流れ: ソケットが突然切れても、最後の番号の次から取り直し、欠けも重なりもなく届く", async () => {
  const { f, client, waits } = await clientFor();
  try {
    const r = await client.startRun({ input: "a", sessionId: "s" });
    assert.ok(r.ok);
    const run = f.runs[0]!;
    const { events, done } = follow(client, r.runId);
    await until(() => run.subscribers === 1);
    run.delta("あ"); run.delta("い");
    await until(() => events.length === 2);
    run.cut(); // 突然切る
    run.delta("う"); // 切れている間に進んだ分
    await until(() => run.subscribers === 1); // 取り直した
    run.delta("え"); run.complete();
    assert.deepEqual(await done, { ok: true });
    assert.deepEqual(events.map((e) => e.delta ?? e.event), ["あ", "い", "う", "え", "run.completed"]);
    assert.deepEqual(run.attachments.map((a) => a.lastEventId), [null, "1"]);
    assert.deepEqual(waits, [1000]);
  } finally { await f.close(); }
});

test("返事の流れ: 古いイベントが捨てられていたら、取りこぼしの通知が届く。そのあと流れが切れても、取り直さずに終わる", async () => {
  const f = await startFakeHermes({ backlogLimit: 2 });
  const { client } = await clientFor({}, f);
  try {
    const r = await client.startRun({ input: "a", sessionId: "s" });
    assert.ok(r.ok);
    const run = f.runs[0]!;
    for (const t of ["1", "2", "3", "4"]) run.delta(t); // 残っているのは、番号 2 と 3 だけ
    const { events, done } = follow(client, r.runId);
    await until(() => run.subscribers === 1);
    run.cut(); // 終わりの印のないまま切れる。取りこぼしがあるので、取り直しても欠けるだけ
    assert.deepEqual(await done, { ok: true });
    assert.equal(events[0]!.event, "replay.truncated");
    assert.equal(events[0]!.oldest_retained_seq, 2);
    assert.equal(run.attachments.length, 1); // 取り直さない
  } finally { await f.close(); }
});

test("返事の流れ: 知らない run は 404 で、取り直さない", async () => {
  const { f, client } = await clientFor();
  try {
    const { done } = follow(client, "run_999");
    assert.deepEqual(await done, { ok: false, reason: "rejected", status: 404 });
    assert.equal(f.requests.length, 1);
  } finally { await f.close(); }
});

test("返事の流れ: 何も送られてこないまま無通信が続けば切り、取り直し、5回で諦める(idle-timeout)", async () => {
  const { f, client } = await clientFor({ idleMs: 40 });
  try {
    const r = await client.startRun({ input: "a", sessionId: "s" });
    assert.ok(r.ok);
    const { done } = follow(client, r.runId);
    assert.deepEqual(await done, { ok: false, reason: "idle-timeout" });
    assert.equal(f.runs[0]!.attachments.length, 6);
  } finally { await f.close(); }
});

test("返事の流れ: 呼ぶ側が止めたら、本物のソケットも閉じる(サーバー側の購読が0になる)", async () => {
  const { f, client } = await clientFor();
  try {
    const r = await client.startRun({ input: "a", sessionId: "s" });
    assert.ok(r.ok);
    const ctl = new AbortController();
    const p = client.followRun(r.runId, () => {}, ctl.signal);
    await until(() => f.runs[0]!.subscribers === 1);
    ctl.abort();
    assert.deepEqual(await p, { ok: false, reason: "aborted" });
    await until(() => f.runs[0]!.subscribers === 0);
  } finally { await f.close(); }
});

// ================= コア全体(app)を、本物の通信で通す =================

async function startCore(f: Awaited<ReturnType<typeof startFakeHermes>>, over: Partial<Parameters<typeof createApp>[0]> = {}) {
  const clock = fakeClock();
  const ended: string[] = [];
  const app = createApp({
    hookSecret: "s", engineConfig: DEFAULT_CONFIG, now: clock.now, timers: clock.timers,
    hermes: { baseUrl: f.url, apiKey: f.apiKey, sleep: async () => {} },
    onReplyEnded: (_t, o) => ended.push(o),
    ...over,
  });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  clock.advance(2000);
  return { app, base, clock, ended };
}
const say = (base: string, text: string) =>
  fetch(`${base}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ parts: [{ type: "text", text }] }) });

// /chat/stream を読み、n 件の chat イベントが届くまで集める(つながった状態になってから返す)。
async function listen(app: { chatStream: { count: () => number } }, base: string, n: number) {
  const before = app.chatStream.count();
  const res = fetch(`${base}/chat/stream`);
  await until(() => app.chatStream.count() === before + 1);
  const got: unknown[] = [];
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  return {
    got,
    async until() {
      reader = (await res).body!.getReader();
      const parser = createSseParser();
      const dec = new TextDecoder();
      while (got.length < n) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const e of parser.push(dec.decode(value, { stream: true }))) if (e.event === "chat") { const v = JSON.parse(e.data) as { type: string }; if (v.type !== "speech.idle" && v.type !== "user.said") got.push(v); } // 接続直後の idle は、別の試験で確かめる
      }
      await reader.cancel();
      return got;
    },
  };
}
const mode = (a: { driver: { current: () => { mode: string } } }) => a.driver.current().mode;
const expr = (a: { driver: { current: () => { expression: string } } }) => a.driver.current().expression;

test("【通し】/chat → 偽の Hermes → /chat/stream: 言葉が少しずつ届き、お話中が戻る", async () => {
  const f = await startFakeHermes();
  const { app, base, clock, ended } = await startCore(f);
  try {
    f.onRun((run) => { setTimeout(() => { run.delta("ごきげん"); run.delta("よう"); run.complete("ごきげんよう"); }, 30); });
    const reading = await listen(app, base, 3);
    assert.equal((await say(base, "こんにちは")).status, 202);
    assert.equal(mode(app), "talk");
    assert.deepEqual(await reading.until(), [
      { type: "speech.delta", text: "ごきげん" }, { type: "speech.delta", text: "よう" }, { type: "speech.final" },
    ]);
    await until(() => ended.length === 1);
    clock.advance(2000);
    assert.notEqual(mode(app), "talk");
    assert.equal(expr(app), "neutral");
    assert.equal(f.runs[0]!.input, "こんにちは");
  } finally { await app.stop(); await f.close(); }
});

test("【通し】返事が失敗(run.failed)したら、speech.failed が届き、お話中が戻り、困り顔になる", async () => {
  const f = await startFakeHermes();
  const { app, base, clock, ended } = await startCore(f);
  try {
    f.onRun((run) => { setTimeout(() => { run.delta("途中"); run.fail(); }, 30); });
    const reading = await listen(app, base, 2);
    assert.equal((await say(base, "こんにちは")).status, 202);
    assert.deepEqual(await reading.until(), [{ type: "speech.delta", text: "途中" }, { type: "speech.failed" }]);
    await until(() => ended.length === 1);
    clock.advance(2000);
    assert.notEqual(mode(app), "talk");
    assert.equal(expr(app), "trouble");
  } finally { await app.stop(); await f.close(); }
});

test("【通し】返事の途中でソケットが切れても、取り直して最後まで届く。お話中は続き、困り顔にならない", async () => {
  const f = await startFakeHermes();
  const { app, base, clock, ended } = await startCore(f);
  try {
    const reading = await listen(app, base, 4);
    assert.equal((await say(base, "こんにちは")).status, 202);
    const run = await f.nextRun(1);
    await until(() => run.subscribers === 1);
    run.delta("ごきげん");
    await until(() => (reading.got.length as number) >= 0 && run.attachments.length === 1);
    run.cut();
    run.delta("よう"); // 切れている間に進んだ分
    await until(() => run.subscribers === 1);
    clock.advance(10_000);
    assert.equal(mode(app), "talk");
    run.delta("、お嬢様"); run.complete();
    assert.deepEqual(await reading.until(), [
      { type: "speech.delta", text: "ごきげん" }, { type: "speech.delta", text: "よう" },
      { type: "speech.delta", text: "、お嬢様" }, { type: "speech.final" },
    ]);
    await until(() => ended.length === 1);
    clock.advance(2000);
    assert.notEqual(mode(app), "talk");
    assert.equal(expr(app), "neutral");
    assert.deepEqual(ended, ["completed"]);
  } finally { await app.stop(); await f.close(); }
});

test("【通し】取りこぼし(replay.truncated)・鍵違い・Hermes 停止は、speech.failed になり、お話中が戻って困り顔になる", async () => {
  // 取りこぼし: 切れている間に、古い分が捨てられた
  {
    const f = await startFakeHermes({ backlogLimit: 1 });
    const { app, base, clock, ended } = await startCore(f);
    try {
      const reading = await listen(app, base, 2);
      assert.equal((await say(base, "こんにちは")).status, 202);
      const run = await f.nextRun(1);
      await until(() => run.subscribers === 1);
      run.delta("あ");
      await wait(30);
      run.cut();
      run.delta("い"); run.delta("う"); // 残るのは「う」だけ → 取り直すと取りこぼし
      await until(() => ended.length === 1);
      clock.advance(2000);
      assert.deepEqual(ended, ["lost"]);
      assert.deepEqual((await reading.until()).at(-1), { type: "speech.failed" });
      assert.equal(expr(app), "trouble");
    } finally { await app.stop(); await f.close(); }
  }
  // 鍵違い・Hermes 停止
  for (const how of ["auth", "down"]) {
    const f = await startFakeHermes();
    const { app, base, clock, ended } = await startCore(f, how === "auth" ? { hermes: { baseUrl: f.url, apiKey: "wrong", sleep: async () => {} } } : {});
    try {
      if (how === "down") await f.close();
      const reading = await listen(app, base, 1);
      assert.equal((await say(base, "こんにちは")).status, 202);
      assert.deepEqual(await reading.until(), [{ type: "speech.failed" }], how);
      await until(() => ended.length === 1);
      clock.advance(2000);
      assert.deepEqual(ended, ["not-started"], how);
      assert.notEqual(mode(app), "talk", how);
      assert.equal(expr(app), "trouble", how);
    } finally { await app.stop(); if (how !== "down") await f.close(); }
  }
});

test("【通し】返事の途中で画面をつなぎ直すと、そこまでの言葉が最初に届き、続きが重なりなく届く", async () => {
  const f = await startFakeHermes();
  const { app, base } = await startCore(f);
  try {
    const early = await listen(app, base, 1);
    assert.equal((await say(base, "こんにちは")).status, 202);
    const run = await f.nextRun(1);
    await until(() => run.subscribers === 1);
    run.delta("ごきげん");
    await early.until();
    await until(() => app.chatStream.count() === 0);
    const late = await listen(app, base, 3);
    run.delta("よう"); run.complete();
    assert.deepEqual(await late.until(), [
      { type: "speech.snapshot", text: "ごきげん" }, { type: "speech.delta", text: "よう" }, { type: "speech.final" },
    ]);
  } finally { await app.stop(); await f.close(); }
});

test("【通し】発言が重なっても、返事は混ざらず順に届く。同じ会話は同じセッション", async () => {
  const f = await startFakeHermes();
  const { app, base, ended } = await startCore(f);
  try {
    f.onRun((run) => { setTimeout(() => { run.delta(run.input === "いち" ? "1-a" : "2-a"); run.complete(); }, 40); });
    const reading = await listen(app, base, 4);
    assert.equal((await say(base, "いち")).status, 202);
    assert.equal((await say(base, "に")).status, 202);
    assert.deepEqual(await reading.until(), [
      { type: "speech.delta", text: "1-a" }, { type: "speech.final" }, { type: "speech.delta", text: "2-a" }, { type: "speech.final" },
    ]);
    await until(() => ended.length === 2);
    assert.deepEqual(f.runs.map((r) => r.input), ["いち", "に"]);
    assert.equal(f.runs[0]!.sessionId, f.runs[1]!.sessionId);
  } finally { await app.stop(); await f.close(); }
});
