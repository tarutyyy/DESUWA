import { test } from "node:test";
import assert from "node:assert/strict";
import { homeSay, TEA_MURMUR } from "./bubbleView.ts";
import type { Bubble } from "./chatReducer.ts";

const reply: Bubble = { id: "1", from: "ojo", text: "ごきげんよう", status: "done" };

test("ホームの吹き出し: 何も無く、つぶやきでもなければ、出さない", () => {
  assert.deepEqual(homeSay(null, null, false, false), { text: "", visible: false });
  assert.deepEqual(homeSay(null, reply, false, false), { text: "ごきげんよう", visible: false });
});

test("ホームの吹き出し: 返事が出ている間は、返事を出す(つぶやきより優先)", () => {
  assert.deepEqual(homeSay(null, reply, true, true), { text: "ごきげんよう", visible: true });
});

test("ホームの吹き出し: タップの一言も、つぶやきより優先する", () => {
  assert.deepEqual(homeSay("なにかご用ですの?", null, true, true), { text: "なにかご用ですの?", visible: true });
});

test("ホームの吹き出し: 何も出ていなくて、お茶のつぶやきの間なら、つぶやきを出す", () => {
  assert.deepEqual(homeSay(null, null, false, true), { text: TEA_MURMUR, visible: true });
  assert.deepEqual(homeSay(null, reply, false, true), { text: TEA_MURMUR, visible: true }); // 返事が引っ込んだあと
  assert.equal(TEA_MURMUR, "美味ですわ");
});
