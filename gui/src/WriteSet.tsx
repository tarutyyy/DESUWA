// 書くの紙と羽根ペン(絵の座標 1024 四方に重ねる)。紙には 3 本の行が、ペンの動きに合わせて伸びる。
// 位置・濃さ・行の長さ・ペン先の位置は、姿勢の層(pose.ts の WritePose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。
// 形のもとは docs/mock/props.html。紙は原点 = 紙の中心、ペンは原点 = ペン先。
export function WriteSet() {
  return (
    <g data-n="WriteSet" opacity="0">
      <g data-n="WritePaper">
        <rect x="-78" y="-52" width="156" height="104" rx="6" fill="#f6ecd2" stroke="#c9b27a" strokeWidth="3" />
        <g data-n="WriteLines" fill="none" stroke="#3a2a58" strokeWidth="4" strokeLinecap="round">
          <path data-n="WriteLine0" d="M-56 -26h108" pathLength="100" strokeDasharray="100 100" strokeDashoffset="100" />
          <path data-n="WriteLine1" d="M-56 -2h108" pathLength="100" strokeDasharray="100 100" strokeDashoffset="100" />
          <path data-n="WriteLine2" d="M-56 22h70" pathLength="100" strokeDasharray="100 100" strokeDashoffset="100" />
        </g>
      </g>
      <g data-n="WriteQuill">
        <path d="M2 -4L58 -70" stroke="#f3f0e4" strokeWidth="5" strokeLinecap="round" />
        <path d="M10 -12Q30 -78 82 -112Q80 -52 30 -26Z" fill="#f3f0e4" stroke="#b9ae94" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M26 -34Q50 -64 70 -96" fill="none" stroke="#b9ae94" strokeWidth="2" />
        <path d="M0 0L5 -9L9 -4Z" fill="#26407e" />
      </g>
    </g>
  );
}
