// 段階0の確認: コアの箱の中から、Hermes の API に話しかけて返事が返るかを見る。
// 使い方: docker compose exec core node src/smoke.ts
import { config } from "./config.ts";

const auth = { authorization: `Bearer ${config.hermesApiKey}`, "content-type": "application/json" };

const health = await fetch(`${config.hermesUrl}/health`);
console.log("health:", health.status, await health.text());

const run = await fetch(`${config.hermesUrl}/v1/runs`, {
  method: "POST",
  headers: auth,
  body: JSON.stringify({ input: "こんにちは" }),
});
if (!run.ok) throw new Error(`runs: ${run.status} ${await run.text()}`);
const { run_id } = (await run.json()) as { run_id: string };
console.log("run_id:", run_id);

const ev = await fetch(`${config.hermesUrl}/v1/runs/${run_id}/events`, { headers: auth });
let text = "";
const decoder = new TextDecoder();
for await (const chunk of ev.body as unknown as AsyncIterable<Uint8Array>) {
  text += decoder.decode(chunk, { stream: true });
  if (text.includes("run.completed")) break;
}
const reply = [...text.matchAll(/"delta":\s*("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1])).join("");
console.log("reply:", reply || "(取り出せず。生の出力を表示)\n" + text);
console.log(text.includes("run.completed") ? "OK: 返事が返りました" : "NG: 完了しませんでした");
process.exit(text.includes("run.completed") ? 0 : 1);
