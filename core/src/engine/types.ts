// エンジンに出入りするものの形。本文(会話の中身)は一切持たない。

// ---- 画面へ出る状態 ----
export const MODES = ["idle", "listen", "talk", "work"] as const; // 待機 / 傾聴 / お話 / 作業
export type Mode = (typeof MODES)[number];

export const ACTIVITIES = [
  "tea", "read", "snack", "window", // 待機の4つ
  "listening", // 傾聴
  "speaking", // 話す
  "research", "write", "task", // 作業の3つ
] as const;
export type Activity = (typeof ACTIVITIES)[number];

export const EXPRESSIONS = ["neutral", "joy", "trouble"] as const; // 通常 / 喜び / 困り
export type Expression = (typeof EXPRESSIONS)[number];

export type EngineState = {
  mode: Mode;
  activity: Activity;
  expression: Expression;
};

// ---- エンジンに入る出来事 ----
export const TOOL_KINDS = ["research", "write", "task"] as const; // 調べる / 書く / 作業(汎用)
export type ToolKind = (typeof TOOL_KINDS)[number];

export type EngineEvent =
  | { type: "user.typing" } // 入力中
  | { type: "user.sent"; farewell: boolean } // 送信した(終わりの定型文か)
  | { type: "reply.ended"; ok: boolean } // お嬢様の返事が終わった
  | { type: "tool.started"; id: string; kind: ToolKind } // ツールの開始
  | { type: "tool.finished"; id: string; ok: boolean }; // ツールの終了

// ---- エンジンが外へ返す知らせ ----
export type EngineNotice = { type: "conversation.closed" }; // 会話が閉じた

// ---- エンジンの口 ----
// now はミリ秒。エンジンは自分で時計も乱数も持たない。
export type Engine = {
  handle(event: EngineEvent, now: number): EngineNotice[];
  advance(now: number): EngineNotice[];
  snapshot(): EngineState;
  nextWakeAt(): number | null;
};
