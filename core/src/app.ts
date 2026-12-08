// コアの組み立て。設定・時計・乱数・タイマーを渡すと、エンジン・駆動役・各入口をつないだサーバーを返す。
// サーバーはまだ待ち受けていない(listen は呼ぶ側)。試験からも、同じ形で何度でも作れる。
import { createServer } from "node:http";
import type { Server } from "node:http";
import { createDriver } from "./driver.ts";
import type { Timers } from "./driver.ts";
import type { EngineConfig } from "./engine/config.ts";
import { createEngine } from "./engine/engine.ts";
import { makeClassifier } from "./engine/kinds.ts";
import { createEventsHandler, MAX_EVENTS_BODY_BYTES } from "./events-handler.ts";
import { createHookHandler, MAX_BODY_BYTES } from "./hook-handler.ts";
import { headerOne, readBody } from "./http-util.ts";
import { createStateStream, MAX_CONNECTIONS } from "./state-stream.ts";

export type AppDeps = {
  hookSecret: string;
  engineConfig: EngineConfig;
  now?: () => number;
  rng?: () => number;
  timers?: Timers; // 駆動役のタイマー
  log?: (message: string) => void;
};

export function createApp(deps: AppDeps) {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => {});
  // 状態はどこにも保存しない。作るたびに、待機中から始まる。
  const engine = createEngine({ config: deps.engineConfig, rng: deps.rng ?? Math.random, now: now() });
  const driver = createDriver({ engine, now, timers: deps.timers, log });
  const stream = createStateStream({ driver, log });
  const hook = createHookHandler({
    secret: deps.hookSecret,
    tools: makeClassifier(deps.engineConfig.toolKinds),
    log,
    onEvent: (event) => driver.submit(event),
  });
  const events = createEventsHandler({ onEvent: (event) => driver.submit(event), log });

  const server: Server = createServer(async (req, res) => {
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
    if (req.url === "/state/stream") {
      if (req.method !== "GET") {
        res.writeHead(405).end();
        return;
      }
      if (stream.count() >= MAX_CONNECTIONS) {
        res.writeHead(503, { "retry-after": "5" }).end();
        return;
      }
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
        "x-accel-buffering": "no", // 間の中継に、まとめて溜めさせない
      });
      const c = stream.connect(res);
      if (c.accepted) res.on("close", c.disconnect);
      return;
    }
    if (req.url === "/events") {
      const body = await readBody(req, MAX_EVENTS_BODY_BYTES);
      res.writeHead(events.handle({ method: req.method, body }).status).end();
      return;
    }
    res.writeHead(404).end();
  });

  // 止める: タイマーを消し、つなぎっぱなしの接続を先に閉じる(閉じないと、止まるのが遅れる)。
  function stop(): Promise<void> {
    driver.stop();
    stream.closeAll();
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  return { server, driver, stop };
}
