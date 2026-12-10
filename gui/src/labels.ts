// 状態の、日本語の名前と色の系統。種類が増えたら、ここに足す(足し忘れは、型の検査で必ず落ちる)。
import type { Activity, EngineState, Expression, LinkQuality, Mode } from "./types.ts";

// activityAgeMs: いまの動作に入ってから、コアが知らせを作るまでの経過(ミリ秒)。古いコアは送らないので、そのときは 0。
export type StateMessage = EngineState & { link: LinkQuality; activityAgeMs: number };

export type Tone = "gray" | "blue" | "green" | "orange" | "pink" | "red";
export type Label = { text: string; tone: Tone };

// Record<キーの全種類, …> にしてあるので、コアに種類が増えて、ここが足りないと、tsc が落ちる。
export const MODE_LABELS: Record<Mode, Label> = {
  idle: { text: "待機", tone: "gray" },
  listen: { text: "傾聴", tone: "blue" },
  talk: { text: "お話", tone: "green" },
  work: { text: "作業", tone: "orange" },
};
export const ACTIVITY_LABELS: Record<Activity, Label> = {
  tea: { text: "お茶", tone: "gray" },
  read: { text: "読書", tone: "gray" },
  snack: { text: "おやつ", tone: "gray" },
  window: { text: "窓の外", tone: "gray" },
  listening: { text: "聞いている", tone: "blue" },
  speaking: { text: "話している", tone: "green" },
  research: { text: "調べている", tone: "orange" },
  write: { text: "書いている", tone: "orange" },
  task: { text: "作業している", tone: "orange" },
};
export const EXPRESSION_LABELS: Record<Expression, Label> = {
  neutral: { text: "平常", tone: "gray" },
  joy: { text: "喜び", tone: "pink" },
  trouble: { text: "困り", tone: "red" },
};

// 知らない値が来ても、壊さない(そのままの文字を、灰色で出す)。
export function labelOf(table: Record<string, Label>, value: string): Label {
  return Object.hasOwn(table, value) ? table[value]! : { text: value, tone: "gray" };
}

// /state/stream のデータ(JSON の文字)を、状態(と、つながりの調子 link)にする。形が違えば null(呼ぶ側は、前の状態のままにする)。
export function parseState(data: string): StateMessage | null {
  let v: unknown;
  try { v = JSON.parse(data); } catch { return null; }
  if (typeof v !== "object" || v === null) return null;
  const { mode, activity, expression } = v as Record<string, unknown>;
  if (typeof mode !== "string" || typeof activity !== "string" || typeof expression !== "string") return null;
  // 知らない値でも、文字であれば受け取る(コアだけ先に新しくなっても、画面は動く)
  // link は、無い・知らない値なら ok(古いコアでも、画面は動く)。degraded のときだけ居眠りの条件になる
  const link: LinkQuality = (v as Record<string, unknown>).link === "degraded" ? "degraded" : "ok";
  const age = (v as Record<string, unknown>).activityAgeMs;
  const activityAgeMs = typeof age === "number" && Number.isFinite(age) && age >= 0 ? age : 0;
  return { mode, activity, expression, link, activityAgeMs } as StateMessage;
}
