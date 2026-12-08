import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG as cfg } from "./config.ts";
import { EMPTY_FACTS } from "./facts.ts";
import type { Facts, RunningTool } from "./facts.ts";
import { classifyTool, isKnownTool } from "./kinds.ts";
import { pickWorkActivity, present } from "./presentation.ts";
import type { Shown } from "./presentation.ts";
import type { ToolKind } from "./types.ts";

const tool = (id: string, kind: ToolKind): RunningTool => ({ id, kind, expiresAt: 999_999 });
const f = (p: Partial<Facts>): Facts => ({ ...EMPTY_FACTS, ...p });
const hold = cfg.minDisplayMs;

test("ツール名: 観測した名前、前方一致、知らない名前は task", () => {
  assert.equal(classifyTool("read_file"), "research");
  assert.equal(classifyTool("skill_view"), "research");
  assert.equal(classifyTool("terminal"), "task");
  assert.equal(classifyTool("delegate_task"), "task");
  assert.equal(classifyTool("mcp_github_search"), "task");
  assert.equal(classifyTool("brand_new_tool"), "task");
  assert.equal(classifyTool(null), "task");
  assert.equal(classifyTool("toString"), "task"); // Object の持ち物と取り違えない
  assert.equal(isKnownTool("terminal"), true);
  assert.equal(isKnownTool("brand_new_tool"), false);
});

test("動作: いまの種類が動いているあいだは変えない", () => {
  const tools = [tool("a", "research"), tool("b", "write")];
  assert.equal(pickWorkActivity(tools, "research"), "research"); // 新しい write に移らない
  assert.equal(pickWorkActivity(tools, "write"), "write");
});

test("動作: いまの種類が全部終わったら、残りから優先順で選ぶ", () => {
  assert.equal(pickWorkActivity([tool("b", "write"), tool("c", "task")], "research"), "write");
  assert.equal(pickWorkActivity([tool("a", "research"), tool("c", "task")], "write"), "research");
  assert.equal(pickWorkActivity([tool("c", "task")], "write"), "task");
  assert.equal(pickWorkActivity([tool("a", "research")], null), "research"); // 最初は優先順
});

test("最初の1回は、そのまま見せる", () => {
  const r = present(null, f({ tools: [tool("a", "write")] }), 100, cfg);
  assert.deepEqual(r.shown, { mode: "work", activity: "write", since: 100 });
  assert.equal(r.holdUntil, null);
});

test("0.2秒で終わるツールでも、作業が最低表示時間は残る", () => {
  let s = present(null, f({ tools: [tool("a", "research")] }), 0, cfg).shown;
  const r = present(s, EMPTY_FACTS, 200, cfg); // ツール終了
  assert.equal(r.shown.mode, "work");
  assert.equal(r.holdUntil, hold);
  const after = present(r.shown, EMPTY_FACTS, hold, cfg);
  assert.equal(after.shown.mode, "idle");
  assert.equal(after.shown.since, hold);
});

test("調べる → 書くが短い間隔で入れ替わっても、最低表示時間は動作が変わらない", () => {
  let s: Shown = present(null, f({ tools: [tool("a", "research")] }), 0, cfg).shown;
  // 調べるが終わり、書くが始まった(0.3秒後)
  const r = present(s, f({ tools: [tool("b", "write")] }), 300, cfg);
  assert.equal(r.shown.activity, "research");
  assert.equal(r.holdUntil, hold);
  const later = present(r.shown, f({ tools: [tool("b", "write")] }), hold, cfg);
  assert.equal(later.shown.activity, "write");
});

test("同時に2つ動いていても、動作は入れ替わらない", () => {
  let s = present(null, f({ tools: [tool("a", "research")] }), 0, cfg).shown;
  s = present(s, f({ tools: [tool("a", "research"), tool("b", "write")] }), 5000, cfg).shown;
  assert.equal(s.activity, "research");
  assert.equal(s.since, 0);
});

test("入力中(傾聴)へは、最低表示時間を待たずにすぐ切り替わる", () => {
  const s = present(null, f({ tools: [tool("a", "task")] }), 0, cfg).shown;
  const r = present(s, f({ tools: [tool("a", "task")], typingUntil: 3000 }), 100, cfg);
  assert.equal(r.shown.mode, "listen");
  assert.equal(r.shown.activity, "listening");
  assert.equal(r.holdUntil, null);
});

test("傾聴から作業へ戻るときは、最低表示時間を守る", () => {
  const s: Shown = { mode: "listen", activity: "listening", since: 1000 };
  const r = present(s, f({ tools: [tool("a", "task")] }), 1200, cfg);
  assert.equal(r.shown.mode, "listen");
  assert.equal(r.holdUntil, 1000 + hold);
});

test("見せているものと同じなら、since は変わらない", () => {
  const s: Shown = { mode: "talk", activity: "speaking", since: 50 };
  const r = present(s, f({ talking: true, lastActivityAt: 0 }), 9000, cfg);
  assert.equal(r.shown, s);
  assert.equal(r.holdUntil, null);
});
