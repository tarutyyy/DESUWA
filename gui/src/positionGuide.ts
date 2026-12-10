// 開発用の目安(/#guide)の計算。入力欄のいまの下の端から、ページの下端までを、STEP px ごとに分ける。
export const GUIDE_STEP = 4;

export const isGuide = (hash: string): boolean => hash === "#guide";

// 帯の一覧。from..to は、いまの下の端から、下へ何 px か。最後の帯は、ページの下端で切れる。
export function bandsFor(gap: number, step: number = GUIDE_STEP): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (let from = 0; from < gap; from += step) out.push({ from, to: Math.min(from + step, gap) });
  return out;
}

