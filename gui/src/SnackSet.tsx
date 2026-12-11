// おやつの皿とマカロン(絵の座標 1024 四方に重ねる)。皿は、お茶の受け皿と同じ形・同じ色。ピンクのマカロンを運び、2 口かじる。
// 位置・濃さ・かじった跡は、姿勢の層(pose.ts の SnackPose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。
// 形のもとは docs/mock/props.html。
const BODY = "#4a6cb3", DARK = "#26407e", LIGHT = "#7a98d0", GOLD = "#e6c46a";

// マカロン 1 つ(原点 = 中心)。色だけ替える
function Macaron({ color }: { color: string }) {
  return (
    <>
      <path d="M-32 -2Q-32 -22 0 -22Q32 -22 32 -2Z" fill={color} stroke="rgba(0,0,0,.18)" strokeWidth="2" />
      <rect x="-30" y="-2" width="60" height="7" rx="3.5" fill="#fff6e6" />
      <path d="M-32 5L32 5Q32 20 0 20Q-32 20 -32 5Z" fill={color} stroke="rgba(0,0,0,.18)" strokeWidth="2" />
      <path d="M-18 -15Q-8 -19 2 -18" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="4" strokeLinecap="round" />
    </>
  );
}

export function SnackSet() {
  return (
    <g data-n="SnackSet" opacity="0">
      <defs>
        <mask id="snack-bite" maskUnits="userSpaceOnUse" x="-50" y="-40" width="100" height="80">
          <rect x="-50" y="-40" width="100" height="80" fill="#fff" />
          <circle data-n="SnackBite1" cx="-36" cy="-8" r="0" fill="#000" />
          <circle data-n="SnackBite2" cx="-31" cy="9" r="0" fill="#000" />
        </mask>
      </defs>
      <g data-n="SnackPlate">
        <ellipse cx="0" cy="14" rx="112" ry="22" fill={DARK} />
        <ellipse cx="0" cy="8" rx="112" ry="22" fill={BODY} stroke={GOLD} strokeWidth="3" />
        <ellipse cx="0" cy="5" rx="66" ry="12" fill={LIGHT} />
        <g transform="translate(-34 -2)"><Macaron color="#f3f0e4" /></g>
        <g transform="translate(34 -2)"><Macaron color="#a8d28d" /></g>
      </g>
      <g data-n="SnackMacaron"><g mask="url(#snack-bite)"><Macaron color="#f2a3b8" /></g></g>
    </g>
  );
}
