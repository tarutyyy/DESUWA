import { addRun, buildReport, formatRuns, perfSwitch, PERF_PREFIX } from "./perf.ts";
import type { PerfContext, PerfRun } from "./perf.ts";

// ブラウザに触る側(試験の対象外)。計測が有効なときだけ、印を付け、揃ったら結果を端末に保存する。
// 有効にするのは、URL に ?perf を付けて開く(端末に覚えるので、ホーム画面のアイコンから開いても計測される)。切るのは ?perf=off。
const FLAG = "desuwa.perf";
const RUNS = "desuwa.perf.runs";

function readFlag(): boolean { try { return localStorage.getItem(FLAG) === "1"; } catch { return false; } }
function writeFlag(v: boolean): void { try { if (v) localStorage.setItem(FLAG, "1"); else localStorage.removeItem(FLAG); } catch { /* 覚えられなくてもよい */ } }

const browser = typeof window !== "undefined";
const on = browser && perfSwitch(window.location.search, readFlag());
if (browser) writeFlag(on);
const seen = new Set<string>();
let reported = false;

export function perfOn(): boolean { return on; }

export function loadRuns(): PerfRun[] {
  try { const v = JSON.parse(localStorage.getItem(RUNS) ?? "[]"); return Array.isArray(v) ? (v as PerfRun[]) : []; } catch { return []; }
}
export function clearRuns(): void { try { localStorage.removeItem(RUNS); } catch { /* 同上 */ } }
export function runsText(): string { return formatRuns(loadRuns()); }

// 同じ名前の印は、最初の1回だけ付ける。
export function mark(name: string): void {
  if (!on || seen.has(name)) return;
  seen.add(name);
  performance.mark(PERF_PREFIX + name);
  if (name === "main-start") setTimeout(report, 8000); // ホームが出なかった(チャット画面など)ときの保険
  if (name === "home-mounted") setTimeout(report, 2500); // 組み上がったあとに届く通信も拾う
}

export function report(): void {
  if (!on || reported) return;
  reported = true;
  const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const res = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  const marks = performance.getEntriesByType("mark").filter((m) => m.name.startsWith(PERF_PREFIX));
  const rows = buildReport(nav, res, marks, window.location.origin);
  const conn = (navigator as unknown as { connection?: { effectiveType?: string; rtt?: number } }).connection;
  const context: PerfContext = {
    savedAt: new Date().toLocaleString("ja-JP"),
    standalone: window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true,
    navType: nav?.type ?? "不明",
    visibilityAtLoad: document.visibilityState,
    online: navigator.onLine,
    effectiveType: conn?.effectiveType ?? "",
    rttMs: conn?.rtt ?? null,
    userAgent: navigator.userAgent,
  };
  try { localStorage.setItem(RUNS, JSON.stringify(addRun(loadRuns(), { context, rows }))); } catch { /* 保存できなければ、コンソールだけ */ }
  console.table(rows.map((r) => ({ "ms": Math.round(r.at), "種類": r.kind, "名前": r.name, "所要ms": r.ms === undefined ? "" : Math.round(r.ms), "転送B": r.bytes ?? "", "展開後B": r.decoded ?? "", "方式": r.protocol ?? "" })));
}
