import { test } from "node:test";
import assert from "node:assert/strict";
import { bandsFor, isGuide } from "./positionGuide.ts";

test("帯は、いまの端から下へ、4px ごと。最後は、ページの下端で切れる", () => {
  assert.deepEqual(bandsFor(12), [{ from: 0, to: 4 }, { from: 4, to: 8 }, { from: 8, to: 12 }]);
  assert.deepEqual(bandsFor(10), [{ from: 0, to: 4 }, { from: 4, to: 8 }, { from: 8, to: 10 }]);
  assert.deepEqual(bandsFor(0), []);
});

test("/#guide のときだけ出す", () => {
  assert.equal(isGuide("#guide"), true);
  assert.equal(isGuide("#stage"), false);
  assert.equal(isGuide(""), false);
});

test("入力欄の持ち上げ量: 整数に丸め、0〜200 に収める。数字以外は 0", async () => {
  const { clampLift, MAX_LIFT } = await import("./positionGuide.ts");
  assert.equal(clampLift(12), 12);
  assert.equal(clampLift("7.6"), 8);
  assert.equal(clampLift(-5), 0);
  assert.equal(clampLift("abc"), 0);
  assert.equal(clampLift(""), 0);
  assert.equal(clampLift(NaN), 0);
  assert.equal(clampLift(999), MAX_LIFT);
});
