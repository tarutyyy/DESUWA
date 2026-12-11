// 居眠りの合図(link)の、組み立ての試験: 返事の失敗・Hermes の /health の失敗が、/state/stream の link に出る。
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "./app.ts";
import { DEFAULT_CONFIG } from "./engine/config.ts";
import { HEALTH_INTERVAL_MS } from "./hermes-health.ts";
import { REPLY_FAILURE_TTL_MS } from "./link-health.ts";
import { createSseParser } from "./sse-parse.ts";
import { fakeClock } from "../test/fake-clock.ts";

const settle = () => new Promise((r) => setTimeout(r, 30)); // 前の確認の結果が受け渡されるまで待つ(確認の途中に、次の時刻を進めない)
const until = async (cond: () => boolean) => { for (let i = 0; !cond() && i < 300; i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(cond(), "条件が満たされませんでした"); };

async function start(hermesFetch: typeof fetch, withHealth: boolean) {
  const clock = fakeClock();
  const app = createApp({
    hookSecret: "s", engineConfig: DEFAULT_CONFIG, now: clock.now, timers: clock.once, linkTimers: clock.once,
    hermes: { baseUrl: "http://h", apiKey: "k", sleep: async () => {}, fetch: hermesFetch },
    hermesHealth: withHealth ? { timers: clock.repeat } : undefined,
  });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  return { app, clock, base: `http://127.0.0.1:${(app.server.address() as AddressInfo).port}` };
}

// /state/stream を開いて、届いた link の並びを集める
async function watchLinks(base: string) {
  const res = await fetch(`${base}/state/stream`);
  const reader = res.body!.getReader();
  const parser = createSseParser();
  const dec = new TextDecoder();
  const links: unknown[] = [];
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        for (const ev of parser.push(dec.decode(value, { stream: true }))) if (ev.event === "state") links.push(JSON.parse(ev.data).link);
      }
    } catch { /* 閉じた */ }
  })();
  return { links, close: () => reader.cancel() };
}

test("返事を始められなかったら、link が degraded で流れる。5分たつと ok に戻る。あとからつないだ画面にも、いまの link が届く", async () => {
  const { app, clock, base } = await start((async () => Response.json({ error: { code: "bad_key" } }, { status: 401 })) as unknown as typeof fetch, false);
  try {
    const w = await watchLinks(base);
    await until(() => w.links.length === 1);
    assert.deepEqual(w.links, ["ok"]);
    await fetch(`${base}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ parts: [{ type: "text", text: "こんにちは" }] }) });
    await until(() => app.linkHealth.current() === "degraded");
    await until(() => w.links.includes("degraded"));
    const late = await watchLinks(base); // 不調のあとにつないだ画面
    await until(() => late.links.length === 1);
    assert.deepEqual(late.links, ["degraded"]);
    clock.advance(REPLY_FAILURE_TTL_MS);
    await until(() => w.links.at(-1) === "ok");
    await w.close(); await late.close();
  } finally { await app.stop(); }
});

test("Hermes の /health が2回続けて失敗したら degraded、成功で ok。確認は認証なしで、定期に動く", async () => {
  let healthy = true;
  const calls: { url: string; auth: string | null }[] = [];
  const hermes = (async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get("authorization") });
    return new Response(null, { status: healthy ? 200 : 503 });
  }) as unknown as typeof fetch;
  const { app, clock, base } = await start(hermes, true);
  try {
    app.startHealthCheck();
    const w = await watchLinks(base);
    await until(() => w.links.length === 1 && calls.length === 1);
    assert.deepEqual(calls[0], { url: "http://h/health", auth: null });
    healthy = false;
    clock.advance(HEALTH_INTERVAL_MS);
    await until(() => calls.length === 2);
    await settle();
    assert.equal(app.linkHealth.current(), "ok"); // 1回の失敗では、まだ
    clock.advance(HEALTH_INTERVAL_MS);
    await until(() => w.links.at(-1) === "degraded");
    await settle();
    healthy = true;
    clock.advance(HEALTH_INTERVAL_MS);
    await until(() => w.links.at(-1) === "ok");
    await w.close();
  } finally { await app.stop(); }
});

test("確認の指定が無ければ、Hermes の /health は見に行かない(link は常に ok)", async () => {
  const calls: string[] = [];
  const { app, clock, base } = await start((async (url: string) => { calls.push(String(url)); return new Response(null, { status: 503 }); }) as unknown as typeof fetch, false);
  try {
    app.startHealthCheck();
    clock.advance(HEALTH_INTERVAL_MS * 5);
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(calls, []);
    const w = await watchLinks(base);
    await until(() => w.links.length === 1);
    assert.deepEqual(w.links, ["ok"]);
    await w.close();
  } finally { await app.stop(); }
});
