// 確認用: 本物の Hermes の返事を読み、途中で流れをわざと切って、取り直しで続きが届くかを見る。
// 使い方: node dev/follow-cut.ts [発言](発言には RUNSLOW を入れると、返事がゆっくり届く)
import { createHermesClient } from "../src/hermes-client.ts";
const base = { baseUrl: process.env.HERMES_URL!, apiKey: process.env.HERMES_API_KEY! };
const input = process.argv[2] ?? "RUNSLOW こんにちは";
let connections = 0;
const headersSeen: (string | undefined)[] = [];
// 1回目の接続だけ、3件届いたところで切る。2回目からは、そのまま通す。
const cutFetch = (async (url: string, init: RequestInit) => {
  const res = await fetch(url, init);
  if (!String(url).endsWith("/events")) return res;
  connections++;
  headersSeen.push((init.headers as Record<string, string>)["last-event-id"]);
  if (connections !== 1) return res;
  const reader = res.body!.getReader();
  let n = 0;
  return new Response(new ReadableStream({
    async pull(c) {
      const { done, value } = await reader.read();
      if (done) return c.close();
      c.enqueue(value);
      if (new TextDecoder().decode(value).split("\ndata:").length > 1) n++;
      if (n >= 3) { await reader.cancel(); c.error(new Error("わざと切りました")); }
    },
  }), { status: 200 });
}) as typeof fetch;
const client = createHermesClient({ ...base, fetch: cutFetch, log: (m) => console.log("  log:", m) });
const started = await client.startRun({ input, sessionId: `desuwa-cut-${Date.now()}` });
if (!started.ok) { console.log("開始できませんでした", started); process.exit(1); }
const got: string[] = [];
const result = await client.followRun(started.runId, (e) => {
  got.push(e.event === "message.delta" ? String(e.delta) : e.event);
  console.log("  event:", e.event, "seq=", e.seq, e.event === "message.delta" ? JSON.stringify(e.delta) : "");
});
console.log("結果:", JSON.stringify(result), "接続回数:", connections, "Last-Event-ID:", JSON.stringify(headersSeen));
console.log("言葉:", got.filter((x) => !x.startsWith("run.") && !x.startsWith("tool") && !x.startsWith("message")).join(""));
