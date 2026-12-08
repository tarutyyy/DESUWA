import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIVITIES, EXPRESSIONS, MODES, TOOL_KINDS } from "./types.ts";
import type { EngineEvent, EngineState } from "./types.ts";

test("状態の名前が設計書どおり", () => {
  assert.deepEqual([...MODES], ["idle", "listen", "talk", "work"]);
  assert.deepEqual([...EXPRESSIONS], ["neutral", "joy", "trouble"]);
  assert.deepEqual([...TOOL_KINDS], ["research", "write", "task"]);
  assert.equal(ACTIVITIES.length, 9);
  assert.equal(new Set(ACTIVITIES).size, 9); // 重複なし
});

test("型に沿った値が作れる", () => {
  const s: EngineState = { mode: "idle", activity: "tea", expression: "neutral" };
  const e: EngineEvent = { type: "tool.started", id: "t1", kind: "research" };
  assert.equal(s.mode, "idle");
  assert.equal(e.type, "tool.started");
});
