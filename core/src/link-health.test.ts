import { test } from "node:test";
import assert from "node:assert/strict";
import { createLinkHealth, HEALTH_FAILS_TO_DEGRADE, REPLY_FAILURE_TTL_MS } from "./link-health.ts";
import type { LinkStatus } from "./link-health.ts";
import { fakeClock } from "../test/fake-clock.ts";

function setup() {
  const clock = fakeClock();
  const h = createLinkHealth({ timers: clock.once });
  const seen: LinkStatus[] = [];
  h.subscribe((s) => seen.push(s));
  return { clock, h, seen };
}

test("はじめは ok。Hermes の確認は、1回の失敗では不調にしない。2回続けて失敗で不調、成功で回復", () => {
  const { h, seen } = setup();
  assert.equal(h.current(), "ok");
  h.reportHealth(false);
  assert.equal(h.current(), "ok");
  h.reportHealth(false);
  assert.equal(h.current(), "degraded");
  h.reportHealth(false); // 続いても、知らせは増えない
  h.reportHealth(true);
  assert.equal(h.current(), "ok");
  assert.deepEqual(seen, ["degraded", "ok"]);
  assert.equal(HEALTH_FAILS_TO_DEGRADE, 2);
});

test("失敗の間に成功が挟まれば、数え直す(失敗・成功・失敗では不調にならない)", () => {
  const { h } = setup();
  h.reportHealth(false); h.reportHealth(true); h.reportHealth(false);
  assert.equal(h.current(), "ok");
});

test("返事の失敗系(始められない・失敗・途切れ・時間切れ)は、1回で不調。完了で回復", () => {
  for (const outcome of ["not-started", "failed", "lost", "timeout"] as const) {
    const { h, seen } = setup();
    h.reportReply(outcome);
    assert.equal(h.current(), "degraded", outcome);
    h.reportReply("completed");
    assert.equal(h.current(), "ok", outcome);
    assert.deepEqual(seen, ["degraded", "ok"], outcome);
  }
});

test("中止・中断は、不調でも回復でもない", () => {
  const { h, seen } = setup();
  h.reportReply("cancelled"); h.reportReply("interrupted");
  assert.equal(h.current(), "ok");
  h.reportReply("failed");
  h.reportReply("cancelled"); // 不調のまま、変わらない
  assert.equal(h.current(), "degraded");
  assert.deepEqual(seen, ["degraded"]);
});

test("返事の失敗による不調は、5分たつと回復と見なす。新しい失敗は、数え直す", () => {
  const { clock, h, seen } = setup();
  h.reportReply("failed");
  clock.advance(REPLY_FAILURE_TTL_MS - 1000);
  assert.equal(h.current(), "degraded");
  h.reportReply("lost"); // 数え直し
  clock.advance(REPLY_FAILURE_TTL_MS - 1000);
  assert.equal(h.current(), "degraded");
  clock.advance(1000);
  assert.equal(h.current(), "ok");
  assert.deepEqual(seen, ["degraded", "ok"]);
});

test("Hermes の確認が成功しても、返事の失敗による不調は消えない。逆も同じ", () => {
  const { h } = setup();
  h.reportReply("failed");
  h.reportHealth(true);
  assert.equal(h.current(), "degraded");
  h.reportHealth(false); h.reportHealth(false);
  h.reportReply("completed"); // Hermes が落ちている間は、返事の完了があっても不調のまま
  assert.equal(h.current(), "degraded");
  h.reportHealth(true);
  assert.equal(h.current(), "ok");
});

test("聞き手の失敗で、全体は止まらない。止めると、期限のタイマーも消える", () => {
  const { clock, h } = setup();
  h.subscribe(() => { throw new Error("x"); });
  h.reportReply("failed");
  assert.equal(h.current(), "degraded");
  assert.equal(clock.count(), 1);
  h.stop();
  assert.equal(clock.count(), 0);
});
