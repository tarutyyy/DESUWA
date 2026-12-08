// 開発用: 署名つきの通知を、動いているコアの /hook に送る(受け口の確認用)。
// 使い方(core/ で): HOOK_SECRET=... node dev/send-hook.ts <イベント名> [ツール名] [呼び出しID] [ok|error]
import { createHmac } from "node:crypto";

const [event = "pre_tool_call", tool = "terminal", call = "call_1", status = "ok"] = process.argv.slice(2);
const url = process.env.CORE_URL ?? "http://localhost:8080";
const secret = process.env.HOOK_SECRET;
if (!secret) throw new Error("環境変数 HOOK_SECRET が未設定です");

const body = Buffer.from(JSON.stringify({ hook_event_name: event, tool_name: tool, extra: { tool_call_id: call, status } }));
const res = await fetch(`${url}/hook`, {
  method: "POST",
  headers: {
    "x-hermes-event": event,
    "x-hermes-delivery": `dev-${Date.now()}-${Math.random()}`,
    "x-hermes-signature-256": "sha256=" + createHmac("sha256", secret).update(body).digest("hex"),
  },
  body,
});
console.log(`${event} ${tool} ${call}: ${res.status}`);
