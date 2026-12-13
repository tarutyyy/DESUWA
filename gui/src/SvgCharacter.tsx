import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { ART } from "./characterArt.ts";
import { HEADWEAR } from "./headwearArt.ts";
import type { ArtItem, ArtNode } from "./characterArt.ts";
import { ReadingSet } from "./ReadingSet.tsx";
import { BOOK_OPEN, bookMarkup, bookOrigin, DEFAULT_SHAPE } from "./readingBook.ts";
import type { BookShape } from "./readingBook.ts";
import { ResearchSet } from "./ResearchSet.tsx";
import { SnackSet } from "./SnackSet.tsx";
import { TeaSet } from "./TeaSet.tsx";
import { createPoseEngine, SWAY_NAMES } from "./pose.ts";
import { WriteSet } from "./WriteSet.tsx";
import type { Pose } from "./pose.ts";
import type { CharacterValues } from "./stage.ts";

// お嬢様の絵(SVG)。形は characterArt.ts(character/ から生成)、動きは pose.ts が毎コマ作る姿勢。
// 姿勢は、React の描き直しを通さず、各部品の transform / opacity へ直接書く(毎コマ描き直さない)。
const deg = (rad: number) => (rad * 180) / Math.PI;
const num = (x: number) => String(Math.round(x * 100) / 100);

const BASE = new Map<string, { x: number; y: number }>(); // 各部品の、静止の位置
(function collect(n: ArtItem) { BASE.set(n.name, { x: n.x, y: n.y }); if (n.t === "node") n.children.forEach(collect); })(ART);
const at = (name: string) => BASE.get(name) ?? { x: 0, y: 0 };

// 地面の影: 絵(参照画像)の影は、白い背景用の薄い灰色。舞台の暗い背景では、従来(仮の絵)どおり、黒の半透明にする。
// 絵の形(characterArt.ts)と採点は、参照画像のままにしておく。
const SHADOW = { fill: "#000", fillOpacity: 0.28 };

function draw(item: ArtItem): ReactNode {
  const t = `translate(${num(item.x)} ${num(item.y)})`;
  if (item.t === "node") {
    // Rive は「先に書いたものが手前」。SVG は後に書いたものが手前なので、逆順に並べる
    return <g key={item.name} data-n={item.name} transform={t}>{[...item.children].reverse().map(draw)}</g>;
  }
  const paint = {
    fill: item.fill ?? "none", fillOpacity: item.fillOpacity, ...(item.name === "GroundShadow" ? SHADOW : {}), fillRule: item.evenodd ? ("evenodd" as const) : undefined,
    stroke: item.stroke, strokeWidth: item.strokeWidth, strokeLinecap: item.cap as "round" | undefined, strokeLinejoin: item.join as "round" | undefined,
    opacity: item.opacity,
  };
  const common = { "data-n": item.name, transform: t, ...paint }; // key は、展開(...)に混ぜず、各要素へ直接渡す(React の警告になる)
  if (item.d) return <path key={item.name} {...common} d={item.d} />;
  if (item.ellipse) return <ellipse key={item.name} {...common} rx={item.ellipse[0]} ry={item.ellipse[1]} />;
  const [w, h, r] = item.rect ?? [0, 0, 0];
  return <rect key={item.name} {...common} x={-w / 2} y={-h / 2} width={w} height={h} rx={r} />;
}
// ×× の目(Hermes かモデルの調子が悪いとき)。characterArt.ts は自動生成で手で直せないので、ここで目の群れ(Eyes)へ足す。
// 位置は、開いた目(LeftEye / RightEye)と同じ。喜びの弧と同じ太さ・色の、ばってん。
const X_EYE_D = "M-32 -32L32 32M32 -32L-32 32";
function withFaintEyes(n: ArtItem): ArtItem {
  if (n.t !== "node") return n;
  if (n.name !== "Eyes") return { ...n, children: n.children.map(withFaintEyes) };
  const mk = (side: "Left" | "Right"): ArtItem => {
    const b = n.children.find((c) => c.name === `${side}Eye`) ?? n;
    return { t: "shape", name: `${side}EyeFaint`, x: b.x, y: b.y, opacity: 0, stroke: "#20201D", strokeWidth: 20, cap: "round", join: "round", d: X_EYE_D };
  };
  return { ...n, children: [...n.children, mk("Left"), mk("Right")] };
}
// カチューシャとリボン(headwearArt.ts は character/scripts/headwear.py の生成物)。体の動きに付いていく(FloatingBody の子)。
// カチューシャは髪(FrontHair)の後ろ、リボンは髪の手前。
function withHeadwear(n: ArtItem): ArtItem {
  if (n.t !== "node") return n;
  if (n.name !== "FloatingBody") return { ...n, children: n.children.map(withHeadwear) };
  const [hair, ...rest] = n.children;
  if (!hair) return n;
  return { ...n, children: [HEADWEAR.RibbonLeft, HEADWEAR.RibbonRight, hair, HEADWEAR.Headband, ...rest] };
}
const TREE = draw(withHeadwear(withFaintEyes(ART)));

const bookKey = new WeakMap<Element, string>(); // 本の絵を、開き・めくりが変わったときだけ入れ替える

function apply(els: Map<string, Element>, p: Pose, shape: BookShape) {
  const set = (name: string, attr: string, v: string) => els.get(name)?.setAttribute(attr, v);
  const fb = at("FloatingBody"); set("FloatingBody", "transform", `translate(${num(fb.x + p.bodyX)} ${num(fb.y + p.bodyY)})`);
  const sh = at("GroundShadow"); set("GroundShadow", "transform", `translate(${num(sh.x)} ${num(sh.y)}) scale(${num(p.shadowScale)})`);
  set("Eyes", "transform", `translate(${num(p.eyeX)} ${num(p.eyeY)})`);
  for (const [name, w] of [["LeftEye", p.worryL], ["RightEye", p.worryR]] as const) {
    const b = at(name);
    set(name, "transform", `translate(${num(b.x)} ${num(b.y)}) rotate(${num(deg(w))}) scale(${num(name === "LeftEye" ? p.leftEyeZoom : 1)} ${num(p.eyeOpen * (name === "LeftEye" ? p.leftEyeZoom : 1))})`);
    set(name, "opacity", num(p.eyeVis));
  }
  set("LeftEyeHappy", "opacity", num(p.happy)); set("RightEyeHappy", "opacity", num(p.happy));
  set("LeftEyeFaint", "opacity", num(p.faint)); set("RightEyeFaint", "opacity", num(p.faint));
  const tea = p.tea;
  set("TeaSet", "opacity", num(tea?.vis ?? 0));
  if (tea) {
    set("TeaSaucer", "transform", `translate(${num(tea.saucerX)} ${num(tea.saucerY)}) scale(${num(tea.saucerScale)})`);
    set("TeaCup", "transform", `translate(${num(tea.cupX)} ${num(tea.cupY)}) rotate(${num(deg(tea.cupTilt))}) scale(${num(tea.cupScale)})`);
    set("TeaSteam", "opacity", num(tea.steam));
  }
  const sn = p.snack;
  set("SnackSet", "opacity", num(sn?.vis ?? 0));
  if (sn) {
    set("SnackPlate", "transform", `translate(${num(sn.plateX)} ${num(sn.plateY)}) scale(${num(sn.plateScale)})`);
    set("SnackMacaron", "transform", `translate(${num(sn.macX)} ${num(sn.macY)}) rotate(${num(deg(sn.macTilt))}) scale(${num(sn.macScale)})`);
    set("SnackBite1", "r", num(sn.bite1)); set("SnackBite2", "r", num(sn.bite2));
  }
  const rs = p.research;
  set("ResearchSet", "opacity", num(rs?.vis ?? 0));
  if (rs) {
    set("ResearchGlass", "transform", `translate(${num(rs.glassX)} ${num(rs.glassY)}) scale(${num(rs.glassScale)})`);
  }
  const wr = p.write;
  set("WriteSet", "opacity", num(wr?.vis ?? 0));
  if (wr) {
    set("WritePaper", "transform", `translate(${num(wr.paperX)} ${num(wr.paperY)}) rotate(-8) scale(1.6)`);
    set("WriteLines", "opacity", num(wr.inkVis));
    wr.lines.forEach((p01, k) => set(`WriteLine${k}`, "stroke-dashoffset", num(100 * (1 - p01))));
    set("WriteQuill", "transform", `translate(${num(wr.quillX)} ${num(wr.quillY)}) rotate(-34) scale(-3 3)`); // 3 倍。左右を逆にして、羽根を左へ(右手から伸びる)。体の下のほうを横切る
  }
  const rd = p.reading;
  set("ReadLorgnette", "opacity", num(rd?.lorgnetteVis ?? 0));
  set("ReadBook", "opacity", num(rd?.bookVis ?? 0));
  if (rd) {
    set("ReadLorgnette", "transform", `translate(${num(rd.lorgnetteX)} ${num(rd.lorgnetteY)})`);
    const [ox, oy] = bookOrigin(shape);
    set("ReadBook", "transform", `translate(${num(ox)} ${num(oy + rd.bookDy)})`);
    const body = els.get("ReadBookBody");
    const openDeg = Math.round((rd.open / BOOK_OPEN) * shape.open * 2) / 2, flip = rd.flip === null ? null : Math.round(rd.flip * 100) / 100;
    const key = `${openDeg}|${flip}|${shape === DEFAULT_SHAPE ? "" : JSON.stringify(shape)}`;
    if (body && rd.bookVis > 0 && bookKey.get(body) !== key) { bookKey.set(body, key); body.innerHTML = bookMarkup(openDeg, flip, shape); }
  }
  for (const name of SWAY_NAMES) { const b = at(name); set(name, "transform", `translate(${num(b.x)} ${num(b.y)}) rotate(${num(deg(p.sway[name]))})`); }
}

// 開発用の時間の操作(お茶・読書のデバッグ画面が使う)。本番は渡さない。speed は時間の倍率、paused で止める、advance は、いますぐ進める秒数(1回ぶん)。
export type Clock = { paused: boolean; speed: number; advance: number };

export function SvgCharacter({ values, clock, onFrame, bookShape }: { values: CharacterValues; clock?: Clock; onFrame?: (p: Pose) => void; bookShape?: BookShape }) {
  const svg = useRef<SVGSVGElement>(null);
  const latest = useRef(values);
  latest.current = values;
  const clockRef = useRef(clock); clockRef.current = clock;
  const frameRef = useRef(onFrame); frameRef.current = onFrame;
  const shapeRef = useRef(bookShape ?? DEFAULT_SHAPE); shapeRef.current = bookShape ?? DEFAULT_SHAPE; // 本の形・置き場所(開発用のつまみ。本番は渡さない)

  useEffect(() => {
    const root = svg.current;
    if (!root) return;
    const els = new Map<string, Element>();
    root.querySelectorAll("[data-n]").forEach((e) => els.set(e.getAttribute("data-n")!, e));
    const engine = createPoseEngine({ reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches });
    let last = performance.now();
    let raf = requestAnimationFrame(function frame(now) {
      const c = clockRef.current;
      const real = (now - last) / 1000;
      last = now;
      if (c && c.advance > 0) { for (let a = c.advance; a > 0; a -= 1 / 60) engine.update(Math.min(1 / 60, a), latest.current); c.advance = 0; }
      const pose = engine.update(c ? (c.paused ? 0 : real * c.speed) : real, latest.current);
      apply(els, pose, shapeRef.current);
      frameRef.current?.(pose);
      raf = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  return <svg ref={svg} className="character" viewBox="0 0 1024 1024" aria-hidden="true">{TREE}<TeaSet /><SnackSet /><ResearchSet /><WriteSet /><ReadingSet /></svg>;
}
