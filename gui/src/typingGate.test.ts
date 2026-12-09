import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldSendTyping, TYPING_INTERVAL_MS } from "./typingGate.ts";

test("初めての入力は、すぐ送る", () => {
  assert.equal(shouldSendTyping("あ", 1000, null), true);
});

test("前回から間隔が経つまでは送らない。ちょうど経ったら送る(境目)", () => {
  assert.equal(shouldSendTyping("あ", 2999, 1000, 2000), false);
  assert.equal(shouldSendTyping("あ", 3000, 1000, 2000), true);
  assert.equal(shouldSendTyping("あ", 3001, 1000, 2000), true);
  assert.equal(shouldSendTyping("あ", 1000, 1000, 2000), false); // 同じ時刻
});

test("空・空白だけは送らない(初回でも、間隔が経っていても)", () => {
  for (const t of ["", " ", "\n", "　\t"]) {
    assert.equal(shouldSendTyping(t, 1000, null), false);
    assert.equal(shouldSendTyping(t, 99999, 1000), false);
  }
});

test("間隔の既定は 2 秒。コアの「入力中」が続く 3 秒(typingHoldMs)より短い", () => {
  assert.equal(TYPING_INTERVAL_MS, 2000);
  assert.ok(TYPING_INTERVAL_MS < 3000);
  assert.equal(shouldSendTyping("あ", 1999, 0), false);
  assert.equal(shouldSendTyping("あ", 2000, 0), true);
});

test("打ち続けても、送るのは2秒に1回(300ms ごとの入力を8秒)", () => {
  let last: number | null = null;
  let sent = 0;
  for (let now = 0; now < 8000; now += 300) {
    if (shouldSendTyping("あ", now, last)) { last = now; sent++; }
  }
  assert.equal(sent, 4);
});
