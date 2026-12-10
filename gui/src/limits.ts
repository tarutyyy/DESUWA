// 開発用: お嬢様の上下の限界を調べる(ホーム画面)。測った位置(画面の上端からの px)から、余白を出す。
// 正の数 = まだ余裕がある。負の数 = はみ出している(重なっている)。
export type Edges = {
  viewH: number; // 画面の高さ
  charTop: number; // お嬢様の、いちばん上(髪・アホ毛)
  shadowBottom: number; // お嬢様の、いちばん下(影)
  chipsBottom: number; // 上のチップ(つながっています・チャット画面へ)の下端
  inputTop: number; // 入力欄の上端
};
export type Margins = { aboveToChips: number; aboveToScreen: number; belowToInput: number; belowToScreen: number };

export function marginsOf(e: Edges): Margins {
  const r = (n: number) => Math.round(n * 10) / 10;
  return {
    aboveToChips: r(e.charTop - e.chipsBottom),
    aboveToScreen: r(e.charTop),
    belowToInput: r(e.inputTop - e.shadowBottom),
    belowToScreen: r(e.viewH - e.shadowBottom),
  };
}

// 足もと(お嬢様の箱の下端)の、下端からの高さ(px)。数字以外・負の数は 0。画面の高さを超えない。
export function clampFeet(v: unknown, viewH: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.round(viewH), Math.round(n));
}

// 足もとの高さ(下端から px)を、置き場所(舞台の高さに対する割合 y。大きいほど下)に変える。
export const placementYOf = (feetPx: number, viewH: number): number => (viewH - feetPx) / viewH;
