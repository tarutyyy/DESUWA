// 調べるの虫めがねと紙(絵の座標 1024 四方に重ねる)。虫めがねは金の縁、紙は薄い黄色に罫線。
// 位置・傾き・濃さは、姿勢の層(pose.ts の ResearchPose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。
// 形のもとは docs/mock/props.html。紙は原点 = 紙の中心、虫めがねは原点 = レンズの中心。
export function ResearchSet() {
  return (
    <g data-n="ResearchSet" opacity="0">
      <g data-n="ResearchPaper">
        <rect x="-78" y="-52" width="156" height="104" rx="6" fill="#f6ecd2" stroke="#c9b27a" strokeWidth="3" />
        <path d="M-56 -28h112M-56 -8h96M-56 12h112M-56 32h70" fill="none" stroke="#a58f5a" strokeWidth="4" strokeLinecap="round" opacity=".75" />
      </g>
      <g data-n="ResearchGlass">
        <path d="M31 31L84 84" stroke="#7b5a26" strokeWidth="15" strokeLinecap="round" />
        <path d="M31 31L84 84" stroke="#b4863a" strokeWidth="9" strokeLinecap="round" />
        <circle r="46" fill="rgba(210,235,255,.28)" stroke="#6b4f1f" strokeWidth="12" />
        <circle r="46" fill="none" stroke="#e6c46a" strokeWidth="7" />
        <path d="M-26 -14A30 30 0 0 1 -10 -30" fill="none" stroke="rgba(255,255,255,.85)" strokeWidth="6" strokeLinecap="round" />
      </g>
    </g>
  );
}
