// おやつの皿とマカロン(絵の座標 1024 四方に重ねる)。皿は、お茶の受け皿と同じ形・同じ色。ピンクのマカロンを運び、2 口かじる。
// 位置・濃さ・かじった跡は、姿勢の層(pose.ts の SnackPose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。
// 形のもとは docs/mock/props.html。
const BODY = "#4a6cb3", DARK = "#26407e", LIGHT = "#7a98d0";

// スコーン 1 つ(原点 = 中心あたり)。輪郭線は使わず、べた塗りの面だけ(下の焼き色の影・クリームの層・上の丸み・ジャムかクリームの山・ハイライト)。上に載せる色(topping)だけ替える
function Scone({ topping, glint }: { topping: string; glint?: boolean }) {
  return (
    <>
      <rect x="-48" y="-2" width="96" height="40" rx="18" fill="#c9822f" />
      <rect x="-46" y="-10" width="92" height="16" rx="8" fill="#fff6e0" />
      <path d="M-48 -6Q-48 -50 0 -50Q48 -50 48 -6Z" fill="#f0b45c" />
      <ellipse cx="0" cy="-48" rx="24" ry="11" fill={topping} />
      {glint && <ellipse cx="-8" cy="-51" rx="8" ry="3.5" fill="#fff" opacity=".6" />}
      <ellipse cx="-24" cy="-26" rx="11" ry="6" fill="#fff" opacity=".45" transform="rotate(-25 -24 -26)" />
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
        <g transform="translate(48 -4) scale(.78)"><Scone topping="#fff6e0" /></g>
      </g>
      <g data-n="SnackMacaron"><g mask="url(#snack-bite)"><Scone topping="#d63a4a" glint /></g></g>
    </g>
  );
}
