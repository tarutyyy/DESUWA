import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG, resolveConfig } from "./config.ts";
import { createEngine } from "./engine.ts";
import { isFarewell } from "./farewell.ts";
import type { EngineEvent } from "./types.ts";

const cfg = DEFAULT_CONFIG;
const lcg = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const make = (config = cfg, now = 0) => createEngine({ config, rng: lcg(1), now });

const sent = (text = "こんにちは"): EngineEvent => ({ type: "user.sent", farewell: isFarewell(text, cfg.farewellPhrases) });

test("最初は待機。何も起きなくても、nextWakeAt の時刻に advance するだけで待機の動作が変わる", () => {
  const e = make();
  assert.equal(e.snapshot().mode, "idle");
  const first = e.snapshot().activity;
  const t = e.nextWakeAt()!;
  assert.ok(t >= cfg.idleSwitchMinMs && t <= cfg.idleSwitchMaxMs);
  assert.equal(e.snapshot().activity, first); // まだ変わらない
  e.advance(t);
  assert.equal(e.snapshot().mode, "idle");
  assert.notEqual(e.snapshot().activity, first);
});

test("入力 → 送信 → ツール → 返事の通し", () => {
  const e = make();
  e.handle({ type: "user.typing" }, 1000);
  assert.deepEqual(e.snapshot(), { mode: "listen", activity: "listening", expression: "neutral" }); // 入力中はすぐ傾聴

  e.handle(sent(), 2000); // 傾聴は 1000 から。最低表示時間のあいだは切り替わらない
  assert.equal(e.snapshot().mode, "listen");
  assert.equal(e.nextWakeAt(), 2500);
  e.advance(2500);
  assert.deepEqual(e.snapshot(), { mode: "talk", activity: "speaking", expression: "neutral" });

  e.handle({ type: "tool.started", id: "t1", kind: "research" }, 3000);
  assert.equal(e.snapshot().mode, "talk"); // お話は 2500 から。待つ
  e.advance(4000);
  assert.deepEqual(e.snapshot(), { mode: "work", activity: "research", expression: "neutral" });

  e.handle({ type: "tool.finished", id: "t1", ok: true }, 5000);
  assert.equal(e.snapshot().mode, "work"); // ツールは終わったが、作業は 4000 から。最低表示時間は残る
  e.handle({ type: "reply.ended", ok: true }, 6000); // まとまりが終わった → 喜び
  assert.equal(e.snapshot().expression, "joy");
  assert.notEqual(e.snapshot().mode, "idle"); // 会話は続いている
  e.advance(6000 + cfg.expressionRevertMs);
  assert.equal(e.snapshot().expression, "neutral");
});

test("定型文のあと、返事が終わると、会話が閉じる通知が1回だけ返り、待機になる", () => {
  const e = make();
  assert.deepEqual(e.handle(sent("バイバイ、またあとでね"), 1000), []);
  assert.deepEqual(e.handle({ type: "reply.ended", ok: true }, 3000), [{ type: "conversation.closed" }]);
  let notices = 0;
  for (let i = 0; i < 20; i++) {
    const t = e.nextWakeAt();
    if (t === null) break;
    notices += e.advance(t).length;
  }
  assert.equal(notices, 0);
  assert.equal(e.snapshot().mode, "idle");
});

test("時間切れでも、会話が閉じる通知が返る", () => {
  const e = make();
  e.handle({ type: "user.typing" }, 0);
  assert.deepEqual(e.advance(cfg.conversationTimeoutMs - 1), []);
  assert.deepEqual(e.advance(cfg.conversationTimeoutMs), [{ type: "conversation.closed" }]);
  assert.equal(e.snapshot().mode, "idle");
  assert.deepEqual(e.advance(cfg.conversationTimeoutMs + 1000), []); // 2回目は出ない
});

test("handle は先に時間を進める: advance を呼び忘れても、時間切れが取りこぼされない", () => {
  const e = make();
  e.handle({ type: "user.typing" }, 0);
  const notices = e.handle({ type: "user.typing" }, cfg.conversationTimeoutMs + 5000); // 1つ前の会話は閉じている
  assert.deepEqual(notices, [{ type: "conversation.closed" }]);
  assert.equal(e.snapshot().mode, "listen"); // 新しい会話が始まる
});

test("snapshot は、設計書の形の3つだけ。書き換えても中身は変わらない", () => {
  const e = make();
  const s = e.snapshot();
  assert.deepEqual(Object.keys(s).sort(), ["activity", "expression", "mode"]);
  JSON.parse(JSON.stringify(s));
  (s as { mode: string }).mode = "work";
  assert.equal(e.snapshot().mode, "idle");
});

test("時刻が戻っても壊れない", () => {
  const e = make();
  e.handle({ type: "user.typing" }, 5000);
  assert.doesNotThrow(() => e.handle({ type: "user.typing" }, 4000));
  assert.doesNotThrow(() => e.advance(1000));
  const t = e.nextWakeAt();
  assert.ok(t !== null && t > 5000);
});

test("時計役が nextWakeAt の時刻で advance を呼び続けても、時間が止まらず進む", () => {
  const e = make();
  const limit = 10 * 60_000;
  let now = 0;
  let steps = 0;
  while (steps < 10_000) {
    const t = e.nextWakeAt();
    if (t === null || t > limit) break;
    assert.ok(t > now, `時間が進まない: ${t} <= ${now}`);
    now = t;
    e.advance(now);
    steps++;
  }
  assert.ok(steps > 5 && steps < 100, `steps=${steps}`);
});

test("最低表示時間が、待機の切り替え間隔より長くても、止まらない", () => {
  const c = resolveConfig({ minDisplayMs: 5000, idleSwitchMinMs: 1000, idleSwitchMaxMs: 1000 });
  const e = make(c);
  let now = 0;
  for (let i = 0; i < 50; i++) {
    const t = e.nextWakeAt();
    assert.ok(t !== null && t > now);
    now = t;
    e.advance(now);
  }
});

test("作業の合間に、ツールが失敗すると、困りになる", () => {
  const e = make();
  e.handle({ type: "tool.started", id: "t1", kind: "task" }, 0);
  e.handle({ type: "tool.finished", id: "t1", ok: false }, 100);
  assert.equal(e.snapshot().expression, "trouble");
  e.advance(100 + cfg.expressionRevertMs);
  assert.equal(e.snapshot().expression, "neutral");
});

test("待機の間隔が 0 の設定を直接渡しても、待機の動作は止まらない(次に起きる時刻が必ずある)", () => {
  const cfg = { ...DEFAULT_CONFIG, idleSwitchMinMs: 0, idleSwitchMaxMs: 0 };
  const e = createEngine({ config: cfg, rng: () => 0, now: 0 });
  let t = 0;
  const seen = [e.snapshot().activity];
  for (let i = 0; i < 4; i++) {
    const w = e.nextWakeAt();
    assert.notEqual(w, null);
    t = w!; e.advance(t); seen.push(e.snapshot().activity);
  }
  assert.equal(new Set(seen).size > 1, true);
});
