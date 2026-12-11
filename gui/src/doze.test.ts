import { test } from "node:test";
import assert from "node:assert/strict";
import { isFaint, watchDoze } from "./doze.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("切れてもすぐには居眠りにしない。時間がたってもつながらなければ、居眠りにする", async () => {
  const log: boolean[] = [];
  const stop = watchDoze("closed", (d) => log.push(d), 30);
  await wait(10);
  assert.deepEqual(log, []);
  await wait(40);
  assert.deepEqual(log, [true]);
  stop();
});

test("短い切断(時間内につながる)では、居眠りにならない", async () => {
  const log: boolean[] = [];
  const stop = watchDoze("closed", (d) => log.push(d), 30);
  stop(); // つながって、状態が変わった(effect の後始末)
  await wait(50);
  assert.deepEqual(log, []);
});

test("つながっている・接続中は、すぐ起きる(居眠りでない)", () => {
  for (const s of ["open", "connecting"] as const) {
    const log: boolean[] = [];
    watchDoze(s, (d) => log.push(d), 30);
    assert.deepEqual(log, [false], s);
  }
});

test("isFaint: 回線が切れていなくて link が degraded のときだけ ×× の目。回線の居眠りが優先", () => {
  assert.equal(isFaint(false, "ok"), false);
  assert.equal(isFaint(false, undefined), false);
  assert.equal(isFaint(true, "ok"), false);
  assert.equal(isFaint(false, "degraded"), true);
  assert.equal(isFaint(true, "degraded"), false);
});
