// 金髪(お嬢様の縦ロール)。金一色のフラットな図形の重ね合わせ: 前髪は半円、縦ロールは、だんだん小さくなる台形3つ。
// 絵は 200x200 の座標で、`body` の子として描く(体の動きに付いていく)。
const GOLD = "#f6c445";
const SHADE = "#d99a1c"; // 分け目の1本だけ、少し暗い金

// 台形(上が広く、下が狭い)。cx=上辺の中心、y=上辺の高さ、h=高さ、top/bottom=上辺・下辺の幅、lean=下辺の中心を横へずらす量(巻きの向き)
const trapezoid = (cx: number, y: number, h: number, top: number, bottom: number, lean: number) =>
  `M${cx - top / 2} ${y}H${cx + top / 2}L${cx + lean + bottom / 2} ${y + h}H${cx + lean - bottom / 2}Z`;

// 縦ロール1本分(左側。中心 cx)。台形を3つ、上から順に、段差をつけて小さくしながら積む。
const DRILL = [
  { y: 86, h: 32, top: 46, bottom: 32, lean: 5 },
  { y: 116, h: 28, top: 36, bottom: 24, lean: 4 },
  { y: 142, h: 26, top: 26, bottom: 10, lean: 3 },
];
const drill = (cx: number) => DRILL.map((t) => trapezoid(cx, t.y, t.h, t.top, t.bottom, t.lean)).join("");

// 体(球)より手前、目より後ろに描く
export function HairFront() {
  return (
    <g fill={GOLD}>
      <path d="M24 90A76 76 0 0 1 176 90Z" />
      <path d="M112 16Q92 46 100 87" fill="none" stroke={SHADE} strokeWidth="4" strokeLinecap="round" />
      <path d={drill(16)} />
      <g transform="translate(200 0) scale(-1 1)"><path d={drill(16)} /></g>
    </g>
  );
}
