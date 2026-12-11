// 姿勢の層(docs/pose-layer.md)。絵が受け取る値(CharacterValues)から、「いまの姿勢」を毎コマ作る。
// 画面にも時計にも乱数にも依存しない(update に経過時間を渡し、乱数は作るときに渡す)ので、試験は DOM なしで書ける。
// 長さの単位は、絵の座標(1024四方)。角度はラジアン。数値は Rive 版(character/)に合わせてある。
import { BOOK_OPEN } from "./readingBook.ts";
import type { CharacterValues } from "./stage.ts";

export const COIL_NAMES = ["LeftCoil01", "LeftCoil02", "LeftCoil03", "RightCoil01", "RightCoil02", "RightCoil03"] as const;
export const SWAY_NAMES = [...COIL_NAMES, "Ahoge"] as const;
export type SwayName = (typeof SWAY_NAMES)[number];

export type Pose = {
  bodyX: number; bodyY: number; // 体(FloatingBody)の位置のずれ
  shadowScale: number; // 地面の影の縮み(体が上がると小さい)
  eyeX: number; eyeY: number; // 目(Eyes)の位置のずれ
  eyeOpen: number; // 目の縦の開き(0.08〜1)
  worryL: number; worryR: number; // 目の傾き(左右で逆向き)
  happy: number; // 喜びの弧の濃さ
  faint: number; // ×× の目(Hermes かモデルの調子が悪いとき)の濃さ
  leftEyeZoom: number; // 画面の左の目の拡大(虫めがねを通して見るとき、少し大きく)。1 = そのまま
  eyeVis: number; // 通常の目(開いた目・閉じた目)の濃さ。目の種類を替えるときは、いったん 0(何も出ない)を通る
  sway: Record<SwayName, number>; // 揺れの角度
  murmur: boolean; // お茶を飲み終えて、つぶやく間(吹き出しは、画面の側が出す。言葉は bubbleView.ts)
  tea: TeaPose | null; // お茶のカップ一式。出ていないときは null
  reading: ReadPose | null; // 読書のローネットと本。出ていないときは null
  snack: SnackPose | null; // おやつの皿とマカロン。出ていないときは null
  research: ResearchPose | null; // 調べるの虫めがねと紙。出ていないときは null
  write: WritePose | null; // 書くの紙と羽根ペン。出ていないときは null
};

// 調べるの虫めがねの姿勢(絵の座標)。形は ResearchSet.tsx。画面の左の目(お嬢様の右の目)に押しあて、動作が続くあいだ、のぞき込む。
export type ResearchPose = {
  vis: number; // 全体の濃さ
  eyeZoom: number; // 虫めがねを通して見える目の拡大
  glassX: number; glassY: number; glassScale: number; // 虫めがね(レンズの中心)の位置・大きさ。目と一緒に動く
};

// 書くの紙と羽根ペンの姿勢。形は WriteSet.tsx。動作が続くあいだ、1 行ずつ書き続ける。
export type WritePose = {
  vis: number; // 全体の濃さ
  paperX: number; paperY: number;
  lines: [number, number, number]; // 3 本の行の、書けた長さ(0〜1)
  inkVis: number; // 行の濃さ(紙が新しくなるとき、すっと消える)
  quillX: number; quillY: number; // ペン先の位置
};

// おやつの皿とマカロンの姿勢(絵の座標。角度はラジアン)。形は SnackSet.tsx。
export type SnackPose = {
  vis: number; // 全体の濃さ
  plateX: number; plateY: number; plateScale: number;
  macX: number; macY: number; macTilt: number; macScale: number; // 運ぶマカロン(ピンク)の中心の位置・傾き・大きさ
  bite1: number; bite2: number; // かじった跡の大きさ(半径。0 = まだ)
  time: number; // 一連の経過時間(秒)。開発用の表示に使う
};

// 読書のローネットと本の姿勢(絵の座標)。形は ReadingSet.tsx と readingBook.ts。
export type ReadPose = {
  lorgnetteVis: number; lorgnetteX: number; lorgnetteY: number; // ローネットの濃さと、位置のずれ(目・体と一緒に動く)
  bookVis: number; bookDy: number; // 本の濃さと、置き場所(readingBook.ts の bookOrigin)からの上下のずれ(現れる・消えるときの上下と、浮かぶゆらぎ)
  open: number; // 表紙と背表紙のなす角(度)。0 = 閉じている
  flip: number | null; // めくっている 1 枚の位置(0〜1)。めくっていないときは null
  time: number; // 一連の経過時間(秒)。開発用の表示に使う
};

// お茶のカップ一式の姿勢(絵の座標。角度はラジアン)。形は TeaSet.tsx。
export type TeaPose = {
  vis: number; // 全体の濃さ(フェードイン・アウト)
  saucerX: number; saucerY: number; saucerScale: number;
  cupX: number; cupY: number; cupTilt: number; cupScale: number; // カップの底の中心の位置・傾き・大きさ
  steam: number; // 湯気の濃さ
  time: number; // 一連の経過時間(秒)。開発用の表示に使う
};

export const LOOK_X = 32;
export const LOOK_Y = 24;
export const WORRY_RAD = 0.38;
export const MIN_OPEN = 0.08;
const BREATH_PERIOD = 5; // 秒(2.5 秒で上がり、2.5 秒で下がる)
const BREATH_LIFT = 10;
const BREATH_SHADOW = 0.06;
const SHAKE_PERIOD = 16 / 60;
const SHAKE_AMP = 5;
const MIX = 0.15; // 呼吸と揺れの切り替えの混ぜ時間(秒)
const BOUNCE_LEN = 1; // 秒
// 跳ね(コマ数は 60fps 換算): 体の上がり(負が上)と影の縮み
const BOUNCE_Y: [number, number][] = [[0, 0], [14, -36], [28, 0], [40, -22], [52, 0], [60, 0]];
const BOUNCE_SHADOW: [number, number][] = [[0, 1], [14, 0.8], [28, 1], [40, 0.88], [52, 1], [60, 1]];
const SWAY_SPEC: Record<SwayName, [amp: number, periodSec: number]> = {
  LeftCoil01: [0.02, 260 / 60], LeftCoil02: [0.03, 230 / 60], LeftCoil03: [0.04, 205 / 60],
  RightCoil01: [0.02, 310 / 60], RightCoil02: [0.03, 275 / 60], RightCoil03: [0.04, 245 / 60],
  Ahoge: [0.09, 200 / 60],
};
// 目の種類(開いた目 / 閉じた目 / 喜びの弧)を替えるときは、直接つながず、いったん何も出ない状態を通す(出す → 空白 → 現れる)
const EYE_OUT = 0.15, EYE_BLANK = 0.05, EYE_IN = 0.2; // 秒
type EyeKind = "open" | "closed" | "happy" | "faint";
// お茶の一連の動きの時刻表(秒)。モック docs/mock/tea-cup.html と同じ。着いてから傾け始める → ひと口 → 戻す → 笑顔 → 退場
const TEA_FADE_IN = 0.9, TEA_FADE_OUT: [number, number] = [10.6, 11.4];
const TEA_GO: [number, number] = [1.6, 3.3], TEA_BACK: [number, number] = [7.5, 9.0]; // 口もとへ運ぶ / 皿へ戻す
const TEA_TILT_IN: [number, number] = [3.6, 4.9], TEA_SIP: [number, number] = [4.9, 6.4], TEA_TILT_OUT: [number, number] = [6.6, 7.5];
const TEA_EYE_CLOSE = 3.3, TEA_EYE_HAPPY = 7.4, TEA_EYE_OPEN = 9.85; // 目の種類を替える時刻
const TEA_MURMUR: [number, number] = [8.0, 10.4]; // 笑顔になってから、フェードアウトの前まで
const TEA_LOOK: [number, number] = [2.6, 3.3]; // 視線を、お茶から正面へ戻す(口もとへ来たら、お茶を見つめない)
const TEA_LEN = TEA_FADE_OUT[1];
const TEA_ABORT = 0.4; // お茶の動作が途中で終わったとき、カップをしまう時間
const TEA_SAUCER: [number, number] = [700, 812], TEA_REST: [number, number] = [700, 802], TEA_MOUTH: [number, number] = [584, 806]; // 皿(球体の右下)/ 皿の上のカップの底 / 口もとのカップの底
const TEA_TILT = (-13 * Math.PI) / 180; // 飲むときの最大の傾き(左へ浅く)
const TEA_RISE = 26; // 飲むとき、上へ(px)
const TEA_SHRINK = 0.08; // 飲むとき、小さく(割合)。上へ・小さくで、少し遠ざかる(遠近感)
const TEA_SCALE = 1.3; // 基準の大きさ
// 読書の一連の動きの時刻表(秒)。モック docs/mock/reading-book.html と同じ。ローネット → 閉じた本が現れる → 開く(目は本へ)→ 1 ページめくる → 閉じる → 本・ローネットが消える
const READ_LORGNETTE_IN: [number, number] = [0.1, 0.9], READ_LORGNETTE_OUT: [number, number] = [9.9, 10.7];
const READ_BOOK_IN: [number, number] = [1.0, 1.8], READ_BOOK_OUT: [number, number] = [8.9, 9.7];
const READ_OPEN: [number, number] = [2.2, 3.6], READ_CLOSE: [number, number] = [7.4, 8.6];
const READ_FLIP: [number, number] = [5.0, 6.2];
const READ_LOOK_IN: [number, number] = [1.6, 2.4], READ_LOOK_OUT: [number, number] = [8.0, 8.8]; // 視線を、正面から本へ / 本から正面へ
const READ_LEN = READ_LORGNETTE_OUT[1];
const READ_ABORT = 0.4; // 読書が途中で終わったとき、しまう時間
const READ_LORGNETTE_RISE = 46, READ_LORGNETTE_SINK = 30; // ローネットは、下から上がって現れ、下がって消える(px)
const READ_BOOK_RISE = 34, READ_BOOK_SINK = 18; // 本も同じ(px)
// おやつの一連の動きの時刻表(秒)。モック docs/mock/props.html と同じ。運ぶ・目・退場の時刻は、お茶と同じ(TEA_*)。
const SNACK_BITE1: [number, number] = [4.0, 4.3], SNACK_BITE2: [number, number] = [5.4, 5.7]; // かじった跡が現れる
const SNACK_NIB1: [number, number] = [3.7, 4.3], SNACK_NIB2: [number, number] = [5.1, 5.7]; // かじる瞬間、ぎゅっと小さくなる
const SNACK_PLATE: [number, number] = [700, 812], SNACK_REST: [number, number] = [700 - 26 * 1.3, 812 - 6 * 1.3], SNACK_MOUTH: [number, number] = [590, 800]; // 皿 / 皿の上のピンクの中心 / 口もとの中心
const SNACK_SCALE = 1.3;
const SNACK_TILT = (-10 * Math.PI) / 180; // 口もとで、少し傾く
// 調べる・書くは、動作が続くあいだ繰り返す。モック docs/mock/props.html と同じ。
const LOOP_IN = 0.9, LOOP_OUT = 0.4; // 現れる / しまう時間(秒)
const LOOP_RISE = 40; // 下から上がってくる量(px)
const RESEARCH_EYE_ZOOM = 0.15, RESEARCH_EYE_PULSE = 0.35; // レンズを通すと、目が少し大きく見える。レンズを前後に動かすと(大小)、目も大小する
const RESEARCH_LENS_PULSE = 0.3; // レンズの大小(1 → 1.3)
const RESEARCH_PULSE_RATE = 1.8; // 大小の速さ(ラジアン/秒。約 3.5 秒で 1 往復)
const RESEARCH_EYE: [number, number] = [418, 580]; // 押しあてる目(画面の左)の中心。レンズは、ここに重なる
// 紙は右下。ペンは、お嬢様の右手(画面の左)から伸びて、紙へ届く。大きさは 3 倍(SvgCharacter.tsx の WriteQuill)
const WRITE_PAPER: [number, number] = [700, 830], WRITE_TILT = (-8 * Math.PI) / 180, WRITE_SCALE = 1.6;
const WRITE_CYCLE = 8.4; // 3 行書いて、紙が新しくなるまで(秒)
const WRITE_WINDOWS: [number, number][] = [[0.6, 2.4], [2.9, 4.7], [5.2, 6.4]]; // 各行を書く時間
const WRITE_Y = [-26, -2, 22], WRITE_X_END = [52, 52, 14], WRITE_X0 = -56; // 紙の中の座標
const WRITE_ERASE: [number, number] = [7.6, 8.2];
const BLINK_CLOSED = 0.13; // 秒
const BLINK_MIN = 2;
const BLINK_SPAN = 4; // 間隔は 2〜6 秒

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease5 = (x: number) => x * x * x * (x * (x * 6 - 15) + 10); // なめらかに始まり、なめらかに止まる
const seg = (t: number, [a, b]: [number, number]) => clamp((t - a) / (b - a), 0, 1);
const tri = (phase: number) => { const p = phase - Math.floor(phase); return p < 0.5 ? p * 2 : 2 - p * 2; }; // 0→1→0
function keyed(keys: [number, number][], sec: number): number {
  const f = sec * 60;
  for (let i = 1; i < keys.length; i++) {
    const [f1, v1] = keys[i]!; const [f0, v0] = keys[i - 1]!;
    if (f <= f1) return lerp(v0, v1, (f - f0) / (f1 - f0));
  }
  return keys[keys.length - 1]![1];
}

export type PoseEngine = { update(dt: number, values: CharacterValues): Pose };

export function createPoseEngine(opts: { random?: () => number; reducedMotion?: boolean } = {}): PoseEngine {
  const random = opts.random ?? Math.random;
  const reduced = opts.reducedMotion ?? false;
  let t = 0;
  let started = false;
  let eyeX = 0, eyeY = 0, open = 1, worry = 0, happy = 0;
  let shakeW = 0;
  let bounceT: number | null = null;
  let armed = true;
  let nextBlink = BLINK_MIN + random() * BLINK_SPAN;
  let blinkUntil = -1;
  let shown: EyeKind | null = null; // いま描いている目の種類(最初の1コマで決める)
  let eyeA = 1; // その濃さ
  let blank = 0; // 何も出ない状態の経過
  let seq: number | null = null; // お茶の一連の経過時間。null = 始まっていない
  let abort = 0; // お茶が途中で終わったときの、しまう進み(0〜1)
  let teaJoin = 0; // お茶の一連へ、途中(この秒)から入ったとき。0 なら最初から
  let readJoin = 0; // 読書も同じ
  let rseq: number | null = null; // 読書の一連の経過時間。null = 始まっていない
  let rabort = 0; // 読書が途中で終わったときの、しまう進み
  let nseq: number | null = null; // おやつの一連の経過時間。お茶と同じ仕組み
  let nabort = 0, snackJoin = 0;
  let resV = 0, resT = 0; // 調べる: 現れ具合(0〜1)と、動き始めてからの時間
  let wrV = 0, wrT = 0; // 書く: 同じ

  return {
    update(rawDt, v) {
      const dt = clamp(rawDt, 0, 0.1);
      t += dt;
      const awake = v.eyeOpen > 0;
      if (awake && !reduced && t >= nextBlink) { blinkUntil = t + BLINK_CLOSED; nextBlink = t + BLINK_CLOSED + BLINK_MIN + random() * BLINK_SPAN; }
      const blinking = t < blinkUntil;
      // お茶の一連: お茶の動作に入ると始まり、1回だけ流れる。動作が替わったら、カップをしまう。「動きを減らす」では出さない
      // 動作に入ってから時間がたっているとき(居眠りから戻った・途中からつないだ)は、最初からではなく、その続きから始める。
      if (!reduced && v.tea) { if (seq === null) { seq = clamp(v.sceneSec, 0, TEA_LEN + 1); teaJoin = seq; } abort = 0; seq = Math.min(seq + dt, TEA_LEN + 1); }
      else if (seq !== null) { abort += dt / TEA_ABORT; if (abort >= 1) { seq = null; abort = 0; } }
      // 読書の一連: お茶と同じ仕組み(1 回だけ。動作が替わったらしまう。「動きを減らす」では出さない)
      if (!reduced && v.read) { if (rseq === null) { rseq = clamp(v.sceneSec, 0, READ_LEN + 1); readJoin = rseq; } rabort = 0; rseq = Math.min(rseq + dt, READ_LEN + 1); }
      else if (rseq !== null) { rabort += dt / READ_ABORT; if (rabort >= 1) { rseq = null; rabort = 0; } }
      if (!reduced && v.snack) { if (nseq === null) { nseq = clamp(v.sceneSec, 0, TEA_LEN + 1); snackJoin = nseq; } nabort = 0; nseq = Math.min(nseq + dt, TEA_LEN + 1); }
      else if (nseq !== null) { nabort += dt / TEA_ABORT; if (nabort >= 1) { nseq = null; nabort = 0; } }
      resV = clamp(resV + (!reduced && v.research ? dt / LOOP_IN : -dt / LOOP_OUT), 0, 1);
      resT = resV > 0 ? resT + dt : 0;
      wrV = clamp(wrV + (!reduced && v.write ? dt / LOOP_IN : -dt / LOOP_OUT), 0, 1);
      wrT = wrV > 0 ? wrT + dt : 0;
      const snackOn = nseq !== null && v.snack;
      const readOn = rseq !== null && v.read;
      const teaOn = seq !== null && v.tea;
      // 目の変わり方は、お茶もおやつも同じ(運んで目を閉じ、笑顔になり、元へ)
      const eyeSeq = teaOn ? seq : snackOn ? nseq : null;
      const teaKind: EyeKind | null = eyeSeq === null || eyeSeq < TEA_EYE_CLOSE || eyeSeq >= TEA_EYE_OPEN ? null : eyeSeq < TEA_EYE_HAPPY ? "closed" : "happy";
      // 一連が終わったあとも、正面のまま(カップが消えた場所を見つめ続けない)。動作が替われば、teaOn が外れて、次の動作の視線へ移る
      const lookW = eyeSeq !== null ? ease5(seg(eyeSeq, TEA_LOOK)) : 0;
      // 読書: 本が出てくるまでと、本を閉じてからは、正面を見る。本があるあいだだけ、右下の本を見る
      const readFront = readOn && rseq !== null ? 1 - ease5(seg(rseq, READ_LOOK_IN)) * (1 - ease5(seg(rseq, READ_LOOK_OUT))) : 0;
      const front = Math.max(lookW, readFront);
      const tx = v.lookX * LOOK_X * (1 - front), ty = v.lookY * LOOK_Y * (1 - front), tw = v.worry * WORRY_RAD, th = v.happy;
      const target: EyeKind = v.faint ? "faint" : teaKind ?? (v.happy > 0.5 ? "happy" : v.eyeOpen < 0.5 ? "closed" : "open");
      const to = blinking ? MIN_OPEN : Math.max(v.eyeOpen, MIN_OPEN);
      if (shown === null) shown = target;
      if (shown !== target) {
        if (eyeA > 0) eyeA = Math.max(0, eyeA - dt / EYE_OUT);
        else { blank += dt; if (blank >= EYE_BLANK) { shown = target; blank = 0; } }
      } else eyeA = Math.min(1, eyeA + dt / EYE_IN);
      if (!started) { started = true; shakeW = v.bodyMotion === "shake" ? 1 : 0; eyeX = tx; eyeY = ty; worry = tw; happy = th; open = to; }
      const slow = 1 - Math.exp(-dt / 0.12), fast = 1 - Math.exp(-dt / 0.04);
      eyeX += (tx - eyeX) * slow; eyeY += (ty - eyeY) * slow; worry += (tw - worry) * slow; happy += (th - happy) * slow;
      open += (to - open) * fast;

      let bodyX = 0, bodyY = 0, shadow = 1;
      const sway = {} as Record<SwayName, number>;
      for (const n of SWAY_NAMES) sway[n] = 0;
      if (!reduced) {
        shakeW = clamp(shakeW + (v.bodyMotion === "shake" ? dt : -dt) / MIX, 0, 1);
        const lift = tri(t / BREATH_PERIOD);
        const u = tri(t / SHAKE_PERIOD);
        bodyX = lerp(0, -SHAKE_AMP + 2 * SHAKE_AMP * u, shakeW);
        bodyY = lerp(-BREATH_LIFT * lift, -SHAKE_AMP, shakeW);
        shadow = lerp(1 - BREATH_SHADOW * lift, 1, shakeW);
        // 喜びの跳ね: 呼吸のときだけ、1回。喜びが 0.5 以下に戻るまで、もう起きない
        if (v.happy <= 0.5) armed = true;
        if (armed && bounceT === null && v.happy > 0.5 && shakeW < 0.5) { bounceT = 0; armed = false; }
        if (bounceT !== null) {
          bounceT += dt;
          if (bounceT >= BOUNCE_LEN) bounceT = null;
          else {
            const w = clamp(Math.min(bounceT / MIX, (BOUNCE_LEN - bounceT) / MIX), 0, 1);
            bodyX = lerp(bodyX, 0, w);
            bodyY = lerp(bodyY, keyed(BOUNCE_Y, bounceT), w);
            shadow = lerp(shadow, keyed(BOUNCE_SHADOW, bounceT), w);
          }
        }
        for (const n of SWAY_NAMES) { const [amp, period] = SWAY_SPEC[n]; sway[n] = amp * Math.sin((2 * Math.PI * t) / period); }
      }
      // お茶のカップ一式
      let tea: TeaPose | null = null;
      if (seq !== null && seq < TEA_LEN) {
        const joinFade = teaJoin > 0 ? clamp((seq - teaJoin) / TEA_ABORT, 0, 1) : 1; // 途中から入ったときは、ぱっと出ずに、すっと現れる
        const vis = Math.min(ease5(clamp(seq / TEA_FADE_IN, 0, 1)), 1 - ease5(seg(seq, TEA_FADE_OUT))) * (1 - abort) * joinFade;
        const lift = ease5(seg(seq, TEA_GO)) - ease5(seg(seq, TEA_BACK)); // 0 = 皿の上 / 1 = 口もと
        let tf = 0.75 * ease5(seg(seq, TEA_TILT_IN)) * (1 - ease5(seg(seq, TEA_TILT_OUT))); // 傾きの進み。ひと口で、すっと深く
        if (seq > TEA_SIP[0] && seq < TEA_SIP[1]) tf += 0.25 * Math.sin(Math.PI * seg(seq, TEA_SIP)) ** 2;
        const bob = Math.sin(t * 2) * 4; // 浮かんで、ゆらゆら
        tea = {
          vis,
          saucerX: TEA_SAUCER[0], saucerY: TEA_SAUCER[1] + bob, saucerScale: TEA_SCALE,
          cupX: lerp(TEA_REST[0], TEA_MOUTH[0], lift),
          cupY: lerp(TEA_REST[1] + bob * (1 - lift), TEA_MOUTH[1], lift) - Math.sin(Math.PI * lift) * 36 - TEA_RISE * tf,
          cupTilt: TEA_TILT * tf, cupScale: TEA_SCALE * (1 - TEA_SHRINK * tf),
          steam: 0.9 * (1 - ease5(seg(tf, [0, 0.3]))), time: seq,
        };
      }
      // 読書のローネットと本
      let reading: ReadPose | null = null;
      if (rseq !== null && rseq < READ_LEN) {
        const gIn = ease5(seg(rseq, READ_LORGNETTE_IN)), gOut = 1 - ease5(seg(rseq, READ_LORGNETTE_OUT));
        const bIn = ease5(seg(rseq, READ_BOOK_IN)), bOut = 1 - ease5(seg(rseq, READ_BOOK_OUT));
        const open = ease5(seg(rseq, READ_OPEN)) - ease5(seg(rseq, READ_CLOSE)); // 0 = 閉じる / 1 = 開く
        const f = seg(rseq, READ_FLIP);
        const joinFade = readJoin > 0 ? clamp((rseq - readJoin) / READ_ABORT, 0, 1) : 1;
        reading = {
          lorgnetteVis: Math.min(gIn, gOut) * (1 - rabort) * joinFade,
          lorgnetteX: eyeX + bodyX, lorgnetteY: eyeY + bodyY + READ_LORGNETTE_RISE * (1 - gIn) + READ_LORGNETTE_SINK * (1 - gOut), // 目と一緒に動く(視線も、体の呼吸も)
          bookVis: Math.min(bIn, bOut) * (1 - rabort) * joinFade,
          bookDy: READ_BOOK_RISE * (1 - bIn) + READ_BOOK_SINK * (1 - bOut) + Math.sin(t * 2) * 4,
          open: open * BOOK_OPEN,
          flip: f > 0 && f < 1 && open > 0.99 ? lerp(0.08, 0.92, ease5(f)) : null,
          time: rseq,
        };
      }
      // おやつの皿とマカロン
      let snack: SnackPose | null = null;
      if (nseq !== null && nseq < TEA_LEN) {
        const joinFade = snackJoin > 0 ? clamp((nseq - snackJoin) / TEA_ABORT, 0, 1) : 1;
        const vis = Math.min(ease5(clamp(nseq / TEA_FADE_IN, 0, 1)), 1 - ease5(seg(nseq, TEA_FADE_OUT))) * (1 - nabort) * joinFade;
        const lift = ease5(seg(nseq, TEA_GO)) - ease5(seg(nseq, TEA_BACK));
        const bob = Math.sin(t * 2) * 4;
        const nib = Math.sin(Math.PI * seg(nseq, SNACK_NIB1)) ** 2 + Math.sin(Math.PI * seg(nseq, SNACK_NIB2)) ** 2;
        snack = {
          vis, plateX: SNACK_PLATE[0], plateY: SNACK_PLATE[1] + bob, plateScale: SNACK_SCALE,
          macX: lerp(SNACK_REST[0], SNACK_MOUTH[0], lift),
          macY: lerp(SNACK_REST[1] + bob, SNACK_MOUTH[1], lift) - Math.sin(Math.PI * lift) * 36,
          macTilt: SNACK_TILT * lift, macScale: SNACK_SCALE * (1 - 0.05 * nib),
          bite1: 20 * ease5(seg(nseq, SNACK_BITE1)), bite2: 18 * ease5(seg(nseq, SNACK_BITE2)), time: nseq,
        };
      }
      // 調べる: 左の目に虫めがねを押しあてて、ゆっくりのぞき込む(目・体の呼吸と一緒に動く)
      let research: ResearchPose | null = null;
      if (resV > 0) {
        const a = ease5(resV), rise = LOOP_RISE * (1 - a), w = (1 - Math.cos(resT * RESEARCH_PULSE_RATE)) / 2; // 0 = 目に近い(小さい)/ 1 = 離す(大きい)
        research = {
          vis: a, eyeZoom: 1 + (RESEARCH_EYE_ZOOM + RESEARCH_EYE_PULSE * w) * a, glassX: RESEARCH_EYE[0] - rise * 0.5 + eyeX + bodyX + Math.sin(resT * 1.3) * 4,
          glassY: RESEARCH_EYE[1] + rise + eyeY + bodyY + Math.sin(resT * 1.9) * 3, glassScale: 1 + RESEARCH_LENS_PULSE * w,
        };
      }
      // 書く: 羽根ペンが 1 行ずつ書く。3 行書くと、紙が新しくなる
      let write: WritePose | null = null;
      if (wrV > 0) {
        const a = ease5(wrV), rise = LOOP_RISE * (1 - a), u = wrT % WRITE_CYCLE;
        const lines: [number, number, number] = [0, 0, 0];
        let px = WRITE_X_END[2]!, py = WRITE_Y[2]!;
        WRITE_WINDOWS.forEach(([w0, w1], k) => {
          const p = seg(u, [w0, w1]); lines[k] = p;
          if (u >= w0 && u <= w1) { px = WRITE_X0 + (WRITE_X_END[k]! - WRITE_X0) * p; py = WRITE_Y[k]! + Math.sin(u * 14) * 1.2; }
          else if (k < 2 && u > w1 && u < WRITE_WINDOWS[k + 1]![0]) { const q = ease5(seg(u, [w1, WRITE_WINDOWS[k + 1]![0]])); px = lerp(WRITE_X_END[k]!, WRITE_X0, q); py = lerp(WRITE_Y[k]!, WRITE_Y[k + 1]!, q) - 14 * Math.sin(Math.PI * q); }
        });
        if (u < WRITE_WINDOWS[0]![0]) { const q = ease5(seg(u, [0, WRITE_WINDOWS[0]![0]])); px = lerp(-20, WRITE_X0, q); py = lerp(-60, WRITE_Y[0]!, q); }
        const py0 = WRITE_PAPER[1] + rise + Math.sin(wrT * 2) * 3;
        write = {
          vis: a, paperX: WRITE_PAPER[0], paperY: py0, lines, inkVis: 1 - ease5(seg(u, WRITE_ERASE)),
          quillX: WRITE_PAPER[0] + WRITE_SCALE * (px * Math.cos(WRITE_TILT) - py * Math.sin(WRITE_TILT)),
          quillY: py0 + WRITE_SCALE * (px * Math.sin(WRITE_TILT) + py * Math.cos(WRITE_TILT)),
        };
      }
      return {
        bodyX, bodyY, shadowScale: shadow, eyeX, eyeY, worryL: worry, worryR: -worry, leftEyeZoom: research?.eyeZoom ?? 1, sway, tea, reading, snack, research, write,
        murmur: teaOn && seq !== null && seq >= TEA_MURMUR[0] && seq < TEA_MURMUR[1],
        eyeOpen: shown === "closed" ? MIN_OPEN : open,
        happy: shown === "happy" ? eyeA : 0,
        faint: shown === "faint" ? eyeA : 0,
        eyeVis: shown === "happy" || shown === "faint" ? 0 : eyeA,
      };
    },
  };
}
