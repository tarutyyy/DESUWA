// 開発用の「手動の切り替え画面」の、画面を出すかどうかの判定。`/#stage` を開いたときだけ。
export function isStageDebug(hash: string): boolean {
  return hash === "#stage";
}

// お茶のデバッグ画面(`/#tea`)を出すかどうかの判定。
export function isTeaDebug(hash: string): boolean {
  return hash === "#tea";
}

// 読書のデバッグ画面(`/#read`)を出すかどうかの判定。
export function isReadDebug(hash: string): boolean {
  return hash === "#read";
}

// 起動の計測の結果の画面(`/#perf`)を出すかどうかの判定。
export function isPerfDebug(hash: string): boolean {
  return hash === "#perf";
}

// 手動の切り替え画面が持つ状態(エンジンの状態と同じ形に、組み立てる)。
import { ACTIVITIES, EXPRESSIONS } from "../../core/src/engine/types.ts";
import type { Activity, EngineState, Expression, Mode } from "./types.ts";

// 動作 → モード(コアのエンジンの対応と同じ。待機の4つ=idle、傾聴=listen、話す=talk、作業の3つ=work)
export const MODE_OF_ACTIVITY: Record<Activity, Mode> = {
  tea: "idle", read: "idle", snack: "idle", window: "idle",
  listening: "listen", speaking: "talk",
  research: "work", write: "work", task: "work",
};

export function stateOf(activity: Activity, expression: Expression): EngineState {
  return { mode: MODE_OF_ACTIVITY[activity], activity, expression };
}

// 全部の組み合わせの数(動作 × 表情)。画面で「全部見た」の目安にする。
export const COMBINATION_COUNT = ACTIVITIES.length * EXPRESSIONS.length;
