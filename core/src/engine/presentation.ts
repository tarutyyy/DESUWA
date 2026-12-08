// 見せ方の層。事実から「いま何を見せるか」を決め、最低表示時間を守る。
// 前に見せていたもの(Shown)を覚える必要があるので、それを引数と戻り値で受け渡す。
import type { EngineConfig } from "./config.ts";
import type { Facts, RunningTool } from "./facts.ts";
import { decideMode } from "./mode.ts";
import type { Activity, Mode, ToolKind } from "./types.ts";

// 見せているもの。since はそれを見せ始めた時刻。
export type Shown = { mode: Mode; activity: Activity; since: number };

export const IDLE_ACTIVITIES = ["tea", "read", "snack", "window"] as const satisfies readonly Activity[];

// 待機の動作の選び方(乱数を使う)は 1-7 で作る。いまは差し込み口だけ。
export type IdlePicker = (previous: Activity | null) => Activity;
export const firstIdle: IdlePicker = () => IDLE_ACTIVITIES[0];

// 複数の種類が動いていて、いまの動作が使えないときの優先順(仮)。
const WORK_PRIORITY: readonly ToolKind[] = ["write", "research", "task"];

// 作業の動作。いま見せている種類のツールが動いているあいだは変えない。
// その種類が全部終わったときだけ、残っているものから優先順で選び直す。
export function pickWorkActivity(tools: readonly RunningTool[], current: Activity | null): ToolKind {
  const running = new Set(tools.map((t) => t.kind));
  if (current !== null && (running as Set<string>).has(current)) return current as ToolKind;
  return WORK_PRIORITY.find((k) => running.has(k)) ?? "task";
}

function targetOf(f: Facts, mode: Mode, prev: Shown | null, pickIdle: IdlePicker): Activity {
  switch (mode) {
    case "listen":
      return "listening";
    case "talk":
      return "speaking";
    case "work":
      return pickWorkActivity(f.tools, prev?.mode === "work" ? prev.activity : null);
    case "idle":
      // 待機のままなら動作は変えない(切り替えの時間は 1-7)。
      return prev?.mode === "idle" ? prev.activity : pickIdle(null);
  }
}

export type PresentResult = {
  shown: Shown;
  holdUntil: number | null; // 最低表示時間のせいで切り替えを遅らせているとき、その時刻
};

// 事実と、前に見せていたものから、いま見せるものを決める。
// 最低表示時間のあいだは切り替えない。ただし、入力中(傾聴)へはすぐ切り替える。
export function present(
  prev: Shown | null,
  f: Facts,
  now: number,
  cfg: EngineConfig,
  pickIdle: IdlePicker = firstIdle,
): PresentResult {
  const mode = decideMode(f);
  const target: Shown = { mode, activity: targetOf(f, mode, prev, pickIdle), since: now };

  if (prev === null) return { shown: target, holdUntil: null };
  if (prev.mode === target.mode && prev.activity === target.activity) return { shown: prev, holdUntil: null };

  const typingNow = mode === "listen" && f.typingUntil !== null;
  const heldUntil = prev.since + cfg.minDisplayMs;
  if (!typingNow && now < heldUntil) return { shown: prev, holdUntil: heldUntil };

  return { shown: target, holdUntil: null };
}
