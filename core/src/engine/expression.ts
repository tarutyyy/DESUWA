// 表情。モード・動作とは独立した別の軸。値を受け取って新しい値を返す(何も覚えない)。
// きっかけ: ツールまたは返事の失敗 → すぐ「困り」。作業のまとまりが全部終わる → 1回だけ「喜び」。
// 喜び・困りは、時間がたつと「通常」へ戻る。
import type { EngineConfig } from "./config.ts";
import type { Facts } from "./facts.ts";
import type { EngineEvent, Expression } from "./types.ts";

export type ExpressionState = {
  current: Expression;
  revertAt: number | null; // 通常へ戻る時刻。通常のときは null
  bundleActive: boolean; // 作業のまとまりの途中か(ツールが1つでも始まってから、全部終わるまで)
  bundleSpoiled: boolean; // まとまりの中で失敗や期限切れがあった(あれば喜ばない)
};

export const NEUTRAL: ExpressionState = {
  current: "neutral",
  revertAt: null,
  bundleActive: false,
  bundleSpoiled: false,
};

// 表情ごとの「戻るまでの時間」。MVP は全部同じ値。将来、表情ごとに分けられる。
const revertMs = (_e: Expression, cfg: EngineConfig) => cfg.expressionRevertMs;

function show(s: ExpressionState, e: Expression, now: number, cfg: EngineConfig): ExpressionState {
  return { ...s, current: e, revertAt: now + revertMs(e, cfg) };
}

function revert(s: ExpressionState, now: number): ExpressionState {
  return s.revertAt !== null && s.revertAt <= now ? { ...s, current: "neutral", revertAt: null } : s;
}

// まとまりが終わったか(ツールが0で、お話中でもない)。
const bundleEnded = (s: ExpressionState, after: Facts) =>
  s.bundleActive && after.tools.length === 0 && !after.talking;

const resetBundle = (s: ExpressionState): ExpressionState => ({ ...s, bundleActive: false, bundleSpoiled: false });

// 出来事のあと。after は、その出来事を入れたあとの事実。
export function stepExpression(
  state: ExpressionState,
  e: EngineEvent,
  after: Facts,
  now: number,
  cfg: EngineConfig,
): ExpressionState {
  let s = revert(state, now);

  if (e.type === "tool.started") s = { ...s, bundleActive: true };

  if (e.type === "tool.finished" && !e.ok) {
    s = { ...show(s, "trouble", now, cfg), bundleActive: true, bundleSpoiled: true };
  }
  if (e.type === "reply.ended" && !e.ok) {
    s = { ...show(s, "trouble", now, cfg), bundleSpoiled: s.bundleActive || s.bundleSpoiled };
  }

  if (bundleEnded(s, after)) {
    // 失敗があったまとまり、または困り中は喜ばない。
    if (!s.bundleSpoiled && s.current !== "trouble") s = show(s, "joy", now, cfg);
    s = resetBundle(s);
  }
  return s;
}

// 時間が進んだとき。before / after は、失効の処理の前後の事実。
export function expireExpression(
  state: ExpressionState,
  before: Facts,
  after: Facts,
  now: number,
): ExpressionState {
  let s = revert(state, now);
  // ツールが通知なしに期限切れで消えた: 成功とは見なさない(喜ばない)。
  if (after.tools.length < before.tools.length) s = { ...s, bundleSpoiled: true };
  if (bundleEnded(s, after)) s = resetBundle(s);
  return s;
}
