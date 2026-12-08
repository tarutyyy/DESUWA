// 試験専用: 集めた通知(本文なし)を、エンジンの出来事に直して、時刻どおりに流し込む。
// 本物の変換は、フェーズ2・3(コア)の仕事。それまでの代わり。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../src/engine/config.ts";
import type { EngineConfig } from "../src/engine/config.ts";
import { createEngine } from "../src/engine/engine.ts";
import { classifyTool } from "../src/engine/kinds.ts";
import type { EngineEvent, EngineNotice, EngineState } from "../src/engine/types.ts";

export type Fixture = {
  source: string;
  platform: string;
  records: { t: number; event: string; tool?: string; call?: string; status?: string; completed?: boolean; failed?: boolean }[];
};

export const FIXTURE_DIR = join(import.meta.dirname, "fixtures");
export const loadFixture = (name: string): Fixture =>
  JSON.parse(readFileSync(join(FIXTURE_DIR, `${name}.json`), "utf8"));

// 通知 → エンジンの出来事。api_server(GUI からの会話)だけ、送信と返事の終了を作る。
function toEvents(f: Fixture, r: Fixture["records"][number]): EngineEvent[] {
  const chat = f.platform === "api_server";
  switch (r.event) {
    case "on_session_start":
      return chat ? [{ type: "user.sent", farewell: false }] : [];
    case "on_session_end":
      return chat ? [{ type: "reply.ended", ok: r.completed === true && r.failed !== true }] : [];
    case "pre_tool_call":
      return [{ type: "tool.started", id: r.call!, kind: classifyTool(r.tool) }];
    case "post_tool_call":
      return [{ type: "tool.finished", id: r.call!, ok: r.status === "ok" }];
    default:
      return [];
  }
}

// 決まった順に値を返す乱数(試験用)。同じ種なら同じ並び。
export function makeRng(seed = 1) {
  return () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
}

export type LogEntry = { t: number; state: EngineState; notices: EngineNotice[] };

// 再生する。出来事の合間は、nextWakeAt の時刻で advance する(本番の時計役と同じ)。
// 最後の通知のあと、tailMs だけ時間を進めて、時間切れなども確かめる。
export function replay(f: Fixture, opts: { config?: EngineConfig; tailMs?: number } = {}) {
  const config = opts.config ?? DEFAULT_CONFIG;
  const rng = makeRng();
  const e = createEngine({ config, rng, now: -60_000 }); // 十分前から待機していた
  const log: LogEntry[] = [{ t: -60_000, state: e.snapshot(), notices: [] }];

  const advanceUntil = (limit: number, inclusive: boolean) => {
    for (;;) {
      const next = e.nextWakeAt();
      if (next === null || (inclusive ? next > limit : next >= limit)) return;
      log.push({ t: next, state: e.snapshot(), notices: e.advance(next) });
      log[log.length - 1]!.state = e.snapshot();
    }
  };

  for (const r of f.records) {
    advanceUntil(r.t, false);
    for (const ev of toEvents(f, r)) {
      const notices = e.handle(ev, r.t);
      log.push({ t: r.t, state: e.snapshot(), notices });
    }
  }
  advanceUntil((f.records.at(-1)?.t ?? 0) + (opts.tailMs ?? 90_000), true);
  return log;
}

// 状態の変わり目だけを取り出す("mode/activity" の並び)。
export const shownSequence = (log: LogEntry[]) => {
  const out: string[] = [];
  for (const l of log) {
    const s = `${l.state.mode}/${l.state.activity}`;
    if (out.at(-1) !== s) out.push(s);
  }
  return out;
};
export const expressionSequence = (log: LogEntry[]) => {
  const out: string[] = [];
  for (const l of log) if (out.at(-1) !== l.state.expression) out.push(l.state.expression);
  return out;
};

// モードの変わり目だけ。
export const modeSequence = (log: LogEntry[]) => {
  const out: string[] = [];
  for (const l of log) if (out.at(-1) !== l.state.mode) out.push(l.state.mode);
  return out;
};
