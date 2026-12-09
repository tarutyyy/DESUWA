// スマホのキーボードに合わせて、画面の高さと位置を決める。
// iPhone の Safari は、キーボードを画面の上に「重ねる」だけで、ページの高さを縮めない。
// そこで、いま実際に見えている範囲(visualViewport)を測って、CSS の変数に入れる。
//   --vv-h: 見えている高さ / --vv-top: 見えている範囲の上端(iPhone がページを勝手にずらした分)
//   --full-h: キーボードが無いときの高さ(ホーム画面は、この高さのまま動かさない)
//   --kb-h: キーボードの高さ(一度出たら覚える。初めは画面の 48%)。ホーム画面の下の「コンソール」の高さに使う
//   data-kb: キーボードが出ている間、<html> に付く
const KEYBOARD_MIN_PX = 120; // これ以上縮んだら、キーボードが出ているとみなす(アドレスバーの出し入れは、これより小さい)

const KB_KEY = "ojousama.kbH";
const readKb = (): number => { try { const n = Number(localStorage.getItem(KB_KEY)); return n > KEYBOARD_MIN_PX ? n : 0; } catch { return 0; } };
const saveKb = (n: number) => { try { localStorage.setItem(KB_KEY, String(n)); } catch { /* 覚えられなくてもよい */ } };

export function followVisualViewport(): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {}; // 使えない環境では、CSS の初期値(100dvh)のまま
  const root = document.documentElement;
  let fullH = Math.max(window.innerHeight, vv.height);
  let lastW = window.innerWidth;
  let kbH = readKb(); // 覚えた値
  let shownKb = kbH; // 画面に使っている値(キーボードが出ている間は、変えない。変えると部屋が動く)
  const apply = () => {
    if (window.innerWidth !== lastW) { lastW = window.innerWidth; fullH = 0; } // 向きが変わったら、測り直す
    fullH = Math.max(fullH, window.innerHeight, vv.height + vv.offsetTop);
    const kb = fullH - (vv.height + vv.offsetTop) > KEYBOARD_MIN_PX || fullH - vv.height > KEYBOARD_MIN_PX;
    const measured = fullH - (vv.height + vv.offsetTop);
    if (kb && measured > KEYBOARD_MIN_PX && Math.abs(measured - kbH) > 2) { kbH = measured; saveKb(kbH); }
    if (!kb) shownKb = kbH;
    root.style.setProperty("--kb-h", `${shownKb > 0 ? shownKb : Math.round(fullH * 0.48)}px`);
    root.style.setProperty("--vv-h", `${vv.height}px`);
    root.style.setProperty("--vv-top", `${vv.offsetTop}px`);
    root.style.setProperty("--full-h", `${fullH}px`);
    if (kb) root.setAttribute("data-kb", ""); else root.removeAttribute("data-kb");
  };
  // ページを指で動かせないようにする(動かすと、キーボードとの兼ね合いで画面が無秩序に動く)。.log(会話の一覧)と .dbg(開発用)の中だけは、そのまま動かせる。
  const lock = (e: TouchEvent) => { if (e.touches.length > 0 && !(e.target instanceof Element && e.target.closest(".log, .dbg"))) e.preventDefault(); };
  document.addEventListener("touchmove", lock, { passive: false });
  const home = () => { if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0); };
  window.addEventListener("scroll", home);
  apply();
  vv.addEventListener("resize", apply);
  vv.addEventListener("scroll", apply);
  window.addEventListener("resize", apply);
  return () => {
    document.removeEventListener("touchmove", lock);
    window.removeEventListener("scroll", home);
    vv.removeEventListener("resize", apply);
    vv.removeEventListener("scroll", apply);
    window.removeEventListener("resize", apply);
    for (const k of ["--vv-h", "--vv-top", "--full-h", "--kb-h"]) root.style.removeProperty(k);
    root.removeAttribute("data-kb");
  };
}
