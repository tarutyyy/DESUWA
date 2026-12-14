import { useId } from "react";
import { handAngles } from "./clock.ts";
import { timeOfDay } from "./roomTime.ts";
import type { TimeOfDay } from "./roomTime.ts";

// ホーム画面の背景「お嬢様の部屋」。正は docs/design/room/background-*.svg(座標・色・重なり順は、そのまま移した)。
// 形は 3 つの時間帯で共通。違うのは、色の表(PALETTE)と、太陽・月・星だけ。
// date は、親が 1 分ごとなどに渡す(この部品は時計を持たない)。swinging は、古時計の振り子を揺らすか(つながっている間だけ)。

type Palette = {
  wall: string; floor: string; frame: string;
  sky: [string, string, string, string]; // 窓の外の空(上から 4 段)
  lawn: string; tree: string; treeShade: string; road: string; fountain: string; fountainHi: string; water: string;
  plank: string; maroon: string; maroonShade: string; gold: string; shadow: string;
  clock: string; clockHi: string; clockInner: string; face: string; ink: string;
};

const PALETTE: Record<TimeOfDay, Palette> = {
  evening: {
    wall: "#7f93bd", floor: "#4e3034", frame: "#f6ead2", sky: ["#6f74a6", "#9d82a4", "#d9988f", "#f3bd8d"],
    lawn: "#8a8566", tree: "#59634f", treeShade: "#414f45", road: "#c3a692", fountain: "#98848f", fountainHi: "#bba4a9", water: "#e6eef5",
    plank: "#3b2227", maroon: "#a83c58", maroonShade: "#8a2f49", gold: "#e8bc62", shadow: "#140b0e",
    clock: "#8a5139", clockHi: "#a86a47", clockInner: "#2b1a1a", face: "#fbf3e2", ink: "#2b1a22",
  },
  day: {
    wall: "#8e9fc1", floor: "#634848", frame: "#f7ebd3", sky: ["#8fbbdb", "#a6cbe2", "#bfdbe8", "#d8eae8"],
    lawn: "#a9bd8c", tree: "#628c6c", treeShade: "#4a785a", road: "#e6dcc4", fountain: "#cfc5b2", fountainHi: "#f0e9d8", water: "#e6eef5",
    plank: "#533b3d", maroon: "#b25268", maroonShade: "#98475b", gold: "#e9bf69", shadow: "#140b0e",
    clock: "#915b43", clockHi: "#ad7250", clockInner: "#2b1a1a", face: "#fbf3e2", ink: "#2b1a22",
  },
  night: {
    wall: "#556285", floor: "#372632", frame: "#beb6aa", sky: ["#151a3c", "#1d2449", "#263057", "#313c66"],
    lawn: "#243f4b", tree: "#152c38", treeShade: "#0f212d", road: "#39416a", fountain: "#474f78", fountainHi: "#626a94", water: "#e6eef5",
    plank: "#2c1e2b", maroon: "#6d2e48", maroonShade: "#5b263f", gold: "#b39356", shadow: "#140b0e",
    clock: "#6d4337", clockHi: "#835641", clockInner: "#2b1a1a", face: "#c2bcb6", ink: "#2b1a22",
  },
};

// 床の色。画面の下の余白(ホームバーの安全領域など、部屋が届かない所)を、この色で塗る(Home.tsx)。
export const floorColor = (date: Date): string => PALETTE[timeOfDay(date)].floor;

const BAYS = [50, 146, 242]; // 窓 3 つの左端(幅 101)
const SUN = { evening: { cy: 306, fill: "#ffdc8f" }, day: { cy: 180, fill: "#fff3c4" } } as const;
const MOON = { fill: "#f4eaca", star: "#e9e6f5" };
const STARS: [number, number][] = [[96, 150], [120, 240], [172, 140], [286, 270], [300, 160], [150, 300], [268, 120]];

// 庭の木(三角)。[y, 半幅, 先端の y, x の並び, 影を描くか]。奥の列は小さく、影なし。
const TREE_ROWS: [number, number, number, number[], boolean][] = [
  [362, 10.5, 332, Array.from({ length: 17 }, (_, k) => 44 + 19 * k), false],
  [372, 3.92, 355.104, [252, 140, 226.8, 165.2], true],
  [386, 5.88, 361.656, [280, 112, 242.2, 149.8], true],
  [404, 8.4, 370.08, [316, 76, 262, 130], true],
  [428, 11.76, 381.312, [364, 28, 288.4, 103.6], true],
  [458, 15.96, 395.352, [424, -32, 321.4, 70.6], true],
  [498, 21.56, 414.072, [504, -112, 365.4, 26.6], true],
];

const BALUSTERS = Array.from({ length: 15 }, (_, k) => 48 + 19 * k);
const PLANK_XS = Array.from({ length: 11 }, (_, k) => -14 + 42 * k); // 床の板目は、(196, 344) に集まる
const plankEnd = (x: number) => 196 + (x - 196) * ((852 - 344) / (560 - 344));
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function Room({ date, swinging = false }: { date: Date; swinging?: boolean }) {
  const tod = timeOfDay(date);
  const p = PALETTE[tod];
  const { hour, minute } = handAngles(date);
  const clipId = `bays-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const sun = tod === "night" ? null : SUN[tod];
  return (
    <svg className="room" viewBox="0 0 393 852" preserveAspectRatio="xMidYMin slice" aria-hidden="true" data-time={tod}>
      <rect width="393" height="852" fill={p.wall} />
      <rect y="556" width="393" height="296" fill={p.floor} />
      {/* 窓(丸いアーチ) 3 つ。枠 */}
      {BAYS.map((x) => <path key={x} d={`M${x} 552V124A50.5 50.5 0 0 1 ${x + 101} 124V552Z`} fill={p.frame} />)}
      <clipPath id={clipId}>
        {BAYS.map((x) => <path key={x} d={`M${x + 8} 546V124A42.5 42.5 0 0 1 ${x + 93} 124V546Z`} />)}
      </clipPath>
      {/* 窓の外: 空 → 庭 → バルコニーの手すり */}
      <g clipPath={`url(#${clipId})`}>
        <rect y="60" width="393" height="74" fill={p.sky[0]} />
        <rect y="132" width="393" height="74" fill={p.sky[1]} />
        <rect y="204" width="393" height="74" fill={p.sky[2]} />
        <rect y="276" width="393" height="110" fill={p.sky[3]} />
        {sun && <circle cx="218" cy={sun.cy} r="20" fill={sun.fill} />}
        {tod === "night" && (
          <>
            <circle cx="218" cy="190" r="18" fill={MOON.fill} />
            <circle cx="226" cy="184" r="16" fill={p.sky[1]} />
            {STARS.map(([cx, cy]) => <circle key={`${cx},${cy}`} cx={cx} cy={cy} r="1.8" fill={MOON.star} />)}
          </>
        )}
        <rect x="40" y="354" width="313" height="206" fill={p.lawn} />
        {TREE_ROWS.flatMap(([y, hw, top, xs, shadow]) => xs.map((x) => {
          const s = hw * 0.14;
          return (
            <g key={`${x},${y}`}>
              {shadow && <ellipse cx={x} cy={y} rx={r3(hw * 1.2)} ry={r3(hw * 0.32)} fill={p.treeShade} opacity=".35" />}
              <path d={`M${r3(x - hw)} ${y}L${r3(x - s)} ${r3(top + 5)}Q${x} ${top} ${r3(x + s)} ${r3(top + 5)}L${r3(x + hw)} ${y}Q${x} ${r3(y + hw * 0.24)} ${r3(x - hw)} ${y}Z`} fill={p.tree} />
              <path d={`M${x} ${r3(top + 1.5)}Q${r3(x + hw * 0.07)} ${top + 2} ${r3(x + s)} ${r3(top + 5)}L${r3(x + hw)} ${y}L${x} ${r3(y + hw * 0.12)}Z`} fill={p.treeShade} />
            </g>
          );
        }))}
        {/* 馬車道(噴水を回る) */}
        <path d="M190 362H202L208 402H184Z" fill={p.road} />
        <ellipse cx="196" cy="434" rx="82" ry="35" fill={p.road} />
        <path d="M166 462Q160 500 140 560H252Q232 500 226 462Z" fill={p.road} />
        <ellipse cx="196" cy="434" rx="49" ry="19" fill={p.lawn} />
        <path d="M194 363L192 400C150 405 130 418 130 434C130 449 152 458 176 463Q174 505 164 560" fill="none" stroke={p.treeShade} strokeWidth="1.6" strokeLinecap="round" opacity=".35" />
        <path d="M198 363L200 400C242 405 262 418 262 434C262 449 240 458 216 463Q218 505 228 560" fill="none" stroke={p.treeShade} strokeWidth="1.6" strokeLinecap="round" opacity=".35" />
        {/* 噴水 */}
        <ellipse cx="196" cy="438" rx="32" ry="10" fill={p.fountain} />
        <ellipse cx="196" cy="435" rx="32" ry="10" fill={p.fountainHi} />
        <ellipse cx="196" cy="435" rx="26" ry="7" fill={p.fountain} />
        <rect x="193" y="407" width="7" height="29" fill={p.fountainHi} />
        <ellipse cx="196" cy="408" rx="14" ry="4.5" fill={p.fountainHi} />
        <g fill="none" stroke={p.water} strokeWidth="2.2" strokeLinecap="round" opacity=".9">
          <path d="M196 397Q180 390 181 431" />
          <path d="M196 397Q212 390 211 431" />
          <path d="M196 397V386" />
        </g>
        {/* バルコニーの手すり */}
        <rect x="40" y="522" width="313" height="30" fill={p.fountain} />
        <rect x="40" y="470" width="313" height="11" rx="3" fill={p.fountainHi} />
        <rect x="40" y="516" width="313" height="10" rx="3" fill={p.fountainHi} />
        {BALUSTERS.map((x) => <path key={x} d={`M${x} 481h8q-3 9 1 16q6 9 0 19h-10q-6-10 0-19q4-7 1-16z`} fill={p.fountainHi} />)}
      </g>
      {/* 窓の桟と、上の扇形 */}
      {BAYS.map((x) => (
        <g key={x} fill={p.frame}>
          <rect x={x + 49} y="124" width="3" height="422" />
          <rect x={x + 8} y="220" width="85" height="3" />
          <rect x={x + 8} y="332" width="85" height="3" />
          <rect x={x + 8} y="124" width="85" height="3" />
          <g stroke={p.frame} strokeWidth="2">
            <line x1={x + 50.5} y1="124" x2={x + 80.6} y2="93.9" />
            <line x1={x + 50.5} y1="124" x2={x + 50.5} y2="81.5" />
            <line x1={x + 50.5} y1="124" x2={x + 20.4} y2="93.9" />
          </g>
        </g>
      ))}
      <rect y="546" width="393" height="14" fill={p.frame} />
      {/* 床: 板目 */}
      <g stroke={p.plank} strokeWidth="2">
        {PLANK_XS.map((x) => <line key={x} x1={x} y1="560" x2={r3(plankEnd(x))} y2="852" />)}
      </g>
      {/* 窓の両端だけの、カーテンと金のレール */}
      <path d="M50 66H94C91 220 74 330 68 410C75 460 82 500 83 556H50Z" fill={p.maroon} />
      <path d="M50 66H66C66 230 61 330 57 410C61 460 63 500 63 556H50Z" fill={p.maroonShade} />
      <rect x="46" y="404" width="28" height="12" rx="6" fill={p.gold} />
      <path d="M343 66H299C302 220 319 330 325 410C318 460 311 500 310 556H343Z" fill={p.maroon} />
      <path d="M343 66H327C327 230 332 330 336 410C332 460 330 500 330 556H343Z" fill={p.maroonShade} />
      <rect x="319" y="404" width="28" height="12" rx="6" fill={p.gold} />
      <rect x="40" y="56" width="313" height="16" rx="8" fill={p.gold} />
      {/* カーペット(遠近の台形)。飾りは金の細い線 1 本 */}
      <path d="M88.7 620L303.3 620L379.6 816L12.4 816Z" fill={p.maroon} />
      <path d="M98 632L294 632L351.8 802L40.2 802Z" fill="none" stroke={p.gold} strokeWidth="3" opacity=".85" />
      {/* 古時計(窓の手前) */}
      <ellipse cx="50" cy="601" rx="48" ry="8" fill={p.shadow} opacity=".4" />
      <path d="M11 318V266Q11 228 50 228Q89 228 89 266V318Z" fill={p.clock} />
      <rect x="10" y="314" width="80" height="12" rx="5" fill={p.clockHi} />
      <rect x="21" y="322" width="58" height="212" fill={p.clock} />
      <rect x="32" y="340" width="36" height="174" rx="18" fill={p.clockInner} />
      <g className="pend" data-swing={swinging}>
        <rect x="48.5" y="346" width="3" height="134" rx="1.5" fill={p.gold} />
        <circle cx="50" cy="486" r="8" fill={p.gold} />
      </g>
      <rect x="14" y="526" width="72" height="72" rx="8" fill={p.clock} />
      <rect x="14" y="526" width="72" height="10" rx="5" fill={p.clockHi} />
      <circle cx="50" cy="274" r="32" fill={p.face} />
      <circle cx="50" cy="249" r="2.4" fill={p.ink} />
      <circle cx="75" cy="274" r="2.4" fill={p.ink} />
      <circle cx="50" cy="299" r="2.4" fill={p.ink} />
      <circle cx="25" cy="274" r="2.4" fill={p.ink} />
      {/* 針は真上向きの線を、中心 (50, 274) で回す(15 分きざみ) */}
      <line x1="50" y1="274" x2="50" y2="259" stroke={p.ink} strokeWidth="6" strokeLinecap="round" transform={`rotate(${hour} 50 274)`} />
      <line x1="50" y1="274" x2="50" y2="251" stroke={p.ink} strokeWidth="4" strokeLinecap="round" transform={`rotate(${minute} 50 274)`} />
      <circle cx="50" cy="274" r="4" fill={p.ink} />
    </svg>
  );
}
