import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { createApp } from "./app.ts";
import { DEFAULT_CONFIG } from "./engine/config.ts";
import { createSseParser } from "./sse-parse.ts";
import { fakeClock } from "../test/fake-clock.ts";

const SECRET = "s";

async function start() {
  const app = createApp({ hookSecret: SECRET, engineConfig: DEFAULT_CONFIG });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  return { app, base };
}

async function firstState(base: string) {
  const res = await fetch(`${base}/state/stream`);
  const reader = res.body!.getReader();
  const parser = createSseParser();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error("状態が届く前に切れました");
      const ev = parser.push(decoder.decode(value, { stream: true })).find((e) => e.event === "state");
      if (ev) return JSON.parse(ev.data);
    }
  } finally {
    await reader.cancel();
  }
}

const typing = (base: string) =>
  fetch(`${base}/events`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "user.typing" }) });
function hook(base: string, event: string, id: string, status = "ok") {
  const body = Buffer.from(JSON.stringify({ tool_name: "terminal", extra: { tool_call_id: id, status } }));
  return fetch(`${base}/hook`, {
    method: "POST",
    headers: { "x-hermes-event": event, "x-hermes-signature-256": "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex") },
    body,
  });
}

test("【場面8】再起動すると待機中から始まる。前の状態も、会話の続きも持ち越さない", async () => {
  const dir = mkdtempSync(`${tmpdir()}/core-restart-`);
  const cwd = process.cwd();
  process.chdir(dir); // 状態をファイルに残していたら、ここに現れる
  try {
    const first = await start();
    assert.equal((await firstState(first.base)).mode, "idle");
    assert.equal((await typing(first.base)).status, 204);
    assert.equal((await hook(first.base, "pre_tool_call", "c1")).status, 204);
    assert.equal((await firstState(first.base)).mode, "listen"); // 会話が始まっている
    assert.equal(first.app.driver.current().mode, "listen");
    await first.app.stop();

    const second = await start(); // 再起動
    assert.equal(second.app.driver.current().mode, "idle");
    assert.equal(second.app.driver.current().expression, "neutral");
    assert.equal((await firstState(second.base)).mode, "idle");
    await second.app.stop();

    assert.deepEqual(readdirSync(dir), []); // ファイルは何も作られていない
  } finally {
    process.chdir(cwd);
  }
});

const say = (base: string, text: string) =>
  fetch(`${base}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ parts: [{ type: "text", text }] }) });

test("/chat: 正しい発言は 202 で受け付け、お話中になる。断った発言は、エンジンに届かない", async () => {
  let t = 1_000_000; // 時計は試験が進める(起動直後の動作は、最低1.5秒は見せる決まりのため)
  const app = createApp({ hookSecret: SECRET, engineConfig: DEFAULT_CONFIG, maxChatChars: 5, now: () => t });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  try {
    assert.equal((await say(base, "こんにちはー")).status, 413); // 6字
    assert.equal((await say(base, "  ")).status, 400);
    assert.equal((await fetch(`${base}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: "{" })).status, 400);
    assert.equal((await fetch(`${base}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: "x".repeat(600 * 1024) })).status, 413);
    assert.equal((await fetch(`${base}/chat`)).status, 405);
    assert.equal(app.driver.current().mode, "idle"); // 断った発言では、何も起きない
    t += 2000;
    assert.equal((await say(base, "こんにちは")).status, 202);
    assert.equal(app.driver.current().mode, "talk"); // 3-2: 発言を受けるとお話中になる(戻すのは 3-6)
    assert.equal((await firstState(base)).mode, "talk");
  } finally {
    await app.stop();
  }
});

test("/chat: 終わりの定型文は印つきで届く。返事が終わると、会話が閉じて待機に戻る", async () => {
  let t = 1_000_000;
  const app = createApp({ hookSecret: SECRET, engineConfig: DEFAULT_CONFIG, now: () => t });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  try {
    const closed: string[] = [];
    t += 2000;
    app.driver.onNotice((n) => closed.push(n.type));
    assert.equal((await say(base, "バイバイ、 またあとでね。")).status, 202);
    assert.equal(app.driver.current().mode, "talk");
    app.driver.submit({ type: "reply.ended", ok: true }); // 本来は 3-6 で、コアが出す
    assert.deepEqual(closed, ["conversation.closed"]); // 定型文の印が効いている
  } finally {
    await app.stop();
  }
});

test("/chat/limits: 設定した上限を配る(既定は 65,536)。GET だけ", async () => {
  const a = createApp({ hookSecret: SECRET, engineConfig: DEFAULT_CONFIG, maxChatChars: 1234 });
  await new Promise<void>((r) => a.server.listen(0, "127.0.0.1", r));
  const aBase = `http://127.0.0.1:${(a.server.address() as AddressInfo).port}`;
  const { app, base } = await start();
  try {
    const r = await fetch(`${aBase}/chat/limits`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { maxChars: 1234 });
    assert.deepEqual(await (await fetch(`${base}/chat/limits`)).json(), { maxChars: 65_536 });
    assert.equal((await fetch(`${base}/chat/limits`, { method: "POST" })).status, 405);
  } finally {
    await a.stop();
    await app.stop();
  }
});

test("/chat/stream: SSE でつながり、publish した言葉が届く。GET 以外は 405。止めると切れる", async () => {
  const { app, base } = await start();
  try {
    assert.equal((await fetch(`${base}/chat/stream`, { method: "POST" })).status, 405);
    const res = await fetch(`${base}/chat/stream`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type")!, /text\/event-stream/);
    const reader = res.body!.getReader();
    const parser = createSseParser();
    const decoder = new TextDecoder();
    for (let i = 0; app.chatStream.count() === 0 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    app.chatStream.publish({ type: "speech.delta", text: "ごきげんよう" });
    let ev;
    while (!ev) {
      const { done, value } = await reader.read();
      assert.ok(!done, "言葉が届く前に切れました");
      ev = parser.push(decoder.decode(value, { stream: true })).find((e) => e.event === "chat" && !e.data.includes("speech.idle"));
    }
    assert.deepEqual(JSON.parse(ev.data), { type: "speech.delta", text: "ごきげんよう" });
    await reader.cancel();
  } finally {
    await app.stop();
  }
});

test("大きすぎる通信には、切断ではなく 413 が返る(/hook・/events・/chat)", async () => {
  const { app, base } = await start();
  try {
    assert.equal((await fetch(`${base}/hook`, { method: "POST", body: "x".repeat(70 * 1024) })).status, 413);
    assert.equal((await fetch(`${base}/events`, { method: "POST", headers: { "content-type": "application/json" }, body: "x".repeat(2048) })).status, 413);
    assert.equal((await fetch(`${base}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: "x".repeat(600 * 1024) })).status, 413);
    assert.equal((await fetch(`${base}/health`)).status, 200); // 続けて使える
  } finally {
    await app.stop();
  }
});

// ---- /chat → Hermes → /chat/stream(偽の Hermes の通信を使う) ----
const frame = (o: unknown, id = 0) => `id: ${id}\ndata: ${JSON.stringify(o)}\n\n`;
const delta = (text: string) => frame({ event: "message.delta", delta: text });
const completed = (output = "") => frame({ event: "run.completed", output });

// 台本つきの偽の Hermes。発言の中身で、返事の流れを変える。
function fakeHermes(scriptFor: (input: string, n: number) => string[]) {
  const starts: { url: string; body: { input: string; session_id: string } }[] = [];
  const inputs = new Map<string, string>();
  const fetchFn = (async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      const body = JSON.parse(init.body as string);
      starts.push({ url, body });
      const runId = `run_${starts.length}`;
      inputs.set(runId, body.input);
      return Response.json({ run_id: runId, status: "started", replayed: false }, { status: 202 });
    }
    const runId = url.split("/").at(-2)!;
    const frames = scriptFor(inputs.get(runId)!, Number(runId.slice(4)));
    const enc = new TextEncoder();
    return new Response(new ReadableStream({
      start(c) { for (const f of frames) c.enqueue(enc.encode(f)); c.close(); },
    }), { status: 200, headers: { "content-type": "text/event-stream" } });
  }) as unknown as typeof fetch;
  return { fetchFn, starts };
}

async function startWithHermes(h: ReturnType<typeof fakeHermes>, over: Partial<Parameters<typeof createApp>[0]> = {}) {
  const ended: string[] = [];
  let t = 1_000_000;
  const app = createApp({
    hookSecret: SECRET, engineConfig: DEFAULT_CONFIG, now: () => t,
    hermes: { baseUrl: "http://hermes:8642", apiKey: "k", fetch: h.fetchFn, sleep: async () => {} },
    onReplyEnded: (_t, o) => ended.push(o),
    ...over,
  });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  t += 2000;
  return { app, base, ended };
}

// /chat/stream を読み、n 件の chat イベントが届くまで集める。
async function readChat(base: string, n: number) {
  const res = await fetch(`${base}/chat/stream`);
  const reader = res.body!.getReader();
  const parser = createSseParser();
  const decoder = new TextDecoder();
  const got: unknown[] = [];
  return {
    got,
    async until() {
      while (got.length < n) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const e of parser.push(decoder.decode(value, { stream: true }))) if (e.event === "chat") { const v = JSON.parse(e.data) as { type: string }; if (v.type !== "speech.idle" && v.type !== "user.said") got.push(v); } // 接続直後の idle は、別の試験で確かめる
      }
      await reader.cancel();
      return got;
    },
  };
}

test("/chat → Hermes → /chat/stream: 発言ごとに run が1回だけ始まり、返事の言葉が画面へ届く。断った発言では始まらない", async () => {
  const h = fakeHermes(() => [": open\n\n", delta("ごきげんよう"), delta("、お嬢様ですわ"), completed("ごきげんよう、お嬢様ですわ")]);
  const { app, base, ended } = await startWithHermes(h, { maxChatChars: 10 });
  try {
    assert.equal((await say(base, "ながすぎるはつげんですよ")).status, 413);
    assert.equal((await say(base, "")).status, 400);
    assert.equal(h.starts.length, 0);
    const reading = readChat(base, 3);
    for (let i = 0; app.chatStream.count() === 0 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await say(base, "こんにちは")).status, 202);
    assert.deepEqual(await (await reading).until(), [
      { type: "speech.delta", text: "ごきげんよう" },
      { type: "speech.delta", text: "、お嬢様ですわ" },
      { type: "speech.final" },
    ]);
    assert.equal(h.starts.length, 1);
    assert.equal(h.starts[0]!.url, "http://hermes:8642/v1/runs");
    assert.equal(h.starts[0]!.body.input, "こんにちは");
    assert.match(h.starts[0]!.body.session_id, /^desuwa-/);
    for (let i = 0; ended.length < 1 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(ended, ["completed"]);
  } finally {
    await app.stop();
  }
});

// 発言(user.said)も含めて、/chat/stream の最初の n 件を集める
async function readChatRaw(base: string, n: number, signal: AbortSignal) {
  const res = await fetch(`${base}/chat/stream`, { signal });
  const reader = res.body!.getReader();
  const parser = createSseParser();
  const decoder = new TextDecoder();
  const got: { type: string; [k: string]: unknown }[] = [];
  const giveUp = setTimeout(() => { void reader.cancel().catch(() => {}); }, 5000); // 届かなければ、待ち続けずに終わる(試験を止めない)
  while (got.length < n) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const e of parser.push(decoder.decode(value, { stream: true }))) if (e.event === "chat") got.push(JSON.parse(e.data));
  }
  clearTimeout(giveUp);
  return got;
}

test("【別の画面へ発言を知らせる】受け付けた発言は、返事の言葉より先に user.said として全部の画面へ流れる。名札が無ければ from は null", async () => {
  const h = fakeHermes(() => [": open\n\n", delta("はい"), completed("はい")]);
  const { app, base } = await startWithHermes(h);
  const stop = new AbortController();
  try {
    const reading = readChatRaw(base, 4, stop.signal); // 最初の idle + 発言 + 言葉 + final
    for (let i = 0; app.chatStream.count() === 0 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    const post = (body: unknown) => fetch(`${base}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await post({ parts: [{ type: "text", text: "こんにちは" }], clientId: "tab-A1" })).status, 202);
    assert.deepEqual(await reading, [
      { type: "speech.idle" },
      { type: "user.said", text: "こんにちは", from: "tab-A1" },
      { type: "speech.delta", text: "はい" },
      { type: "speech.final" },
    ]);
    const next = readChatRaw(base, 2, stop.signal);
    for (let i = 0; app.chatStream.count() < 1 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await post({ parts: [{ type: "text", text: "もう一度" }] })).status, 202);
    const got = await next;
    assert.deepEqual(got.find((e) => e.type === "user.said"), { type: "user.said", text: "もう一度", from: null });
  } finally { stop.abort(); await app.stop(); }
});

test("【別の画面へ発言を知らせる】断った発言(不正な名札・長すぎ)は、流れない", async () => {
  const h = fakeHermes(() => [": open\n\n", completed("")]);
  const { app, base } = await startWithHermes(h, { maxChatChars: 5 });
  const stop = new AbortController();
  try {
    const reading = readChatRaw(base, 2, stop.signal);
    for (let i = 0; app.chatStream.count() === 0 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    const post = (body: unknown) => fetch(`${base}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await post({ parts: [{ type: "text", text: "はい" }], clientId: "bad id" })).status, 400);
    assert.equal((await post({ parts: [{ type: "text", text: "ながすぎるはつげん" }], clientId: "ok" })).status, 413);
    assert.equal((await post({ parts: [{ type: "text", text: "ok" }], clientId: "good" })).status, 202);
    const got = await reading; // idle のあとに最初に届くのは、通った発言だけ
    assert.deepEqual(got[1], { type: "user.said", text: "ok", from: "good" });
    assert.equal(h.starts.length, 1);
  } finally { stop.abort(); await app.stop(); }
});

test("/chat → Hermes: 2つの発言が重なっても、返事は混ざらず順に届く。同じ会話は同じ名札", async () => {
  const h = fakeHermes((input) =>
    input === "いち" ? [delta("1-a"), delta("1-b"), completed()] : [delta("2-a"), completed()]);
  const { app, base, ended } = await startWithHermes(h);
  try {
    const reading = readChat(base, 5);
    for (let i = 0; app.chatStream.count() === 0 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await say(base, "いち")).status, 202);
    assert.equal((await say(base, "に")).status, 202);
    assert.deepEqual((await (await reading).until()).map((e) => (e as { type: string; text?: string }).text ?? (e as { type: string }).type),
      ["1-a", "1-b", "speech.final", "2-a", "speech.final"]);
    assert.equal(h.starts[0]!.body.session_id, h.starts[1]!.body.session_id);
    assert.deepEqual(h.starts.map((s) => s.body.input), ["いち", "に"]); // 始める順も、送った順
    for (let i = 0; ended.length < 2 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
  } finally {
    await app.stop();
  }
});

test("/chat → Hermes: run を始められなかった(鍵違い)ときも /chat は 202。画面へ speech.failed が届く", async () => {
  const { app, base, ended } = await startWithHermes(
    fakeHermes(() => []),
    { hermes: { baseUrl: "http://h", apiKey: "k", sleep: async () => {}, fetch: (async () => Response.json({ error: { code: "bad_key" } }, { status: 401 })) as unknown as typeof fetch } },
  );
  try {
    const reading = readChat(base, 1);
    for (let i = 0; app.chatStream.count() === 0 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await say(base, "こんにちは")).status, 202);
    assert.deepEqual(await (await reading).until(), [{ type: "speech.failed" }]);
    for (let i = 0; ended.length < 1 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(ended, ["not-started"]);
  } finally {
    await app.stop();
  }
});

// ---- 3-6: 返事の終わりで「お話中」を戻す ----
// 返事の流れを、試験の側から1件ずつ流し、閉じられる偽の Hermes。
function controlledHermes() {
  const runs: { push: (s: string) => void; close: () => void }[] = [];
  const conns: number[] = []; // run ごとの、返事の流れへつないだ回数(取り直しも数える)
  const bodies: { input: string; session_id: string }[] = []; // run の開始で Hermes へ渡したもの
  const enc = new TextEncoder();
  const fetchFn = (async (_url: string, init: RequestInit) => {
    if (init.method === "POST") {
      bodies.push(JSON.parse(init.body as string));
      runs.push(undefined as never);
      return Response.json({ run_id: `run_${runs.length}`, status: "started", replayed: false }, { status: 202 });
    }
    const n = Number(String(_url).split("/").at(-2)!.slice(4));
    conns[n - 1] = (conns[n - 1] ?? 0) + 1;
    return new Response(new ReadableStream({
      start(c) {
        runs[n - 1] = { push: (s) => { try { c.enqueue(enc.encode(s)); } catch { /* 切れたあとに届いた分は、どこにも行かない */ } }, close: () => { try { c.close(); } catch { /* 閉じ済み */ } } };
        init.signal?.addEventListener("abort", () => { try { c.error(new Error("aborted")); } catch { /* 閉じ済み */ } });
      },
    }), { status: 200, headers: { "content-type": "text/event-stream" } });
  }) as unknown as typeof fetch;
  return { fetchFn, bodies, run: (n: number) => runs[n - 1]!, conns: (n: number) => conns[n - 1] ?? 0 };
}
const until = async (cond: () => boolean) => { for (let i = 0; !cond() && i < 200; i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(cond(), "条件が満たされませんでした"); };

// 偽の時計で動かす。各 advance で、駆動役が起きて状態が進む(最短表示時間の分も、ここで進む)。
async function startTalk(h: { fetchFn: typeof fetch }, over: Partial<Parameters<typeof createApp>[0]> = {}) {
  const clock = fakeClock();
  const r = await startWithHermes(h as never, { now: clock.now, timers: clock.timers, ...over });
  clock.advance(2000); // 待機の最短表示(1.5秒)を済ませる
  return { ...r, clock };
}
const mode = (app: { driver: { current: () => { mode: string } } }) => app.driver.current().mode;
const expr = (app: { driver: { current: () => { expression: string } } }) => app.driver.current().expression;

test("返事の間は「お話中」。返事が最後まで届いたら戻り、困り顔にはならない", async () => {
  const h = controlledHermes();
  const { app, base, ended, clock } = await startTalk(h);
  try {
    assert.equal((await say(base, "こんにちは")).status, 202);
    assert.equal(mode(app), "talk");
    await until(() => h.run(1) !== undefined);
    h.run(1).push(delta("ごきげんよう"));
    await new Promise((r) => setTimeout(r, 30));
    clock.advance(5000);
    assert.equal(mode(app), "talk"); // 返事の途中は、時間がたっても、お話中のまま
    h.run(1).push(completed("ごきげんよう")); h.run(1).close();
    await until(() => ended.length === 1);
    clock.advance(2000);
    assert.notEqual(mode(app), "talk");
    assert.equal(expr(app), "neutral");
  } finally { await app.stop(); }
});

test("返事が失敗・中止・中断で終わったら、お話中が戻り、困り顔になる", async () => {
  for (const ev of ["run.failed", "run.cancelled", "run.interrupted"]) {
    const h = controlledHermes();
    const { app, base, ended, clock } = await startTalk(h);
    try {
      assert.equal((await say(base, "こんにちは")).status, 202);
      await until(() => h.run(1) !== undefined);
      h.run(1).push(frame({ event: ev })); h.run(1).close();
      await until(() => ended.length === 1);
      clock.advance(2000);
      assert.notEqual(mode(app), "talk", ev);
      assert.equal(expr(app), "trouble", ev);
    } finally { await app.stop(); }
  }
});

test("返事の途中で流れが切れても、取り直して最後まで届く。お話中は返事が終わるまで続き、困り顔にならない", async () => {
  const h = controlledHermes();
  const { app, base, ended, clock } = await startTalk(h);
  try {
    const reading = readChat(base, 3);
    for (let i = 0; app.chatStream.count() === 0 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await say(base, "こんにちは")).status, 202);
    await until(() => h.run(1) !== undefined);
    h.run(1).push(frame({ event: "message.delta", delta: "ごきげん", seq: 1 }, 1));
    h.run(1).close(); // 終わりの印なしで切れる
    await until(() => h.conns(1) === 2);
    clock.advance(5000);
    assert.equal(mode(app), "talk");
    h.run(1).push(frame({ event: "message.delta", delta: "よう", seq: 2 }, 2));
    h.run(1).push(frame({ event: "run.completed", seq: 3 }, 3)); h.run(1).close();
    await until(() => ended.length === 1);
    clock.advance(2000);
    assert.notEqual(mode(app), "talk");
    assert.equal(expr(app), "neutral");
    assert.deepEqual(await (await reading).until(), [
      { type: "speech.delta", text: "ごきげん" }, { type: "speech.delta", text: "よう" }, { type: "speech.final" },
    ]);
    assert.deepEqual(ended, ["completed"]);
  } finally { await app.stop(); }
});

test("流れが切れたまま取り直せなければ、お話中が戻り、困り顔になる", async () => {
  const h = controlledHermes();
  const { app, base, ended, clock } = await startTalk(h);
  try {
    assert.equal((await say(base, "こんにちは")).status, 202);
    for (let i = 0; i < 6; i++) { // 最初の1回と、取り直し5回。毎回、何も言わずに閉じられる
      await until(() => h.conns(1) === i + 1 && h.run(1) !== undefined);
      h.run(1).close();
    }
    await until(() => ended.length === 1);
    clock.advance(2000);
    assert.notEqual(mode(app), "talk");
    assert.equal(expr(app), "trouble");
    assert.deepEqual(ended, ["lost"]);
  } finally { await app.stop(); }
});

test("run を始められなかったときも、お話中が戻り、困り顔になる(固まらない)", async () => {
  const { app, base, ended, clock } = await startTalk(
    fakeHermes(() => []),
    { hermes: { baseUrl: "http://h", apiKey: "k", sleep: async () => {}, fetch: (async () => Response.json({}, { status: 401 })) as unknown as typeof fetch } },
  );
  try {
    assert.equal((await say(base, "こんにちは")).status, 202);
    await until(() => ended.length === 1);
    clock.advance(2000);
    assert.notEqual(mode(app), "talk");
    assert.equal(expr(app), "trouble");
    assert.deepEqual(ended, ["not-started"]);
  } finally { await app.stop(); }
});

test("発言が重なったら、すべての返事が終わるまでお話中。途中の返事が終わっただけでは戻らない", async () => {
  const h = controlledHermes();
  const { app, base, ended, clock } = await startTalk(h);
  try {
    assert.equal((await say(base, "いち")).status, 202);
    assert.equal((await say(base, "に")).status, 202);
    await until(() => h.run(1) !== undefined);
    h.run(1).push(completed("")); h.run(1).close();
    await until(() => ended.length === 1);
    clock.advance(5000);
    assert.equal(mode(app), "talk"); // 2つ目が残っている
    await until(() => h.run(2) !== undefined);
    h.run(2).push(completed("")); h.run(2).close();
    await until(() => ended.length === 2);
    clock.advance(2000);
    assert.notEqual(mode(app), "talk");
    assert.deepEqual(ended, ["completed", "completed"]);
  } finally { await app.stop(); }
});

test("返事が時間内に終わらなければ、コアが失敗として終わらせ、お話中が戻る。遅れて届いた返事は無視する", async () => {
  const h = controlledHermes();
  const replyClock = fakeClock(); // 打ち切り用(状態の時計とは別)
  const { app, base, ended, clock } = await startTalk(h, { replyTimeoutMs: 600_000, replyTimers: replyClock.once });
  try {
    const reading = readChat(base, 2);
    for (let i = 0; app.chatStream.count() === 0 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await say(base, "こんにちは")).status, 202);
    await until(() => h.run(1) !== undefined);
    h.run(1).push(delta("途中まで"));
    await until(() => replyClock.count() === 1);
    clock.advance(30_000);
    assert.equal(mode(app), "talk"); // 打ち切りの前は、お話中のまま
    replyClock.advance(600_000);
    await until(() => ended.length === 1);
    clock.advance(2000);
    assert.notEqual(mode(app), "talk");
    assert.equal(expr(app), "trouble");
    assert.deepEqual(await (await reading).until(), [{ type: "speech.delta", text: "途中まで" }, { type: "speech.failed" }]);
    assert.deepEqual(ended, ["timeout"]);
    h.run(1).push(completed("遅れて")); // 無視される(エラーにもならない)
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(ended, ["timeout"]);
  } finally { await app.stop(); }
});

test("返事の途中で /chat/stream につなぎ直すと、最初に「ここまでの全文」が届き、続きが重なりなく届く", async () => {
  const h = controlledHermes();
  const { app, base, ended, clock } = await startTalk(h);
  try {
    const early = readChat(base, 1);
    for (let i = 0; app.chatStream.count() === 0 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await say(base, "こんにちは")).status, 202);
    await until(() => h.run(1) !== undefined);
    h.run(1).push(delta("ごきげん"));
    await (await early).until(); // 先の画面に届いた = コアが中継し終えた
    await until(() => app.chatStream.count() === 0); // 先の画面が切れたのを確かめてから、つなぎ直す
    const late = readChat(base, 3);
    await until(() => app.chatStream.count() === 1);
    h.run(1).push(delta("よう"));
    h.run(1).push(completed("ごきげんよう")); h.run(1).close();
    assert.deepEqual(await (await late).until(), [
      { type: "speech.snapshot", text: "ごきげん" },
      { type: "speech.delta", text: "よう" },
      { type: "speech.final" },
    ]);
    await until(() => ended.length === 1);
    clock.advance(2000);
    // 返事が終わったあとにつないだ画面には、言葉は送り直さず、「いまは話していない(idle)」だけが届く
    const stop = new AbortController();
    const res = await fetch(`${base}/chat/stream`, { signal: stop.signal });
    const reader = res.body!.getReader();
    const parser = createSseParser();
    const decoder = new TextDecoder();
    const first: unknown[] = [];
    while (first.length === 0) {
      const { done, value } = await reader.read();
      assert.ok(!done);
      for (const e of parser.push(decoder.decode(value, { stream: true }))) if (e.event === "chat") first.push(JSON.parse(e.data));
    }
    stop.abort();
    assert.deepEqual(first, [{ type: "speech.idle" }]);
  } finally { await app.stop(); }
});

// ---- 3-9: 終わりの挨拶(場面7)。偽の Hermes と、本物のエンジンで通す ----
const FAREWELL = DEFAULT_CONFIG.farewellPhrases[0]!;
async function startFarewell(over: Partial<Parameters<typeof createApp>[0]> = {}) {
  const h = controlledHermes();
  const r = await startTalk(h, over);
  const closed: string[] = [];
  r.app.driver.onNotice((n) => closed.push(n.type));
  const finish = (n: number, ev: string = "run.completed") => { // n 番目の返事を、終わらせる
    h.run(n).push(frame({ event: ev })); h.run(n).close();
  };
  return { h, ...r, closed, finish };
}

test("【場面7】定型文は Hermes へそのまま渡り、挨拶の返事の間は「お話中」。言い終えたら会話が閉じて待機に戻り、次の発言は新しいセッション", async () => {
  const { h, app, base, ended, clock, closed, finish } = await startFarewell();
  try {
    assert.equal((await say(base, FAREWELL)).status, 202);
    await until(() => h.run(1) !== undefined);
    assert.equal(h.bodies[0]!.input, FAREWELL); // 定型文も、ふつうの発言と同じく Hermes へ
    clock.advance(30_000);
    assert.equal(mode(app), "talk"); // 挨拶が終わるまでは、待機中へ戻らない
    assert.deepEqual(closed, []);
    finish(1);
    await until(() => ended.length === 1);
    clock.advance(2000);
    assert.deepEqual(closed, ["conversation.closed"]);
    assert.equal(mode(app), "idle");
    assert.equal((await say(base, "また来ましたわ")).status, 202);
    assert.notEqual(h.bodies[1]!.session_id, h.bodies[0]!.session_id); // 閉じたセッションは、引き継がない
  } finally { await app.stop(); }
});

test("【場面7】挨拶の返事が失敗しても、時間切れで打ち切られても、会話は閉じ、お話中が戻り、セッションを手放す", async () => {
  for (const how of ["run.failed", "timeout"]) {
    const replyClock = fakeClock();
    const { h, app, base, ended, clock, closed, finish } = await startFarewell({ replyTimeoutMs: 600_000, replyTimers: replyClock.once });
    try {
      assert.equal((await say(base, FAREWELL)).status, 202);
      await until(() => h.run(1) !== undefined);
      if (how === "timeout") { await until(() => replyClock.count() === 1); replyClock.advance(600_000); } else finish(1, how);
      await until(() => ended.length === 1);
      clock.advance(2000);
      assert.deepEqual(closed, ["conversation.closed"], how);
      assert.notEqual(mode(app), "talk", how);
      assert.equal(expr(app), "trouble", how);
      clock.advance(10_000);
      assert.equal(mode(app), "idle", how);
      assert.equal((await say(base, "また来ましたわ")).status, 202);
      assert.notEqual(h.bodies[1]!.session_id, h.bodies[0]!.session_id, how);
    } finally { await app.stop(); }
  }
});

test("挨拶の返事の途中で別の発言を送ったら、会話は閉じない(続けたいということ)。同じセッションのまま", async () => {
  const { h, app, base, ended, clock, closed, finish } = await startFarewell();
  try {
    assert.equal((await say(base, FAREWELL)).status, 202);
    assert.equal((await say(base, "やっぱり、もうすこし")).status, 202);
    await until(() => h.run(1) !== undefined);
    finish(1);
    await until(() => h.run(2) !== undefined);
    finish(2);
    await until(() => ended.length === 2);
    clock.advance(2000);
    assert.deepEqual(closed, []);
    assert.equal(mode(app), "listen");
    assert.equal(h.bodies[0]!.session_id, h.bodies[1]!.session_id);
  } finally { await app.stop(); }
});

test("ふつうの発言のあとに定型文を送ったときは、両方の返事が終わってから閉じる", async () => {
  const { h, app, base, ended, clock, closed, finish } = await startFarewell();
  try {
    assert.equal((await say(base, "お話しましょう")).status, 202);
    assert.equal((await say(base, FAREWELL)).status, 202);
    await until(() => h.run(1) !== undefined);
    finish(1);
    await until(() => ended.length === 1);
    clock.advance(5000);
    assert.deepEqual(closed, []); // 挨拶の返事がまだ
    assert.equal(mode(app), "talk");
    await until(() => h.run(2) !== undefined);
    finish(2);
    await until(() => ended.length === 2);
    clock.advance(2000);
    assert.deepEqual(closed, ["conversation.closed"]);
    assert.equal(mode(app), "idle");
  } finally { await app.stop(); }
});

test("【場面7】定型文がなくても、返事のあと60秒の無操作で会話が閉じ、待機に戻り、次の発言は新しいセッション", async () => {
  const { h, app, base, ended, clock, closed, finish } = await startFarewell();
  try {
    assert.equal((await say(base, "こんにちは")).status, 202);
    await until(() => h.run(1) !== undefined);
    finish(1);
    await until(() => ended.length === 1);
    clock.advance(2000);
    assert.equal(mode(app), "listen");
    clock.advance(55_000);
    assert.deepEqual(closed, []); // まだ 60 秒たっていない
    clock.advance(6000);
    assert.deepEqual(closed, ["conversation.closed"]);
    clock.advance(2000);
    assert.equal(mode(app), "idle");
    assert.equal((await say(base, "また来ましたわ")).status, 202);
    assert.notEqual(h.bodies[1]!.session_id, h.bodies[0]!.session_id);
  } finally { await app.stop(); }
});

test("返事の途中でコアを止めても、読みかけの流れが残らず、止めたあとに状態も動かない", async () => {
  const h = controlledHermes();
  const { app, base, ended, clock } = await startTalk(h);
  assert.equal((await say(base, "こんにちは")).status, 202);
  await until(() => h.run(1) !== undefined);
  h.run(1).push(delta("途中"));
  await app.stop();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(ended, []); // 止めたあとに、返事の終わりを伝えない
  assert.equal(clock.count(), 0); // 止めたあとに、タイマーを置き直さない
});

test("/chat/stream・/state/stream: つながった時点で、データが無くても、ヘッダーが届き、接続は登録済み", async () => {
  const { app, base } = await start();
  const stop = new AbortController();
  try {
    const res = await Promise.race([
      fetch(`${base}/chat/stream`, { signal: stop.signal }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("ヘッダーが届きません")), 1000)),
    ]);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
    assert.equal(app.chatStream.count(), 1); // fetch が戻った時点で、登録済み(この後に発言しても、取りこぼさない)
  } finally {
    stop.abort();
    await app.stop();
  }
});

test("別サイトからの勝手な送信(CSRF)を断る: JSON と明示のない POST は 415", async () => {
  const app = createApp({ hookSecret: SECRET, engineConfig: DEFAULT_CONFIG, now: () => 1_000_000 });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const body = JSON.stringify({ parts: [{ type: "text", text: "こんにちは" }] });
  const send = (path: string, headers: Record<string, string>) => fetch(`${base}${path}`, { method: "POST", headers, body });
  try {
    assert.equal((await send("/chat", {})).status, 415); // 型の指定なし(別サイトから送れる形)
    assert.equal((await send("/chat", { "content-type": "text/plain" })).status, 415);
    assert.equal((await send("/events", { "content-type": "text/plain" })).status, 415);
    assert.equal(app.driver.current().mode, "idle"); // 断った発言では、何も起きない
    assert.equal((await send("/chat", { "content-type": "application/json; charset=utf-8", origin: base })).status, 202); // 同じ場所の画面
    assert.equal((await send("/chat", { "content-type": "application/json" })).status, 202); // Origin の無い通信(curl など)
  } finally {
    await app.stop();
  }
});
