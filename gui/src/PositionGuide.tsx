import { useEffect, useState } from "react";
import { GUIDE_STEP, bandsFor } from "./positionGuide.ts";

// 開発用の目安(/#guide)。入力欄の「いまの下の端」から、ページの下端までを、STEP px ごとに色分けする。
// 「入力欄を 12px 下げて」のように、色の帯の数字を見て、指示できるようにするためのもの(本番の画面には出さない)。
// 数字は「いまの位置から、下へ何 px か」。ページの下端が、いちばん大きい数字。
const COLORS = ["#ff5a5a", "#ffb02e", "#ffe14d", "#6fdc6f", "#4dd2ff", "#6f8dff", "#c06fff", "#ff6fc0"];

export function PositionGuide() {
  const [gap, setGap] = useState(0);
  useEffect(() => {
    const measure = () => {
      const bar = document.querySelector(".inputbar");
      if (bar === null) { setGap(0); return; }
      setGap(Math.max(0, Math.round(window.innerHeight - bar.getBoundingClientRect().bottom)));
    };
    measure();
    const id = window.setInterval(measure, 500); // 画面の切り替え・キーボードにも追従する
    window.addEventListener("resize", measure);
    return () => { window.clearInterval(id); window.removeEventListener("resize", measure); };
  }, []);
  const bands = bandsFor(gap);
  return (
    <>
      <div aria-hidden="true" style={{ position: "fixed", left: 8, right: 8, top: 100, zIndex: 9999, pointerEvents: "none", font: "700 12px/1.4 monospace", color: "#fff", background: "#000c", padding: "4px 8px", borderRadius: 6 }}>
        ガイド表示中: 入力欄の下の端は、ページの下端から {gap}px(下の帯の ↓数字 = いまから下へ何px)
      </div>
    <div aria-hidden="true" style={{ position: "fixed", left: 0, right: 0, bottom: 0, height: gap, zIndex: 9999, pointerEvents: "none" }}>
      {bands.map((b, i) => (
        <div key={b.from} style={{ position: "absolute", left: 0, right: 0, top: b.from, height: b.to - b.from, background: COLORS[i % COLORS.length], opacity: 0.85, font: "700 10px/1 monospace", color: "#000", display: "flex", alignItems: "center", justifyContent: "flex-end", paddingRight: 6, boxSizing: "border-box" }}>
          {b.to === gap && b.to % GUIDE_STEP !== 0 ? `↓${b.to}(下端)` : `↓${b.to}`}
        </div>
      ))}
    </div>
    </>
  );
}
