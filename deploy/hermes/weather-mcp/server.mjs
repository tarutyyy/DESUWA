// 天気の道具(MCP サーバー)。Hermes が子プロセスとして起動し、標準入出力で JSON-RPC を話す。
// 追加の部品は不要(Node 標準だけ)。
import { createInterface } from "node:readline";
import { todayWeather } from "./weather.mjs";

const TOOL = {
  name: "get_today_weather",
  description:
    "今日の天気予報(天気・気温・降水確率・傘が要るか)を取得する。天気や傘について聞かれたら必ずこれを使う。" +
    "place を省略すると、初期の場所(東京都北区赤羽)になる。ほかの場所について聞かれたときだけ place に地名を入れる(都道府県と市区町村をつけた日本語が確実。例: 埼玉県富士見市、東京都渋谷区、大阪市)。",
  inputSchema: {
    type: "object",
    properties: { place: { type: "string", description: "地名(例: 大阪、渋谷)。省略すると初期の場所" } },
  },
};

const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);

async function handle(req) {
  const { id, method, params } = req;
  if (method === "initialize") {
    return send({ id, result: { protocolVersion: params?.protocolVersion ?? "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "weather", version: "1.0.0" } } });
  }
  if (method === "tools/list") return send({ id, result: { tools: [TOOL] } });
  if (method === "tools/call") {
    if (params?.name !== TOOL.name) return send({ id, error: { code: -32602, message: `知らない道具です: ${params?.name}` } });
    try {
      const text = await todayWeather(fetch, params.arguments?.place);
      return send({ id, result: { content: [{ type: "text", text }] } });
    } catch (e) {
      const text = `天気を取得できませんでした(${e instanceof Error ? e.message : e})。予報を作り話で答えず、取得できなかったと正直に伝えること。`;
      return send({ id, result: { isError: true, content: [{ type: "text", text }] } });
    }
  }
  if (id !== undefined) send({ id, error: { code: -32601, message: `未対応: ${method}` } }); // 通知(id なし)には返さない
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  try { void handle(JSON.parse(line)); } catch { /* 壊れた行は無視 */ }
});
