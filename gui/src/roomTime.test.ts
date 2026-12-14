import { test } from "node:test";
import assert from "node:assert/strict";
import { timeOfDay } from "./roomTime.ts";

const at = (h: number, m = 0) => new Date(2026, 0, 1, h, m);

test("時間帯の区切り: 昼 6–16 / 夕方 16–19 / 夜 19–6", () => {
  assert.equal(timeOfDay(at(5, 59)), "night");
  assert.equal(timeOfDay(at(6)), "day");
  assert.equal(timeOfDay(at(15, 59)), "day");
  assert.equal(timeOfDay(at(16)), "evening");
  assert.equal(timeOfDay(at(18, 59)), "evening");
  assert.equal(timeOfDay(at(19)), "night");
  assert.equal(timeOfDay(at(0)), "night");
  assert.equal(timeOfDay(at(23, 59)), "night");
});
