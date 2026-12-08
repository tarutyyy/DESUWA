// 確認用: コアの hermes-client で、本物の Hermes に run の開始を頼む。使い方: node dev/start-run.ts [発言]
import { createHermesClient } from "../src/hermes-client.ts";
const client = createHermesClient({
  baseUrl: process.env.HERMES_URL!, apiKey: process.env.HERMES_API_KEY!, log: (m) => console.log(m),
});
const input = process.argv[2] ?? "こんにちは";
console.log(JSON.stringify(await client.startRun({ input, sessionId: `desuwa-check-${Date.now()}` })));
