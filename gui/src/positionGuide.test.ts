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
