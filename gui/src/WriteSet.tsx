// 書くの紙と羽根ペン(絵の座標 1024 四方に重ねる)。べた塗りの面だけ(輪郭線なし)。紙には 3 本の行が、ペンの動きに合わせて伸びる。
// 位置・濃さ・行の長さ・ペン先の位置は、姿勢の層(pose.ts の WritePose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。
// 紙は原点 = 紙の中心、ペンは原点 = ペン先(大きさは SvgCharacter.tsx で 3 倍にする)。
export function WriteSet() {
  return (
    <g data-n="WriteSet" opacity="0">
      <g data-n="WritePaper">
        <rect x="-78" y="-46" width="156" height="104" rx="8" fill="#d9c9a0" />
        <rect x="-78" y="-52" width="156" height="104" rx="8" fill="#fbf3dc" />
        <g data-n="WriteLines" fill="none" stroke="#4b3a7a" strokeWidth="5" strokeLinecap="round">
          <path data-n="WriteLine0" d="M-56 -26h108" pathLength="100" strokeDasharray="100 100" strokeDashoffset="100" />
          <path data-n="WriteLine1" d="M-56 -2h108" pathLength="100" strokeDasharray="100 100" strokeDashoffset="100" />
          <path data-n="WriteLine2" d="M-56 22h70" pathLength="100" strokeDasharray="100 100" strokeDashoffset="100" />
        </g>
      </g>
      <g data-n="WriteQuill">
        <path d="M10 -12Q30 -78 82 -112Q80 -52 30 -26Z" fill="#f6f1e7" />
        <path d="M12 -14Q40 -60 82 -112Q60 -60 30 -26Z" fill="#d6cbb4" />
        <path d="M2 -4L58 -70" stroke="#b9ae94" strokeWidth="5" strokeLinecap="round" />
        <path d="M0 0L5 -9L9 -4Z" fill="#26407e" />
      </g>
    </g>
  );
}
