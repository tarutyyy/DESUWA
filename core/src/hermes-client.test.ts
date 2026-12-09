import { test } from "node:test";
import assert from "node:assert/strict";
import { createHermesClient, MAX_RETRY_WAIT_MS } from "./hermes-client.ts";
import type { HermesRunEvent } from "./hermes-client.ts";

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

// ---- 返事の流れ(followRun) ----
const enc = new TextEncoder();
// 区切りごとに渡す偽の流れ。最後に close する。close しない(never)ことも選べる。
// signal を渡すと、本物の fetch と同じく、切られたときに流れがエラーで終わる。
function sseResponse(chunks: string[], opts: { hold?: boolean; status?: number; signal?: AbortSignal } = {}) {
  return new Response(new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      if (!opts.hold) c.close();
      const stop = () => { try { c.error(new Error("aborted")); } catch { /* すでに閉じている */ } };
      if (opts.signal?.aborted) stop(); // 本物の fetch と同じく、止める操作がすでに出ていたら、すぐ失敗する
      else opts.signal?.addEventListener("abort", stop);
    },
  }), { status: opts.status ?? 200, headers: { "content-type": "text/event-stream" } });
}
const ev = (o: unknown, id = 1) => `id: ${id}\ndata: ${JSON.stringify(o)}\n\n`;

function followSetup(res: Response | ((signal: AbortSignal) => Response | Promise<Response>), over: { idleMs?: number } = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const logs: string[] = [];
  const client = createHermesClient({
    baseUrl: "http://hermes:8642", apiKey: "SECRET-KEY-123", log: (m) => logs.push(m), ...over,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return typeof res === "function" ? res(init.signal!) : res;
    }) as unknown as typeof fetch,
  });
  const events: HermesRunEvent[] = [];
  return { calls, logs, events, follow: (id = "run_1", signal?: AbortSignal) => client.followRun(id, (e) => events.push(e), signal) };
}

test("返事の流れ: 正しい宛先と鍵でつなぎ、届いた順に1件ずつ渡す。コメント行は読み飛ばす", async () => {
  const { calls, events, follow } = followSetup(sseResponse([
    ": open\n\n", ev({ event: "message.delta", delta: "ごきげんよう" }), ": keepalive\n\n",
    ev({ event: "run.completed", output: "ごきげんよう" }), ": stream closed\n\n",
  ]));
  assert.deepEqual(await follow("run_9"), { ok: true });
  assert.equal(calls[0]!.url, "http://hermes:8642/v1/runs/run_9/events");
  assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, "Bearer SECRET-KEY-123");
  assert.deepEqual(events.map((e) => e.event), ["message.delta", "run.completed"]);
  assert.equal(events[0]!.delta, "ごきげんよう");
});

test("返事の流れ: 通信の区切りが1件の途中(日本語の途中でも)に入っても壊れない", async () => {
  const bytes = enc.encode(ev({ event: "message.delta", delta: "ごきげんよう" }));
  const cut = bytes.indexOf(0x81) + 1; // 日本語の文字の途中で切る
  const parts = [bytes.slice(0, cut), bytes.slice(cut)];
  const res = new Response(new ReadableStream({ start(c) { for (const p of parts) c.enqueue(p); c.close(); } }), { status: 200 });
  const { events, follow } = followSetup(res);
  await follow();
  assert.equal(events[0]!.delta, "ごきげんよう");
});

test("返事の流れ: 壊れた JSON・event 欄のないもの・配列は読み飛ばし、止まらない", async () => {
  const { events, follow } = followSetup(sseResponse([
    "data: {こわれた\n\n", ev({ nothing: 1 }), "data: [1,2]\n\n", "data: 5\n\n", ev({ event: "run.completed" }),
  ]));
  assert.deepEqual(await follow(), { ok: true });
  assert.deepEqual(events.map((e) => e.event), ["run.completed"]);
});

test("返事の流れ: 200 以外(404・401)は開けなかったことになる", async () => {
  for (const status of [404, 401, 500]) {
    const { follow, logs } = followSetup(() => new Response("x", { status }));
    assert.deepEqual(await follow(), { ok: false, reason: "rejected", status });
    assert.match(logs[0]!, new RegExp(String(status)));
  }
});

test("返事の流れ: つながらないときは network", async () => {
  const { follow } = followSetup(() => { throw new TypeError("fetch failed"); });
  assert.deepEqual(await follow(), { ok: false, reason: "network" });
});

test("返事の流れ: 途中で切れたときは network", async () => {
  const res = new Response(new ReadableStream({
    start(c) { c.enqueue(enc.encode(ev({ event: "message.delta", delta: "あ" }))); setTimeout(() => c.error(new Error("reset")), 10); },
  }), { status: 200 });
  const { events, follow } = followSetup(res);
  assert.deepEqual(await follow(), { ok: false, reason: "network" });
  assert.equal(events.length, 1); // 切れる前の分は渡っている
});

test("返事の流れ: 無通信が上限を超えたら切る。生存確認が届いている間は切らない", async () => {
  const hung = followSetup((signal) => sseResponse([ev({ event: "message.delta", delta: "あ" })], { hold: true, signal }), { idleMs: 30 });
  assert.deepEqual(await hung.follow(), { ok: false, reason: "idle-timeout" });
  assert.equal(hung.events.length, 1);

  // 15ms ごとに生存確認が届く流れは、上限(60ms)を超えても続く
  const res = new Response(new ReadableStream({
    async start(c) {
      for (let i = 0; i < 8; i++) { c.enqueue(enc.encode(": keepalive\n\n")); await new Promise((r) => setTimeout(r, 15)); }
      c.enqueue(enc.encode(ev({ event: "run.completed" })));
      c.close();
    },
  }), { status: 200 });
  const alive = followSetup(res, { idleMs: 60 });
  assert.deepEqual(await alive.follow(), { ok: true });
  assert.deepEqual(alive.events.map((e) => e.event), ["run.completed"]);
});

test("返事の流れ: 渡し先が失敗しても、続きを読む。鍵と言葉はログに出ない", async () => {
  const logs: string[] = [];
  const c = createHermesClient({
    baseUrl: "http://h", apiKey: "SECRET-KEY-123", log: (m) => logs.push(m),
    fetch: (async () => sseResponse([ev({ event: "message.delta", delta: "ひみつの言葉" }), ev({ event: "run.completed" })])) as unknown as typeof fetch,
  });
  const seen: string[] = [];
  await c.followRun("r", (e) => { seen.push(e.event); throw new Error("boom"); });
  assert.deepEqual(seen, ["message.delta", "run.completed"]);
  assert.ok(!JSON.stringify(logs).includes("SECRET-KEY-123"));
  assert.ok(!JSON.stringify(logs).includes("ひみつの言葉"));
});

test("返事の流れ: 呼ぶ側が signal で止めたら、流れを閉じて aborted を返す(すでに止まっていても読み始めない)", async () => {
  const ctl = new AbortController();
  const live = followSetup((signal) => sseResponse([ev({ event: "message.delta", delta: "あ" })], { hold: true, signal }));
  const p = live.follow("run_1", ctl.signal);
  await new Promise((r) => setTimeout(r, 20));
  ctl.abort();
  assert.deepEqual(await p, { ok: false, reason: "aborted" });
  assert.equal(live.events.length, 1);

  const pre = new AbortController();
  pre.abort();
  const late = followSetup((signal) => sseResponse([], { hold: true, signal }));
  assert.deepEqual(await late.follow("run_1", pre.signal), { ok: false, reason: "aborted" });
});
