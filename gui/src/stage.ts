// 舞台の取り決め(6-3/6-4)。エンジンの状態を、「絵が受け取る値」へ変える。
// 絵(SvgCharacter。既定は仮の図形)は、この値だけを見る。エンジンの名前(tea など)は、絵へ渡さない。
// 値の意味は docs/art-spec.md。ここの名前を変えるときは、art-spec.md も直す。
import type { Activity, EngineState, Expression } from "./types.ts";

// 体の動き。shake は「話している」の小刻みな揺れ。breath は、呼吸だけ。
export type BodyMotion = "breath" | "shake";

export type CharacterValues = {
  bodyMotion: BodyMotion;
  lookX: number; // 見る向き。-1(左)〜 1(右)
  lookY: number; // -1(上)〜 1(下)(画面の座標と同じ向き)
  eyeOpen: number; // 0(閉じる)〜 1(開く)。まばたきは、絵の側で自動に入れる(ここでは扱わない)
  worry: number; // 0〜1。目尻が下がる(困り)
  happy: number; // 0〜1。目が弧になる(喜び)
  tea: boolean; // お茶の動作の間 true。カップ一式の登場から退場までの一連(時刻表は pose.ts)は、絵の側が持つ
  read: boolean; // 読書の動作の間 true。ローネットと本の登場から退場までの一連(時刻表は pose.ts)は、絵の側が持つ
  snack: boolean; // おやつの動作の間 true。皿とマカロンの登場から退場までの一連(時刻表は pose.ts)は、絵の側が持つ
  research: boolean; // 調べるの動作の間 true。虫めがねと紙。動作が続くあいだ、動き続ける(絵の側)
  write: boolean; // 書くの動作の間 true。紙と羽根ペン。動作が続くあいだ、書き続ける(絵の側)
  faint: boolean; // ×× の目(Hermes かモデルの調子が悪いとき)。目を閉じず、ばってんにする
  sceneSec: number; // いまの動作に入ってからの経過(秒)。お茶・読書の一連を、途中から(居眠りから戻ったとき、途中からつないだとき)続きから始めるために、絵の側が使う
};

// 舞台のなかの、キャラクターの置き場所。動作とは別の値(将来の奥行き: 遠い椅子、近寄る)。
// x, y は、舞台の幅・高さに対する割合(0〜1、キャラクターの足もとの中心)。scale は、基準の大きさに対する倍率。
export type Placement = { x: number; y: number; scale: number };
export const DEFAULT_PLACEMENT: Placement = { x: 0.5, y: 0.66, scale: 1 };
export const HOME_PLACEMENT: Placement = { x: 0.5, y: 0.82, scale: 1 }; // ホーム画面(画面いっぱいの舞台に、大きく)
export const MINI_PLACEMENT: Placement = { x: 0.5, y: 1, scale: 1 }; // チャット画面の、上の端の小さなキャラクター(足もとを下の端に)

type Look = { lookX: number; lookY: number; bodyMotion: BodyMotion };
// 動作ごとの、目の向きと体の動き(docs/mock の pose を、値にしたもの。動きの細かい変化は、絵の側)。
// Record にしてあるので、エンジンに動作が増えて、ここが足りないと、tsc が落ちる。
export const LOOK_BY_ACTIVITY: Record<Activity, Look> = {
  tea: { lookX: 0.85, lookY: 0.3, bodyMotion: "breath" },
  read: { lookX: 0.6, lookY: 0.4, bodyMotion: "breath" },
  snack: { lookX: 0.8, lookY: 0.4, bodyMotion: "breath" },
  window: { lookX: -0.9, lookY: -0.35, bodyMotion: "breath" },
  listening: { lookX: 0, lookY: 0.05, bodyMotion: "breath" },
  speaking: { lookX: 0.1, lookY: 0, bodyMotion: "shake" },
  research: { lookX: 0.55, lookY: 0.45, bodyMotion: "breath" },
  write: { lookX: 0.2, lookY: 0.55, bodyMotion: "breath" },
  task: { lookX: 0, lookY: -0.15, bodyMotion: "breath" },
};

type Face = { worry: number; happy: number };
export const FACE_BY_EXPRESSION: Record<Expression, Face> = {
  neutral: { worry: 0, happy: 0 },
  joy: { worry: 0, happy: 1 },
  trouble: { worry: 0.7, happy: 0 },
};

const NEUTRAL_LOOK: Look = { lookX: 0, lookY: 0, bodyMotion: "breath" };

// 知らない値が来ても、壊さない(コアだけ先に新しくなったとき)。状態が無いときも、正面を向いた通常の顔。
// 居眠り(回線の不調)は、エンジンの状態ではなく、上から重ねる: 目を閉じて、揺れない。
// thinking = 送ったあと、最初の言葉をまだ待っている間(吹き出しの「…」)。エンジンはこの間も「お話中」だが、まだ話していないので、体は揺らさず、右上を眺めて思案する。
export const THINKING_LOOK: Look = { lookX: 0.8, lookY: -0.8, bodyMotion: "breath" };
export function valuesFor(state: EngineState | null, dozing: boolean, thinking = false, sceneSec = 0, faint = false): CharacterValues {
  if (faint && !dozing) return { bodyMotion: "breath", lookX: 0, lookY: 0.1, eyeOpen: 1, worry: 0, happy: 0, tea: false, read: false, snack: false, research: false, write: false, faint: true, sceneSec: 0 };
  if (dozing) return { bodyMotion: "breath", lookX: 0, lookY: 0.2, eyeOpen: 0, worry: 0, happy: 0, tea: false, read: false, snack: false, research: false, write: false, faint: false, sceneSec: 0 };
  if (thinking && state?.mode === "talk") return { ...THINKING_LOOK, eyeOpen: 1, ...FACE_BY_EXPRESSION.neutral, tea: false, read: false, snack: false, research: false, write: false, faint: false, sceneSec: 0 };
  const look = state && Object.hasOwn(LOOK_BY_ACTIVITY, state.activity) ? LOOK_BY_ACTIVITY[state.activity] : NEUTRAL_LOOK;
  const face = state && Object.hasOwn(FACE_BY_EXPRESSION, state.expression) ? FACE_BY_EXPRESSION[state.expression] : FACE_BY_EXPRESSION.neutral;
  return { ...look, eyeOpen: 1, ...face, tea: state?.activity === "tea", read: state?.activity === "read", snack: state?.activity === "snack", research: state?.activity === "research", write: state?.activity === "write", faint: false, sceneSec: Math.max(0, sceneSec) };
}

// 置き場所を、CSS の位置にする。足もとの中心を、(x, y)に合わせて、倍率をかける。
export function placementStyle(p: Placement): { left: string; top: string; transform: string } {
  return { left: `${p.x * 100}%`, top: `${p.y * 100}%`, transform: `translate(-50%, -100%) scale(${p.scale})` };
}
