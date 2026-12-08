import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG as cfg } from "./config.ts";
import { EMPTY_FACTS } from "./facts.ts";
import type { Facts, RunningTool } from "./facts.ts";
import { classifyTool, isKnownTool } from "./kinds.ts";
import { pickWorkActivity, present } from "./presentation.ts";
import type { Shown } from "./presentation.ts";
import type { Activity, Mode, ToolKind } from "./types.ts";

const tool = (id: string, kind: ToolKind): RunningTool => ({ id, kind, expiresAt: 999_999 });
const f = (p: Partial<Facts>): Facts => ({ ...EMPTY_FACTS, ...p });
const hold = cfg.minDisplayMs;
const rng = () => 0;
const mk = (mode: Mode, activity: Activity, since: number): Shown => ({ mode, activity, since, idleSwitchAt: null, lastIdle: null });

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
  const r = present(null, f({ tools: [tool("a", "write")] }), 100, cfg, rng);
  assert.deepEqual(r.shown, mk("work", "write", 100));
  assert.equal(r.holdUntil, null);
});

test("0.2秒で終わるツールでも、作業が最低表示時間は残る", () => {
  let s = present(null, f({ tools: [tool("a", "research")] }), 0, cfg, rng).shown;
  const r = present(s, EMPTY_FACTS, 200, cfg, rng); // ツール終了
  assert.equal(r.shown.mode, "work");
  assert.equal(r.holdUntil, hold);
  const after = present(r.shown, EMPTY_FACTS, hold, cfg, rng);
  assert.equal(after.shown.mode, "idle");
  assert.equal(after.shown.since, hold);
});

test("調べる → 書くが短い間隔で入れ替わっても、最低表示時間は動作が変わらない", () => {
  let s: Shown = present(null, f({ tools: [tool("a", "research")] }), 0, cfg, rng).shown;
  // 調べるが終わり、書くが始まった(0.3秒後)
  const r = present(s, f({ tools: [tool("b", "write")] }), 300, cfg, rng);
  assert.equal(r.shown.activity, "research");
  assert.equal(r.holdUntil, hold);
  const later = present(r.shown, f({ tools: [tool("b", "write")] }), hold, cfg, rng);
  assert.equal(later.shown.activity, "write");
});

test("同時に2つ動いていても、動作は入れ替わらない", () => {
  let s = present(null, f({ tools: [tool("a", "research")] }), 0, cfg, rng).shown;
  s = present(s, f({ tools: [tool("a", "research"), tool("b", "write")] }), 5000, cfg, rng).shown;
  assert.equal(s.activity, "research");
  assert.equal(s.since, 0);
});

test("入力中(傾聴)へは、最低表示時間を待たずにすぐ切り替わる", () => {
  const s = present(null, f({ tools: [tool("a", "task")] }), 0, cfg, rng).shown;
  const r = present(s, f({ tools: [tool("a", "task")], typingUntil: 3000 }), 100, cfg, rng);
  assert.equal(r.shown.mode, "listen");
  assert.equal(r.shown.activity, "listening");
  assert.equal(r.holdUntil, null);
});

test("傾聴から作業へ戻るときは、最低表示時間を守る", () => {
  const s: Shown = mk("listen", "listening", 1000);
  const r = present(s, f({ tools: [tool("a", "task")] }), 1200, cfg, rng);
  assert.equal(r.shown.mode, "listen");
  assert.equal(r.holdUntil, 1000 + hold);
});

test("見せているものと同じなら、since は変わらない", () => {
  const s: Shown = mk("talk", "speaking", 50);
  const r = present(s, f({ talking: true, lastActivityAt: 0 }), 9000, cfg, rng);
  assert.equal(r.shown, s);
  assert.equal(r.holdUntil, null);
});

// ---- 1-7: 待機中の動作 ----
import { idleInterval, IDLE_ACTIVITIES, pickIdleActivity } from "./presentation.ts";

// 決まった数列を順に返す乱数
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]!; };
// 毎回違う、でも再現できる乱数(線形合同法)
const lcg = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;

test("待機に入ると、乱数で動作を選び、次の切り替え時刻が決まる", () => {
  const r = present(null, EMPTY_FACTS, 0, cfg, seq(0, 0.5));
  assert.equal(r.shown.mode, "idle");
  assert.equal(r.shown.activity, "tea"); // 0 → 先頭
  assert.equal(r.shown.idleSwitchAt, cfg.idleSwitchMinMs + 0.5 * (cfg.idleSwitchMaxMs - cfg.idleSwitchMinMs));
});

test("固定の乱数なら、毎回同じ並びになる", () => {
  const play = () => {
    const rg = lcg(7);
    let s = present(null, EMPTY_FACTS, 0, cfg, rg).shown;
    const seen: Activity[] = [s.activity];
    for (let i = 0; i < 20; i++) {
      s = present(s, EMPTY_FACTS, s.idleSwitchAt!, cfg, rg).shown;
      seen.push(s.activity);
    }
    return seen;
  };
  assert.deepEqual(play(), play());
});

test("同じ動作が続けて出ない(1000回)", () => {
  const rg = lcg(42);
  let s = present(null, EMPTY_FACTS, 0, cfg, rg).shown;
  for (let i = 0; i < 1000; i++) {
    const next = present(s, EMPTY_FACTS, s.idleSwitchAt!, cfg, rg).shown;
    assert.notEqual(next.activity, s.activity);
    assert.ok(IDLE_ACTIVITIES.includes(next.activity as never));
    s = next;
  }
});

test("切り替えの時刻より前は、動作は変わらない", () => {
  const rg = lcg(1);
  const s = present(null, EMPTY_FACTS, 0, cfg, rg).shown;
  const r = present(s, EMPTY_FACTS, s.idleSwitchAt! - 1, cfg, rg);
  assert.equal(r.shown, s);
});

test("切り替えの間隔は、設定の範囲に収まる", () => {
  const rg = lcg(3);
  for (let i = 0; i < 1000; i++) {
    const v = idleInterval(rg, cfg);
    assert.ok(v >= cfg.idleSwitchMinMs && v <= cfg.idleSwitchMaxMs);
  }
  assert.equal(idleInterval(() => 0, cfg), cfg.idleSwitchMinMs);
});

test("乱数が1に近くても、範囲外を選ばない", () => {
  assert.equal(pickIdleActivity(() => 0.999999, null), "window");
  assert.equal(pickIdleActivity(() => 0, "tea"), "read");
});

test("待機を出て戻ると、直前の待機の動作を避ける", () => {
  let s: Shown = { ...mk("idle", "snack", 0), idleSwitchAt: 30_000, lastIdle: "snack" };
  // お話へ(最低表示時間のあとで切り替え)
  s = present(s, f({ talking: true, lastActivityAt: 0 }), 2000, cfg, rng).shown;
  assert.equal(s.mode, "talk");
  assert.equal(s.lastIdle, "snack");
  assert.equal(s.idleSwitchAt, null);
  // 待機へ戻る。rng が 0 でも、先頭の tea ではなく…(snack は先頭でないので、先頭は tea のまま)
  const back = present(s, EMPTY_FACTS, 5000, cfg, rng).shown;
  assert.equal(back.mode, "idle");
  assert.notEqual(back.activity, "snack");
  // 先頭の動作で待機を出た場合は、先頭を避ける
  const t: Shown = { ...mk("idle", "tea", 0), idleSwitchAt: 30_000, lastIdle: "tea" };
  const talk = present(t, f({ talking: true, lastActivityAt: 0 }), 2000, cfg, rng).shown;
  const again = present(talk, EMPTY_FACTS, 5000, cfg, rng).shown;
  assert.equal(again.activity, "read"); // rng=0 でも tea は選ばれない
});

test("待機以外では、切り替え時刻を持たない", () => {
  const s = present(null, f({ tools: [tool("a", "task")] }), 0, cfg, rng).shown;
  assert.equal(s.idleSwitchAt, null);
});
