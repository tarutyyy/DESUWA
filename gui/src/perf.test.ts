import test from "node:test";
import assert from "node:assert/strict";
import { buildReport, perfEnabled } from "./perf.ts";

test("?perf があるときだけ有効", () => {
  assert.equal(perfEnabled("?perf"), true);
  assert.equal(perfEnabled("?a=1&perf=1"), true);
  assert.equal(perfEnabled(""), false);
  assert.equal(perfEnabled("?x=1"), false);
});

test("時刻の昇順に並べ、同じ生まれの URL は短くする", () => {
  const nav = { responseStart: 30, responseEnd: 40, domInteractive: 50, domContentLoadedEventEnd: 60, loadEventEnd: 0 };
  const res = [{ name: "http://h/assets/a.js", startTime: 45, duration: 20, transferSize: 100, encodedBodySize: 90, decodedBodySize: 300, nextHopProtocol: "http/1.1", initiatorType: "script" }];
  const marks = [{ name: "desuwa:home-painted", startTime: 120 }, { name: "desuwa:main-start", startTime: 80 }];
  const rows = buildReport(nav, res, marks, "http://h");
  assert.deepEqual(rows.map((r) => r.at), [30, 40, 45, 50, 60, 80, 120]); // 未発生の load(0)は除く
  assert.equal(rows[2]!.name, "/assets/a.js");
  assert.equal(rows[5]!.name, "main-start");
});

import { addRun, formatRuns, perfSwitch } from "./perf.ts";
import type { PerfRun } from "./perf.ts";

const ctx = { savedAt: "2026/12/14 10:00", standalone: true, navType: "navigate", visibilityAtLoad: "visible", online: true, effectiveType: "4g", rttMs: 50, userAgent: "UA" };
const run = (at: number): PerfRun => ({ context: ctx, rows: [{ at, kind: "mark", name: "main-start" }, { at: at + 10, kind: "resource", name: "/assets/a.js", ms: 5, bytes: 100, decoded: 300, protocol: "http/1.1", initiator: "script" }] });

test("?perf で入れ、?perf=off で切り、無ければそのまま", () => {
  assert.equal(perfSwitch("?perf", false), true);
  assert.equal(perfSwitch("?perf=1", false), true);
  assert.equal(perfSwitch("?perf=off", true), false);
  assert.equal(perfSwitch("", true), true);
  assert.equal(perfSwitch("", false), false);
});

test("保存は新しい順で、上限を超えたら古いものを捨てる", () => {
  let runs: PerfRun[] = [];
  for (let i = 0; i < 12; i++) runs = addRun(runs, run(i));
  assert.equal(runs.length, 10);
  assert.equal(runs[0]!.rows[0]!.at, 11);
});

test("文章には、画面の種類・時刻・通信の行が入り、本文は入らない", () => {
  const t = formatRuns([run(100)]);
  assert.match(t, /PWA/);
  assert.match(t, /100ms  印 +main-start/);
  assert.match(t, /通信 +\/assets\/a\.js 所要5ms 転送100B 展開後300B/);
  assert.equal(formatRuns([]), "計測の記録はまだありません。");
});
