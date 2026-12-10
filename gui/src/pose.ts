// 姿勢の層(docs/pose-layer.md)。絵が受け取る値(CharacterValues)から、「いまの姿勢」を毎コマ作る。
// 画面にも時計にも乱数にも依存しない(update に経過時間を渡し、乱数は作るときに渡す)ので、試験は DOM なしで書ける。
// 長さの単位は、絵の座標(1024四方)。角度はラジアン。数値は Rive 版(character/)に合わせてある。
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
  eyeVis: number; // 通常の目の濃さ(1 − happy)
  sway: Record<SwayName, number>; // 揺れの角度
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
const BLINK_CLOSED = 0.13; // 秒
const BLINK_MIN = 2;
const BLINK_SPAN = 4; // 間隔は 2〜6 秒

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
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

  return {
    update(rawDt, v) {
      const dt = clamp(rawDt, 0, 0.1);
      t += dt;
      const awake = v.eyeOpen > 0;
      if (awake && !reduced && t >= nextBlink) { blinkUntil = t + BLINK_CLOSED; nextBlink = t + BLINK_CLOSED + BLINK_MIN + random() * BLINK_SPAN; }
      const blinking = t < blinkUntil;
      const tx = v.lookX * LOOK_X, ty = v.lookY * LOOK_Y, tw = v.worry * WORRY_RAD, th = v.happy;
      const to = blinking ? MIN_OPEN : Math.max(v.eyeOpen, MIN_OPEN);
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
      return { bodyX, bodyY, shadowScale: shadow, eyeX, eyeY, eyeOpen: open, worryL: worry, worryR: -worry, happy, eyeVis: 1 - happy, sway };
    },
  };
}
