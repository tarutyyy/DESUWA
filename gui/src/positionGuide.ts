// 開発用の目安(/#guide)の計算。入力欄のいまの下の端から、ページの下端までを、STEP px ごとに分ける。
export const GUIDE_STEP = 4;

export const isGuide = (hash: string): boolean => hash === "#guide";

// 帯の一覧。from..to は、いまの下の端から、下へ何 px か。最後の帯は、ページの下端で切れる。
export function bandsFor(gap: number, step: number = GUIDE_STEP): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (let from = 0; from < gap; from += step) out.push({ from, to: Math.min(from + step, gap) });
  return out;
}


// 入力欄を、下端から何 px 上げるか(開発用の調整)。数字以外・負の数は 0、上げすぎは MAX_LIFT で止める。
export const MAX_LIFT = 200;
export function clampLift(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_LIFT, Math.round(n));
}
