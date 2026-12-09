import { test } from "node:test";
import assert from "node:assert/strict";
import { isDozing, watchDoze } from "./doze.ts";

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

test("isDozing: 回線の居眠り、または link が degraded のとき居眠り。どちらでもなければ起きている", () => {
  assert.equal(isDozing(false, "ok"), false);
  assert.equal(isDozing(false, undefined), false);
  assert.equal(isDozing(true, "ok"), true);
  assert.equal(isDozing(false, "degraded"), true);
  assert.equal(isDozing(true, "degraded"), true);
});
