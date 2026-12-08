import { createServer, type IncomingMessage } from "node:http";
import { join } from "node:path";
import { config } from "./config.ts";
import { loadConfig } from "./engine/config.ts";
import { createEngine } from "./engine/engine.ts";
import { makeClassifier } from "./engine/kinds.ts";
import { createDriver } from "./driver.ts";
import { createHookHandler, MAX_BODY_BYTES } from "./hook-handler.ts";

// 上限を1バイトでも超えたら、そこで読むのをやめる。
function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        resolve(Buffer.alloc(max + 1)); // 大きすぎる印(中身は使わない)
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const engineConfig = loadConfig(join(import.meta.dirname, "..", "config", "engine.json"));
const engine = createEngine({ config: engineConfig, rng: Math.random, now: Date.now() });
const driver = createDriver({ engine, now: Date.now, log: (m) => console.log(m) });
driver.subscribe((state) => console.log(`state: ${JSON.stringify(state)}`)); // 2-6 で、SSE の配信もここへ足す
console.log(`state: ${JSON.stringify(driver.current())}`);
const hook = createHookHandler({
  secret: config.hookSecret,
  tools: makeClassifier(engineConfig.toolKinds),
  log: (m) => console.log(m),
  onEvent: (event) => driver.submit(event),
});

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"status":"ok"}');
    return;
  }
  if (req.method === "POST" && req.url === "/hook") {
    const body = await readBody(req, MAX_BODY_BYTES);
    const h = req.headers;
    const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
    const { status } = hook.handle({
      body,
      signature: one(h["x-hermes-signature-256"]),
      eventName: one(h["x-hermes-event"]),
      deliveryId: one(h["x-hermes-delivery"]),
    });
    res.writeHead(status).end();
    return;
  }
  res.writeHead(404).end();
});

server.listen(config.port, "0.0.0.0", () => console.log(`core: listening on ${config.port}`));
