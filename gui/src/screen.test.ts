import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTO_RETURN_MS, shouldEnterChat, shouldReturnHome } from "./screen.ts";
import { bubbleKey, bubbleLine, hideDelay, latestReply, BUBBLE_MS } from "./bubbleView.ts";
import { handAngles } from "./clock.ts";
import type { Bubble } from "./chatReducer.ts";

const b = (over: Partial<Bubble>): Bubble => ({ id: "o1", from: "ojo", text: "", status: "done", ...over });

test("作業が始まったら、会話をしているときだけ、チャット画面へ。会話の無い裏の作業では、ホームのまま", () => {
  assert.equal(shouldEnterChat("idle", "work", true), true);
  assert.equal(shouldEnterChat("talk", "work", true), true);
  assert.equal(shouldEnterChat(null, "work", true), true); // 作業の途中で画面を開いた
  assert.equal(shouldEnterChat("idle", "work", false), false);
  assert.equal(shouldEnterChat("work", "work", true), false); // 作業が続いているだけでは、手で戻っても、また切り替えない
  for (const m of ["idle", "listen", "talk"] as const) assert.equal(shouldEnterChat("idle", m, true), false, m);
});

test("チャット画面から、3 分何も無ければ自動でホームへ。作業中は戻さない。ホームでは何もしない", () => {
  const t0 = 1_000_000;
  assert.equal(shouldReturnHome("chat", "idle", t0, t0 + AUTO_RETURN_MS - 1), false);
  assert.equal(shouldReturnHome("chat", "idle", t0, t0 + AUTO_RETURN_MS), true);
  assert.equal(shouldReturnHome("chat", "work", t0, t0 + AUTO_RETURN_MS * 5), false);
  assert.equal(shouldReturnHome("chat", null, t0, t0 + AUTO_RETURN_MS), true); // 状態が分からなくても、戻す
  assert.equal(shouldReturnHome("home", "idle", t0, t0 + AUTO_RETURN_MS * 5), false);
  assert.equal(AUTO_RETURN_MS, 180_000);
});

test("吹き出し: 最新のお嬢様の発言を選ぶ。自分の発言は選ばない", () => {
  assert.equal(latestReply([]), null);
  assert.equal(latestReply([b({ id: "m1", from: "me", text: "こんにちは" })]), null);
  const list = [b({ id: "o1", text: "一つ目" }), b({ id: "m2", from: "me", text: "あ" }), b({ id: "o2", text: "二つ目" })];
  assert.equal(latestReply(list)!.id, "o2");
});

test("吹き出し: 待っている間は「…」、頭の空行は見せない、失敗は知らせる", () => {
  assert.equal(bubbleLine(b({ status: "waiting" })), "…");
  assert.equal(bubbleLine(b({ text: "\n\nごきげんよう" })), "ごきげんよう");
  assert.equal(bubbleLine(b({ status: "failed" })), "返事が届きませんでしたわ…");
  assert.match(bubbleLine(b({ status: "failed", text: "途中まで" })), /^途中まで/);
  assert.equal(bubbleLine(b({ status: "interrupted", text: "続きは" })), "続きは");
});

test("吹き出し: 待っている間は出し続け、それ以外は数秒で消す。言葉が増えるたびに印が変わる", () => {
  assert.equal(hideDelay(b({ status: "waiting" })), null);
  for (const s of ["streaming", "done", "failed", "interrupted"] as const) assert.equal(hideDelay(b({ status: s })), BUBBLE_MS, s);
  assert.notEqual(bubbleKey(b({ text: "あ" })), bubbleKey(b({ text: "あい" })));
  assert.notEqual(bubbleKey(b({ status: "streaming" })), bubbleKey(b({ status: "done" })));
  assert.equal(bubbleKey(null), "");
});

test("古時計: 15 分きざみに丸める。60 分は次の時へ繰り上げる", () => {
  const at = (h: number, m: number) => handAngles(new Date(2026, 0, 1, h, m));
  assert.deepEqual(at(3, 0), { hour: 90, minute: 0 });
  assert.deepEqual(at(3, 7), { hour: 90, minute: 0 }); // 7 分 → 0 分
  assert.deepEqual(at(3, 8), { hour: 97.5, minute: 90 }); // 8 分 → 15 分
  assert.deepEqual(at(3, 53), { hour: 120, minute: 0 }); // 53 分 → 4 時
  assert.deepEqual(at(0, 0), { hour: 0, minute: 0 });
  assert.deepEqual(at(12, 30), { hour: 15, minute: 180 });
  assert.deepEqual(at(23, 53), { hour: 0, minute: 0 }); // 24 時 = 0 時
});
