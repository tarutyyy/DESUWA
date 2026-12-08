import { createServer } from "node:http";
import { join } from "node:path";
import { config } from "./config.ts";
import { loadConfig } from "./engine/config.ts";
import { createEngine } from "./engine/engine.ts";
import { makeClassifier } from "./engine/kinds.ts";
import { createDriver } from "./driver.ts";
import { createEventsHandler, MAX_EVENTS_BODY_BYTES } from "./events-handler.ts";
import { createHookHandler, MAX_BODY_BYTES } from "./hook-handler.ts";
import { headerOne, readBody } from "./http-util.ts";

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

const events = createEventsHandler({ onEvent: (event) => driver.submit(event), log: (m) => console.log(m) });

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"status":"ok"}');
    return;
  }
  if (req.method === "POST" && req.url === "/hook") {
    const body = await readBody(req, MAX_BODY_BYTES);
    const h = req.headers;
    const { status } = hook.handle({
      body,
      signature: headerOne(h["x-hermes-signature-256"]),
      eventName: headerOne(h["x-hermes-event"]),
      deliveryId: headerOne(h["x-hermes-delivery"]),
    });
    res.writeHead(status).end();
    return;
  }
  if (req.url === "/events") {
    const body = await readBody(req, MAX_EVENTS_BODY_BYTES);
    res.writeHead(events.handle({ method: req.method, body }).status).end();
    return;
  }
  res.writeHead(404).end();
});

server.listen(config.port, "0.0.0.0", () => console.log(`core: listening on ${config.port}`));
