import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { createApp } from "./app.ts";
import { DEFAULT_CONFIG } from "./engine/config.ts";
import { createSseParser } from "./sse-parse.ts";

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
  fetch(`${base}/events`, { method: "POST", body: JSON.stringify({ type: "user.typing" }) });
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
  fetch(`${base}/chat`, { method: "POST", body: JSON.stringify({ parts: [{ type: "text", text }] }) });

test("/chat: 正しい発言は 202 で受け付け、お話中になる。断った発言は、エンジンに届かない", async () => {
  let t = 1_000_000; // 時計は試験が進める(起動直後の動作は、最低1.5秒は見せる決まりのため)
  const app = createApp({ hookSecret: SECRET, engineConfig: DEFAULT_CONFIG, maxChatChars: 5, now: () => t });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  try {
    assert.equal((await say(base, "こんにちはー")).status, 413); // 6字
    assert.equal((await say(base, "  ")).status, 400);
    assert.equal((await fetch(`${base}/chat`, { method: "POST", body: "{" })).status, 400);
    assert.equal((await fetch(`${base}/chat`, { method: "POST", body: "x".repeat(600 * 1024) })).status, 413);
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
      ev = parser.push(decoder.decode(value, { stream: true })).find((e) => e.event === "chat");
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
    assert.equal((await fetch(`${base}/events`, { method: "POST", body: "x".repeat(2048) })).status, 413);
    assert.equal((await fetch(`${base}/chat`, { method: "POST", body: "x".repeat(600 * 1024) })).status, 413);
    assert.equal((await fetch(`${base}/health`)).status, 200); // 続けて使える
  } finally {
    await app.stop();
  }
});

test("/chat → Hermes: 受け付けた発言ごとに、名札つきで run の開始が1回だけ頼まれる。断った発言では頼まれない", async () => {
  const sent: { url: string; body: { input: string; session_id: string } }[] = [];
  const results: string[] = [];
  let t = 1_000_000;
  const app = createApp({
    hookSecret: SECRET, engineConfig: DEFAULT_CONFIG, maxChatChars: 10, now: () => t,
    hermes: {
      baseUrl: "http://hermes:8642", apiKey: "k",
      fetch: (async (url: string, init: RequestInit) => {
        sent.push({ url, body: JSON.parse(init.body as string) });
        return Response.json({ run_id: `run_${sent.length}`, status: "started", replayed: false }, { status: 202 });
      }) as unknown as typeof fetch,
    },
    onRunStarted: (turn, r) => results.push(`${turn.sessionId}:${r.ok ? r.runId : r.reason}`),
  });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  try {
    assert.equal((await say(base, "ながすぎるはつげんですよ")).status, 413);
    assert.equal((await say(base, "")).status, 400);
    assert.equal(sent.length, 0);
    t += 2000;
    assert.equal((await say(base, "こんにちは")).status, 202);
    assert.equal((await say(base, "つづき")).status, 202);
    for (let i = 0; results.length < 2 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(sent.length, 2);
    assert.equal(sent[0]!.url, "http://hermes:8642/v1/runs");
    assert.equal(sent[0]!.body.input, "こんにちは");
    assert.equal(sent[1]!.body.input, "つづき");
    assert.equal(sent[0]!.body.session_id, sent[1]!.body.session_id); // 同じ会話は同じ名札
    assert.match(sent[0]!.body.session_id, /^desuwa-/);
    assert.deepEqual(results, [`${sent[0]!.body.session_id}:run_1`, `${sent[0]!.body.session_id}:run_2`]);
  } finally {
    await app.stop();
  }
});

test("/chat → Hermes: Hermes が失敗しても /chat は 202 のまま。失敗は結果として返る", async () => {
  const results: string[] = [];
  const app = createApp({
    hookSecret: SECRET, engineConfig: DEFAULT_CONFIG,
    hermes: { baseUrl: "http://h", apiKey: "k", sleep: async () => {}, fetch: (async () => Response.json({ error: { code: "bad_key" } }, { status: 401 })) as unknown as typeof fetch },
    onRunStarted: (_t, r) => results.push(r.ok ? "ok" : r.reason),
  });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  try {
    assert.equal((await say(base, "こんにちは")).status, 202);
    for (let i = 0; results.length < 1 && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(results, ["auth"]);
  } finally {
    await app.stop();
  }
});
