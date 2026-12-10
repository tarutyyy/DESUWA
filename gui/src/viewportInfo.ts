// 開発用: レイアウトビューポートとビジュアルビューポートの値。測った数字から、キーボードの高さなどを出す。
export type VpSnapshot = {
  layoutW: number; layoutH: number; // レイアウトビューポート(window.innerWidth / innerHeight)
  docW: number; docH: number; // documentElement.clientWidth / clientHeight
  visLeft: number; visTop: number; visW: number; visH: number; scale: number; // ビジュアルビューポート(visualViewport)
  pageLeft: number; pageTop: number; // ビジュアルビューポートの、ページ内の位置
  scrollY: number; // window.scrollY
  screenH: number; // screen.height
  vh: number; dvh: number; svh: number; lvh: number; // CSS 単位の、実際の px
  safeTop: number; safeBottom: number; // 安全領域(env(safe-area-inset-*))
};

// ビジュアルビューポートの下端が、レイアウトビューポートの下端から何 px 上にあるか(キーボードなどに隠れている高さの目安)。負の数は 0。
export const hiddenBottom = (s: Pick<VpSnapshot, "layoutH" | "visTop" | "visH">): number => Math.max(0, Math.round(s.layoutH - (s.visTop + s.visH)));

const r1 = (n: number): number => Math.round(n * 10) / 10;
export const fmt = (n: number): string => String(r1(n));
