// 調べるの虫めがね(絵の座標 1024 四方に重ねる)。べた塗りの面だけ(輪郭線なし)。持ち手は左下。画面の左の目(お嬢様の右の目)に押しあてる。
// 位置・大きさ・濃さは、姿勢の層(pose.ts の ResearchPose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。原点 = レンズの中心。
export function ResearchSet() {
  return (
    <g data-n="ResearchSet" opacity="0">
      <g data-n="ResearchGlass">
        <path d="M-68 68L-150 150" stroke="#9a6b2a" strokeWidth="26" strokeLinecap="round" />
        <circle r="92" fill="rgba(210,235,255,.14)" />
        <path fillRule="evenodd" d="M-100 0a100 100 0 1 0 200 0a100 100 0 1 0 -200 0ZM-84 0a84 84 0 1 1 168 0a84 84 0 1 1 -168 0Z" fill="#e8b73c" />
        <path d="M-52 -30A62 62 0 0 1 -22 -58" fill="none" stroke="#fff" strokeOpacity=".8" strokeWidth="11" strokeLinecap="round" />
      </g>
    </g>
  );
}
