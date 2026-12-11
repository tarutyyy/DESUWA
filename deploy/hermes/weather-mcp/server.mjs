// お嬢様の道具(MCP サーバー)。Hermes が子プロセスとして起動し、標準入出力で JSON-RPC を話す。
// 道具は2つ: 天気(get_weather)と、現在の日時(get_current_datetime)。追加の部品は不要(Node 標準だけ)。
import { createInterface } from "node:readline";
import { weatherReport } from "./weather.mjs";
import { currentDateTime } from "./datetime.mjs";

const TOOLS = [
  {
    name: "get_weather",
    description:
      "天気予報(天気・気温・降水確率・傘が要るか)を取得する。天気や傘について聞かれたら必ずこれを使う。気象庁と Open-Meteo の予報を組み合わせて返す。" +
      "place を省略すると、初期の場所(東京都北区赤羽)。ほかの場所のときだけ place に地名を入れる(都道府県と市区町村をつけた日本語が確実。例: 埼玉県富士見市、東京都渋谷区、大阪市)。" +
      "date を省略すると今日。「明日」「土曜」など日付が指定されたら、先に get_current_datetime で今日の日付を確かめ、YYYY-MM-DD の形で date に入れる。今日から15日先まで取れる(日本は6日先までが気象庁を含み、それより先は Open-Meteo だけ)。",
    inputSchema: {
      type: "object",
      properties: {
        place: { type: "string", description: "地名(省略すると初期の場所)" },
        date: { type: "string", description: "日付 YYYY-MM-DD(省略すると今日)" },
      },
    },
  },
  {
    name: "get_current_datetime",
    description: "現在の日付・曜日・時刻(日本時間)と、今日・明日の日付を返す。「今日」「明日」「今夜」などを日付にするときや、時間帯の挨拶に使う。",
    inputSchema: { type: "object", properties: {} },
  },
];

const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
const text = (t, isError = false) => ({ ...(isError ? { isError: true } : {}), content: [{ type: "text", text: t }] });

async function callTool(name, args) {
  if (name === "get_current_datetime") return text(currentDateTime());
  try {
    return text(await weatherReport(fetch, args ?? {}));
  } catch (e) {
    return text(`天気を取得できませんでした(${e instanceof Error ? e.message : e})。予報を作り話で答えず、取得できなかったと正直に伝えること。`, true);
  }
}

async function handle(req) {
  const { id, method, params } = req;
  if (method === "initialize") {
    return send({ id, result: { protocolVersion: params?.protocolVersion ?? "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "weather", version: "2.0.0" } } });
  }
  if (method === "tools/list") return send({ id, result: { tools: TOOLS } });
  if (method === "tools/call") {
    if (!TOOLS.some((t) => t.name === params?.name)) return send({ id, error: { code: -32602, message: `知らない道具です: ${params?.name}` } });
    return send({ id, result: await callTool(params.name, params.arguments) });
  }
  if (id !== undefined) send({ id, error: { code: -32601, message: `未対応: ${method}` } }); // 通知(id なし)には返さない
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  try { void handle(JSON.parse(line)); } catch { /* 壊れた行は無視 */ }
});
