import { useEffect, useRef, useState } from "react";
import { clampFeet, marginsOf } from "./limits.ts";
import type { Edges, Margins } from "./limits.ts";

// 開発用の調査盤(ホーム画面)。お嬢様の上限・下限を調べる。
//  ・数字 = お嬢様の足もと(箱の下端)を、画面の下端から何 px に置くか。
//  ・色の線 = 赤: 髪(いちばん上)/ 青: 影(いちばん下)/ 緑: 上のチップの下端 / 黄: 入力欄の上端。
//  ・余白 = 正は余裕、負は重なり。動きの最大(呼吸・跳ね)は、「最大」の欄に出る(測りはじめからの最小・最大)。
const rect = (sel: string): DOMRect | null => document.querySelector(sel)?.getBoundingClientRect() ?? null;

function measure(): Edges | null {
  const body = rect('[data-n="FloatingBody"]');
  const shadow = rect('[data-n="GroundShadow"]');
  const chips = rect(".home-top");
  const input = rect(".inputbar");
  if (!body || !shadow || !chips || !input) return null;
  return { viewH: window.innerHeight, charTop: body.top, shadowBottom: shadow.bottom, chipsBottom: chips.bottom, inputTop: input.top };
}

export function CharacterLimits({ feet, onFeet }: { feet: number | null; onFeet: (n: number | null) => void }) {
  const [e, setE] = useState<Edges | null>(null);
  const [lo, setLo] = useState<Margins | null>(null); // 測りはじめからの、余白の最小(動きでいちばん近づいたとき)
  const [boxBottom, setBoxBottom] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelH, setPanelH] = useState(240);
  // キーボードを出したときの、Safari のずれ(見えている範囲の上端 offsetTop)。最大も覚える(キーボードを閉じたあとに読む)
  const [vv, setVv] = useState({ top: 0, h: 0, inner: 0 });
  const [vvMax, setVvMax] = useState(0);
  const [cancel, setCancel] = useState(() => { try { return localStorage.getItem("desuwa.cancel") === "1"; } catch { return false; } });
  const [pad, setPad] = useState(() => { try { const v = localStorage.getItem("desuwa.dockPad"); return v === null ? 4 : clampFeet(v, 200); } catch { return 4; } });
  useEffect(() => {
    document.documentElement.style.setProperty("--dock-pad", `${pad}px`);
    try { localStorage.setItem("desuwa.dockPad", String(pad)); } catch { /* 覚えられなくてもよい */ }
  }, [pad]);
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return;
    const read = () => {
      setVv({ top: Math.round(v.offsetTop), h: Math.round(v.height), inner: window.innerHeight });
      setVvMax((m) => Math.max(m, Math.round(v.offsetTop)));
      // 打ち消し: ずれた分だけ、お嬢様の舞台を下へ戻す(入力欄は、キーボードの上に残る)
      const stage = document.querySelector<HTMLElement>(".home-stage");
      if (stage) stage.style.transform = cancel ? `translateY(${v.offsetTop}px)` : "";
    };
    read();
    v.addEventListener("resize", read); v.addEventListener("scroll", read);
    return () => {
      v.removeEventListener("resize", read); v.removeEventListener("scroll", read);
      const stage = document.querySelector<HTMLElement>(".home-stage");
      if (stage) stage.style.transform = "";
    };
  }, [cancel]);
  useEffect(() => { setLo(null); }, [feet]);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const m = measure();
      if (m) {
        setE(m);
        const now = marginsOf(m);
        setLo((cur) => cur === null ? now : {
          aboveToChips: Math.min(cur.aboveToChips, now.aboveToChips), aboveToScreen: Math.min(cur.aboveToScreen, now.aboveToScreen),
          belowToInput: Math.min(cur.belowToInput, now.belowToInput), belowToScreen: Math.min(cur.belowToScreen, now.belowToScreen),
        });
        if (panelRef.current) setPanelH(panelRef.current.offsetHeight);
        const box = rect(".stage-character");
        if (box) setBoxBottom(Math.round(window.innerHeight - box.bottom));
      }
      raf = window.setTimeout(tick, 100);
    };
    tick();
    return () => window.clearTimeout(raf);
  }, []);
  const shown = feet ?? boxBottom;
  // 調査盤は、いま見えている範囲(キーボードが出れば、その上)の下のほうに置く。入力欄(約 76px)の上。キーボードで画面が上へずれても、見えている範囲に付いていく
  const visTop = vv.top, visH = vv.h > 0 ? vv.h : window.innerHeight;
  const panelTop = Math.round(Math.max(visTop + 8, visTop + visH - panelH - 76));
  const now = e ? marginsOf(e) : null;
  const line = (y: number, color: string, label: string) => (
    <div key={label} style={{ position: "fixed", left: 0, right: 0, top: y, borderTop: `2px solid ${color}`, zIndex: 9998, pointerEvents: "none", font: "700 10px/1 monospace", color, textShadow: "0 0 3px #000" }}>
      <span style={{ background: "#000a", padding: "1px 4px" }}>{label} {Math.round(y)}px</span>
    </div>
  );
  const cell = (v: number | undefined) => (v === undefined ? "-" : String(v));
  return (
    <>
      {e && [line(e.charTop, "#ff4d4d", "髪の先 (上から)"), line(e.shadowBottom, "#4da6ff", "影の下 (上から)"), line(e.chipsBottom, "#4dff88", "チップの下"), line(e.inputTop, "#ffe14d", "入力欄の上")]}
      <div ref={panelRef} className="limits-panel" role="group" aria-label="お嬢様の上下の限界の調査" style={{ top: panelTop }}>
        <div className="limits-row">
          <span>足もと 下端から</span>
          <button type="button" aria-label="1px 下げる" onClick={() => onFeet(clampFeet(shown - 1, window.innerHeight))}>−</button>
          <input type="number" inputMode="numeric" value={shown} aria-label="足もとの高さ(下端から px)" onChange={(ev) => onFeet(clampFeet(ev.target.value, window.innerHeight))} />
          <button type="button" aria-label="1px 上げる" onClick={() => onFeet(clampFeet(shown + 1, window.innerHeight))}>＋</button>
          <span>px</span>
          <button type="button" onClick={() => onFeet(null)}>戻す</button>
        </div>
        <div className="limits-row" style={{ marginTop: 6 }}>
          <span>入力欄 下の余白</span>
          <button type="button" aria-label="1px 減らす" onClick={() => setPad(clampFeet(pad - 1, 200))}>−</button>
          <input type="number" inputMode="numeric" value={pad} aria-label="入力欄の下の余白(px)" onChange={(ev) => setPad(clampFeet(ev.target.value, 200))} />
          <button type="button" aria-label="1px 増やす" onClick={() => setPad(clampFeet(pad + 1, 200))}>＋</button>
          <span>px</span>
        </div>
        <div className="limits-row" style={{ marginTop: 6 }}>
          <span>Safari のずれ {vv.top}px(最大 {vvMax})</span>
          <button type="button" onClick={() => setVvMax(0)}>0</button>
          <button type="button" aria-pressed={cancel} style={cancel ? { background: "#4da6ff", color: "#000" } : undefined} onClick={() => setCancel((c) => { try { localStorage.setItem("desuwa.cancel", c ? "0" : "1"); } catch { /* 同上 */ } return !c; })}>打ち消し {cancel ? "入" : "切"}</button>
        </div>
        <div style={{ font: "600 11px/1.4 monospace", opacity: 0.8, marginTop: 2 }}>見える高さ {vv.h} / 画面 {vv.inner}</div>
        <table>
          <thead><tr><th>余白(px)</th><th>いま</th><th>最小</th></tr></thead>
          <tbody>
            <tr><td>髪 → チップ</td><td>{cell(now?.aboveToChips)}</td><td>{cell(lo?.aboveToChips)}</td></tr>
            <tr><td>髪 → 画面の上</td><td>{cell(now?.aboveToScreen)}</td><td>{cell(lo?.aboveToScreen)}</td></tr>
            <tr><td>影 → 入力欄</td><td>{cell(now?.belowToInput)}</td><td>{cell(lo?.belowToInput)}</td></tr>
            <tr><td>影 → 画面の下</td><td>{cell(now?.belowToScreen)}</td><td>{cell(lo?.belowToScreen)}</td></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
