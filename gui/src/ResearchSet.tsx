// 調べるの虫めがね(絵の座標 1024 四方に重ねる)。持ち手は左下。画面の左の目(お嬢様の右の目)に押しあてる。
// 位置・大きさ・濃さは、姿勢の層(pose.ts の ResearchPose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。原点 = レンズの中心。
export function ResearchSet() {
  return (
    <g data-n="ResearchSet" opacity="0">
      <g data-n="ResearchGlass">
        <path d="M-52 52L-122 122" stroke="#7b5a26" strokeWidth="24" strokeLinecap="round" />
        <path d="M-52 52L-122 122" stroke="#b4863a" strokeWidth="14" strokeLinecap="round" />
        <circle r="70" fill="rgba(210,235,255,.28)" stroke="#6b4f1f" strokeWidth="18" />
        <circle r="70" fill="none" stroke="#e6c46a" strokeWidth="11" />
        <path d="M-40 -22A46 46 0 0 1 -16 -46" fill="none" stroke="rgba(255,255,255,.85)" strokeWidth="9" strokeLinecap="round" />
      </g>
    </g>
  );
}
