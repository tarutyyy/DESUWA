import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_FACTS } from "./facts.ts";
import type { Facts } from "./facts.ts";
import { decideMode } from "./mode.ts";

const tool = { id: "t1", kind: "task" as const, expiresAt: 1000 };
const f = (p: Partial<Facts>): Facts => ({ ...EMPTY_FACTS, ...p });

test("5行それぞれ", () => {
  assert.equal(decideMode(f({ typingUntil: 100 })), "listen");
  assert.equal(decideMode(f({ tools: [tool] })), "work");
  assert.equal(decideMode(f({ talking: true })), "talk");
  assert.equal(decideMode(f({ lastActivityAt: 0 })), "listen");
  assert.equal(decideMode(EMPTY_FACTS), "idle");
});

test("優先が衝突するとき", () => {
  assert.equal(decideMode(f({ typingUntil: 100, tools: [tool] })), "listen"); // 入力中 > 作業
  assert.equal(decideMode(f({ tools: [tool], talking: true })), "work"); // 作業 > お話
  assert.equal(decideMode(f({ talking: true, lastActivityAt: 0 })), "talk"); // お話 > 会話中
  assert.equal(decideMode(f({ typingUntil: 100, talking: true })), "listen"); // 入力中 > お話
});

test("会話していなくても、ツールが動けば作業(裏作業)", () => {
  assert.equal(decideMode(f({ tools: [tool], lastActivityAt: null })), "work");
});
