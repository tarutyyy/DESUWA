import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PLACEMENT, FACE_BY_EXPRESSION, LOOK_BY_ACTIVITY, placementStyle, valuesFor } from "./stage.ts";
import { ACTIVITIES, EXPRESSIONS } from "../../core/src/engine/types.ts";
import { COMBINATION_COUNT, MODE_OF_ACTIVITY, isStageDebug, isReadDebug, isTeaDebug, stateOf } from "./stageDebug.ts";
import type { EngineState } from "./types.ts";

test("動作に入ってからの経過(sceneSec)を、絵へ渡す。居眠り・思案のときは 0、負の値は 0 に直す", () => {
  const tea: EngineState = { mode: "idle", activity: "tea", expression: "neutral" };
  assert.equal(valuesFor(tea, false, false, 7.5).sceneSec, 7.5);
  assert.equal(valuesFor(tea, false, false).sceneSec, 0);
  assert.equal(valuesFor(tea, false, false, -3).sceneSec, 0);
  assert.equal(valuesFor(tea, true, false, 7.5).sceneSec, 0);
});

test("表は、コアの動作と表情を過不足なく持つ(型の検査に加えて、実行時にも)", () => {
  assert.deepEqual(Object.keys(LOOK_BY_ACTIVITY).sort(), [...ACTIVITIES].sort());
  assert.deepEqual(Object.keys(FACE_BY_EXPRESSION).sort(), [...EXPRESSIONS].sort());
});

test("全部の動作と表情の組み合わせで、値が範囲に収まる", () => {
  for (const activity of ACTIVITIES) for (const expression of EXPRESSIONS) {
    const v = valuesFor({ mode: "idle", activity, expression }, false);
    for (const k of ["lookX", "lookY"] as const) assert.ok(v[k] >= -1 && v[k] <= 1, `${activity} ${k}`);
    for (const k of ["eyeOpen", "worry", "happy"] as const) assert.ok(v[k] >= 0 && v[k] <= 1, `${activity} ${k}`);
  }
});

test("体が揺れるのは、話しているときだけ", () => {
  for (const activity of ACTIVITIES) {
    const v = valuesFor({ mode: "talk", activity, expression: "neutral" }, false);
    assert.equal(v.bodyMotion === "shake", activity === "speaking", activity);
  }
});

test("喜びは目を弧に、困りは目尻を下げる。通常は、どちらでもない", () => {
  const s = (expression: EngineState["expression"]) => valuesFor({ mode: "idle", activity: "tea", expression }, false);
  assert.deepEqual([s("joy").happy, s("joy").worry], [1, 0]);
  assert.deepEqual([s("trouble").happy, s("trouble").worry > 0], [0, true]);
  assert.deepEqual([s("neutral").happy, s("neutral").worry], [0, 0]);
});

test("居眠りは、状態にかかわらず、目を閉じて揺れない", () => {
  const v = valuesFor({ mode: "talk", activity: "speaking", expression: "joy" }, true);
  assert.equal(v.eyeOpen, 0);
  assert.equal(v.bodyMotion, "breath");
  assert.equal(v.happy, 0);
});

test("状態が無い・知らない値でも、壊さず、正面を向いた通常の顔", () => {
  const n = valuesFor(null, false);
  assert.deepEqual([n.lookX, n.lookY, n.eyeOpen, n.worry, n.happy, n.bodyMotion], [0, 0, 1, 0, 0, "breath"]);
  const u = valuesFor({ mode: "x", activity: "constructor", expression: "__proto__" } as unknown as EngineState, false);
  assert.deepEqual(u, n);
});

test("置き場所は、動作と無関係に、舞台の割合から位置を出す", () => {
  assert.deepEqual(placementStyle(DEFAULT_PLACEMENT), { left: "50%", top: "66%", transform: "translate(-50%, -100%) scale(1)" });
  assert.deepEqual(placementStyle({ x: 0.25, y: 0.5, scale: 0.4 }), { left: "25%", top: "50%", transform: "translate(-50%, -100%) scale(0.4)" });
});

test("手動の切り替え画面: #stage のときだけ出す", () => {
  assert.equal(isStageDebug("#stage"), true);
  for (const h of ["", "#", "#stage2", "#chat"]) assert.equal(isStageDebug(h), false, h);
});

test("手動の切り替え画面: 動作からモードを決め(コアの対応と同じ)、組み合わせは 動作 × 表情", () => {
  assert.deepEqual(Object.keys(MODE_OF_ACTIVITY).sort(), [...ACTIVITIES].sort());
  assert.deepEqual(stateOf("speaking", "joy"), { mode: "talk", activity: "speaking", expression: "joy" });
  assert.equal(stateOf("research", "trouble").mode, "work");
  assert.equal(COMBINATION_COUNT, ACTIVITIES.length * EXPRESSIONS.length);
});

test("返事の最初の言葉を待つ間(お話中)は、体を揺らさず、右上を眺める", () => {
  const talk: EngineState = { mode: "talk", activity: "speaking", expression: "neutral" };
  const v = valuesFor(talk, false, true);
  assert.equal(v.bodyMotion, "breath");
  assert.ok(v.lookX > 0 && v.lookY < 0, "右上");
  assert.equal(v.eyeOpen, 1);
  assert.equal(valuesFor(talk, false, false).bodyMotion, "shake"); // 話し始めたら、揺れる
});

test("思案は、お話中だけ。作業中・待機中や居眠りには、効かない", () => {
  const tea: EngineState = { mode: "idle", activity: "tea", expression: "neutral" };
  assert.deepEqual(valuesFor(tea, false, true), valuesFor(tea, false, false));
  const work: EngineState = { mode: "work", activity: "research", expression: "neutral" };
  assert.deepEqual(valuesFor(work, false, true), valuesFor(work, false, false));
  const talk: EngineState = { mode: "talk", activity: "speaking", expression: "neutral" };
  assert.equal(valuesFor(talk, true, true).eyeOpen, 0);
});

test("お茶のデバッグ画面: #tea のときだけ出す", () => {
  assert.equal(isTeaDebug("#tea"), true);
  for (const h of ["", "#", "#stage", "#tea2"]) assert.equal(isTeaDebug(h), false, h);
});

test("読書: 読書の動作の間だけ read が true(居眠り・思案のときは false)", () => {
  const read: EngineState = { mode: "idle", activity: "read", expression: "neutral" };
  assert.equal(valuesFor(read, false).read, true);
  assert.equal(valuesFor(read, false).tea, false);
  assert.equal(valuesFor({ ...read, activity: "tea" }, false).read, false);
  assert.equal(valuesFor(read, true).read, false);
  assert.equal(valuesFor({ mode: "talk", activity: "speaking", expression: "neutral" }, false, true).read, false);
  assert.equal(valuesFor(null, false).read, false);
});

test("おやつ・調べる・書く: それぞれの動作の間だけ、対応する値が true(居眠りのときは false)", () => {
  for (const [act, key] of [["snack", "snack"], ["research", "research"], ["write", "write"]] as const) {
    const st: EngineState = { mode: act === "snack" ? "idle" : "work", activity: act, expression: "neutral" };
    const v = valuesFor(st, false) as unknown as Record<string, boolean>;
    for (const k of ["snack", "research", "write", "tea", "read"]) assert.equal(v[k], k === key, `${act}:${k}`);
    assert.equal((valuesFor(st, true) as unknown as Record<string, boolean>)[key], false);
  }
  assert.equal(valuesFor(null, false).write, false);
});

test("読書のデバッグ画面: #read のときだけ出す", () => {
  assert.equal(isReadDebug("#read"), true);
  for (const h of ["", "#", "#tea", "#reading"]) assert.equal(isReadDebug(h), false, h);
});

test("valuesFor: 不調(faint)は目を閉じずに ×× にする。回線の居眠りのほうが優先", () => {
  assert.equal(valuesFor(null, false, false, 0, true).faint, true);
  assert.equal(valuesFor(null, false, false, 0, true).eyeOpen, 1);
  assert.equal(valuesFor(null, true, false, 0, true).faint, false);
  assert.equal(valuesFor(null, false).faint, false);
});
