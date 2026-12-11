// おやつの皿とマカロン(絵の座標 1024 四方に重ねる)。皿は、お茶の受け皿と同じ形・同じ色。ピンクのマカロンを運び、2 口かじる。
// 位置・濃さ・かじった跡は、姿勢の層(pose.ts の SnackPose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。
// 形のもとは docs/mock/props.html。
const BODY = "#4a6cb3", DARK = "#26407e", LIGHT = "#7a98d0";

// マカロン 1 つ(原点 = 中心)。輪郭線は使わず、べた塗りの面だけ(上の殻・下の殻の影・クリーム・ハイライト)。色だけ替える
function Macaron({ color, shade }: { color: string; shade: string }) {
  return (
    <>
      <rect x="-38" y="2" width="76" height="24" rx="12" fill={shade} />
      <rect x="-36" y="-8" width="72" height="16" rx="8" fill="#fff3dc" />
      <path d="M-38 -4Q-38 -34 0 -34Q38 -34 38 -4Z" fill={color} />
      <path d="M-38 -4H38V0H-38Z" fill={shade} opacity=".35" />
      <ellipse cx="-17" cy="-21" rx="9" ry="5" fill="#fff" opacity=".6" transform="rotate(-20 -17 -21)" />
    </>
  );
}

export function SnackSet() {
  return (
    <g data-n="SnackSet" opacity="0">
      <defs>
        <mask id="snack-bite" maskUnits="userSpaceOnUse" x="-50" y="-40" width="100" height="80">
          <rect x="-50" y="-40" width="100" height="80" fill="#fff" />
          <circle data-n="SnackBite1" cx="-40" cy="-8" r="0" fill="#000" />
          <circle data-n="SnackBite2" cx="-34" cy="10" r="0" fill="#000" />
        </mask>
      </defs>
      <g data-n="SnackPlate">
        <ellipse cx="0" cy="14" rx="112" ry="22" fill={DARK} />
        <ellipse cx="0" cy="8" rx="112" ry="22" fill={BODY} />
        <ellipse cx="0" cy="5" rx="66" ry="12" fill={LIGHT} />
        <g transform="translate(-40 -2)"><Macaron color="#f6f1e7" shade="#d6cbb4" /></g>
        <g transform="translate(40 -2)"><Macaron color="#8fdc5a" shade="#5fb034" /></g>
      </g>
      <g data-n="SnackMacaron"><g mask="url(#snack-bite)"><Macaron color="#ff8fb1" shade="#e0608c" /></g></g>
    </g>
  );
}
