// おやつの皿とマカロン(絵の座標 1024 四方に重ねる)。皿は、お茶の受け皿と同じ形・同じ色。ピンクのマカロンを運び、2 口かじる。
// 位置・濃さ・かじった跡は、姿勢の層(pose.ts の SnackPose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。
// 形のもとは docs/mock/props.html。
const BODY = "#4a6cb3", DARK = "#26407e", LIGHT = "#7a98d0";

// マカロン 1 つ(原点 = 中心あたり)。輪郭線は使わず、べた塗りの面だけ(下の殻の影の面・白いクリーム・上の殻・ハイライト)。色だけ替える
function Macaron({ color, shade }: { color: string; shade: string }) {
  return (
    <>
      <rect x="-48" y="-2" width="96" height="40" rx="20" fill={shade} />
      <rect x="-46" y="-12" width="92" height="22" rx="11" fill="#fff" />
      <path d="M-48 -8Q-48 -52 0 -52Q48 -52 48 -8Z" fill={color} />
      <ellipse cx="-22" cy="-32" rx="12" ry="7" fill="#fff" opacity=".7" transform="rotate(-22 -22 -32)" />
    </>
  );
}

export function SnackSet() {
  return (
    <g data-n="SnackSet" opacity="0">
      <defs>
        <mask id="snack-bite" maskUnits="userSpaceOnUse" x="-64" y="-64" width="128" height="112">
          <rect x="-64" y="-64" width="128" height="112" fill="#fff" />
          <circle data-n="SnackBite1" cx="-50" cy="-16" r="0" fill="#000" />
          <circle data-n="SnackBite2" cx="-46" cy="14" r="0" fill="#000" />
        </mask>
      </defs>
      <g data-n="SnackPlate">
        <ellipse cx="0" cy="14" rx="112" ry="22" fill={DARK} />
        <ellipse cx="0" cy="8" rx="112" ry="22" fill={BODY} />
        <ellipse cx="0" cy="5" rx="66" ry="12" fill={LIGHT} />
                <g transform="translate(46 -4) scale(.8)"><Macaron color="#8fdc5a" shade="#4fa326" /></g>
      </g>
      <g data-n="SnackMacaron"><g mask="url(#snack-bite)"><Macaron color="#ff7fa6" shade="#d6486f" /></g></g>
    </g>
  );
}
