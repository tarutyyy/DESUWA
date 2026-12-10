// 通しの試験: 実機の通知(再生用データ)を、署名つきで本物の /hook に流し、/state/stream から状態を読む。
// 時計と駆動役のタイマーだけ偽物。サーバーと HTTP は本物。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { DEFAULT_CONFIG } from "../src/engine/config.ts";
import { createSseParser } from "../src/sse-parse.ts";
import type { EngineState } from "../src/engine/types.ts";
import { fakeClock } from "./fake-clock.ts";
import { loadFixture, makeRng, replay } from "./replay.ts";
import type { Fixture } from "./replay.ts";

const SECRET = "e2e-secret";
const START = -60_000; // replay.ts と同じ(十分前から待機していた)
const key = (s: EngineState) => `${s.mode}/${s.activity}/${s.expression}`;
const changes = (keys: string[]) => keys.filter((k, i) => k !== keys[i - 1]);

async function startApp() {
  const clock = fakeClock(START);
  const app = createApp({
    hookSecret: SECRET, engineConfig: DEFAULT_CONFIG, now: clock.now, rng: makeRng(), timers: clock.once,
  });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  return { app, clock, base };
}

// /state/stream につなぎ、届いた状態を集め続ける。
async function openStream(base: string) {
  const res = await fetch(`${base}/state/stream`);
  const reader = res.body!.getReader();
  const states: EngineState[] = [];
  const parser = createSseParser();
  const decoder = new TextDecoder();
  const loop = (async () => {
    for (;;) {
      const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (done) return;
      for (const ev of parser.push(decoder.decode(value, { stream: true }))) {
        if (ev.event === "state") states.push(JSON.parse(ev.data));
      }
    }
  })();
  return {
    states,
    keys: () => states.map(key),
    async waitFor(n: number) {
      for (let i = 0; i < 200 && states.length < n; i++) await new Promise((r) => setTimeout(r, 10));
      assert.ok(states.length >= n, `状態が ${n} 個まで届きませんでした(${states.length} 個)`);
    },
    async close() { await reader.cancel().catch(() => {}); await loop; },
  };
}

function post(base: string, eventName: string, body: unknown, over: { signature?: string; delivery?: string } = {}) {
  const buf = Buffer.from(JSON.stringify(body));
  return fetch(`${base}/hook`, {
    method: "POST",
    headers: {
      "x-hermes-event": eventName,
      "x-hermes-delivery": over.delivery ?? `d-${Math.random()}`,
      "x-hermes-signature-256": over.signature ?? "sha256=" + createHmac("sha256", SECRET).update(buf).digest("hex"),
    },
    body: buf,
  });
}

// 再生用データを、記録の時刻どおりに流す。
async function play(f: Fixture, base: string, clock: ReturnType<typeof fakeClock>) {
  for (const r of f.records) {
    clock.advance(r.t - clock.now());
    const body = { tool_name: r.tool, extra: { tool_call_id: r.call, status: r.status } };
    const res = await post(base, r.event, body);
    assert.equal(res.status, 204);
  }
}

const TAIL_MS = 90_000;

// 基準: 同じ出来事をエンジンへ直接渡した結果。このコアが受けるのはツールの通知だけ
// (送信・返事の終了はフェーズ3)なので、会話の通知は無視する platform に置き換える。
const reference = (f: Fixture) => changes(replay({ ...f, platform: "cron" }, { tailMs: TAIL_MS }).map((l) => key(l.state)));

for (const name of ["cron-skill-and-read", "cli-read", "api-read-error", "api-three-tools"]) {
  test(`実機の通知「${name}」を HTTP 越しに流すと、エンジンへ直接渡した結果と同じ状態の並びになる`, async () => {
    const f = loadFixture(name);
    const { app, clock, base } = await startApp();
    try {
      const s = await openStream(base);
      await s.waitFor(1);
      await play(f, base, clock);
      clock.advance(TAIL_MS);
      const expected = reference(f);
      await s.waitFor(expected.length);
      await new Promise((r) => setTimeout(r, 30)); // 余計な状態が届いていないことも確かめる
      assert.deepEqual(changes(s.keys()), expected);
      assert.equal(s.states.length, changes(s.keys()).length, "同じ状態が重ねて配信されている");
      await s.close();
    } finally {
      await app.stop();
    }
  });
}

test("ツール通知で作業中になり、終わると喜びを経て戻る。失敗では困りになる", async () => {
  const run = async (name: string) => {
    const { app, clock, base } = await startApp();
    try {
      const s = await openStream(base);
      await s.waitFor(1);
      await play(loadFixture(name), base, clock);
      clock.advance(TAIL_MS);
      const exp = reference(loadFixture(name));
      await s.waitFor(exp.length);
      const out = s.states.slice();
      await s.close();
      return out;
    } finally {
      await app.stop();
    }
  };
  const ok = await run("api-three-tools");
  assert.ok(ok.some((x) => x.mode === "work"));
  assert.ok(ok.some((x) => x.expression === "joy"));
  assert.ok(!ok.some((x) => x.expression === "trouble"));
  assert.deepEqual({ mode: ok.at(-1)!.mode, expression: ok.at(-1)!.expression }, { mode: "idle", expression: "neutral" });

  const bad = await run("api-read-error");
  assert.ok(bad.some((x) => x.expression === "trouble"));
  assert.ok(!bad.some((x) => x.expression === "joy"));
});

test("署名が違う通知は 401 で、状態は変わらない", async () => {
  const { app, clock, base } = await startApp();
  try {
    const s = await openStream(base);
    await s.waitFor(1);
    clock.advance(5000);
    const res = await post(base, "pre_tool_call", { tool_name: "terminal", extra: { tool_call_id: "c1" } }, { signature: "sha256=00" });
    assert.equal(res.status, 401);
    clock.advance(5000);
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(s.states.every((x) => x.mode === "idle"));
    await s.close();
  } finally {
    await app.stop();
  }
});

test("同じ配信番号の再送は、2回目の影響がない", async () => {
  const { app, clock, base } = await startApp();
  try {
    const s = await openStream(base);
    await s.waitFor(1);
    const start = { tool_name: "terminal", extra: { tool_call_id: "c1" } };
    const end = { tool_name: "terminal", extra: { tool_call_id: "c1", status: "ok" } };
    await post(base, "pre_tool_call", start, { delivery: "d1" });
    clock.advance(3000);
    await post(base, "post_tool_call", end, { delivery: "d2" });
    clock.advance(10);
    await post(base, "pre_tool_call", start, { delivery: "d1" }); // 再送(通っていたら、また作業中になる)
    clock.advance(TAIL_MS);
    await new Promise((r) => setTimeout(r, 30));
    const works = changes(s.states.map((x) => x.mode)).filter((m) => m === "work").length;
    assert.equal(works, 1);
    await s.close();
  } finally {
    await app.stop();
  }
});

test("途中からつないだ画面は、すぐ現在の状態を受け取る。複数の画面が同じ並びを受け取る", async () => {
  const { app, clock, base } = await startApp();
  try {
    const a = await openStream(base);
    const b = await openStream(base);
    await a.waitFor(1); await b.waitFor(1);
    clock.advance(DEFAULT_CONFIG.minDisplayMs);
    await post(base, "pre_tool_call", { tool_name: "read_file", extra: { tool_call_id: "c1" } });
    await a.waitFor(2);
    const late = await openStream(base); // 作業中にあとからつなぐ
    await late.waitFor(1);
    assert.equal(late.states[0]!.mode, "work");
    assert.deepEqual(late.states[0], { ...app.driver.current(), activityAgeMs: app.driver.activityAgeMs(), link: "ok" }); // 状態に、動作に入ってからの経過と、つながりの調子(link)が付く
    await b.waitFor(2);
    assert.deepEqual(a.states, b.states);
    await Promise.all([a.close(), b.close(), late.close()]);
  } finally {
    await app.stop();
  }
});
