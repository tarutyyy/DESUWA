import { handAngles } from "./clock.ts";

// 屋敷の部屋(仮の絵)。窓・カーテン・絵・古時計(おおまかな時刻を 15 分きざみで出す)。本物の背景は、絵の制作で差し替える。
// date は、親が 1 分ごとなどに渡す(この部品は時計を持たない)。
export function Room({ date }: { date: Date }) {
  const { hour, minute } = handAngles(date);
  return (
    <svg className="room" viewBox="0 0 393 852" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="room-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6f86b8" /><stop offset=".7" stopColor="#f0b684" /><stop offset="1" stopColor="#f6d3a0" /></linearGradient>
        <linearGradient id="room-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3a2c2c" /><stop offset="1" stopColor="#241b1b" /></linearGradient>
      </defs>
      <rect width="393" height="852" fill="#4a5568" />
      <g stroke="#434c5f" strokeWidth="2" opacity=".5"><path d="M60 0V560M120 0V560M180 0V560M240 0V560M300 0V560M360 0V560" /></g>
      <rect y="0" width="393" height="22" fill="#3b4354" />
      <rect y="22" width="393" height="6" fill="#b99a5b" opacity=".7" />
      <rect y="540" width="393" height="130" fill="#3a2f2f" />
      <rect y="536" width="393" height="8" fill="#b99a5b" opacity=".7" />
      <g stroke="#2f2626" strokeWidth="2" fill="none"><rect x="14" y="560" width="110" height="90" rx="4" /><rect x="142" y="560" width="110" height="90" rx="4" /><rect x="270" y="560" width="110" height="90" rx="4" /></g>
      <rect y="660" width="393" height="192" fill="url(#room-floor)" />
      <ellipse cx="196" cy="690" rx="190" ry="28" fill="#7b3f4a" />
      <ellipse cx="196" cy="690" rx="160" ry="20" fill="none" stroke="#b99a5b" strokeWidth="2" opacity=".6" />
      {/* 古時計 */}
      <g>
        <rect x="16" y="392" width="68" height="262" rx="6" fill="#4b3326" />
        <path d="M12 396Q50 370 88 396V408H12Z" fill="#5a3d2d" />
        <circle cx="50" cy="440" r="25" fill="#f1e9d4" stroke="#b99a5b" strokeWidth="4" />
        <g stroke="#3b2a22" strokeWidth="2" strokeLinecap="round"><path d="M50 418v5M50 457v5M28 440h5M67 440h5" /></g>
        <line x1="50" y1="440" x2="50" y2="426" stroke="#2a1f1b" strokeWidth="4" strokeLinecap="round" transform={`rotate(${hour} 50 440)`} />
        <line x1="50" y1="440" x2="50" y2="420" stroke="#2a1f1b" strokeWidth="2.5" strokeLinecap="round" transform={`rotate(${minute} 50 440)`} />
        <rect x="30" y="484" width="40" height="96" rx="4" fill="#2a1f1b" />
        <g className="pend"><line x1="50" y1="488" x2="50" y2="560" stroke="#b99a5b" strokeWidth="2" /><circle cx="50" cy="560" r="8" fill="#b99a5b" /></g>
        <rect x="14" y="640" width="72" height="14" rx="3" fill="#3b2a22" />
      </g>
      {/* 窓 */}
      <rect x="26" y="146" width="128" height="190" rx="8" fill="#b99a5b" />
      <rect x="34" y="154" width="112" height="174" rx="4" fill="url(#room-sky)" />
      <path d="M90 154V328M34 240H146" stroke="#b99a5b" strokeWidth="4" />
      <path d="M10 138C30 150 30 270 18 346H46C46 270 40 160 40 138Z" fill="#7b3f4a" />
      <path d="M170 138C150 150 150 270 162 346H134C134 270 140 160 140 138Z" fill="#7b3f4a" />
      <rect x="6" y="130" width="168" height="8" rx="4" fill="#b99a5b" />
      {/* 絵 */}
      <rect x="248" y="150" width="112" height="140" rx="4" fill="#b99a5b" />
      <rect x="256" y="158" width="96" height="124" fill="#566a7c" />
      {/* シャンデリア */}
      <path d="M196 28V70" stroke="#b99a5b" strokeWidth="3" />
      <path d="M150 92Q196 66 242 92" fill="none" stroke="#b99a5b" strokeWidth="4" strokeLinecap="round" />
      <g fill="#ffe7b0"><circle cx="152" cy="86" r="5" /><circle cx="196" cy="74" r="5" /><circle cx="240" cy="86" r="5" /></g>
    </svg>
  );
}
