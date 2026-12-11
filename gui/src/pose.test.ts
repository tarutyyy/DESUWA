import { test } from "node:test";
import assert from "node:assert/strict";
import { createPoseEngine, MIN_OPEN } from "./pose.ts";
import { BOOK_OPEN } from "./readingBook.ts";
import type { CharacterValues } from "./stage.ts";

const base: CharacterValues = { bodyMotion: "breath", lookX: 0, lookY: 0, eyeOpen: 1, worry: 0, happy: 0, tea: false, read: false, snack: false, research: false, write: false, faint: false, sceneSec: 0 };
const noRandom = () => 0; // 乱数なし: まばたきは 2 秒ちょうどから
function run(values: (t: number) => CharacterValues, seconds: number, opts: Parameters<typeof createPoseEngine>[0] = { random: noRandom }) {
  const e = createPoseEngine(opts);
  const out: { t: number; p: ReturnType<typeof e.update> }[] = [];
  for (let t = 0; t < seconds; t += 0.01) out.push({ t, p: e.update(0.01, values(t)) });
  return out;
}

test("呼吸: 5秒の周期で、10だけ上がり、影が縮む", () => {
  const r = run(() => base, 5);
  assert.ok(Math.min(...r.map((x) => x.p.bodyY)) < -9.9);
  assert.ok(Math.max(...r.map((x) => x.p.bodyY)) <= 0.001);
  assert.ok(Math.min(...r.map((x) => x.p.shadowScale)) < 0.95);
});

test("揺れ: 話している間は、左右に±5ほど振れ、0.15秒で混ざる", () => {
  const r = run(() => ({ ...base, bodyMotion: "shake" }), 1);
  assert.ok(Math.max(...r.map((x) => x.p.bodyX)) > 4.5);
  assert.ok(Math.min(...r.map((x) => x.p.bodyX)) < -4.5);
  assert.ok(Math.abs(r[3]!.p.bodyX) < 3); // 始めは、まだ混ざり切っていない
});

test("跳ね: 喜びが0.5を超えると1回だけはねる。喜びが続いても繰り返さない", () => {
  const r = run(() => ({ ...base, happy: 1 }), 6);
  assert.ok(Math.min(...r.filter((x) => x.t < 1.2).map((x) => x.p.bodyY)) < -30);
  assert.ok(Math.min(...r.filter((x) => x.t > 2).map((x) => x.p.bodyY)) > -10.5); // 呼吸の高さだけ
});

test("跳ね: 喜びが戻ってから、もう一度喜ぶと、また1回はねる", () => {
  const r = run((t) => ({ ...base, happy: t < 1.5 || t > 3 ? 1 : 0 }), 5);
  assert.ok(Math.min(...r.filter((x) => x.t > 3 && x.t < 4.2).map((x) => x.p.bodyY)) < -30);
});

test("跳ね: 話している間は、はねない(話し終わってから)", () => {
  const r = run((t) => ({ ...base, happy: 1, bodyMotion: t < 2 ? "shake" : "breath" }), 4);
  assert.ok(Math.min(...r.filter((x) => x.t < 1.9).map((x) => x.p.bodyY)) > -6);
  assert.ok(Math.min(...r.filter((x) => x.t > 2).map((x) => x.p.bodyY)) < -30);
});

test("まばたき: 起きている間、2秒ごろ閉じて、すぐ開く", () => {
  const r = run(() => base, 3);
  assert.ok(Math.min(...r.map((x) => x.p.eyeOpen)) < 0.3);
  assert.ok(r[r.length - 1]!.p.eyeOpen > 0.9);
});

test("居眠り(開き0)の間は、まばたきを入れず、下限の開きのまま", () => {
  const r = run(() => ({ ...base, eyeOpen: 0 }), 10);
  assert.ok(r.every((x) => Math.abs(x.p.eyeOpen - MIN_OPEN) < 1e-9));
});

test("目標へなめらかに追う: 視線は1秒で32に近づく。最初の1コマで飛ばない", () => {
  const r = run(() => ({ ...base, lookX: 1 }), 1.5);
  assert.ok(Math.abs(r[0]!.p.eyeX - 32) < 1e-9); // 起動時は、目標に合わせて始める
  const e = createPoseEngine({ random: noRandom });
  e.update(0.01, base);
  let p = e.update(0.01, { ...base, lookX: 1 });
  assert.ok(p.eyeX > 0 && p.eyeX < 5);
  for (let i = 0; i < 100; i++) p = e.update(0.01, { ...base, lookX: 1 });
  assert.ok(p.eyeX > 31);
});

test("困りは左右で逆向きに傾く。喜びが増えると通常の目が薄くなる", () => {
  const r = run(() => ({ ...base, worry: 1, happy: 1 }), 1);
  const p = r[r.length - 1]!.p;
  assert.ok(p.worryL > 0.37 && p.worryR < -0.37);
  assert.ok(p.eyeVis < 0.01 && p.happy > 0.99);
});

test("ドリルとアホ毛は、静止の姿勢から始まり、揺れる。『動きを減らす』では止まる", () => {
  const r = run(() => base, 4);
  assert.ok(Math.abs(r[0]!.p.sway.Ahoge) < 0.02);
  assert.ok(Math.max(...r.map((x) => Math.abs(x.p.sway.Ahoge))) > 0.08);
  const q = run(() => ({ ...base, happy: 1 }), 3, { random: noRandom, reducedMotion: true });
  assert.ok(q.every((x) => x.p.bodyY === 0 && x.p.sway.Ahoge === 0));
});

// ---- 目の切り替え: いったん何も出ない状態を通す ----
test("目の種類を替えるときは、通常の目と喜びの弧が同時に出ない。間に、何も出ない状態をはさむ", () => {
  const r = run((t) => ({ ...base, happy: t < 1 ? 0 : 1 }), 2);
  assert.ok(r.every((x) => x.p.eyeVis + x.p.happy <= 1.0001)); // 重ならない(クロスフェードにしない)
  const blank = r.filter((x) => x.t > 1 && x.p.eyeVis + x.p.happy < 0.001);
  assert.ok(blank.length >= 3, "何も出ない状態がある");
  const last = r[r.length - 1]!.p;
  assert.ok(last.happy > 0.99 && last.eyeVis === 0);
});

test("開いた目から閉じた目へも、何も出ない状態をはさむ", () => {
  const r = run((t) => ({ ...base, eyeOpen: t < 1 ? 1 : 0 }), 2);
  assert.ok(r.some((x) => x.t > 1 && x.p.eyeVis < 0.001));
  const last = r[r.length - 1]!.p;
  assert.ok(last.eyeVis > 0.99 && Math.abs(last.eyeOpen - MIN_OPEN) < 1e-9);
});

// ---- お茶 ----
const teaOn = { ...base, tea: true };
test("お茶: 入るとカップ一式が現れ、口もとへ運ばれ、ひと口飲んで、皿へ戻り、消える(1回だけ)", () => {
  const r = run(() => teaOn, 14);
  const at = (s: number) => r.find((x) => x.t >= s)!.p.tea;
  assert.equal(at(0.01)!.vis < 0.05, true); // 始まりは、ほぼ見えない(フェードイン)
  assert.ok(at(1.2)!.vis > 0.99 && at(1.2)!.cupX === 700); // 皿の上
  const mouth = at(4.0)!;
  assert.ok(mouth.cupX < 600 && mouth.cupTilt < 0); // 左へ運ばれて、傾き始める
  const sip = at(5.65)!; // ひと口の山
  assert.ok(sip.cupTilt < (-12 * Math.PI) / 180 && sip.cupY < mouth.cupY + 1 && sip.cupScale < 1.3 * 0.93);
  assert.ok(at(9.3)!.cupX > 699 && Math.abs(at(9.3)!.cupTilt) < 1e-9); // 皿へ戻った
  assert.equal(at(12), null); // 退場したあとは、出ない
  assert.equal(at(13.9), null); // 繰り返さない
});

test("お茶: 飲むあいだは目を閉じ、そのあと笑顔になり、元の目に戻る", () => {
  const r = run(() => teaOn, 12);
  const eye = (s: number) => r.find((x) => x.t >= s)!.p;
  assert.ok(eye(1).eyeVis > 0.99);                                        // はじめは、普通の目
  assert.ok(eye(5).eyeVis > 0.99 && Math.abs(eye(5).eyeOpen - MIN_OPEN) < 1e-9); // 飲むあいだは、閉じた目
  assert.ok(eye(8.5).happy > 0.99);                                        // 笑顔
  assert.ok(eye(10.6).eyeVis > 0.99 && eye(10.6).happy === 0); // 元の目
});

test("お茶: 途中で別の動作になったら、カップをしまい、目も元に戻る", () => {
  const r = run((t) => ({ ...base, tea: t < 5 }), 7);
  assert.ok(r.find((x) => x.t >= 4.9)!.p.tea !== null);
  assert.equal(r.find((x) => x.t >= 5.6)!.p.tea, null);
  assert.ok(r[r.length - 1]!.p.eyeVis > 0.99);
});

test("お茶: 『動きを減らす』では、カップを出さない", () => {
  const r = run(() => teaOn, 6, { random: noRandom, reducedMotion: true });
  assert.ok(r.every((x) => x.p.tea === null));
});

test("お茶: 飲み終えて笑顔になってから、フェードアウトの前まで、つぶやく", () => {
  const r = run(() => teaOn, 12);
  const m = (s: number) => r.find((x) => x.t >= s)!.p.murmur;
  assert.equal(m(5), false);   // 飲んでいる間は、つぶやかない
  assert.equal(m(8.5), true);  // 笑顔のあと
  assert.equal(m(10.5), false); // 退場の前に、消える
});

test("お茶: 途中で別の動作になったら、つぶやかない", () => {
  const r = run((t) => ({ ...base, tea: t < 8.2 }), 10);
  assert.ok(r.filter((x) => x.t > 8.8).every((x) => !x.p.murmur));
});

test("お茶: 一連が終わったあとも、視線は正面のまま(カップが消えた場所を見つめ続けない)", () => {
  const teaLook = { ...teaOn, lookX: 0.85, lookY: 0.3 }; // お茶の動作の、目の向き(stage.ts の LOOK_BY_ACTIVITY と同じ)
  const r = run(() => teaLook, 30);
  const x = (s: number) => r.find((v) => v.t >= s)!.p.eyeX;
  assert.ok(x(1) > 20);                    // 始まりは、お茶のほうを見ている
  assert.ok(Math.abs(x(6)) < 1);           // 運んでいる間は、正面
  for (const s of [12, 14, 20, 29]) assert.ok(Math.abs(x(s)) < 1, `${s}秒`); // 終わったあとも、正面
});

test("お茶: 動作に入ってから時間がたっているとき(居眠りから戻った)は、最初からではなく続きから", () => {
  // 動作に入って 6 秒後に始める(sceneSec = 6)。ひと口のあと、皿へ戻る手前
  const r = run(() => ({ ...teaOn, sceneSec: 6 }), 6);
  const first = r.find((x) => x.t >= 0.5)!.p.tea!;
  assert.ok(first.time > 6.4 && first.time < 7, `いまの経過: ${first.time}`);
  assert.ok(first.vis > 0.99); // 現れるのは、すっと(ぱっとではなく)。0.4 秒で出そろう
  assert.ok(r[0]!.p.tea!.vis < 0.1);
  assert.equal(r.find((x) => x.t >= 5.5)!.p.tea, null); // 11.4 秒で、退場する(最初からやり直した場合の 6 + 11.4 まで続かない)
});

test("お茶: 動作に入ってから 12 秒以上たっていたら、出さない(もう終わっている)", () => {
  const r = run(() => ({ ...teaOn, sceneSec: 20 }), 3);
  assert.ok(r.every((x) => x.p.tea === null));
  assert.ok(r.every((x) => !x.p.murmur));
});

test("お茶: 居眠りで一度しまったあと、戻ったときに、最初からやり直さない", () => {
  // 0〜5 秒: お茶 / 5〜6 秒: 居眠り(お茶ではない)/ 6 秒〜: 戻る(動作に入ってから 6 秒)
  const r = run((t) => (t < 5 ? teaOn : t < 6 ? { ...base, eyeOpen: 0 } : { ...teaOn, sceneSec: t }), 12);
  const after = r.find((x) => x.t >= 6.6)!.p.tea!;
  assert.ok(after.time > 6, `続きから: ${after.time}`);
  assert.equal(r.find((x) => x.t >= 11.8)!.p.tea, null); // 動作に入ってから 11.4 秒で終わる
});

// ---- 読書 ----
const readOn = { ...base, read: true, lookX: 0.6, lookY: 0.4 }; // 読書の動作の、目の向き(stage.ts の LOOK_BY_ACTIVITY と同じ)
test("読書: ローネットが現れ、閉じた本が現れ、表紙が開き、1ページめくり、閉じて、消える(1回だけ)", () => {
  const r = run(() => readOn, 13);
  const at = (s: number) => r.find((x) => x.t >= s)!.p.reading;
  assert.ok(at(0.01)!.lorgnetteVis < 0.05 && at(0.01)!.bookVis < 0.001); // 始まりは、ほぼ見えない
  assert.ok(at(1.2)!.lorgnetteVis > 0.99 && at(1.2)!.bookVis > 0 && at(1.2)!.bookVis < 1); // ローネット → 本が現れ始める
  assert.equal(at(2.0)!.open, 0); // 現れたときは、閉じている
  assert.ok(at(1.9)!.bookVis > 0.99);
  assert.ok(at(4.0)!.open > BOOK_OPEN - 0.1 && at(4.0)!.flip === null); // 開いた
  const turn = at(5.6)!;
  assert.ok(turn.flip !== null && turn.flip > 0.08 && turn.flip < 0.92); // めくっている
  assert.equal(at(6.5)!.flip, null);
  assert.ok(at(9.0)!.open === 0 && at(9.3)!.bookVis < 0.9 && at(9.3)!.bookVis > 0); // 閉じて、本が消えていく
  assert.ok(at(10.3)!.bookVis === 0 && at(10.3)!.lorgnetteVis < 0.6); // ローネットも消えていく
  assert.equal(at(11.5), null); // 退場したあとは、出ない
  assert.equal(at(12.9), null); // 繰り返さない
});

test("読書: 目は、本が出るまでと、閉じてからは正面。本を見ている間だけ、右下を見る。ローネットは目と一緒に動く", () => {
  const r = run(() => readOn, 12);
  const at = (s: number) => r.find((x) => x.t >= s)!.p;
  assert.ok(Math.abs(at(1.0).eyeX) < 1 && Math.abs(at(1.0).eyeY) < 1);
  assert.ok(at(4.0).eyeX > 15 && at(4.0).eyeY > 7); // 右下の本
  assert.ok(Math.abs(at(9.5).eyeX) < 1 && Math.abs(at(9.5).eyeY) < 1); // 正面へ戻る
  for (const s of [1.0, 4.0, 9.5]) { const p = at(s); assert.ok(Math.abs(p.reading!.lorgnetteX - (p.eyeX + p.bodyX)) < 1e-9 && p.reading!.lorgnetteY >= p.eyeY + p.bodyY - 1e-9); }
  assert.ok(at(4.0).reading!.lorgnetteY === at(4.0).eyeY + at(4.0).bodyY); // 収まったあとは、上下のずれも、目と同じ
});

test("読書: 目の種類は替えない(閉じない・笑顔にならない)", () => {
  const r = run(() => readOn, 11);
  assert.ok(r.every((x) => x.p.eyeVis > 0.99 && x.p.happy === 0));
});

test("読書: 途中で別の動作になったら、本とローネットをしまい、視線も値どおりに戻る", () => {
  const r = run((t) => (t < 5 ? readOn : base), 7);
  assert.ok(r.find((x) => x.t >= 4.9)!.p.reading !== null);
  assert.equal(r.find((x) => x.t >= 5.6)!.p.reading, null);
  const last = r[r.length - 1]!.p;
  assert.ok(Math.abs(last.eyeX) < 0.5 && Math.abs(last.eyeY) < 0.5);
});

test("読書: 『動きを減らす』では、本もローネットも出さない", () => {
  const r = run(() => readOn, 6, { random: noRandom, reducedMotion: true });
  assert.ok(r.every((x) => x.p.reading === null));
});

test("読書: 動作に入ってから時間がたっているときは、続きから。終わっていたら出さない", () => {
  const mid = run(() => ({ ...readOn, sceneSec: 5 }), 7);
  assert.ok(mid.find((x) => x.t >= 0.6)!.p.reading!.time > 5.4);
  assert.equal(mid.find((x) => x.t >= 6.5)!.p.reading, null); // 10.7 秒で退場
  const over = run(() => ({ ...readOn, sceneSec: 30 }), 2);
  assert.ok(over.every((x) => x.p.reading === null));
});

test("×× の目: 開いた目をいったん消して(何も出ない状態を通して)から ×× が出る。開いた目は出ない", () => {
  const frames = run((t) => ({ ...base, faint: t > 1 }), 3);
  const last = frames[frames.length - 1]!.p;
  assert.equal(last.faint, 1);
  assert.equal(last.eyeVis, 0);
  assert.equal(last.happy, 0);
  assert.ok(frames.some(({ p: f }) => f.faint === 0 && f.eyeVis === 0), "空白の瞬間がある");
});

// ---- おやつ ----
const snackOn = { ...base, snack: true, lookX: 0.8, lookY: 0.4 }; // おやつの動作の、目の向き(stage.ts の LOOK_BY_ACTIVITY と同じ)
test("おやつ: 皿とマカロンが現れ、口もとへ運び、2 口かじって、皿へ戻り、消える(1回だけ)", () => {
  const r = run(() => snackOn, 14);
  const at = (s: number) => r.find((x) => x.t >= s)!.p.snack;
  assert.ok(at(0.01)!.vis < 0.05);
  assert.ok(at(1.2)!.vis > 0.99 && Math.abs(at(1.2)!.macX - 666.2) < 1 && at(1.2)!.bite1 === 0);
  assert.ok(at(4.0)!.macX < 600 && at(4.0)!.macTilt < 0); // 口もとへ
  assert.ok(at(4.5)!.bite1 > 19.9 && at(4.5)!.bite2 === 0); // 1 口目
  assert.ok(at(6.0)!.bite2 > 17.9); // 2 口目
  assert.ok(at(9.3)!.macX > 665 && Math.abs(at(9.3)!.macTilt) < 1e-9); // 皿へ戻った(かじった跡は残る)
  assert.ok(at(9.3)!.bite2 > 17.9);
  assert.equal(at(12), null);
  assert.equal(at(13.9), null);
});

test("おやつ: 目はお茶と同じ(閉じる → 笑顔 → 元の目)。途中で別の動作になったらしまう", () => {
  const r = run(() => snackOn, 12);
  const eye = (s: number) => r.find((x) => x.t >= s)!.p;
  assert.ok(eye(1).eyeVis > 0.99);
  assert.ok(eye(5).eyeVis > 0.99 && Math.abs(eye(5).eyeOpen - MIN_OPEN) < 1e-9);
  assert.ok(eye(8.5).happy > 0.99);
  assert.ok(eye(10.6).eyeVis > 0.99 && eye(10.6).happy === 0);
  const r2 = run((t) => ({ ...base, snack: t < 5 }), 7);
  assert.ok(r2.find((x) => x.t >= 4.9)!.p.snack !== null);
  assert.equal(r2.find((x) => x.t >= 5.6)!.p.snack, null);
});

// ---- 調べる ----
const researchOn = { ...base, research: true, lookX: 0, lookY: 0.12 }; // 調べるの動作の、目の向き(stage.ts の LOOK_BY_ACTIVITY と同じ)
test("調べる: 虫めがねが現れ、動作が続くあいだ、左の目にあてたまま。終わると、しまう", () => {
  const r = run((t) => ({ ...researchOn, research: t < 20 }), 22);
  const at = (s: number) => r.find((x) => x.t >= s)!.p.research;
  assert.ok(at(0.01)!.vis < 0.05);
  assert.ok(at(1.5)!.vis > 0.99);
  assert.ok(Math.abs(at(1.5)!.glassX - 418) < 8 && Math.abs(at(1.5)!.glassY - 580) < 10); // 左の目に押しあてている
  assert.ok(at(19)!.vis > 0.99); // 続くあいだは、出たまま(繰り返して現れ直さない)
  const sc = r.filter((x) => x.t > 1 && x.t < 19).map((x) => x.p.research!.glassScale);
  assert.ok(Math.max(...sc) > 1.25 && Math.min(...sc) < 1.05); // レンズが大小する
  const ez = r.filter((x) => x.t > 1 && x.t < 19).map((x) => x.p.leftEyeZoom);
  assert.ok(Math.max(...ez) > 1.4 && Math.min(...ez) < 1.2 && Math.min(...ez) > 1); // 目も、それに合わせて大小する(いつも少し大きい)
  assert.equal(at(21), null); // 動作が終わると、しまう
});

test("調べる: 動きを減らす設定では出さない", () => {
  const r = run(() => researchOn, 3, { reducedMotion: true });
  assert.ok(r.every((x) => x.p.research === null));
});

// ---- 書く ----
const writeOn = { ...base, write: true, lookX: 0.9, lookY: 0.8 }; // 書くの動作の、目の向き(stage.ts の LOOK_BY_ACTIVITY と同じ)
test("書く: 紙とペンが現れ、1 行ずつ書き、3 行書くと紙が新しくなって、また書く", () => {
  const r = run(() => writeOn, 20);
  const at = (s: number) => r.find((x) => x.t >= s)!.p.write!;
  assert.ok(r[0]!.p.write!.vis < 0.05);
  assert.ok(at(1.5).vis > 0.99);
  assert.ok(at(1.5).lines[0] > 0 && at(1.5).lines[0] < 1 && at(1.5).lines[1] === 0); // 1 行目を書いている
  assert.ok(at(3.2).lines[0] === 1 && at(3.2).lines[1] > 0); // 2 行目へ
  assert.ok(at(6.5).lines[2] === 1 && at(6.5).inkVis === 1); // 3 行そろった
  assert.ok(at(8.0).inkVis < 1); // 紙が新しくなる(消えていく)
  assert.ok(at(8.4 + 1.5).lines[0] > 0 && at(8.4 + 1.5).lines[1] === 0); // また 1 行目から
});

test("書く: 動作が終わるとしまう", () => {
  const r = run((t) => ({ ...writeOn, write: t < 5 }), 7);
  assert.ok(r.find((x) => x.t >= 4.9)!.p.write !== null);
  assert.equal(r.find((x) => x.t >= 5.6)!.p.write, null);
});
