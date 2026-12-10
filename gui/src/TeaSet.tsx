// 紅茶のカップと受け皿(絵の座標 1024 四方に重ねる)。コバルトの磁器に、金のふち。
// 位置・傾き・大きさ・濃さは、姿勢の層(pose.ts の TeaPose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。
// 原点: 受け皿 = 皿の中心 / カップ = 底の中心(取っ手は左)。形のもとは docs/mock/tea-cup.html。
const BODY = "#4a6cb3", DARK = "#26407e", LIGHT = "#7a98d0", SHADE = "#3a5aa0", BAND = "#f3f6fc", GOLD = "#e6c46a";

export function TeaSet() {
  return (
    <g data-n="TeaSet" opacity="0">
      <g data-n="TeaSaucer">
        <ellipse cx="0" cy="14" rx="112" ry="22" fill={DARK} />
        <ellipse cx="0" cy="8" rx="112" ry="22" fill={BODY} stroke={GOLD} strokeWidth="3" />
        <ellipse cx="0" cy="5" rx="66" ry="12" fill={LIGHT} />
      </g>
      <g data-n="TeaCup">
        <g data-n="TeaSteam" fill="none" stroke="rgba(255,255,255,.75)" strokeWidth="6" strokeLinecap="round">
          <path d="M-18 -112q-14-22 0-40q14-18 0-36" />
          <path d="M22 -112q-14-22 0-40q14-18 0-36" />
        </g>
        <path d="M-52 -64h-18a26 26 0 0 0 0 52h22" fill="none" stroke={DARK} strokeWidth="16" strokeLinecap="round" />
        <path d="M-52 -64h-18a26 26 0 0 0 0 52h22" fill="none" stroke={BODY} strokeWidth="11" strokeLinecap="round" />
        <path d="M-62 -84h124v28a62 62 0 0 1-62 62a62 62 0 0 1-62-62z" fill={BODY} stroke={DARK} strokeWidth="3" transform="translate(0 -6) scale(1 .9) translate(0 8)" />
        <ellipse cx="0" cy="-2" rx="30" ry="6" fill={SHADE} />
        <ellipse cx="0" cy="-77" rx="56" ry="10" fill="#a8541f" />
        <ellipse cx="0" cy="-79" rx="46" ry="6" fill="#c97a36" />
        <ellipse cx="0" cy="-80" rx="62" ry="12" fill="none" stroke={GOLD} strokeWidth="4" />
        <path d="M-58 -50q58 14 116 0" fill="none" stroke={BAND} strokeWidth="7" strokeLinecap="round" />
        <path d="M-52 -34q52 12 104 0" fill="none" stroke={GOLD} strokeWidth="2.5" strokeLinecap="round" />
      </g>
    </g>
  );
}
