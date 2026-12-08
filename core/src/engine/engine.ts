// エンジンの組み立て。これまでの部品をつなぎ、「覚える」のはここだけ。
// 時計も乱数も持たない: 時刻(now)と乱数(rng)は、外から受け取る。
import type { EngineConfig } from "./config.ts";
import { expireExpression, NEUTRAL, stepExpression } from "./expression.ts";
import type { ExpressionState } from "./expression.ts";
import { applyEvent, EMPTY_FACTS, expire, nextExpiry } from "./facts.ts";
import type { Facts } from "./facts.ts";
import { present } from "./presentation.ts";
import type { Rng, Shown } from "./presentation.ts";
import type { Engine, EngineEvent, EngineNotice, EngineState } from "./types.ts";

export type EngineOptions = {
  config: EngineConfig;
  rng: Rng;
  now: number; // 作る時点の時刻(最初の状態は待機)
};

export function createEngine({ config: cfg, rng, now: start }: EngineOptions): Engine {
  let facts: Facts = EMPTY_FACTS;
  let expr: ExpressionState = NEUTRAL;
  let lastNow = start;
  let shown: Shown = present(null, facts, start, cfg, rng).shown;
  let holdUntil: number | null = null;

  // 時刻が過去に戻っても、最後に見た時刻のまま扱う(時計のずれで止まらないように)。
  const clamp = (now: number) => (lastNow = Math.max(lastNow, now));

  const refresh = (now: number) => {
    const p = present(shown, facts, now, cfg, rng);
    shown = p.shown;
    holdUntil = p.holdUntil;
  };

  // 時間を now まで進める(失効 → 表情の戻り → 見せ方)。
  const settleTime = (now: number): EngineNotice[] => {
    const r = expire(facts, now, cfg);
    expr = expireExpression(expr, facts, r.facts, now);
    facts = r.facts;
    refresh(now);
    return r.notices;
  };

  return {
    handle(event: EngineEvent, at: number): EngineNotice[] {
      const now = clamp(at);
      const notices = settleTime(now); // 先に時間を進める(取りこぼし防止)
      const r = applyEvent(facts, event, now, cfg);
      facts = r.facts;
      expr = stepExpression(expr, event, facts, now, cfg);
      refresh(now);
      return [...notices, ...r.notices];
    },

    advance(at: number): EngineNotice[] {
      return settleTime(clamp(at));
    },

    snapshot(): EngineState {
      return { mode: shown.mode, activity: shown.activity, expression: expr.current };
    },

    nextWakeAt(): number | null {
      const candidates = [
        nextExpiry(facts, cfg), // 入力中・ツール・会話の失効
        expr.revertAt, // 表情が通常へ戻る
        holdUntil, // 最低表示時間が明ける
        shown.mode === "idle" ? shown.idleSwitchAt : null, // 待機の動作の切り替え
      ].filter((t): t is number => t !== null && t > lastNow); // 過ぎた時刻は、処理済みか待ち中(止まらないように除く)
      return candidates.length === 0 ? null : Math.min(...candidates);
    },
  };
}
