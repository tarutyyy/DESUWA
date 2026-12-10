import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIVITY_LABELS, EXPRESSION_LABELS, MODE_LABELS, labelOf, parseState } from "./labels.ts";
// 試験のなかだけ、コアの種類の一覧(実行時の値)を読む。画面の本体は、コアの実行時の部品に依存しない。
import { ACTIVITIES, EXPRESSIONS, MODES } from "../../core/src/engine/types.ts";

test("名前の表は、コアの種類の全部を過不足なく持つ(型の検査に加えて、実行時にも)", () => {
  assert.deepEqual(Object.keys(MODE_LABELS).sort(), [...MODES].sort());
  assert.deepEqual(Object.keys(ACTIVITY_LABELS).sort(), [...ACTIVITIES].sort());
  assert.deepEqual(Object.keys(EXPRESSION_LABELS).sort(), [...EXPRESSIONS].sort());
});

test("labelOf: 知っている値は日本語の名前、知らない値はそのままの文字を灰色で", () => {
  assert.deepEqual(labelOf(MODE_LABELS, "talk"), { text: "お話", tone: "green" });
  assert.deepEqual(labelOf(MODE_LABELS, "nanika"), { text: "nanika", tone: "gray" });
  assert.deepEqual(labelOf(MODE_LABELS, ""), { text: "", tone: "gray" });
});

test("labelOf: constructor や __proto__ のような名前が来ても、表の継承を拾わない", () => {
  for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.deepEqual(labelOf(MODE_LABELS, name), { text: name, tone: "gray" }, name);
  }
});

test("parseState: 3つとも文字なら受け取る(知らない値でも)。壊れたデータ・欠け・文字でない値は null", () => {
  assert.deepEqual(parseState('{"mode":"idle","activity":"tea","expression":"neutral"}'), { mode: "idle", activity: "tea", expression: "neutral", link: "ok", activityAgeMs: 0 });
  assert.deepEqual(parseState('{"mode":"x","activity":"y","expression":"z","extra":1}'), { mode: "x", activity: "y", expression: "z", link: "ok", activityAgeMs: 0 });
  for (const bad of ["", "{", "null", "[]", "1", "{}", '{"mode":"idle"}', '{"mode":"idle","activity":"tea","expression":1}', '{"mode":null,"activity":"a","expression":"b"}']) {
    assert.equal(parseState(bad), null, bad);
  }
});

test("parseState: activityAgeMs は、0 以上の数のときだけ受け取る。無い・おかしい値は 0(古いコアでも動く)", () => {
  const a = (v: string) => parseState(`{"mode":"idle","activity":"tea","expression":"neutral","activityAgeMs":${v}}`)!.activityAgeMs;
  assert.equal(a("12345"), 12345);
  assert.equal(a("0"), 0);
  for (const bad of ["-1", '"5"', "null", "[]"]) assert.equal(a(bad), 0, bad);
});

test("parseState: link は degraded のときだけ degraded。無い・知らない値は ok(古いコアでも動く)", () => {
  const s = (link: string) => parseState(`{"mode":"idle","activity":"tea","expression":"neutral","link":${link}}`)!.link;
  assert.equal(s('"degraded"'), "degraded");
  for (const v of ['"ok"', '"nanika"', "1", "null", "true"]) assert.equal(s(v), "ok", v);
});
