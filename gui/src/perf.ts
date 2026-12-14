// 起動の計測(URL に ?perf を付けたときだけ動く)。ホーム画面のアイコンから開いて、お嬢様が描かれるまでに、
// 何がどの順で届くかを見るためのもの。普段は何もしない。会話の本文は記録しない(時刻・大きさ・URL だけ)。
// 見方: 開いた画面の開発者ツールのコンソールに表が出る。window.__desuwaPerf に同じ中身(JSON)が入る。

export const PERF_PREFIX = "desuwa:";

export function perfEnabled(search: string): boolean {
  return new URLSearchParams(search).has("perf");
}

export type PerfRow = { at: number; kind: "navigation" | "mark" | "resource"; name: string; ms?: number; bytes?: number; decoded?: number; protocol?: string; initiator?: string };

type NavLike = { responseStart: number; responseEnd: number; domInteractive: number; domContentLoadedEventEnd: number; loadEventEnd: number };
type ResLike = { name: string; startTime: number; duration: number; transferSize: number; encodedBodySize: number; decodedBodySize: number; nextHopProtocol: string; initiatorType: string };
type MarkLike = { name: string; startTime: number };

// 時刻の昇順の表にする(0 = ページを開いた時点)。純粋な関数なので、試験できる。
export function buildReport(nav: NavLike | undefined, resources: ResLike[], marks: MarkLike[], origin: string): PerfRow[] {
  const rows: PerfRow[] = [];
  if (nav) {
    rows.push({ at: nav.responseStart, kind: "navigation", name: "HTML の最初の1バイト(responseStart)" });
    rows.push({ at: nav.responseEnd, kind: "navigation", name: "HTML を受け取り終えた" });
    rows.push({ at: nav.domInteractive, kind: "navigation", name: "domInteractive" });
    rows.push({ at: nav.domContentLoadedEventEnd, kind: "navigation", name: "DOMContentLoaded" });
    rows.push({ at: nav.loadEventEnd, kind: "navigation", name: "load" });
  }
  for (const r of resources) {
    rows.push({ at: r.startTime, kind: "resource", name: r.name.startsWith(origin) ? r.name.slice(origin.length) : r.name, ms: r.duration, bytes: r.transferSize, decoded: r.decodedBodySize, protocol: r.nextHopProtocol, initiator: r.initiatorType });
  }
  for (const m of marks) rows.push({ at: m.startTime, kind: "mark", name: m.name.startsWith(PERF_PREFIX) ? m.name.slice(PERF_PREFIX.length) : m.name });
  return rows.filter((r) => r.at > 0 || r.kind !== "navigation").sort((a, b) => a.at - b.at);
}

// ---- 端末に覚える・文章にする ----

export type PerfContext = { savedAt: string; standalone: boolean; navType: string; visibilityAtLoad: string; online: boolean; effectiveType: string; rttMs: number | null; userAgent: string };
export type PerfRun = { context: PerfContext; rows: PerfRow[] };

export const MAX_SAVED_RUNS = 10;

// URL の ?perf で入れる、?perf=off で切る。どちらも無ければ、いまのまま。
export function perfSwitch(search: string, current: boolean): boolean {
  const v = new URLSearchParams(search).get("perf");
  if (v === null) return current;
  return v !== "off";
}

// 新しい回を先頭に足し、古いものを捨てる。
export function addRun(runs: PerfRun[], run: PerfRun, max = MAX_SAVED_RUNS): PerfRun[] {
  return [run, ...runs].slice(0, max);
}

function fmtRow(r: PerfRow): string {
  const at = `${Math.round(r.at)}`.padStart(6);
  if (r.kind === "resource") {
    const dur = r.ms === undefined ? "" : ` 所要${Math.round(r.ms)}ms`;
    const size = r.bytes === undefined ? "" : ` 転送${r.bytes}B 展開後${r.decoded ?? 0}B`;
    return `${at}ms  通信   ${r.name}${dur}${size} ${r.protocol ?? ""} (${r.initiator ?? ""})`.trimEnd();
  }
  return `${at}ms  ${r.kind === "mark" ? "印    " : "ページ"} ${r.name}`;
}

// 貼りつけて渡せる、1つの文章にする。新しい回から順に。
export function formatRuns(runs: PerfRun[]): string {
  if (runs.length === 0) return "計測の記録はまだありません。";
  const out: string[] = [`# 起動の計測 ${runs.length} 回分(新しい順。時刻は、ページを開いた時点を 0 とする)`];
  runs.forEach((run, i) => {
    const c = run.context;
    out.push("", `## ${i + 1}. ${c.savedAt}`,
      `画面: ${c.standalone ? "ホーム画面のアプリ(PWA)" : "ブラウザ"} / 開き方: ${c.navType} / 開いた時の表示状態: ${c.visibilityAtLoad}`,
      `回線: ${c.online ? "オンライン" : "オフライン"} ${c.effectiveType} rtt=${c.rttMs ?? "不明"}ms`,
      `端末: ${c.userAgent}`, "", ...run.rows.map(fmtRow));
  });
  return out.join("\n");
}
