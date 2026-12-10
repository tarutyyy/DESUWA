// 読書のローネットと本(絵の座標 1024 四方に重ねる)。ローネットは金の細い縁(下半分の U 字 2 つと橋)と、左の端から出る柄。レンズは無い。
// 位置・濃さ・本の開きとめくりは、姿勢の層(pose.ts の ReadPose)が毎コマ決め、SvgCharacter.tsx が書き込む。ここは形だけ。
// 本の中身(ReadBookBody)は立体の計算(readingBook.ts)で、開きが変わるたびに、SvgCharacter.tsx が入れ替える。形のもとは docs/mock/reading-book.html。
const RIM = "#b4863a";
// 柄: 左の U 字の左端の終点から、垂直(真下)より 10° だけ内向きへ。長さ 120。先に小さな輪
const ROOT: [number, number] = [356.41, 612], HANDLE_DEG = 10, HANDLE_LEN = 120;
const a = (HANDLE_DEG * Math.PI) / 180;
const END: [number, number] = [ROOT[0] + HANDLE_LEN * Math.sin(a), ROOT[1] + HANDLE_LEN * Math.cos(a)];
const f = (x: number) => String(Math.round(x * 100) / 100);

export function ReadingSet() {
  return (
    <g data-n="ReadingSet">
      <g data-n="ReadBook" opacity="0">
        <ellipse cx="-55" cy="76" rx="105" ry="16" fill="#000" fillOpacity="0.22" />
        <g data-n="ReadBookBody" />
      </g>
      <g data-n="ReadLorgnette" opacity="0" fill="none" stroke={RIM} strokeLinecap="round">
        <path d={`M${f(ROOT[0])} ${ROOT[1]}L${f(END[0])} ${f(END[1])}`} strokeWidth="8" />
        <circle cx={f(END[0] + 9 * Math.sin(a))} cy={f(END[1] + 9 * Math.cos(a))} r="10" strokeWidth="5" />
        <path d="M480.4 612L540 612" strokeWidth="5" />
        <path d="M356.4 612A62 42 0 0 0 480.4 612" strokeWidth="5.5" />
        <path d="M540 612A62 42 0 0 0 664 612" strokeWidth="5.5" />
      </g>
    </g>
  );
}
