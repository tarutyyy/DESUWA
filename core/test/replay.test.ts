import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expressionSequence, FIXTURE_DIR, loadFixture, modeSequence, replay, shownSequence } from "./replay.ts";

const closedCount = (log: ReturnType<typeof replay>) =>
  log.flatMap((l) => l.notices).filter((n) => n.type === "conversation.closed").length;
const seenActivities = (log: ReturnType<typeof replay>) => new Set(log.map((l) => l.state.activity));
const finalState = (log: ReturnType<typeof replay>) => log.at(-1)!.state;

test("実機の会話(ツール3つ): 傾聴なし → お話 → 作業 → お話 → … → 傾聴 → 待機。喜び1回、閉じる通知1回", () => {
  const log = replay(loadFixture("api-three-tools"));
  assert.deepEqual(modeSequence(log), ["idle", "talk", "work", "talk", "work", "talk", "listen", "idle"]);
  assert.deepEqual(expressionSequence(log), ["neutral", "joy", "neutral"]);
  assert.equal(closedCount(log), 1);
  assert.ok(seenActivities(log).has("research"));
  assert.ok(seenActivities(log).has("task")); // terminal
  assert.equal(finalState(log).mode, "idle");
  assert.equal(finalState(log).expression, "neutral");
});

test("実機の会話(ツールが失敗): 困りになり、喜びは出ない。時間で通常に戻る", () => {
  const log = replay(loadFixture("api-read-error"));
  assert.deepEqual(expressionSequence(log), ["neutral", "trouble", "neutral"]);
  assert.ok(!log.some((l) => l.state.expression === "joy"));
  assert.deepEqual(modeSequence(log), ["idle", "talk", "work", "talk", "listen", "idle"]);
  assert.equal(closedCount(log), 1);
});

test("実機の裏作業(会話なし): 傾聴・お話は出ない。閉じる通知は出ない。最後は待機", () => {
  for (const name of ["cron-skill-and-read", "cli-read"]) {
    const log = replay(loadFixture(name));
    const modes = new Set(modeSequence(log));
    assert.ok(!modes.has("talk") && !modes.has("listen"), name);
    assert.equal(closedCount(log), 0, name);
    assert.equal(finalState(log).mode, "idle", name);
    assert.deepEqual(expressionSequence(log), ["neutral", "joy", "neutral"], name);
  }
  assert.ok(modeSequence(replay(loadFixture("cron-skill-and-read"))).includes("work"));
});

test("再生は、何度やっても同じ結果になる", () => {
  const a = shownSequence(replay(loadFixture("api-three-tools")));
  const b = shownSequence(replay(loadFixture("api-three-tools")));
  assert.deepEqual(a, b);
});

// ---- 安全の確認: 再生用データに、会話の本文などが混ざっていないこと ----
test("再生用データには、許可した項目だけがある(本文が混ざらない)", () => {
  const files = readdirSync(FIXTURE_DIR).filter((f) => f.endsWith(".json"));
  assert.ok(files.length >= 4);
  const topKeys = ["platform", "records", "source"];
  const recKeys = ["call", "completed", "event", "failed", "status", "t", "tool"];
  const events = ["on_session_start", "on_session_end", "pre_tool_call", "post_tool_call"];
  for (const file of files) {
    const text = readFileSync(join(FIXTURE_DIR, file), "utf8");
    const d = JSON.parse(text);
    assert.deepEqual(Object.keys(d).sort(), topKeys, file);
    assert.ok(["cron", "cli", "api_server", "other"].includes(d.platform), file);
    for (const r of d.records) {
      assert.ok(Object.keys(r).every((k) => recKeys.includes(k)), `${file}: ${Object.keys(r)}`);
      assert.ok(events.includes(r.event), file);
      assert.ok(Number.isInteger(r.t), file);
      if (r.tool !== undefined) assert.match(r.tool, /^[a-z_]{1,40}$/, file);
      if (r.call !== undefined) assert.match(r.call, /^call_\d+$/, file);
      if (r.status !== undefined) assert.ok(["ok", "error", "other"].includes(r.status), file);
    }
    assert.ok(!/[぀-ヿ一-鿿]/.test(text), `${file}: 日本語が含まれている`); // 日本語の本文なし
  }
});
