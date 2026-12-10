// 見せ方の層。事実から「いま何を見せるか」を決め、最低表示時間を守る。
// 前に見せていたもの(Shown)を覚える必要があるので、それを引数と戻り値で受け渡す。
import type { EngineConfig } from "./config.ts";
import type { Facts, RunningTool } from "./facts.ts";
import { decideMode } from "./mode.ts";
import type { Activity, Mode, ToolKind } from "./types.ts";

// 見せているもの。since はそれを見せ始めた時刻。
// idleSwitchAt は待機の動作を次に切り替える時刻(待機のときだけ)、
// lastIdle は直前に待機で見せていた動作(待機に戻ったとき同じものを避けるため)。
export type Shown = {
  mode: Mode;
  activity: Activity;
  since: number;
  idleSwitchAt: number | null;
  lastIdle: Activity | null;
};

// 乱数の差し込み口。0以上1未満を返す。エンジンは自分では乱数を持たない。
export type Rng = () => number;

export const IDLE_ACTIVITIES = ["tea", "read", "snack", "window"] as const satisfies readonly Activity[];

// 待機の動作を1つ選ぶ。avoid(いま見せているもの、または直前のもの)は除く。
export function pickIdleActivity(rng: Rng, avoid: Activity | null): Activity {
  const candidates = IDLE_ACTIVITIES.filter((a) => a !== avoid);
  return candidates[Math.min(Math.floor(rng() * candidates.length), candidates.length - 1)]!;
}

// 次の切り替えまでの時間(設定の範囲から乱数で)。
export function idleInterval(rng: Rng, cfg: EngineConfig): number {
  // 最低 1 ミリ秒。0 だと次の切り替え時刻が「いま」になり、止まる(設定の検査をすり抜けても守る)
  return Math.max(1, cfg.idleSwitchMinMs + rng() * (cfg.idleSwitchMaxMs - cfg.idleSwitchMinMs));
}

// 複数の種類が動いていて、いまの動作が使えないときの優先順(仮)。
const WORK_PRIORITY: readonly ToolKind[] = ["write", "research", "task"];

// 作業の動作。いま見せている種類のツールが動いているあいだは変えない。
// その種類が全部終わったときだけ、残っているものから優先順で選び直す。
export function pickWorkActivity(tools: readonly RunningTool[], current: Activity | null): ToolKind {
  const running = new Set(tools.map((t) => t.kind));
  if (current !== null && (running as Set<string>).has(current)) return current as ToolKind;
  return WORK_PRIORITY.find((k) => running.has(k)) ?? "task";
}

function targetOf(f: Facts, mode: Mode, prev: Shown | null, now: number, rng: Rng): Activity {
  switch (mode) {
    case "listen":
      return "listening";
    case "talk":
      return "speaking";
    case "work":
      return pickWorkActivity(f.tools, prev?.mode === "work" ? prev.activity : null);
    case "idle": {
      if (prev?.mode !== "idle") return pickIdleActivity(rng, prev?.lastIdle ?? null); // 待機に入った
      if (prev.idleSwitchAt !== null && now >= prev.idleSwitchAt) return pickIdleActivity(rng, prev.activity); // 切り替え時刻
      return prev.activity;
    }
  }
}

export type PresentResult = {
  shown: Shown;
  holdUntil: number | null; // 最低表示時間のせいで切り替えを遅らせているとき、その時刻
};

// 見せるものを確定する。待機の動作が変わる(または待機に入る)ときは、次の切り替え時刻を決め直す。
function settle(prev: Shown | null, mode: Mode, activity: Activity, now: number, cfg: EngineConfig, rng: Rng): Shown {
  if (prev && prev.mode === mode && prev.activity === activity) return prev;
  const idle = mode === "idle";
  return {
    mode,
    activity,
    since: now,
    idleSwitchAt: idle ? now + idleInterval(rng, cfg) : null,
    // 待機を出るときは、いま見せていた待機の動作を覚える。待機の中では、新しい動作を覚える。
    lastIdle: idle ? activity : prev?.mode === "idle" ? prev.activity : (prev?.lastIdle ?? null),
  };
}

// 事実と、前に見せていたものから、いま見せるものを決める。
// 最低表示時間のあいだは切り替えない。ただし、入力中(傾聴)へはすぐ切り替える。
export function present(
  prev: Shown | null,
  f: Facts,
  now: number,
  cfg: EngineConfig,
  rng: Rng,
): PresentResult {
  const mode = decideMode(f);
  const activity = targetOf(f, mode, prev, now, rng);

  if (prev === null || (prev.mode === mode && prev.activity === activity)) {
    return { shown: settle(prev, mode, activity, now, cfg, rng), holdUntil: null };
  }

  const typingNow = mode === "listen" && f.typingUntil !== null;
  const heldUntil = prev.since + cfg.minDisplayMs;
  if (!typingNow && now < heldUntil) return { shown: prev, holdUntil: heldUntil };

  return { shown: settle(prev, mode, activity, now, cfg, rng), holdUntil: null };
}
