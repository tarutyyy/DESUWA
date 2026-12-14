// 動く SVG の書き出し。実際の姿勢エンジン(gui/src/pose.ts)を、決めた台本どおりに時間を進めて動かし、
// 各部品の位置・濃さを CSS の @keyframes にして、1 枚の SVG に入れる。背景は透明。JavaScript は使わない。
// 使い方: node character/scripts/export_animated_svg.mjs [出力先 = docs/images/ojousama-idle.svg] [viewBox = "0 0 1024 1024"] [--static=秒]
//   --static=秒 を付けると、動かさず、その時刻の姿勢を 1 枚の静止した SVG にする(README の大きな絵・PNG の元)
// 入力: character/output/character-full.svg(画面が描く SVG の構造。ブラウザで svg.character を書き出したもの)
import fs from "node:fs";
import { createPoseEngine } from "../../gui/src/pose.ts";
import { valuesFor } from "../../gui/src/stage.ts";
import { bookMarkup, bookOrigin, DEFAULT_SHAPE, BOOK_OPEN } from "../../gui/src/readingBook.ts";
import { ART } from "../../gui/src/characterArt.ts";

const ARGS = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const STATIC = process.argv.find((a) => a.startsWith("--static="))?.slice(9);
const OUT = ARGS[0] ?? "docs/images/ojousama-idle.svg";
const VIEWBOX = ARGS[1] ?? "0 0 1024 1024";
const LOOP = 45; // 秒。呼吸の周期(5 秒)の倍数にして、つなぎ目を目立たせない
const FPS = 30;
// 揺れ(pose.ts の SWAY_SPEC と同じ振れ幅・周期)。周期は、LOOP をちょうど割る長さに丸める(つなぎ目で飛ばない)
const SWAY = { LeftCoil01: [0.02, 260 / 60], LeftCoil02: [0.03, 230 / 60], LeftCoil03: [0.04, 205 / 60], RightCoil01: [0.02, 310 / 60], RightCoil02: [0.03, 275 / 60], RightCoil03: [0.04, 245 / 60], Ahoge: [0.09, 200 / 60] };

// 台本: [開始秒, 場面]。state = valuesFor へ渡すエンジンの状態。null = 正面を向いた通常の顔
const st = (activity, expression = "neutral") => ({ mode: "idle", activity, expression });
const SCRIPT = [
  [0, null],
  [1.5, st("tea")], // お茶(一連 11.4 秒)
  [13.7, st("read")], // 読書(一連 10.7 秒)
  [25.2, "doze"], // うたたね
  [28.7, st("listening", "joy")], // 喜び
  [32.2, st("listening", "trouble")], // 困り
  [35.7, st("research")], // 虫めがね
  [43.0, null],
];
const sceneAt = (t) => SCRIPT.filter((e) => t >= e[0]).at(-1)[1];

const BASE = new Map();
(function collect(n) { BASE.set(n.name, { x: n.x, y: n.y }); if (n.t === "node") n.children.forEach(collect); })(ART);
const at = (name) => BASE.get(name) ?? { x: 0, y: 0 };
const deg = (r) => (r * 180) / Math.PI;
const q = (x, k = 100) => Math.round(x * k) / k;

// ---- 姿勢を、30fps の標本にする ----
let rnd = 12345; const random = () => ((rnd = (rnd * 1664525 + 1013904223) >>> 0) / 2 ** 32); // 固定の乱数(まばたきの間隔)
const engine = createPoseEngine({ random });
const N = LOOP * FPS;
const series = new Map(); // "名前|プロパティ" → { name, prop, fmt, eps, rows: Map(コマ → 値の配列) }
const rec = (i, name, prop, fmt, eps, row) => {
  const k = `${name}|${prop}`;
  if (!series.has(k)) series.set(k, { name, prop, fmt, eps, rows: new Map() });
  series.get(k).rows.set(i, row);
};
const tf = (v) => `translate(${q(v[0])}px,${q(v[1])}px)`;
const tfs = (v) => `translate(${q(v[0])}px,${q(v[1])}px) scale(${q(v[2], 1000)})`;
const tfrs = (v) => `translate(${q(v[0])}px,${q(v[1])}px) rotate(${q(v[2])}deg) scale(${q(v[3], 1000)})`;
const tfrs2 = (v) => `translate(${q(v[0])}px,${q(v[1])}px) rotate(${q(v[2])}deg) scale(${q(v[3], 1000)},${q(v[4], 1000)})`;
const op = (v) => String(q(v[0], 1000));
const bookKeys = []; const bookMark = new Map();
for (let i = 0; i < N; i++) {
  const s = sceneAt(i / FPS);
  const v = valuesFor(s === "doze" ? null : s, s === "doze", false, 0);
  engine.update(1 / 60, v);
  const p = engine.update(1 / 60, v);
  const fb = at("FloatingBody"), sh = at("GroundShadow");
  rec(i, "FloatingBody", "transform", tf, [0.2, 0.2], [fb.x + p.bodyX, fb.y + p.bodyY]);
  rec(i, "GroundShadow", "transform", tfs, [0.2, 0.2, 0.002], [sh.x, sh.y, p.shadowScale]);
  rec(i, "Eyes", "transform", tf, [0.2, 0.2], [p.eyeX, p.eyeY]);
  for (const [name, w] of [["LeftEye", p.worryL], ["RightEye", p.worryR]]) {
    const b = at(name), z = name === "LeftEye" ? p.leftEyeZoom : 1;
    rec(i, name, "transform", tfrs2, [0.2, 0.2, 0.05, 0.003, 0.003], [b.x, b.y, deg(w), z, p.eyeOpen * z]);
    rec(i, name, "opacity", op, [0.004], [p.eyeVis]);
  }
  for (const n of ["LeftEyeHappy", "RightEyeHappy"]) rec(i, n, "opacity", op, [0.004], [p.happy]);
  for (const n of ["LeftEyeFaint", "RightEyeFaint"]) rec(i, n, "opacity", op, [0.004], [p.faint]);
  const tea = p.tea;
  rec(i, "TeaSet", "opacity", op, [0.004], [tea?.vis ?? 0]);
  if (tea) {
    rec(i, "TeaSaucer", "transform", tfs, [0.2, 0.2, 0.002], [tea.saucerX, tea.saucerY, tea.saucerScale]);
    rec(i, "TeaCup", "transform", tfrs, [0.2, 0.2, 0.05, 0.002], [tea.cupX, tea.cupY, deg(tea.cupTilt), tea.cupScale]);
    rec(i, "TeaSteam", "opacity", op, [0.004], [tea.steam]);
  }
  const rs = p.research;
  rec(i, "ResearchSet", "opacity", op, [0.004], [rs?.vis ?? 0]);
  if (rs) rec(i, "ResearchGlass", "transform", tfs, [0.2, 0.2, 0.002], [rs.glassX, rs.glassY, rs.glassScale]);
  const rd = p.reading;
  rec(i, "ReadLorgnette", "opacity", op, [0.004], [rd?.lorgnetteVis ?? 0]);
  rec(i, "ReadBook", "opacity", op, [0.004], [rd?.bookVis ?? 0]);
  if (rd) {
    rec(i, "ReadLorgnette", "transform", tf, [0.2, 0.2], [rd.lorgnetteX, rd.lorgnetteY]);
    const [ox, oy] = bookOrigin(DEFAULT_SHAPE);
    rec(i, "ReadBook", "transform", tf, [0.2, 0.2], [ox, oy + rd.bookDy]);
  }
  if (rd && rd.bookVis > 0) {
    const openDeg = Math.round((rd.open / BOOK_OPEN) * DEFAULT_SHAPE.open), flip = rd.flip === null ? null : Math.round(rd.flip * 50) / 50;
    const key = `${openDeg}|${flip}`;
    if (!bookMark.has(key)) bookMark.set(key, bookMarkup(openDeg, flip, DEFAULT_SHAPE));
    bookKeys.push(key);
  } else bookKeys.push(null);
}

// ---- 標本を間引く: 線でつないでも、許す誤差に収まる点だけ残す ----
function simplify(idx, rows, eps) { // idx = 値のあるコマ番号(昇順)、rows = その値
  const n = idx.length; if (n <= 2) return idx.map((_, k) => k);
  const keep = new Array(n).fill(false); keep[0] = keep[n - 1] = true;
  const dev = (a, b, k) => { let m = 0; const f = (idx[k] - idx[a]) / (idx[b] - idx[a]); for (let c = 0; c < eps.length; c++) m = Math.max(m, Math.abs(rows[a][c] + (rows[b][c] - rows[a][c]) * f - rows[k][c]) / eps[c]); return m; };
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let worst = 0, wk = -1;
    for (let k = a + 1; k < b; k++) { const d = dev(a, b, k); if (d > worst) { worst = d; wk = k; } }
    if (worst > 1) { keep[wk] = true; stack.push([a, wk], [wk, b]); }
  }
  return keep.map((x, k) => (x ? k : -1)).filter((k) => k >= 0);
}
const pct = (i) => `${q((i / N) * 100, 1000)}%`;
let css = "";
const staticAttrs = new Map(); // 静止モード: 名前 → { transform, opacity }
const names = [...new Set([...series.values()].map((s) => s.name))];
for (const name of names) {
  const props = [...series.values()].filter((s) => s.name === name);
  const frames = new Map(); // コマ → "プロパティ:値;..."
  for (const s of props) {
    // 値が出ているコマだけ。出ていない間は、最後の値を保つ(濃さ 0 の間なので見えない)ため、前後の端も含めて全コマへ広げる
    const full = []; let last = null;
    for (let i = 0; i < N; i++) { if (s.rows.has(i)) last = s.rows.get(i); if (last) full.push(last); else full.push(null); }
    const first = full.find((x) => x); for (let i = 0; i < N && !full[i]; i++) full[i] = first;
    const all = [...Array(N).keys()]; all.push(N - 1);
    if (STATIC !== undefined) { const f = Math.min(N - 1, Math.round(Number(STATIC) * FPS)); staticAttrs.set(name, { ...staticAttrs.get(name), [s.prop]: s.fmt(full[f]).replace(/px|deg/g, "") }); continue; }
    const kept = simplify(all.slice(0, N), full, s.eps);
    for (const k of kept) { const f = frames.get(k) ?? []; f.push(`${s.prop}:${s.fmt(full[k])}`); frames.set(k, f); }
  }
  if (STATIC !== undefined) continue;
  const ks = [...frames.keys()].sort((a, b) => a - b);
  const last = ks.at(-1);
  css += `@keyframes k-${name}{${ks.map((k) => `${pct(k === last ? N : k)}{${frames.get(k).join(";")}}`).join("")}}\n`;
  css += `#n-${name}{animation:k-${name} ${LOOP}s linear infinite}\n`;
}
if (STATIC !== undefined) for (const name of Object.keys(SWAY)) staticAttrs.set(name, { transform: `translate(${at(name).x},${at(name).y})` });
// 揺れ: 1 周期だけを繰り返す(正弦に近い、ゆるやかな往復)
for (const [name, [amp, per]] of STATIC !== undefined ? [] : Object.entries(SWAY)) {
  const P = LOOP / Math.max(1, Math.round(LOOP / per)), b = at(name), a = q(deg(amp), 1000);
  const T = (d) => `transform:translate(${b.x}px,${b.y}px) rotate(${d}deg)`;
  const out = "cubic-bezier(.61,1,.88,1)", inn = "cubic-bezier(.12,0,.39,0)";
  css += `@keyframes k-${name}{0%{${T(0)};animation-timing-function:${out}}25%{${T(a)};animation-timing-function:${inn}}50%{${T(0)};animation-timing-function:${out}}75%{${T(-a)};animation-timing-function:${inn}}100%{${T(0)}}}\n`;
  css += `#n-${name}{animation:k-${name} ${q(P, 1000)}s linear infinite}\n`;
}
// 本: 開きとめくりの状態ごとに 1 枚の絵を用意し、出ているコマだけ見せる(切り替えは一瞬)
const keys = [...bookMark.keys()];
let bookDefs = "";
(STATIC !== undefined ? [] : keys).forEach((key, n) => {
  bookDefs += `<g id="bk${n}" opacity="0">${bookMark.get(key)}</g>`;
  const marks = []; let on = false;
  for (let i = 0; i <= N; i++) { const a = i < N && bookKeys[i] === key; if (a !== on) { marks.push(`${pct(i)}{opacity:${a ? 1 : 0}}`); on = a; } }
  if (marks.length) css += `@keyframes b${n}{0%{opacity:0}${marks.join("")}}\n#bk${n}{animation:b${n} ${LOOP}s step-end infinite}\n`;
});
css = `svg *{animation-timing-function:linear}\n${css}@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;

// ---- SVG へ組み立てる ----
let svg = fs.readFileSync("character/output/character-full.svg", "utf8");
const strip = (s, name) => { // data-n=name の <g> を、閉じるところまで取り除く
  const a = s.indexOf(`<g data-n="${name}"`); if (a < 0) return s;
  let d = 0, i = a; const re = /<g[\s>]|<\/g>/g; re.lastIndex = a;
  for (let m; (m = re.exec(s)); ) { if (m[0].startsWith("</")) { d--; if (d === 0) { i = m.index + 4; break; } } else if (!s.slice(m.index, s.indexOf(">", m.index)).endsWith("/")) d++; }
  return s.slice(0, a) + s.slice(i);
};
svg = strip(strip(svg, "SnackSet"), "WriteSet");
const setAttr = (tag, k, v) => (tag.includes(` ${k}="`) ? tag.replace(new RegExp(` ${k}="[^"]*"`), ` ${k}="${v}"`) : tag.replace(/\/?>$/, (e) => ` ${k}="${v}"${e}`));
for (const name of [...names, ...Object.keys(SWAY)]) {
  const a = staticAttrs.get(name);
  svg = svg.replace(new RegExp(`<[a-z]+ [^>]*data-n="${name}"[^>]*>`), (tag) => {
    if (!a) return tag.replace(`data-n="${name}"`, `id="n-${name}" data-n="${name}"`);
    for (const [k, v] of Object.entries(a)) tag = setAttr(tag, k, v);
    return tag;
  });
}
svg = svg.replace('<g data-n="ReadBookBody"/>', `<g data-n="ReadBookBody">${bookDefs}</g>`);
svg = svg.replace(/^<svg [^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEWBOX}" role="img" aria-label="お嬢様">${STATIC !== undefined ? "" : `<style>${css}</style>`}`).replace(/ class="character"/, "");
fs.writeFileSync(OUT, svg);
console.log(`${OUT}: ${(svg.length / 1024).toFixed(0)} KB, 本の絵 ${keys.length} 枚`);
