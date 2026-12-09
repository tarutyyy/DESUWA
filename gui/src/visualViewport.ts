// スマホのキーボードに合わせて、画面の高さと位置を決める。
// iPhone の Safari は、キーボードを画面の上に「重ねる」だけで、ページの高さを縮めない。
// そこで、いま実際に見えている範囲(visualViewport)を測って、CSS の変数に入れる。
//   --vv-h: 見えている高さ / --vv-top: 見えている範囲の上端(iPhone がページを勝手にずらした分)
//   --full-h: キーボードが無いときの高さ(部屋を縮めずに、底をそろえて上へずらすために使う)
//   data-kb: キーボードが出ている間、<html> に付く
const KEYBOARD_MIN_PX = 120; // これ以上縮んだら、キーボードが出ているとみなす(アドレスバーの出し入れは、これより小さい)

export function followVisualViewport(): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {}; // 使えない環境では、CSS の初期値(100dvh)のまま
  const root = document.documentElement;
  let fullH = Math.max(window.innerHeight, vv.height);
  let lastW = window.innerWidth;
  const apply = () => {
    if (window.innerWidth !== lastW) { lastW = window.innerWidth; fullH = 0; } // 向きが変わったら、測り直す
    fullH = Math.max(fullH, window.innerHeight, vv.height + vv.offsetTop);
    const kb = fullH - (vv.height + vv.offsetTop) > KEYBOARD_MIN_PX || fullH - vv.height > KEYBOARD_MIN_PX;
    root.style.setProperty("--vv-h", `${vv.height}px`);
    root.style.setProperty("--vv-top", `${vv.offsetTop}px`);
    root.style.setProperty("--full-h", `${fullH}px`);
    if (kb) root.setAttribute("data-kb", ""); else root.removeAttribute("data-kb");
  };
  apply();
  vv.addEventListener("resize", apply);
  vv.addEventListener("scroll", apply);
  window.addEventListener("resize", apply);
  return () => {
    vv.removeEventListener("resize", apply);
    vv.removeEventListener("scroll", apply);
    window.removeEventListener("resize", apply);
    for (const k of ["--vv-h", "--vv-top", "--full-h"]) root.style.removeProperty(k);
    root.removeAttribute("data-kb");
  };
}
