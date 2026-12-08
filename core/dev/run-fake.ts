// 開発用: 箱の中から Hermes に話しかけ、返事が終わるまで待つ(コアの /chat ができるまでの代わり)。
// 使い方: docker compose exec core node dev/run-fake.ts [入力]    入力に RUNTOOL / RUNFAIL を含めると、偽のモデルがツールを呼ぶ
import { config } from "../src/config.ts";

const input = process.argv.slice(2).join(" ") || "こんにちは";
const auth = { authorization: `Bearer ${config.hermesApiKey}`, "content-type": "application/json" };

const run = await fetch(`${config.hermesUrl}/v1/runs`, { method: "POST", headers: auth, body: JSON.stringify({ input }) });
if (!run.ok) throw new Error(`runs: ${run.status} ${await run.text()}`);
const { run_id } = (await run.json()) as { run_id: string };
console.log(`start: ${input} (${run_id})`);

const ev = await fetch(`${config.hermesUrl}/v1/runs/${run_id}/events`, { headers: auth });
let text = "";
const decoder = new TextDecoder();
const END = ["run.completed", "run.failed", "run.cancelled", "run.interrupted"];
let end: string | undefined;
for await (const chunk of ev.body as unknown as AsyncIterable<Uint8Array>) {
  text += decoder.decode(chunk, { stream: true });
  end = END.find((e) => text.includes(e));
  if (end) break;
}
console.log(`end: ${end ?? "(不明)"}`);
process.exit(end === "run.completed" ? 0 : 1);
