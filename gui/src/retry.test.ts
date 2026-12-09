import { test } from "node:test";
import assert from "node:assert/strict";
import { RETRY_WAITS_MS, retryWait } from "./retry.ts";

test("つなぎ直しの待ちは、1・2・4・8・10 秒。それ以降は 10 秒のまま", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(retryWait), [1000, 2000, 4000, 8000, 10000]);
  for (const n of [6, 7, 100, 1e9]) assert.equal(retryWait(n), 10000, String(n));
});

test("失敗の回数が 0 以下でも、最初の待ちを返す(壊れない)", () => {
  for (const n of [0, -1, -100]) assert.equal(retryWait(n), 1000, String(n));
});

test("待ちは、だんだん長く、10 秒を超えない", () => {
  for (let i = 1; i < RETRY_WAITS_MS.length; i++) assert.ok(RETRY_WAITS_MS[i]! >= RETRY_WAITS_MS[i - 1]!);
  assert.ok(Math.max(...RETRY_WAITS_MS) <= 10000);
});
