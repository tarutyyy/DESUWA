// 声の合成の箱の入口。POST /synth { text, instructions? } → audio/wav。GET /health。
// 中では irodori-cpu の worker を1つ起こして使う。コアの箱からだけ見える(ホストへは公開しない)。
import { createServer } from "node:http";
import { readBody } from "./http-util.ts";
import { createWorker } from "./tts-worker.ts";

const model = process.env.TTS_MODEL ?? "irodori-tts-v5-mf";
const args = ["worker", model, "--precision", process.env.TTS_PRECISION ?? "int8"];
if (process.env.TTS_THREADS) args.push("--threads", process.env.TTS_THREADS);
if (process.env.TTS_SEED) args.push("--seed", process.env.TTS_SEED); // 声の種(固定すると毎回同じ声)
if (process.env.TTS_SPEED) args.push("--speed", process.env.TTS_SPEED); // 話す速さ(1 が標準。全部の合成の既定になる)
const worker = createWorker({ command: "irodori-cpu", args, log: (m) => console.log(m) });

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    // 箱が起きたことだけ見る(started は worker を起こした印。モデルの読み込みの完了ではない)
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "ok", started: worker.isReady() }));
    return;
  }
  if (req.method === "POST" && req.url === "/synth") {
    const body = await readBody(req, 8 * 1024);
    try {
      const j = JSON.parse(body.toString("utf8")) as { text?: unknown; instructions?: unknown; seed?: unknown };
      if (typeof j.text !== "string" || j.text === "") { res.writeHead(400).end(); return; }
      const wav = await worker.synthesize(j.text, { instructions: typeof j.instructions === "string" ? j.instructions : undefined, seed: typeof j.seed === "number" ? j.seed : undefined });
      res.writeHead(200, { "content-type": "audio/wav", "content-length": wav.length }).end(wav);
    } catch (e) {
      console.log(`tts-server: 合成で失敗: ${(e as Error).message}`);
      res.writeHead(502).end();
    }
    return;
  }
  res.writeHead(404).end();
});

worker.start().catch((e) => console.log(`tts-server: 起動で失敗: ${(e as Error).message}`)); // モデルを先に読んでおく
server.listen(Number(process.env.PORT ?? 8088), "0.0.0.0", () => console.log("tts-server: listening"));
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => { worker.stop(); process.exit(0); });
}
