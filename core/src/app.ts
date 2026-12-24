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
import type { StartRunResult } from "./hermes-client.ts";
import { createReplyRelay } from "./reply-relay.ts";
import type { ReplyOutcome } from "./reply-relay.ts";
import { createEventsHandler, MAX_EVENTS_BODY_BYTES } from "./events-handler.ts";
import { createHookHandler, MAX_BODY_BYTES } from "./hook-handler.ts";
import { headerOne, postGuard, readBody, replyStatus } from "./http-util.ts";
import { MAX_CONNECTIONS } from "./sse-channel.ts";
import { createCronRelay } from "./cron-relay.ts";
import { createInbox, MAX_READ_BODY_BYTES, parsePageQuery, parseReadBody } from "./inbox.ts";
import { createSpeechRecorder } from "./speech-recorder.ts";
import { createHermesHealthPoller } from "./hermes-health.ts";
import { createLinkHealth } from "./link-health.ts";
import { createStateStream } from "./state-stream.ts";
import { createStaticFiles } from "./static-files.ts";
import { createTts, MAX_TTS_BODY_BYTES } from "./tts.ts";

export type AppDeps = {
  hookSecret: string;
  engineConfig: EngineConfig;
  now?: () => number;
  rng?: () => number;
  timers?: Timers; // 駆動役のタイマー
  log?: (message: string) => void;
  newSessionId?: () => string; // セッションの名札の作り方(試験で差し替える)
  hermes?: { baseUrl: string; apiKey: string; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; newKey?: () => string };
  onReplyEnded?: (turn: ChatTurn, outcome: ReplyOutcome) => void; // 返事が1つ終わるたびの通知(観察・試験用。エンジンへは app が自分で伝える)
  replyTimeoutMs?: number; // 1回の返事の長さの上限(安全網)。省略すると 10分
  replyTimers?: Timers; // その打ち切りのタイマー(試験で差し替える)
  hermesHealth?: { intervalMs?: number; timers?: Timers }; // 指定すると、Hermes の /health を定期に見る(居眠りの条件)。省略すると見ない(試験・開発用)
  linkTimers?: Timers; // 返事の失敗による不調の期限のタイマー(試験で差し替える)
  cron?: { dir: string; intervalMs?: number; timers?: Timers }; // 指定すると、Hermes の cron の結果(朝の一言など)を、お嬢様の発言として画面へ流す。省略すると見ない
  inbox?: { path: string; retentionDays?: number; timers?: Timers }; // 指定すると、会話を期限つきで保存する(受信箱)。省略すると、何も保存しない
  guiDir?: string; // 画面(ビルドした静的ファイル)のフォルダ。省略すると、画面は配らない(404)
  maxChatChars?: number; // 1回の発言の長さの上限(字)。省略すると 65,536
  tts?: { baseUrl: string; instructions?: string; fetch?: typeof fetch; timeoutMs?: number }; // 指定すると、/tts で声を合成する(irodori-cpu)。省略すると /tts は無い(404)
};

// 受信箱の答え。null(保存場所が使えない)なら 503。会話の本文なので、途中やブラウザに溜めさせない。
function replyJson(res: ServerResponse, value: unknown) {
  if (value === null) {
    res.writeHead(503).end();
    return;
  }
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}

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
  // 登録が済んだことを、相手へすぐ知らせる(ヘッダーだけ先に送る)。送らないと、最初のデータが来るまで、
  // 相手には「つながったか」が分からない(fetch が戻らない・EventSource の open が来ない)。
  res.flushHeaders();
}

export function createApp(deps: AppDeps) {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => {});
  // 状態はどこにも保存しない。作るたびに、待機中から始まる。
  const engine = createEngine({ config: deps.engineConfig, rng: deps.rng ?? Math.random, now: now() });
  const driver = createDriver({ engine, now, timers: deps.timers, log });
  const linkHealth = createLinkHealth({ timers: deps.linkTimers ?? deps.timers, log });
  const stream = createStateStream({ driver, link: linkHealth, log });
  const hook = createHookHandler({
    secret: deps.hookSecret,
    tools: makeClassifier(deps.engineConfig.toolKinds),
    log,
    onEvent: (event) => driver.submit(event),
  });
  const chatStream = createChatStream({ log });
  const inbox = deps.inbox ? createInbox({ ...deps.inbox, now, log }) : null;
  // Hermes へ発言を渡して run を始め、返事を /chat/stream へ中継する。
  // run の開始は発言の順に1つずつ(順番を保つ)。返事の中継も1つずつ(言葉を混ぜない)。
  const hermes = deps.hermes ? createHermesClient({ ...deps.hermes, log }) : null;
  const relay = hermes
    ? createReplyRelay({
        follow: (runId, onEvent, signal) => hermes.followRun(runId, onEvent, signal),
        publish: createSpeechRecorder({ add: (e) => inbox?.add(e) ?? null, publish: (e) => chatStream.publish(e) }), // 受信箱へ入れてから流す
        onReplyEnded: (turn, outcome) => replyEnded(turn, outcome),
        timeoutMs: deps.replyTimeoutMs,
        timers: deps.replyTimers,
        log,
      })
    : null;
  // 「お話中」は、受け付けた発言のすべての返事が終わってから戻す(エンジンの事実は1つだけなので)。
  // 途中の返事が終わっただけでは、reply.ended を送らない。最後に終わった返事の成否を伝える。
  let pendingReplies = 0;
  function replyEnded(turn: ChatTurn, outcome: ReplyOutcome) {
    pendingReplies = Math.max(0, pendingReplies - 1);
    linkHealth.reportReply(outcome); // 失敗が続くとお嬢様は居眠りする(画面の側。link-health.ts)
    if (pendingReplies === 0) {
      try {
        driver.submit({ type: "reply.ended", ok: outcome === "completed" });
      } catch (e) {
        log(`chat: reply.ended の受け渡しで失敗: ${(e as Error).message}`);
      }
    }
    try { deps.onReplyEnded?.(turn, outcome); } catch (e) { log(`chat: 終わりの通知で失敗: ${(e as Error).message}`); }
  }
  // Hermes の /health を定期に見る(指定されたときだけ)。結果は、回線の調子の判断(link-health.ts)へ渡す。
  const poller = hermes && deps.hermesHealth
    ? createHermesHealthPoller({ baseUrl: deps.hermes!.baseUrl, fetch: deps.hermes!.fetch, timers: deps.hermesHealth.timers, intervalMs: deps.hermesHealth.intervalMs, onResult: (ok) => linkHealth.reportHealth(ok) })
    : null;
  // cron の結果は、ふつうの会話の返事が終わっているときだけ流す(言葉が混ざらないように)。
  const cronRelay = deps.cron
    ? createCronRelay({ dir: deps.cron.dir, publish: (e) => chatStream.publish(e), inbox: inbox ?? undefined, canSpeak: () => pendingReplies === 0, now, timers: deps.cron.timers, intervalMs: deps.cron.intervalMs, log })
    : null;
  let startChain: Promise<unknown> = Promise.resolve();
  const deliver = hermes && relay
    ? (turn: ChatTurn) => {
        pendingReplies++;
        // run の開始は投げない作りだが、万一投げても、返事の終わりが必ず1回は来るようにする。
        const started = startChain
          .then(() => hermes.startRun({ input: turn.message.parts[0].text, sessionId: turn.sessionId }))
          .catch((e): StartRunResult => {
            log(`hermes: run の開始で想定外の失敗: ${(e as Error).message}`);
            return { ok: false, reason: "network" };
          });
        startChain = started;
        void started.then((r) => relay.enqueue(turn, r));
      }
    : undefined;
  const chatFlow = createChatFlow({
    submit: (event) => driver.submit(event),
    farewellPhrases: deps.engineConfig.farewellPhrases,
    newSessionId: deps.newSessionId ?? (() => `desuwa-${randomUUID()}`),
    deliver,
  });
  driver.onNotice((n) => chatFlow.onNotice(n));
  const chat = createChatHandler({ maxChars: deps.maxChatChars, log, onMessage: (m) => {
      chatFlow.handle(m); // 失敗したら、ここで投げる(流さない)
      // 返事の言葉より先に届く(返事は、このあとの通信で始まる)。名札は、送った画面が自分の発言を見分けるため。
      const text = m.parts[0].text;
      const id = inbox?.add({ who: "me", kind: "chat", text, status: "done" }) ?? null;
      chatStream.publish({ type: "user.said", text, from: m.clientId ?? null, ...(id === null ? {} : { id }) });
    } });
  const events = createEventsHandler({ onEvent: (event) => driver.submit(event), log });

  const tts = deps.tts ? createTts({ ...deps.tts, log }) : null;
  const staticFiles = deps.guiDir ? createStaticFiles({ dir: deps.guiDir }) : null;

  const server: Server = createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"status":"ok"}');
      return;
    }
    // スマートフォンの起動が遅いとき、「押してから何秒後にここへ届いたか」を見るための記録。
    // 5 秒ごとの /health と、Hermes からの /hook は、うるさいので残さない(上で /health は返し済み)。
    if (req.url !== "/hook") {
      const ua = headerOne(req.headers["user-agent"]) ?? "-";
      log(`access: ${new Date().toISOString()} ${req.method} ${req.url} from ${req.socket.remoteAddress ?? "?"} ua=${ua.slice(0, 60)}`);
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
    if (req.url === "/tts" && tts) {
      const guard = req.method === "POST" ? postGuard(req.headers) : null;
      if (guard !== null) {
        res.writeHead(guard, { connection: "close" }).end();
        req.destroy();
        return;
      }
      const body = await readBody(req, MAX_TTS_BODY_BYTES);
      const r = await tts.handle({ method: req.method, body });
      if (r.status === 200) {
        res.writeHead(200, { "content-type": r.contentType, "content-length": r.audio.length, "cache-control": "no-store" }).end(r.audio);
      } else {
        replyStatus(req, res, r.status);
      }
      return;
    }
    if (req.url === "/chat" || req.url === "/events" || req.url === "/inbox/read") {
      const guard = req.method === "POST" ? postGuard(req.headers) : null;
      if (guard !== null) {
        res.writeHead(guard, { connection: "close" }).end();
        req.destroy(); // 本文は読まない
        return;
      }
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
    if (inbox && (req.url === "/inbox" || req.url?.startsWith("/inbox?"))) {
      if (req.method !== "GET") {
        res.writeHead(405).end();
        return;
      }
      const q = parsePageQuery(new URL(req.url, "http://core").searchParams);
      if (q === null) {
        res.writeHead(400).end();
        return;
      }
      replyJson(res, inbox.page(q.before, q.limit));
      return;
    }
    if (inbox && req.url === "/inbox/read") {
      const body = await readBody(req, MAX_READ_BODY_BYTES);
      const upTo = parseReadBody(body);
      if (req.method !== "POST") replyStatus(req, res, 405);
      else if (body.length > MAX_READ_BODY_BYTES) replyStatus(req, res, 413);
      else if (upTo === null) replyStatus(req, res, 400);
      else {
        const unread = inbox.markRead(upTo);
        replyJson(res, unread === null ? null : { unread });
      }
      return;
    }
    if (staticFiles) {
      await staticFiles(req, res);
      return;
    }
    res.writeHead(404).end();
  });

  // 止める: タイマーを消し、つなぎっぱなしの接続を先に閉じる(閉じないと、止まるのが遅れる)。
  function stop(): Promise<void> {
    poller?.stop();
    cronRelay?.stop();
    linkHealth.stop();
    relay?.stop(); // 先に、読みかけの返事の流れを閉じる(駆動役を止めたあとに、状態を動かさないため)
    driver.stop();
    stream.closeAll();
    chatStream.closeAll();
    inbox?.close(); // 言葉を流す役を、すべて止めたあとで閉じる
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  return { server, driver, chatStream, linkHealth, stop, startHealthCheck: () => poller?.start(), startCron: () => cronRelay?.start() };
}
