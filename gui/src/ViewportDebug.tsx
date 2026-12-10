import { useEffect, useRef, useState } from "react";
import { fmt, hiddenBottom } from "./viewportInfo.ts";
import type { VpSnapshot } from "./viewportInfo.ts";

// 開発用の表示(画面の「枠」ボタン)。2つのビューポートの領域を、枠で描き、数字で出す。
//  赤い枠 = レイアウトビューポート(CSS の基準。position: fixed の基準)/ 青い枠 = ビジュアルビューポート(いま実際に見えている範囲)。
//  キーボードが出ると、青い枠が小さくなったり、上下にずれる。数字は、見えている範囲の上のほう(ボタンの下)に出る(画面が上がっても読める)。
export function ViewportDebug() {
  const probe = useRef<HTMLDivElement>(null);
  const [s, setS] = useState<VpSnapshot | null>(null);
  const [max, setMax] = useState({ top: 0, hidden: 0 }); // 測りはじめからの最大(キーボードを閉じたあとに読む)
  useEffect(() => {
    const read = () => {
      const v = window.visualViewport;
      const p = probe.current;
      if (!v || !p) return;
      const h = (i: number) => (p.children[i] as HTMLElement).offsetHeight;
      const snap: VpSnapshot = {
        layoutW: window.innerWidth, layoutH: window.innerHeight,
        docW: document.documentElement.clientWidth, docH: document.documentElement.clientHeight,
        visLeft: v.offsetLeft, visTop: v.offsetTop, visW: v.width, visH: v.height, scale: v.scale,
        pageLeft: v.pageLeft, pageTop: v.pageTop, scrollY: window.scrollY, screenH: window.screen.height,
        vh: h(0), dvh: h(1), svh: h(2), lvh: h(3), safeTop: h(4), safeBottom: h(5),
      };
      setS(snap);
      setMax((m) => ({ top: Math.max(m.top, Math.round(snap.visTop)), hidden: Math.max(m.hidden, hiddenBottom(snap)) }));
    };
    read();
    const v = window.visualViewport;
    v?.addEventListener("resize", read); v?.addEventListener("scroll", read);
    window.addEventListener("resize", read);
    const id = window.setInterval(read, 250);
    return () => { v?.removeEventListener("resize", read); v?.removeEventListener("scroll", read); window.removeEventListener("resize", read); window.clearInterval(id); };
  }, []);
  const row = (k: string, v: string) => <tr key={k}><td>{k}</td><td>{v}</td></tr>;
  return (
    <>
      {/* 単位の実測用(見えない) */}
      <div ref={probe} aria-hidden="true" style={{ position: "fixed", left: 0, top: 0, width: 0, visibility: "hidden", pointerEvents: "none" }}>
        <div style={{ height: "100vh" }} /><div style={{ height: "100dvh" }} /><div style={{ height: "100svh" }} /><div style={{ height: "100lvh" }} />
        <div style={{ height: "env(safe-area-inset-top, 0px)" }} /><div style={{ height: "env(safe-area-inset-bottom, 0px)" }} />
      </div>
      {s && (
        <>
          <div aria-hidden="true" style={{ position: "fixed", left: 0, top: 0, width: "100%", height: "100%", boxShadow: "inset 0 0 0 6px #ff4d4d", zIndex: 9997, pointerEvents: "none" }} />
          <div aria-hidden="true" style={{ position: "fixed", left: s.visLeft, top: s.visTop, width: s.visW, height: s.visH, boxShadow: "inset 0 0 0 2px #4da6ff", zIndex: 9997, pointerEvents: "none" }} />
          <div className="vp-panel" role="group" aria-label="ビューポートの値" style={{ top: Math.round(s.visTop) + 84 }}>
            <div className="vp-legend"><span style={{ color: "#ff4d4d" }}>■ レイアウト</span> <span style={{ color: "#4da6ff" }}>■ ビジュアル(見える範囲)</span></div>
            <table>
              <tbody>
                {row("レイアウト 幅×高", `${fmt(s.layoutW)} × ${fmt(s.layoutH)}`)}
                {row("html clientW×H", `${fmt(s.docW)} × ${fmt(s.docH)}`)}
                {row("ビジュアル 幅×高", `${fmt(s.visW)} × ${fmt(s.visH)}`)}
                {row("ビジュアル 左・上(ずれ)", `${fmt(s.visLeft)} , ${fmt(s.visTop)}`)}
                {row("ビジュアル ページ内 左・上", `${fmt(s.pageLeft)} , ${fmt(s.pageTop)}`)}
                {row("拡大率 / scrollY", `${fmt(s.scale)} / ${fmt(s.scrollY)}`)}
                {row("隠れている下の高さ", `${hiddenBottom(s)}  (最大 ${max.hidden})`)}
                {row("ずれ(上)の最大", `${max.top}`)}
                {row("vh / dvh", `${fmt(s.vh)} / ${fmt(s.dvh)}`)}
                {row("svh / lvh", `${fmt(s.svh)} / ${fmt(s.lvh)}`)}
                {row("安全領域 上 / 下", `${fmt(s.safeTop)} / ${fmt(s.safeBottom)}`)}
                {row("screen.height", fmt(s.screenH))}
              </tbody>
            </table>
            <button type="button" onClick={() => setMax({ top: 0, hidden: 0 })}>最大を消す</button>
          </div>
        </>
      )}
    </>
  );
}
