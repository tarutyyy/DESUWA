import { test } from "node:test";
import assert from "node:assert/strict";
import { clampFeet, marginsOf, placementYOf } from "./limits.ts";

test("余白: 正は余裕、負は重なり", () => {
  const m = marginsOf({ viewH: 800, charTop: 300, shadowBottom: 640, chipsBottom: 60, inputTop: 730 });
  assert.deepEqual(m, { aboveToChips: 240, aboveToScreen: 300, belowToInput: 90, belowToScreen: 160 });
  const over = marginsOf({ viewH: 800, charTop: 40, shadowBottom: 760, chipsBottom: 60, inputTop: 730 });
  assert.equal(over.aboveToChips, -20);
  assert.equal(over.belowToInput, -30);
});

test("足もとの高さ: 整数に丸め、0〜画面の高さに収める。数字以外は 0", () => {
  assert.equal(clampFeet(146.4, 812), 146);
  assert.equal(clampFeet("abc", 812), 0);
  assert.equal(clampFeet(-3, 812), 0);
  assert.equal(clampFeet(5000, 812), 812);
});

test("足もとの高さを、置き場所 y に変える(既定の y=0.82 は、下端から 18%)", () => {
  assert.equal(placementYOf(0, 800), 1);
  assert.ok(Math.abs(placementYOf(144, 800) - 0.82) < 1e-9);
});
