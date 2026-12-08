import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG as cfg } from "./config.ts";
import { expireExpression, NEUTRAL, stepExpression } from "./expression.ts";
import type { ExpressionState } from "./expression.ts";
import { applyEvent, EMPTY_FACTS, expire } from "./facts.ts";
import type { Facts } from "./facts.ts";
import type { EngineEvent } from "./types.ts";

// 出来事を順に入れ、事実と表情を一緒に進める小道具。各ステップ後の表情を返す。
function play(steps: [number, EngineEvent][]) {
  let facts: Facts = EMPTY_FACTS;
  let ex: ExpressionState = NEUTRAL;
  const seen: string[] = [];
  for (const [now, e] of steps) {
    facts = applyEvent(facts, e, now, cfg).facts;
    ex = stepExpression(ex, e, facts, now, cfg);
    seen.push(ex.current);
  }
  return { facts, ex, seen };
}

const start = (id: string): EngineEvent => ({ type: "tool.started", id, kind: "task" });
const fin = (id: string, ok = true): EngineEvent => ({ type: "tool.finished", id, ok });
const sent: EngineEvent = { type: "user.sent", farewell: false };
const ended = (ok = true): EngineEvent => ({ type: "reply.ended", ok });

test("ツールが失敗したら、すぐ困りになる", () => {
  const { seen } = play([[0, start("a")], [10, fin("a", false)]]);
  assert.deepEqual(seen, ["neutral", "trouble"]);
});

test("返事が失敗したら、すぐ困りになる", () => {
  const { seen } = play([[0, sent], [10, ended(false)]]);
  assert.deepEqual(seen, ["neutral", "trouble"]);
});

test("ツールが2つ動いて、両方終わった時点で、1回だけ喜ぶ", () => {
  const { seen } = play([
    [0, start("a")], [10, start("b")], [20, fin("a")], // まだ b が動いている
    [30, fin("b")],
  ]);
  assert.deepEqual(seen, ["neutral", "neutral", "neutral", "joy"]);
});

test("返事の途中でツールが動いたとき、最後のツールが終わるまで喜ばない", () => {
  const { seen } = play([
    [0, sent], [10, start("a")],
    [20, ended()], // 返事は終わったが、ツールはまだ動いている
    [30, fin("a")],
  ]);
  assert.deepEqual(seen, ["neutral", "neutral", "neutral", "joy"]);
});

test("ツールが先に終わり、そのあと返事が終わった場合は、返事の終了で喜ぶ", () => {
  const { seen } = play([[0, sent], [10, start("a")], [20, fin("a")], [30, ended()]]);
  assert.deepEqual(seen, ["neutral", "neutral", "neutral", "joy"]);
});

test("ツールを使わない普通の返事では、喜ばない", () => {
  const { seen } = play([[0, sent], [10, ended()]]);
  assert.deepEqual(seen, ["neutral", "neutral"]);
});

test("失敗があったまとまりでは、喜ばない", () => {
  const { seen, ex } = play([[0, start("a")], [10, start("b")], [20, fin("a", false)], [30, fin("b")]]);
  assert.deepEqual(seen, ["neutral", "neutral", "trouble", "trouble"]);
  assert.equal(ex.bundleActive, false); // まとまりは終わっている
  assert.equal(ex.bundleSpoiled, false);
});

test("困り中は、喜びで上書きされない。困りは喜びを上書きする", () => {
  // 困りが戻る前に、別のまとまりが成功して終わる
  const a = play([[0, start("a")], [10, fin("a", false)], [20, start("b")], [30, fin("b")]]);
  assert.equal(a.ex.current, "trouble");
  // 喜びの直後に失敗
  const b = play([[0, start("a")], [10, fin("a")], [20, start("b")], [30, fin("b", false)]]);
  assert.deepEqual(b.seen, ["neutral", "joy", "joy", "trouble"]);
});

test("時間がたつと、通常へ戻る。新しい表情が出たら数え直す", () => {
  const { ex } = play([[0, start("a")], [10, fin("a")]]);
  assert.equal(ex.current, "joy");
  assert.equal(ex.revertAt, 10 + cfg.expressionRevertMs);
  const before = EMPTY_FACTS;
  assert.equal(expireExpression(ex, before, before, 10 + cfg.expressionRevertMs - 1).current, "joy");
  const back = expireExpression(ex, before, before, 10 + cfg.expressionRevertMs);
  assert.equal(back.current, "neutral");
  assert.equal(back.revertAt, null);
  // 数え直し
  const again = stepExpression(ex, fin("x", false), EMPTY_FACTS, 3000, cfg);
  assert.equal(again.revertAt, 3000 + cfg.expressionRevertMs);
});

test("戻る時刻を過ぎていれば、次の出来事のときも通常へ戻っている", () => {
  const { ex } = play([[0, start("a")], [10, fin("a", false)]]);
  const later = stepExpression(ex, { type: "user.typing" }, EMPTY_FACTS, 10 + cfg.expressionRevertMs, cfg);
  assert.equal(later.current, "neutral");
});

test("ツールが期限切れで消えたら、喜ばない", () => {
  let facts: Facts = EMPTY_FACTS;
  let ex: ExpressionState = NEUTRAL;
  const e = start("a");
  facts = applyEvent(facts, e, 0, cfg).facts;
  ex = stepExpression(ex, e, facts, 0, cfg);
  const after = expire(facts, cfg.toolExpiryMs, cfg).facts;
  ex = expireExpression(ex, facts, after, cfg.toolExpiryMs);
  assert.equal(ex.current, "neutral");
  assert.equal(ex.bundleActive, false); // まとまりは終わった
});

test("期限切れのあとに返事が終わっても、喜ばない(まとまりは成功ではない)", () => {
  let facts: Facts = EMPTY_FACTS;
  let ex: ExpressionState = NEUTRAL;
  const step = (e: EngineEvent, now: number) => {
    facts = applyEvent(facts, e, now, cfg).facts;
    ex = stepExpression(ex, e, facts, now, cfg);
  };
  step(sent, 0);
  step(start("a"), 10);
  const after = expire(facts, cfg.toolExpiryMs + 10, cfg).facts; // 返事が続いている間にツールが失効
  ex = expireExpression(ex, facts, after, cfg.toolExpiryMs + 10);
  facts = after;
  step(ended(), cfg.toolExpiryMs + 20);
  assert.equal(ex.current, "neutral");
});
