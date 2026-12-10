import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG as cfg } from "./engine/config.ts";
import { createEngine } from "./engine/engine.ts";
import { createDriver } from "./driver.ts";
import { createStateStream, KEEPALIVE_MS, MAX_CONNECTIONS, MAX_PENDING_BYTES } from "./state-stream.ts";
import type { Sink } from "./state-stream.ts";
import { fakeClock } from "../test/fake-clock.ts";

function fakeSink(opts: { ok?: boolean; pending?: number; throws?: boolean } = {}) {
  const chunks: string[] = [];
  let ended = false;
  const sink: Sink = {
    write: (c) => { if (opts.throws) throw new Error("closed"); chunks.push(c); return opts.ok ?? true; },
    end: () => { ended = true; },
    get writableLength() { return opts.pending ?? 0; },
  };
  return { sink, chunks, ended: () => ended };
}

function setup(over: { maxConnections?: number } = {}) {
  const clock = fakeClock();
  let seed = 3;
  const rng = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const engine = createEngine({ config: cfg, rng, now: clock.now() });
  const driver = createDriver({ engine, now: clock.now, timers: clock.once });
  const stream = createStateStream({ driver, timers: clock.repeat, ...over });
  return { clock, driver, stream };
}
const parse = (chunk: string) => JSON.parse(chunk.split("data: ")[1]!);

test("接続直後に、いまの状態が1回届く", () => {
  const { driver, stream } = setup();
  const a = fakeSink();
  assert.equal(stream.connect(a.sink).accepted, true);
  assert.equal(a.chunks.length, 1);
  assert.match(a.chunks[0]!, /^event: state\ndata: .*\n\n$/);
  assert.deepEqual(parse(a.chunks[0]!), { ...driver.current(), activityAgeMs: driver.activityAgeMs() });
});

test("状態が変わるたびに、状態がまるごと届く。複数の接続に同じものが届く", () => {
  const { clock, stream, driver } = setup();
  const a = fakeSink(), b = fakeSink();
  stream.connect(a.sink); stream.connect(b.sink);
  clock.advance(cfg.idleSwitchMaxMs * 3);
  const states = a.chunks.filter((x) => x.startsWith("event"));
  assert.ok(states.length >= 2);
  assert.deepEqual(a.chunks, b.chunks);
  const { activityAgeMs, ...last } = parse(states.at(-1)!);
  assert.deepEqual(last, driver.current());
  assert.equal(typeof activityAgeMs, "number");
  for (const c of states) assert.deepEqual(Object.keys(parse(c)).sort(), ["activity", "activityAgeMs", "expression", "mode"]);
});

test("動作が替わった知らせの経過は 0。途中からつながった接続には、動作に入ってからの経過が付く", () => {
  const { clock, stream } = setup();
  const a = fakeSink();
  stream.connect(a.sink);
  clock.advance(cfg.idleSwitchMaxMs * 2);
  const changed = a.chunks.filter((x) => x.startsWith("event")).slice(1); // 最初の1通は、つないだ直後のもの
  assert.ok(changed.length >= 1);
  for (const c of changed) assert.equal(parse(c).activityAgeMs, 0);
  const sinceChange = 3_000;
  clock.advance(sinceChange);
  const late = fakeSink();
  stream.connect(late.sink);
  const first = late.chunks.find((x) => x.startsWith("event"))!;
  assert.equal(parse(first).activityAgeMs >= sinceChange, true);
});

test("15秒ごとに、生きている印が届く", () => {
  const { clock, stream } = setup();
  const a = fakeSink();
  stream.connect(a.sink);
  clock.advance(KEEPALIVE_MS * 3 + 1);
  assert.equal(a.chunks.filter((c) => c === ": keepalive\n\n").length, 3);
});

test("切れたら、聞き手とタイマーが片付き、以後は何も届かない", () => {
  const { clock, stream } = setup();
  const a = fakeSink();
  const r = stream.connect(a.sink);
  assert.ok(r.accepted);
  const timersWithConn = clock.count();
  r.disconnect();
  assert.equal(stream.count(), 0);
  assert.equal(clock.count(), timersWithConn - 1); // 生きている印のタイマーが消えた
  const n = a.chunks.length;
  clock.advance(cfg.idleSwitchMaxMs * 3 + KEEPALIVE_MS);
  assert.equal(a.chunks.length, n);
  r.disconnect(); // 2回呼んでも壊れない
});

test("途中から接続しても、すぐ正しい状態が届く(再接続)", () => {
  const { clock, stream, driver } = setup();
  clock.advance(cfg.idleSwitchMaxMs * 2);
  const a = fakeSink();
  stream.connect(a.sink);
  assert.deepEqual(parse(a.chunks[0]!), { ...driver.current(), activityAgeMs: driver.activityAgeMs() });
});

test("上限を超えた接続は断られる。空きができれば入れる", () => {
  const { stream } = setup();
  const rs = Array.from({ length: MAX_CONNECTIONS }, () => stream.connect(fakeSink().sink));
  assert.ok(rs.every((r) => r.accepted));
  assert.equal(stream.connect(fakeSink().sink).accepted, false);
  assert.equal(stream.count(), MAX_CONNECTIONS);
  (rs[0] as any).disconnect();
  assert.equal(stream.connect(fakeSink().sink).accepted, true);
});

test("詰まった接続は切られる。少し詰まっているだけなら切らない", () => {
  const { clock, stream } = setup();
  const slow = fakeSink({ ok: false, pending: MAX_PENDING_BYTES + 1 });
  const ok = fakeSink({ ok: false, pending: 10 });
  stream.connect(slow.sink); stream.connect(ok.sink);
  assert.equal(slow.ended(), true); // 最初の書き込みで切られる
  assert.equal(ok.ended(), false);
  assert.equal(stream.count(), 1);
  clock.advance(KEEPALIVE_MS);
  assert.ok(ok.chunks.length >= 2);
});

test("書き込みで例外が出る(すでに切れている)接続は、片付けられる", () => {
  const { stream, clock } = setup();
  const dead = fakeSink({ throws: true });
  stream.connect(dead.sink);
  assert.equal(stream.count(), 0);
  assert.equal(clock.count() > 0, true); // 駆動役のタイマーは残る
  const live = fakeSink();
  stream.connect(live.sink);
  clock.advance(cfg.idleSwitchMaxMs * 2);
  assert.ok(live.chunks.length >= 1);
});

test("closeAll は、すべての接続を閉じる", () => {
  const { stream } = setup();
  const a = fakeSink(), b = fakeSink();
  stream.connect(a.sink); stream.connect(b.sink);
  stream.closeAll();
  assert.equal(stream.count(), 0);
  assert.ok(a.ended() && b.ended());
});
