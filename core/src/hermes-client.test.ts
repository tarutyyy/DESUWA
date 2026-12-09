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

// res が関数のときは、つなぐたびに呼ぶ(n は何回目の接続か。1から)。待つ処理は、待った時間を記録して、すぐ返す。
function followSetup(res: Response | ((signal: AbortSignal, n: number) => Response | Promise<Response>), over: { idleMs?: number } = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const logs: string[] = [];
  const waits: number[] = [];
  const client = createHermesClient({
    baseUrl: "http://hermes:8642", apiKey: "SECRET-KEY-123", log: (m) => logs.push(m), ...over,
    sleep: async (ms) => { waits.push(ms); },
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return typeof res === "function" ? res(init.signal!, calls.length) : res;
    }) as unknown as typeof fetch,
  });
  const events: HermesRunEvent[] = [];
  return { calls, logs, waits, events, follow: (id = "run_1", signal?: AbortSignal) => client.followRun(id, (e) => events.push(e), signal) };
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
  const bytes = enc.encode(ev({ event: "message.delta", delta: "ごきげんよう" }) + ev({ event: "run.completed" }, 2));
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
  for (const status of [404, 401, 403, 400]) { // 取り直しても同じなので、1回で諦める
    const { follow, logs, calls } = followSetup(() => new Response("x", { status }));
    assert.deepEqual(await follow(), { ok: false, reason: "rejected", status });
    assert.match(logs[0]!, new RegExp(String(status)));
    assert.equal(calls.length, 1);
  }
});

test("返事の流れ: つながらないときは、間隔をあけて取り直し、5回続けて失敗したら network で諦める", async () => {
  const { follow, calls, waits } = followSetup(() => { throw new TypeError("fetch failed"); });
  assert.deepEqual(await follow(), { ok: false, reason: "network" });
  assert.equal(calls.length, 6); // 最初の1回 + 取り直し5回
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 10000]);
  assert.equal(calls.every((c) => !("last-event-id" in (c.init.headers as object))), true); // 1件も受け取っていないので、番号は付けない
});

test("返事の流れ: 途中で切れたら、最後に受け取った番号の次から取り直す。重なった分は二重に渡さない", async () => {
  const f = followSetup((_signal, n) => {
    if (n === 1) {
      return new Response(new ReadableStream({
        start(c) { c.enqueue(enc.encode(ev({ event: "message.delta", delta: "あ", seq: 1 }, 1) + ev({ event: "message.delta", delta: "い", seq: 2 }, 2))); setTimeout(() => c.error(new Error("reset")), 10); },
      }), { status: 200 });
    }
    // 取り直しでは、重なった分(seq 2)から送られてきても、二重に渡さない
    return sseResponse([ev({ event: "message.delta", delta: "い", seq: 2 }, 2), ev({ event: "message.delta", delta: "う", seq: 3 }, 3), ev({ event: "run.completed", seq: 4 }, 4)]);
  });
  assert.deepEqual(await f.follow(), { ok: true });
  assert.deepEqual(f.events.map((e) => e.delta ?? e.event), ["あ", "い", "う", "run.completed"]);
  assert.equal(f.calls.length, 2);
  assert.equal((f.calls[1]!.init.headers as Record<string, string>)["last-event-id"], "2");
  assert.deepEqual(f.waits, [1000]);
});

test("返事の流れ: 終わりの印が来ないまま閉じられたときも取り直す。取り直せなければ、閉じられたまま(ok)返す", async () => {
  const f = followSetup((_s, n) => sseResponse(n === 1 ? [ev({ event: "message.delta", delta: "あ", seq: 1 })] : [ev({ event: "run.completed", seq: 2 }, 2)]));
  assert.deepEqual(await f.follow(), { ok: true });
  assert.deepEqual(f.events.map((e) => e.event), ["message.delta", "run.completed"]);

  const never = followSetup(() => sseResponse([])); // 毎回、何も言わずに閉じる
  assert.deepEqual(await never.follow(), { ok: true });
  assert.equal(never.calls.length, 6);
});

test("返事の流れ: 新しいイベントが届いたら、失敗の数え直し。届かないまま5回続いたら諦める", async () => {
  // 毎回1件だけ進んで切れる流れは、何度でも取り直せる(10回つないでも諦めない)
  const f = followSetup((_s, n) => n <= 10
    ? sseResponse([ev({ event: "message.delta", delta: String(n), seq: n }, n)])
    : sseResponse([ev({ event: "run.completed", seq: 11 }, 11)]));
  assert.deepEqual(await f.follow(), { ok: true });
  assert.equal(f.calls.length, 11);
  assert.equal(f.waits.every((w) => w === 1000), true); // 進むたびに、最初の間隔に戻る
});

test("返事の流れ: 取りこぼしの通知(replay.truncated)・終わりの印のあとは、取り直さない", async () => {
  const t = followSetup(() => sseResponse([ev({ event: "replay.truncated", seq: 1 })]));
  assert.deepEqual(await t.follow(), { ok: true });
  assert.equal(t.calls.length, 1);
  assert.deepEqual(t.events.map((e) => e.event), ["replay.truncated"]);
  for (const end of ["run.failed", "run.cancelled", "run.interrupted"]) {
    const f = followSetup(() => sseResponse([ev({ event: end })]));
    assert.deepEqual(await f.follow(), { ok: true });
    assert.equal(f.calls.length, 1, end);
  }
});

test("返事の流れ: 5xx は取り直す。待っている間に signal で止めたら、そこで終わる", async () => {
  const f = followSetup((_s, n) => (n === 1 ? new Response("x", { status: 502 }) : sseResponse([ev({ event: "run.completed" })])));
  assert.deepEqual(await f.follow(), { ok: true });
  assert.equal(f.calls.length, 2);

  const ctl = new AbortController();
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const calls: number[] = [];
  const c = createHermesClient({
    baseUrl: "http://h", apiKey: "k", sleep: () => gate, // 取り直しの待ちが、止まったまま
    fetch: (async () => { calls.push(1); throw new TypeError("fetch failed"); }) as unknown as typeof fetch,
  });
  const p = c.followRun("r", () => {}, ctl.signal);
  await new Promise((r) => setTimeout(r, 20));
  ctl.abort();
  assert.deepEqual(await p, { ok: false, reason: "aborted" });
  assert.equal(calls.length, 1); // 待ちの間に止めたので、それ以上つながない
  release();
});

test("返事の流れ: 無通信が上限を超えたら切る。生存確認が届いている間は切らない", async () => {
  const hung = followSetup((signal, n) => sseResponse(n === 1 ? [ev({ event: "message.delta", delta: "あ", seq: 1 })] : [], { hold: true, signal }), { idleMs: 30 });
  assert.deepEqual(await hung.follow(), { ok: false, reason: "idle-timeout" }); // 無通信で切って、取り直して、また無通信で、最後は諦める
  assert.equal(hung.events.length, 1);
  assert.equal(hung.calls.length, 6);
  assert.equal((hung.calls[1]!.init.headers as Record<string, string>)["last-event-id"], "1");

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
