// lab/*.jsonl(調査で集めた通知。会話の本文を含むので Git に入れない)から、
// 本文を落とした再生用データ(test/fixtures/*.json)を作る。
// 「消す」のではなく「選んで写す」: 下の項目以外は、書き出されない。
// 使い方(core/ で): node dev/make-fixtures.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..");
const outDir = join(import.meta.dirname, "..", "test", "fixtures");

const KEEP_EVENTS = ["on_session_start", "on_session_end", "pre_tool_call", "post_tool_call"] as const;
const PLATFORMS = ["cron", "cli", "api_server"];

// 元ファイル → セッションの順番 → 出力名
const SCENES: { file: string; name: string }[] = [
  { file: "outbound.jsonl", name: "cron-skill-and-read" },
  { file: "outbound.jsonl", name: "cli-read" },
  { file: "outbound.jsonl", name: "api-read-error" },
  { file: "outbound2.jsonl", name: "api-three-tools" },
];

type Rec = { t: number; event: string; tool?: string; call?: string; status?: string; completed?: boolean; failed?: boolean };

function convert(file: string, nth: number) {
  const rows = readFileSync(join(root, "lab", file), "utf8")
    .split("\n").filter(Boolean).map((l) => JSON.parse(l))
    .filter((r) => (KEEP_EVENTS as readonly string[]).includes(r.event_hdr));
  // 順に現れるセッションごとに分ける
  const sessions: any[][] = [];
  const index = new Map<string, number>();
  for (const r of rows) {
    const id = r.body.session_id;
    if (!index.has(id)) { index.set(id, sessions.length); sessions.push([]); }
    sessions[index.get(id)!]!.push(r);
  }
  const rs = sessions[nth]!;
  const t0 = rs[0].recv;
  const calls = new Map<string, string>();
  let platform = "other";
  const records: Rec[] = rs.map((r) => {
    const x = r.body.extra ?? {};
    const rec: Rec = { t: Math.round((r.recv - t0) * 1000), event: r.event_hdr };
    if (r.event_hdr === "on_session_start") platform = PLATFORMS.includes(x.platform) ? x.platform : "other";
    if (r.event_hdr === "pre_tool_call" || r.event_hdr === "post_tool_call") {
      rec.tool = /^[a-z_]{1,40}$/.test(r.body.tool_name ?? "") ? r.body.tool_name : "unknown";
      const id = String(x.tool_call_id ?? r.body.tool_name);
      if (!calls.has(id)) calls.set(id, `call_${calls.size + 1}`);
      rec.call = calls.get(id);
    }
    if (r.event_hdr === "post_tool_call") rec.status = x.status === "ok" || x.status === "error" ? x.status : "other";
    if (r.event_hdr === "on_session_end") {
      rec.completed = x.completed === true;
      rec.failed = x.failed === true;
    }
    return rec;
  });
  return { platform, records };
}

mkdirSync(outDir, { recursive: true });
const nthByFile = new Map<string, number>();
for (const s of SCENES) {
  const nth = nthByFile.get(s.file) ?? 0;
  nthByFile.set(s.file, nth + 1);
  const { platform, records } = convert(s.file, nth);
  writeFileSync(join(outDir, `${s.name}.json`), JSON.stringify({ source: s.file, platform, records }, null, 2) + "\n");
  console.log(`${s.name}: ${records.length} 件`);
}
