import { test } from "node:test";
import assert from "node:assert/strict";
import { createHermesHealthPoller, HEALTH_INTERVAL_MS } from "./hermes-health.ts";
import { fakeClock } from "../test/fake-clock.ts";

const flush = () => new Promise<void>((r) => setImmediate(r));

function setup(responses: Array<"ok" | "bad" | "throw" | "hang">) {
  const clock = fakeClock();
  const urls: string[] = [];
  const results: boolean[] = [];
  let i = 0;
  const fakeFetch = (async (url: string) => {
    urls.push(url);
    const r = responses[Math.min(i++, responses.length - 1)]!;
    if (r === "throw") throw new Error("down");
    if (r === "hang") return new Promise(() => {});
    return new Response(null, { status: r === "ok" ? 200 : 503 });
  }) as unknown as typeof fetch;
  const poller = createHermesHealthPoller({ baseUrl: "http://hermes:8642/", fetch: fakeFetch, timers: clock.repeat, onResult: (ok) => results.push(ok) });
  return { clock, poller, urls, results };
}

test("start で1回確かめ、そのあと一定間隔で、認証なしの /health を見る", async () => {
  const { clock, poller, urls, results } = setup(["ok", "bad", "throw"]);
  poller.start();
  await flush();
  assert.deepEqual(urls, ["http://hermes:8642/health"]);
  clock.advance(HEALTH_INTERVAL_MS); await flush();
  clock.advance(HEALTH_INTERVAL_MS); await flush();
  assert.deepEqual(results, [true, false, false]); // 200 → 成功、503・通信の失敗 → 失敗
  poller.stop();
});

test("前の確認が終わらないうちは、次を始めない(重ねない)", async () => {
  const { clock, poller, urls } = setup(["hang"]);
  poller.start();
  await flush();
  clock.advance(HEALTH_INTERVAL_MS * 3); await flush();
  assert.equal(urls.length, 1);
  poller.stop();
});

test("止めたあとは、確認も、結果の受け渡しもしない。止めるとタイマーも消える", async () => {
  const { clock, poller, urls, results } = setup(["ok"]);
  poller.start();
  poller.stop();
  await flush();
  assert.deepEqual(results, []); // 止めたあとに届いた結果は捨てる
  assert.equal(clock.count(), 0);
  clock.advance(HEALTH_INTERVAL_MS * 3); await flush();
  assert.equal(urls.length, 1);
});
