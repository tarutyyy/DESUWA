// 読書の本の形(絵の座標 1024 四方に重ねる)。DOM なしの関数だけ(試験できる)。
// 本は、上から見た平面(x = 画面の右、z = こちら)に、立体として組み、斜め上(pitch)から見た絵に直している。
// お嬢様→こちらを 12 時としたとき、背は 11 時の線の上に垂直に立つ。太い背から、表紙・背表紙が、垂直にお嬢様のほうへ伸びる。
// 閉じているとき、表紙と背表紙は平行。開くと、表紙がこちらへ振れて、2 枚のあいだに紙の上の縁(弧)が見える。
// 形のもとは docs/mock/reading-book.html。位置・開き・めくりは、姿勢の層(pose.ts の ReadPose)が毎コマ決める。
const RAD = Math.PI / 180;
export const BOOK_HEIGHT = 180, BOOK_LENGTH = 132, BOOK_COVER = 6; // 本の高さ・表紙の長さ・表紙の厚み
export const BOOK_THICK = 44; // 背の太さ(とじ目の幅)
export const BOOK_PITCH = 25; // 斜め上から見る角度(度)
export const BOOK_OPEN = 90; // 開いたときの、表紙と背表紙のなす角(度)
const RAY_DEG = 30; // 背が立つ線: お嬢様から見て 11 時(12 時から 30°)
const GROUND: [number, number] = [509, 637], DIST = 362; // 地面の基準点と、そこから背までの距離
const RAY: [number, number] = [Math.sin(RAY_DEG * RAD), Math.cos(RAY_DEG * RAD)]; // (x, z)
const SIDE: [number, number] = [-RAY[1], RAY[0]]; // 背の幅の方向(線に直交)
// 背(とじ目の中心)の、絵の上の位置
export const BOOK_ORIGIN: [number, number] = [GROUND[0] + RAY[0] * DIST, GROUND[1] + RAY[1] * DIST * Math.sin(BOOK_PITCH * RAD)];

const GOLD = "#e6c46a", RED = "#8a2432", RED2 = "#6e1b27", EDGE = "#4a121b";
type V3 = [number, number, number];
type Group = "back" | "sides" | "top" | "leaf" | "spine" | "front";
type Face = { d: number; pts: [number, number][]; fill: string; stroke: string };
const n2 = (x: number) => String(Math.round(x * 100) / 100);

function shade(hex: string, f: number): string {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return `rgb(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)})`;
}

// 本の絵(SVG の中身)。openDeg = 表紙と背表紙のなす角(度)。flip = めくっている1枚の位置(0〜1)。null でめくらない。
export function bookMarkup(openDeg: number, flip: number | null): string {
  const P = BOOK_PITCH * RAD, cp = Math.cos(P), sp = Math.sin(P);
  const scr = (p: V3): [number, number] => [p[0], -(p[1] * cp - p[2] * sp)];
  const dep = (p: V3) => p[2] * cp + p[1] * sp;
  const cam: V3 = [0, sp, cp];
  const L: V3 = (() => { const v: V3 = [-0.35, 0.75, 0.55], m = Math.hypot(...v); return [v[0] / m, v[1] / m, v[2] / m]; })();
  const T2 = BOOK_THICK / 2, H2 = BOOK_HEIGHT / 2, R = BOOK_LENGTH, TT = BOOK_COVER;
  const tb = Math.atan2(-RAY[1], -RAY[0]), tf = tb - openDeg * RAD; // 背表紙・表紙の向き(閉じているときは、どちらもお嬢様のほうへ)
  const Fh: V3 = [SIDE[0] * T2, 0, SIDE[1] * T2], Bh: V3 = [-SIDE[0] * T2, 0, -SIDE[1] * T2]; // 表紙側・背表紙側のとじ目
  const groups: Record<Group, Face[]> = { back: [], sides: [], top: [], leaf: [], spine: [], front: [] };
  const add = (g: Group, pts: V3[], nrm: V3, fill: string, stroke: string, bias = 0) => {
    if (nrm[0] * cam[0] + nrm[1] * cam[1] + nrm[2] * cam[2] <= 0) return; // こちらを向いていない面は描かない
    const d = pts.reduce((s, p) => s + dep(p), 0) / pts.length + bias;
    const lit = 0.6 + 0.4 * Math.max(0, nrm[0] * L[0] + nrm[1] * L[1] + nrm[2] * L[2]);
    groups[g].push({ d, pts: pts.map(scr), fill: fill.startsWith("#") ? shade(fill, lit) : fill, stroke });
  };
  function slab(g: Group, th: number, hinge: V3, sgn: 1 | -1, title: boolean) {
    const e: V3 = [Math.cos(th), 0, Math.sin(th)], np: V3 = [-Math.sin(th), 0, Math.cos(th)];
    const o: V3 = sgn > 0 ? np : [-np[0], 0, -np[2]]; // 外の面の向き(閉じたとき、表紙は +SIDE 側・背表紙は -SIDE 側)
    const pt = (u: number, h: number, w: number): V3 => [hinge[0] + e[0] * u + o[0] * w, h, hinge[2] + e[2] * u + o[2] * w];
    add(g, [pt(0, -H2, TT), pt(R, -H2, TT), pt(R, H2, TT), pt(0, H2, TT)], o, RED, EDGE);
    add(g, [pt(0, H2, 0), pt(R, H2, 0), pt(R, H2, TT), pt(0, H2, TT)], [0, 1, 0], RED2, EDGE);
    add(g, [pt(R, -H2, 0), pt(R, -H2, TT), pt(R, H2, TT), pt(R, H2, 0)], e, RED2, EDGE);
    const put = (pts: V3[], fill: string, stroke: string) => add(g, pts, o, fill, stroke, 0.05);
    const q = (u: number, h: number) => pt(u, h, TT + 0.2);
    put([q(14, -H2 + 14), q(R - 14, -H2 + 14), q(R - 14, H2 - 14), q(14, H2 - 14), q(14, -H2 + 14)], "none", GOLD);
    if (title) { // 表紙: 金の題の札と、ひし形
      put([q(30, 20), q(R - 30, 20), q(R - 30, 54), q(30, 54)], GOLD, GOLD);
      put([q(40, 31), q(R - 50, 31)], "none", RED); put([q(40, 42), q(R - 72, 42)], "none", RED);
      put([q(R / 2, -22), q(R / 2 + 10, -33), q(R / 2, -44), q(R / 2 - 10, -33)], "none", GOLD);
    }
    return { o, pt };
  }
  slab("back", tb, Bh, -1, false);
  slab("front", tf, Fh, 1, true);
  // 太い背: 2 枚の表紙の外の面を、とじ目でつなぐ平らな板
  const sF: V3 = [Fh[0] + SIDE[0] * TT, 0, Fh[2] + SIDE[1] * TT], sB: V3 = [Bh[0] - SIDE[0] * TT, 0, Bh[2] - SIDE[1] * TT];
  const sq = (u: number, h: number): V3 => [sB[0] + (sF[0] - sB[0]) * u, h, sB[2] + (sF[2] - sB[2]) * u];
  const spineN: V3 = [RAY[0], 0, RAY[1]];
  add("spine", [sq(0, -H2), sq(1, -H2), sq(1, H2), sq(0, H2)], spineN, RED, EDGE);
  for (const h of [-66, -58, 58, 66]) add("spine", [sq(0.08, h), sq(0.92, h)], spineN, "none", GOLD, 0.05);
  add("spine", [sq(0.2, -36), sq(0.8, -36), sq(0.8, 36), sq(0.2, 36), sq(0.2, -36)], spineN, "none", GOLD, 0.05);
  add("spine", [sq(0.3, -14), sq(0.7, -14), sq(0.7, 14), sq(0.3, 14)], spineN, GOLD, GOLD, 0.05);
  // 紙: 表紙と背表紙のあいだの扇(上の縁)と、小口の面
  const N = 14, Rp = R - 6, pyT = H2 - 4, pyB = -H2 + 4;
  const closed = openDeg <= 0.01;
  const lam = (a: number) => (closed ? 0.5 : (a - tf) / (tb - tf));
  const Pt = (a: number, y: number, r: number): V3 => { const l = lam(a); return [Fh[0] + (Bh[0] - Fh[0]) * l + Math.cos(a) * r, y, Fh[2] + (Bh[2] - Fh[2]) * l + Math.sin(a) * r]; };
  const ang = Array.from({ length: N + 1 }, (_, i) => tf + (tb - tf) * i / N);
  const topPts: V3[] = [[Fh[0], pyT, Fh[2]], [Bh[0], pyT, Bh[2]], ...[...ang].reverse().map((a) => Pt(a, pyT, Rp))];
  add("top", topPts, [0, 1, 0], "#fffaf0", "#d8cdb8");
  for (let i = 1; i < N; i++) add("top", [[Fh[0] + (Bh[0] - Fh[0]) * i / N, pyT, Fh[2] + (Bh[2] - Fh[2]) * i / N], Pt(ang[i]!, pyT, Rp)], [0, 1, 0], "none", "#d9ccb2", 0.05);
  for (let i = 0; i < N; i++) {
    const a0 = ang[i]!, a1 = ang[i + 1]!, am = (a0 + a1) / 2;
    add("sides", [Pt(a0, pyB, Rp), Pt(a1, pyB, Rp), Pt(a1, pyT, Rp), Pt(a0, pyT, Rp)], [Math.cos(am), 0, Math.sin(am)], "#efe4cf", "#d9ccb2");
  }
  if (flip !== null) { // 1 ページめくる: 立ち上がった 1 枚の紙が、弧の上を走る
    const lt = tf + (tb - tf) * flip, la = Pt(lt, pyT, Rp), lb = Pt(lt, pyB, Rp);
    const c0: V3 = [Fh[0] + (Bh[0] - Fh[0]) * flip, pyB, Fh[2] + (Bh[2] - Fh[2]) * flip], c1: V3 = [c0[0], pyT, c0[2]];
    const ln: V3 = [-Math.sin(lt), 0, Math.cos(lt)];
    add("leaf", [c0, lb, la, c1], ln, "#fffdf7", "#d8cdb8");
    add("leaf", [c0, lb, la, c1], [-ln[0], 0, -ln[2]], "#f6ecd8", "#d8cdb8");
  }
  let out = "";
  for (const g of ["back", "sides", "top", "leaf", "spine", "front"] as const) {
    for (const f of groups[g].sort((a, b) => a.d - b.d)) {
      const d = "M" + f.pts.map((p) => `${n2(p[0])} ${n2(p[1])}`).join("L") + (f.fill === "none" ? "" : "Z");
      out += `<path d="${d}" fill="${f.fill}" stroke="${f.stroke}" stroke-width="${f.fill === "none" ? 2.2 : 1.6}" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
  }
  return out;
}
