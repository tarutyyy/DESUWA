import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG as cfg } from "./engine/config.ts";
import { createEngine } from "./engine/engine.ts";
import type { EngineEvent, EngineNotice, EngineState } from "./engine/types.ts";
import { createDriver, MAX_WAIT_MS } from "./driver.ts";

// 偽の時計とタイマー。advance(ms) で時間を進め、期限が来たタイマーを順に動かす。
function fake() {
  let t = 1_000_000;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const delays: number[] = [];
  const timers = {
    set: (fn: () => void, ms: number) => { const id = nextId++; delays.push(ms); pending.set(id, { at: t + ms, fn }); return id; },
    clear: (h: unknown) => { pending.delete(h as number); },
  };
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      const due = [...pending.entries()].filter(([, p]) => p.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      pending.delete(due[0]);
      t = Math.max(t, due[1].at);
      due[1].fn();
    }
    t = end;
  };
  return { now: () => t, timers, advance, pending, delays, set: (v: number) => { t = v; } };
}

function setup(config = cfg) {
  const clock = fake();
  let seed = 7;
  const rng = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const engine = createEngine({ config, rng, now: clock.now() });
  const logs: string[] = [];
  const driver = createDriver({ engine, now: clock.now, timers: clock.timers, log: (m) => logs.push(m) });
  const states: EngineState[] = [];
  driver.subscribe((s) => states.push(s));
  return { clock, driver, engine, states, logs };
}
const task = (id: string): EngineEvent => ({ type: "tool.started", id, kind: "task" });

test("起動時にタイマーが1つだけ置かれ、何もしなくても待機中の動作が切り替わる", () => {
  const { clock, states, driver } = setup();
  assert.equal(clock.pending.size, 1);
  const first = driver.current().activity;
  clock.advance(cfg.idleSwitchMaxMs * 5);
  assert.ok(states.length >= 3, `切り替わった回数: ${states.length}`);
  assert.equal(states[0]!.activity !== first, true);
  assert.ok(states.every((s) => s.mode === "idle"));
  assert.equal(clock.pending.size, 1); // 常に1つだけ
});

test("出来事のあとも、タイマーは1つだけ(置き直される)", () => {
  const { clock, driver } = setup();
  driver.submit(task("a"));
  driver.submit({ type: "user.typing" });
  assert.equal(clock.pending.size, 1);
});

test("最低表示時間のあとに、作業中へ変わる。ツールが終われば待機へ戻る", () => {
  const { clock, driver, states } = setup();
  // 待機の表示が最低時間を過ぎてから始める
  clock.advance(cfg.minDisplayMs);
  states.length = 0;
  driver.submit(task("a"));
  assert.equal(driver.current().mode, "work");
  driver.submit({ type: "tool.finished", id: "a", ok: true });
  clock.advance(cfg.minDisplayMs * 2);
  assert.equal(driver.current().mode, "idle");
  assert.equal(states[0]!.mode, "work");
});

test("開始直後は最低表示時間のぶん待機のまま。時間が来ると、通知がなくても作業中になる", () => {
  const { clock, driver } = setup();
  driver.submit(task("a"));
  assert.equal(driver.current().mode, "idle"); // 起動直後は保持中
  clock.advance(cfg.minDisplayMs);
  assert.equal(driver.current().mode, "work");
});

test("同じ状態は配信しない", () => {
  const { clock, driver, states } = setup();
  clock.advance(cfg.minDisplayMs);
  states.length = 0;
  driver.submit({ type: "user.typing" });
  const n = states.length;
  driver.submit({ type: "user.typing" }); // 傾聴のまま。変わらない
  assert.equal(states.length, n);
  for (let i = 1; i < states.length; i++) {
    const a = states[i - 1]!, b = states[i]!;
    assert.notDeepEqual(a, b);
  }
});

test("聞き手を外すと、以後は届かない。複数の聞き手に同じ状態が届く", () => {
  const { clock, driver } = setup();
  const a: EngineState[] = [], b: EngineState[] = [];
  const offA = driver.subscribe((s) => a.push(s));
  driver.subscribe((s) => b.push(s));
  clock.advance(cfg.idleSwitchMaxMs);
  assert.ok(a.length >= 1);
  assert.deepEqual(a, b);
  offA();
  const n = a.length;
  clock.advance(cfg.idleSwitchMaxMs * 3);
  assert.equal(a.length, n);
  assert.ok(b.length > n);
});

test("聞き手が例外を出しても、ほかの聞き手とタイマーは止まらない", () => {
  const { clock, driver, logs } = setup();
  driver.subscribe(() => { throw new Error("boom"); });
  const got: EngineState[] = [];
  driver.subscribe((s) => got.push(s));
  clock.advance(cfg.idleSwitchMaxMs * 4);
  assert.ok(got.length >= 2);
  assert.ok(logs.some((l) => l.includes("boom")));
  assert.equal(clock.pending.size, 1);
});

test("タイマーが早く起きても壊れない(再び置き直す)", () => {
  const { clock, driver, engine } = setup();
  // 期限の少し前に、タイマーの関数だけを呼ぶ
  const [id, p] = [...clock.pending.entries()][0]!;
  clock.pending.delete(id); // 実物のタイマーは、動いたら消える
  const wake = engine.nextWakeAt()!;
  clock.set(wake - 5);
  p.fn();
  assert.equal(clock.pending.size, 1);
  assert.ok(clock.delays.at(-1)! >= 1);
  clock.advance(10);
  assert.ok(driver.current());
});

test("待ち時間は、上限を超えない", () => {
  const { clock } = setup({ ...cfg, idleSwitchMinMs: 2 ** 40, idleSwitchMaxMs: 2 ** 40 });
  assert.ok(clock.delays.every((d) => d <= MAX_WAIT_MS));
});

test("会話が閉じた知らせは、聞き手に届く", () => {
  const { clock, driver } = setup();
  const got: EngineNotice[] = [];
  driver.onNotice((n) => got.push(n));
  driver.submit({ type: "user.sent", farewell: false });
  driver.submit({ type: "reply.ended", ok: true });
  clock.advance(cfg.conversationTimeoutMs + 1000);
  assert.deepEqual(got, [{ type: "conversation.closed" }]);
});

test("stop でタイマーが消える", () => {
  const { clock, driver } = setup();
  driver.stop();
  assert.equal(clock.pending.size, 0);
});
