import { test } from "node:test";
import assert from "node:assert/strict";
import { createHermesClient, MAX_RETRY_WAIT_MS } from "./hermes-client.ts";

type Call = { url: string; init: RequestInit };
const ok202 = () => Response.json({ run_id: "run_1", status: "started", replayed: false }, { status: 202 });

// 台本どおりに返す偽の fetch。台本の要素が Error なら、つながらなかったことにする。
function setup(script: (Response | Error | (() => Response | Error))[], over: { timeoutMs?: number } = {}) {
  const calls: Call[] = [];
  const waits: number[] = [];
  const logs: string[] = [];
  let i = 0;
  const fakeFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    let r = script[Math.min(i++, script.length - 1)]!;
    if (typeof r === "function") r = r();
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
  const client = createHermesClient({
    baseUrl: "http://hermes:8642/", apiKey: "SECRET-KEY-123", fetch: fakeFetch,
    sleep: async (ms) => { waits.push(ms); }, newKey: () => "key-1", log: (m) => logs.push(m), ...over,
  });
  const run = (input = "こんにちは") => client.startRun({ input, sessionId: "desuwa-abc" });
  return { calls, waits, logs, run };
}
const err503 = (retryAfter?: string, code = "gateway_draining") =>
  Response.json({ error: { message: "ひみつの文面", code } }, { status: 503, headers: retryAfter === undefined ? {} : { "retry-after": retryAfter } });

test("正しい宛先・鍵・本文・Idempotency-Key で送られ、202 なら run_id が返る", async () => {
  const { calls, run } = setup([ok202()]);
  assert.deepEqual(await run("こんにちは"), { ok: true, runId: "run_1" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "http://hermes:8642/v1/runs"); // 末尾の / は重ならない
  assert.equal(calls[0]!.init.method, "POST");
  const h = calls[0]!.init.headers as Record<string, string>;
  assert.equal(h.authorization, "Bearer SECRET-KEY-123");
  assert.equal(h["idempotency-key"], "key-1");
  assert.equal(h["content-type"], "application/json");
  assert.deepEqual(JSON.parse(calls[0]!.init.body as string), { input: "こんにちは", session_id: "desuwa-abc" });
});

test("既定の Idempotency-Key は、発言ごとに別の値で、ASCII 255字以内", async () => {
  const keys: string[] = [];
  const c = createHermesClient({
    baseUrl: "http://h", apiKey: "k",
    fetch: (async (_u: string, init: RequestInit) => { keys.push((init.headers as Record<string, string>)["idempotency-key"]!); return ok202(); }) as unknown as typeof fetch,
  });
  await c.startRun({ input: "うん", sessionId: "s" });
  await c.startRun({ input: "うん", sessionId: "s" }); // 同じ文でも別の発言
  assert.notEqual(keys[0], keys[1]);
  for (const k of keys) assert.match(k, /^[\x21-\x7e]{1,255}$/);
});

test("503 は、Retry-After の秒数だけ待って、同じ Idempotency-Key で1回だけやり直す", async () => {
  const { calls, waits, run } = setup([err503("3"), ok202()]);
  assert.deepEqual(await run(), { ok: true, runId: "run_1" });
  assert.deepEqual(waits, [3000]);
  assert.equal(calls.length, 2);
  assert.equal((calls[1]!.init.headers as Record<string, string>)["idempotency-key"], "key-1");
  assert.equal(calls[1]!.init.body, calls[0]!.init.body);
});

test("待ち時間は 10秒を超えない。Retry-After が無い・読めないときは 1秒", async () => {
  for (const [header, expected] of [["600", MAX_RETRY_WAIT_MS], [undefined, 1000], ["abc", 1000], ["", 1000], ["Wed, 21 Oct 2026 07:28:00 GMT", 1000], ["0", 0]] as const) {
    const { waits, run } = setup([err503(header), ok202()]);
    await run();
    assert.deepEqual(waits, [expected], String(header));
  }
});

test("2回目も 503 なら、失敗(やり直しは1回だけ)", async () => {
  const { calls, run } = setup([err503("1"), err503("1")]);
  assert.deepEqual(await run(), { ok: false, reason: "unavailable", status: 503, code: "gateway_draining" });
  assert.equal(calls.length, 2);
});

test("401 と 400 と 409 は、やり直さずに失敗", async () => {
  for (const [status, reason] of [[401, "auth"], [403, "auth"], [400, "rejected"], [409, "rejected"], [500, "rejected"]] as const) {
    const { calls, waits, run } = setup([Response.json({ error: { code: "x_y" } }, { status })]);
    assert.deepEqual(await run(), { ok: false, reason, status, code: "x_y" }, String(status));
    assert.equal(calls.length, 1);
    assert.deepEqual(waits, []);
  }
});

test("つながらないときは、1回だけやり直す。2回続けて失敗なら network", async () => {
  const a = setup([new TypeError("fetch failed"), ok202()]);
  assert.deepEqual(await a.run(), { ok: true, runId: "run_1" });
  assert.equal(a.calls.length, 2);
  assert.deepEqual(a.waits, [1000]);
  const b = setup([new TypeError("fetch failed")]);
  assert.deepEqual(await b.run(), { ok: false, reason: "network" });
  assert.equal(b.calls.length, 2);
});

test("返事が来ない場合は、時間切れで切って、やり直す", async () => {
  let n = 0;
  const calls: number[] = [];
  const c = createHermesClient({
    baseUrl: "http://h", apiKey: "k", timeoutMs: 20, sleep: async () => {},
    fetch: ((_u: string, init: RequestInit) => {
      calls.push(++n);
      if (n === 2) return Promise.resolve(ok202());
      return new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("timeout"))));
    }) as unknown as typeof fetch,
  });
  assert.deepEqual(await c.startRun({ input: "a", sessionId: "s" }), { ok: true, runId: "run_1" });
  assert.equal(calls.length, 2);
});

test("202 でも、run_id が読めなければ bad-response(やり直さない)", async () => {
  for (const r of [new Response("x", { status: 202 }), Response.json({}, { status: 202 }), Response.json({ run_id: 5 }, { status: 202 })]) {
    const { calls, run } = setup([r]);
    assert.deepEqual(await run(), { ok: false, reason: "bad-response", status: 202 });
    assert.equal(calls.length, 1);
  }
});

test("鍵・発言の本文・エラーの文面は、ログにも結果にも出ない", async () => {
  const { logs, run } = setup([err503("0"), err503("0")]);
  const r = await run("ひみつの発言");
  const all = JSON.stringify([logs, r]);
  assert.ok(logs.length > 0);
  for (const secret of ["SECRET-KEY-123", "ひみつの発言", "ひみつの文面"]) assert.ok(!all.includes(secret), secret);
  assert.match(logs[0]!, /unavailable 503 gateway_draining/);
});
