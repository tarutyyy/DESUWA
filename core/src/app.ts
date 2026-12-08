// コアの組み立て。設定・時計・乱数・タイマーを渡すと、エンジン・駆動役・各入口をつないだサーバーを返す。
// サーバーはまだ待ち受けていない(listen は呼ぶ側)。試験からも、同じ形で何度でも作れる。
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createDriver } from "./driver.ts";
import type { Timers } from "./driver.ts";
import type { EngineConfig } from "./engine/config.ts";
import { createEngine } from "./engine/engine.ts";
import { makeClassifier } from "./engine/kinds.ts";
import { createChatHandler, MAX_CHAT_BODY_BYTES } from "./chat-handler.ts";
import { createChatFlow } from "./chat-flow.ts";
import type { ChatTurn } from "./chat-flow.ts";
import { createChatStream } from "./chat-stream.ts";
import { createHermesClient } from "./hermes-client.ts";
import { createReplyRelay } from "./reply-relay.ts";
import type { ReplyOutcome } from "./reply-relay.ts";
import { createEventsHandler, MAX_EVENTS_BODY_BYTES } from "./events-handler.ts";
import { createHookHandler, MAX_BODY_BYTES } from "./hook-handler.ts";
import { headerOne, readBody, replyStatus } from "./http-util.ts";
import { MAX_CONNECTIONS } from "./sse-channel.ts";
import { createStateStream } from "./state-stream.ts";

export type AppDeps = {
  hookSecret: string;
  engineConfig: EngineConfig;
  now?: () => number;
  rng?: () => number;
  timers?: Timers; // 駆動役のタイマー
  log?: (message: string) => void;
  newSessionId?: () => string; // セッションの名札の作り方(試験で差し替える)
  hermes?: { baseUrl: string; apiKey: string; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; newKey?: () => string };
  onReplyEnded?: (turn: ChatTurn, outcome: ReplyOutcome) => void; // 返事の終わり方。エンジンへは 3-6 でつなぐ
  maxChatChars?: number; // 1回の発言の長さの上限(字)。省略すると 65,536
};

type Channel = ReturnType<typeof createStateStream>;

// つなぎっぱなしの口(SSE)の共通の応答。GET だけ。上限を超えたら 503。
function serveSse(req: IncomingMessage, res: ServerResponse, channel: Channel) {
  if (req.method !== "GET") {
    res.writeHead(405).end();
    return;
  }
  if (channel.count() >= MAX_CONNECTIONS) {
    res.writeHead(503, { "retry-after": "5" }).end();
    return;
  }
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
    "x-accel-buffering": "no", // 間の中継に、まとめて溜めさせない
  });
  const c = channel.connect(res);
  if (c.accepted) res.on("close", c.disconnect);
}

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
  const chatStream = createChatStream({ log });
  // Hermes へ発言を渡して run を始め、返事を /chat/stream へ中継する。
  // run の開始は発言の順に1つずつ(順番を保つ)。返事の中継も1つずつ(言葉を混ぜない)。
  const hermes = deps.hermes ? createHermesClient({ ...deps.hermes, log }) : null;
  const relay = hermes
    ? createReplyRelay({
        follow: (runId, onEvent) => hermes.followRun(runId, onEvent),
        publish: (e) => chatStream.publish(e),
        onReplyEnded: deps.onReplyEnded,
        log,
      })
    : null;
  let startChain: Promise<unknown> = Promise.resolve();
  const deliver = hermes && relay
    ? (turn: ChatTurn) => {
        const started = startChain.then(() =>
          hermes.startRun({ input: turn.message.parts[0].text, sessionId: turn.sessionId }));
        startChain = started.catch(() => {});
        void started
          .then((r) => relay.enqueue(turn, r))
          .catch((e) => log(`hermes: 結果の受け渡しで失敗: ${(e as Error).message}`));
      }
    : undefined;
  const chatFlow = createChatFlow({
    submit: (event) => driver.submit(event),
    farewellPhrases: deps.engineConfig.farewellPhrases,
    newSessionId: deps.newSessionId ?? (() => `desuwa-${randomUUID()}`),
    deliver,
  });
  driver.onNotice((n) => chatFlow.onNotice(n));
  const chat = createChatHandler({ maxChars: deps.maxChatChars, log, onMessage: (m) => chatFlow.handle(m) });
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
      replyStatus(req, res, status);
      return;
    }
    if (req.url === "/state/stream") {
      serveSse(req, res, stream);
      return;
    }
    if (req.url === "/chat/stream") {
      serveSse(req, res, chatStream);
      return;
    }
    if (req.url === "/chat/limits") {
      if (req.method !== "GET") {
        res.writeHead(405).end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(chat.limits()));
      return;
    }
    if (req.url === "/chat") {
      const body = await readBody(req, MAX_CHAT_BODY_BYTES);
      replyStatus(req, res, chat.handle({ method: req.method, body }).status);
      return;
    }
    if (req.url === "/events") {
      const body = await readBody(req, MAX_EVENTS_BODY_BYTES);
      replyStatus(req, res, events.handle({ method: req.method, body }).status);
      return;
    }
    res.writeHead(404).end();
  });

  // 止める: タイマーを消し、つなぎっぱなしの接続を先に閉じる(閉じないと、止まるのが遅れる)。
  function stop(): Promise<void> {
    driver.stop();
    stream.closeAll();
    chatStream.closeAll();
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  return { server, driver, chatStream, stop };
}
