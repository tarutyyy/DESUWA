// スマホのキーボードに合わせて、画面の高さと位置を決める。
// iPhone の Safari は、キーボードを画面の上に「重ねる」だけで、ページの高さを縮めない。
// そこで、いま実際に見えている範囲(visualViewport)を測って、CSS の変数に入れる。
//   --vv-h: 見えている高さ / --vv-top: 見えている範囲の上端(iPhone がページを勝手にずらした分)
export function followVisualViewport(): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {}; // 使えない環境では、CSS の初期値(100dvh)のまま
  const root = document.documentElement;
  const apply = () => {
    root.style.setProperty("--vv-h", `${vv.height}px`);
    root.style.setProperty("--vv-top", `${vv.offsetTop}px`);
  };
  apply();
  vv.addEventListener("resize", apply);
  vv.addEventListener("scroll", apply);
  return () => {
    vv.removeEventListener("resize", apply);
    vv.removeEventListener("scroll", apply);
    root.style.removeProperty("--vv-h");
    root.style.removeProperty("--vv-top");
  };
}
