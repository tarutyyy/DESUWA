// 開発用: 文字でお嬢様と会話する確認用の道具。GUI がなくても、コアの /chat・/chat/stream・/state/stream を通して会話できる。
// 使い方は --help を見る。会話モード(引数なし)と、1回だけモード(発言を引数に渡す)がある。
// 返事の言葉は標準出力、状態の変化や知らせは標準エラーに出す(スクリプトでは、返事だけを取り出せる)。
import { createInterface } from "node:readline";
import { createSseParser } from "../src/sse-parse.ts";
import { DEFAULT_CONFIG } from "../src/engine/config.ts";
import type { ChatEvent } from "../src/chat-stream.ts";
import { checkBeforeSend, createReplyView, describeSend, describeState, parseCliArgs, USAGE } from "./chat-view.ts";
import type { ReplyEnd } from "./chat-view.ts";

const EXIT = { reply: 0, failed: 1, notSent: 2, timeout: 3 } as const;
const CONNECT_WAIT_MS = 5000;

const args = parseCliArgs(process.argv.slice(2));
if ("error" in args) {
  console.error(args.error);
  process.exit(EXIT.notSent);
}
if (args.help) {
  console.log(USAGE);
  process.exit(0);
}
const once = args.text !== null;
const base = (process.env.CORE_URL ?? "http://127.0.0.1:8080").replace(/\/+$/, "");
const dim = (s: string) => (process.stderr.isTTY ? `\x1b[2m${s}\x1b[0m` : s);
const note = (s: string) => process.stderr.write(`${dim(s)}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stop = new AbortController();

function finish(code: number): never {
  stop.abort();
  process.stdout.write("", () => process.exit(code));
  setTimeout(() => process.exit(code), 500).unref(); // 出力が詰まっていても、必ず終わる
  return undefined as never;
}

// コアから、発言の長さの上限を読む(道具は、自分では数字を持たない)。読めなければ、コアに届いていない。
let maxChars: number;
try {
  const r = await fetch(`${base}/chat/limits`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  maxChars = ((await r.json()) as { maxChars: number }).maxChars;
} catch {
  console.error(`コア(${base})に届きません。コアが動いているか、CORE_URL が正しいかを確かめてください。`);
  process.exit(EXIT.notSent);
}

// つなぎっぱなしの口を読み続ける。切れたら、つなぎ直す。最初につながったときに解決する(つながる前に発言を送らないため)。
function follow(path: string, eventName: string, onData: (data: string) => void): Promise<void> {
  let connectedOnce = false;
  let resolveFirst!: () => void;
  const first = new Promise<void>((r) => { resolveFirst = r; });
  void (async () => {
    while (!stop.signal.aborted) {
      try {
        const res = await fetch(`${base}${path}`, { signal: stop.signal });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        if (connectedOnce) note("つなぎ直しました");
        connectedOnce = true;
        resolveFirst();
        const parser = createSseParser();
        const decoder = new TextDecoder();
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          for (const ev of parser.push(decoder.decode(chunk, { stream: true }))) if (ev.event === eventName) onData(ev.data);
        }
      } catch {
        if (stop.signal.aborted) return;
      }
      if (stop.signal.aborted) return;
      if (connectedOnce) note("つながりが切れました。つなぎ直します");
      await sleep(1000);
    }
  })();
  return first;
}

// 返事の表示と、「返事が終わった」の待ち受け
const view = createReplyView(process.stdout, { prefix: once ? "" : "お嬢様> " });
let onReplyEnd: ((end: ReplyEnd) => void) | null = null;
const chatConnected = follow("/chat/stream", "chat", (data) => {
  let e: ChatEvent;
  try { e = JSON.parse(data) as ChatEvent; } catch { return; }
  const end = view.onEvent(e);
  if (end !== null) onReplyEnd?.(end);
});
if (!once ? !args.quiet : args.verbose) {
  void follow("/state/stream", "state", (data) => {
    try { note(`状態: ${describeState(JSON.parse(data))}`); } catch { /* 読めない状態は、出さない */ }
  });
}
if ((await Promise.race([chatConnected.then(() => true), sleep(CONNECT_WAIT_MS).then(() => false)])) === false) {
  console.error(`コア(${base})の /chat/stream につながりません。`);
  process.exit(EXIT.notSent);
}

type Outcome = { kind: "not-sent"; message: string } | { kind: "ended"; end: ReplyEnd } | { kind: "timeout" };

// 1つ発言を送って、返事が終わる(または、時間切れ)まで待つ。待ち受けは、送る前に用意する(返事が速くても、取りこぼさない)。
async function sendAndWait(text: string, timeoutMs: number | null): Promise<Outcome> {
  const problem = checkBeforeSend(text, maxChars);
  if (problem !== null) return { kind: "not-sent", message: problem };
  const ended = new Promise<Outcome>((resolve) => {
    onReplyEnd = (end) => resolve({ kind: "ended", end });
    if (timeoutMs !== null) setTimeout(() => resolve({ kind: "timeout" }), timeoutMs).unref();
  });
  let status: number;
  try {
    const res = await fetch(`${base}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ parts: [{ type: "text", text }] }) });
    status = res.status;
  } catch {
    onReplyEnd = null;
    return { kind: "not-sent", message: `コア(${base})に届きません。` };
  }
  const message = describeSend(status, maxChars);
  if (message !== null) {
    onReplyEnd = null;
    return { kind: "not-sent", message };
  }
  const outcome = await ended;
  onReplyEnd = null;
  return outcome;
}

function report(o: Outcome) {
  if (o.kind === "not-sent") note(o.message);
  else if (o.kind === "timeout") note("時間内に返事が終わりませんでした。");
  else if (o.end === "failed") note("返事が届きませんでした(お嬢様は困っています)。");
}

if (once) {
  const o = await sendAndWait(args.text!, args.timeoutSec * 1000);
  report(o);
  finish(o.kind === "not-sent" ? EXIT.notSent : o.kind === "timeout" ? EXIT.timeout : o.end === "final" ? EXIT.reply : EXIT.failed);
} else {
// 会話モード(1回だけモードでは、ここへは来ない。終わる処理は、出力を流し切ってから終わるため、続きを動かさない)
const tty = process.stdin.isTTY === true;
const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: tty ? "あなた> " : "" });
note(`コア ${base} につながりました。発言を入力して Enter(終了は Ctrl-D か /quit)。`);
note(`終わりの定型文(既定): 「${DEFAULT_CONFIG.farewellPhrases[0]}」。送ると、お嬢様が挨拶して会話が閉じます。`);
let chain: Promise<void> = Promise.resolve();
rl.on("line", (line) => {
  chain = chain.then(async () => {
    const text = line.trim();
    if (text === "/quit") { rl.close(); return; }
    if (text !== "") report(await sendAndWait(text, null));
    if (tty) rl.prompt();
  });
});
rl.on("close", () => { void chain.then(() => finish(0)); });
if (tty) rl.prompt();
}
