// 開発用: 受け入れの場面 2・3・4・6・7 を、動いているスタック(本物の Hermes + 偽のモデル + コア)で通しで確かめる(3-12)。
// 画面が見るのと同じもの(/state/stream の状態、/chat/stream の言葉)を記録して、場面ごとに ○/× を出す。
// 前提: docker compose up -d で、コア・Hermes・偽のモデル(fake-llm)が動いている。
// 使い方(リポジトリの直下か core/ で): node core/dev/scenes-e2e.ts [--quick]   (pnpm run e2e)
//   --quick  場面7の「何も言わずに離れて、約60秒後に待機へ戻る」の確認(60秒あまり待つ)を省く
//   環境変数 CORE_URL  コアの宛先(既定 http://127.0.0.1:8080)
// 終了の番号: 0=全部通った 1=通らない場面があった 2=コアに届かない
import { DEFAULT_CONFIG } from "../src/engine/config.ts";
import { createSseParser } from "../src/sse-parse.ts";
import type { ChatEvent } from "../src/chat-stream.ts";

const base = (process.env.CORE_URL ?? "http://127.0.0.1:8080").replace(/\/+$/, "");
const quick = process.argv.includes("--quick");
const FAREWELL = DEFAULT_CONFIG.farewellPhrases[0]!;
const cfg = DEFAULT_CONFIG;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type State = { mode: string; activity: string; expression: string };
const MODE: Record<string, string> = { idle: "待機", listen: "傾聴", talk: "お話", work: "作業" };
const EXPR: Record<string, string> = { joy: "喜び", trouble: "困り" };

// ---- 記録(画面が受け取るものと同じ) ----
const states: { t: number; s: State }[] = [];
const chat: { t: number; e: ChatEvent }[] = [];
const stop = new AbortController();
async function follow(path: string, eventName: string, onData: (data: string) => void) {
  const res = await fetch(`${base}${path}`, { signal: stop.signal });
  if (!res.ok || !res.body) throw new Error(`${path}: HTTP ${res.status}`);
  void (async () => {
    const parser = createSseParser();
    const decoder = new TextDecoder();
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        for (const ev of parser.push(decoder.decode(chunk, { stream: true }))) if (ev.event === eventName) onData(ev.data);
      }
    } catch { /* 止めたとき */ }
  })();
}

try {
  const r = await fetch(`${base}/health`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  await follow("/state/stream", "state", (d) => states.push({ t: Date.now(), s: JSON.parse(d) as State }));
  await follow("/chat/stream", "chat", (d) => chat.push({ t: Date.now(), e: JSON.parse(d) as ChatEvent }));
} catch {
  console.error(`コア(${base})に届きません。docker compose up -d で、スタックを起動してください。`);
  process.exit(2);
}

// ---- 操作 ----
const post = (path: string, body: unknown) => fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const typing = () => post("/events", { type: "user.typing" });
const say = async (text: string) => {
  const r = await post("/chat", { parts: [{ type: "text", text }] });
  if (r.status !== 202) throw new Error(`/chat が ${r.status} を返しました`);
};
const now = () => states.at(-1)?.s;
const mark = () => ({ s: states.length, c: chat.length });
type Mark = ReturnType<typeof mark>;
const seen = (m: Mark) => states.slice(m.s).map((x) => x.s);
const words = (m: Mark) => chat.slice(m.c).map((x) => x.e);

async function waitFor(what: string, cond: () => boolean, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > until) throw new Error(`${timeoutMs / 1000}秒待っても、「${what}」になりませんでした`);
    await sleep(50);
  }
}
// 状態の流れを、短く読める形にする: 傾聴 → お話 → 作業 → お話 → 傾聴(喜び)
const flow = (m: Mark) => {
  const out: string[] = [];
  for (const s of seen(m)) {
    const label = `${MODE[s.mode] ?? s.mode}${EXPR[s.expression] ? `(${EXPR[s.expression]})` : ""}`;
    if (out.at(-1) !== label) out.push(label);
  }
  return out.join(" → ");
};

// 前の場面の影響を持ち越さないため、会話を終わりの挨拶で閉じ、待機中・通常の表情へ戻す。
async function reset() {
  if (now()?.mode !== "idle") {
    await say(FAREWELL);
    await waitFor("待機中に戻る", () => now()?.mode === "idle", 30_000);
  }
  await waitFor("通常の表情に戻る", () => now()?.expression === "neutral", 15_000);
  await sleep(cfg.minDisplayMs + 200);
}

// ---- 場面 ----
type Check = { name: string; ok: boolean; note?: string };
type Scene = { title: string; run: (check: (name: string, fn: () => void | Promise<void>) => Promise<void>, m: () => Mark) => Promise<void> };

const scenes: Scene[] = [
  {
    title: "場面2 話しかける",
    async run(check, m) {
      await check("入力を始めると、「傾聴」になる", async () => {
        await typing();
        await waitFor("傾聴", () => now()?.mode === "listen", 5_000);
      });
      let replyEnd = 0;
      await check("送信すると「お話」になり、返事が少しずつ届いて、最後まで届く", async () => {
        // 入力してから送るまで、人なら1.5秒以上かかる。エンジンは、出した動作を最低1.5秒は見せるので、その間は待つ
        // (偽のモデルの返事は一瞬で終わるため、待たずに送ると、「お話」に切り替わる前に返事が終わる)
        await sleep(cfg.minDisplayMs + 300);
        await say("こんにちは");
        await waitFor("お話", () => now()?.mode === "talk", 10_000);
        await waitFor("返事の終わり", () => words(m()).some((e) => e.type === "speech.final"), 20_000);
        replyEnd = Date.now();
        const deltas = words(m()).filter((e) => e.type === "speech.delta").length;
        if (deltas < 2) throw new Error(`言葉が少しずつ届いていません(${deltas}件)`);
        if (words(m()).some((e) => e.type === "speech.failed")) throw new Error("返事が失敗しました");
      });
      await check("返事が終わると、「傾聴」に戻る", async () => {
        await waitFor("傾聴", () => now()?.mode === "listen", 10_000);
      });
      await check("返事のあと、8秒たっても、待機中の動作(お茶など)には戻らない", async () => {
        await sleep(Math.max(0, 8_000 - (Date.now() - replyEnd)));
        if (now()?.mode !== "listen") throw new Error(`8秒後の状態が「${MODE[now()?.mode ?? ""] ?? now()?.mode}」でした`);
      });
    },
  },
  {
    title: "場面3 調べ物を頼む",
    async run(check, m) {
      await check("頼むと、「作業」になる", async () => {
        await say("RUNTOOL=4 調べてくださいまし");
        await waitFor("作業", () => seen(m()).some((s) => s.mode === "work"), 20_000);
      });
      await check("終わると、返事が届き、喜びの表情になる", async () => {
        await waitFor("返事の終わり", () => words(m()).some((e) => e.type === "speech.final"), 30_000);
        await waitFor("喜び", () => seen(m()).some((s) => s.expression === "joy"), 10_000);
        if (seen(m()).some((s) => s.expression === "trouble")) throw new Error("困り顔になりました");
      });
      await check("作業が終わると、「作業」ではなくなる。喜びは、時間がたつと通常へ戻る", async () => {
        await waitFor("作業が終わる", () => now()?.mode !== "work", 10_000);
        await waitFor("通常の表情", () => now()?.expression === "neutral", cfg.expressionRevertMs + 5_000);
      });
    },
  },
  {
    title: "場面4 作業中に割り込む",
    async run(check, m) {
      await check("長い作業の途中で入力を始めると、「傾聴」になる", async () => {
        await say("RUNTOOL=20 じっくり調べてくださいまし");
        await waitFor("作業", () => now()?.mode === "work", 20_000);
        await sleep(cfg.minDisplayMs + 300);
        await typing();
        await waitFor("傾聴", () => now()?.mode === "listen", 5_000);
      });
      await check("入力をやめて、作業が続いていれば、「作業」へ戻る", async () => {
        await waitFor("作業へ戻る", () => now()?.mode === "work", cfg.typingHoldMs + 6_000);
      });
      await check("作業が終わると、返事が届く", async () => {
        await waitFor("返事の終わり", () => words(m()).some((e) => e.type === "speech.final"), 40_000);
      });
    },
  },
  {
    title: "場面6 失敗",
    async run(check, m) {
      await check("失敗する作業を頼むと、困った表情になる", async () => {
        await say("RUNFAIL 読んでくださいまし");
        await waitFor("困り", () => seen(m()).some((s) => s.expression === "trouble"), 25_000);
      });
      await check("返事が終わり、「お話」のまま固まらない", async () => {
        await waitFor("返事の終わり", () => words(m()).some((e) => e.type === "speech.final" || e.type === "speech.failed"), 25_000);
        await waitFor("お話が終わる", () => now()?.mode !== "talk" && now()?.mode !== "work", 10_000);
      });
      await check("困り顔は、時間がたつと通常へ戻る", async () => {
        await waitFor("通常の表情", () => now()?.expression === "neutral", cfg.expressionRevertMs + 5_000);
      });
    },
  },
  {
    title: "場面7 会話の終わり(挨拶)",
    async run(check, m) {
      await check("会話を始める(挨拶の前の状態を作る)", async () => {
        await say("こんにちは");
        await waitFor("返事の終わり", () => words(m()).some((e) => e.type === "speech.final"), 20_000);
        await waitFor("傾聴", () => now()?.mode === "listen", 10_000);
      });
      const afterHello = mark();
      await check(`「${FAREWELL}」を送ると、挨拶の間は「お話」で、言い終えると待機中に戻る`, async () => {
        await sleep(cfg.minDisplayMs + 300); // 返事を読んでから挨拶するまでの間(上の場面2と同じ理由)
        await say(FAREWELL);
        await waitFor("お話", () => seen(afterHello).some((s) => s.mode === "talk"), 10_000);
        await waitFor("挨拶の終わり", () => words(afterHello).some((e) => e.type === "speech.final"), 20_000);
        await waitFor("待機中に戻る", () => now()?.mode === "idle", 15_000);
        const ss = seen(afterHello);
        const firstTalk = ss.findIndex((s) => s.mode === "talk");
        const firstIdle = ss.findIndex((s) => s.mode === "idle");
        if (firstIdle < firstTalk) throw new Error("挨拶の前に、待機へ戻りました");
      });
    },
  },
  {
    title: "場面7 会話の終わり(何も言わずに離れる)",
    async run(check, m) {
      let replyEnd = 0;
      await check("会話を始めて、そのまま放っておく", async () => {
        await say("こんにちは");
        await waitFor("返事の終わり", () => words(m()).some((e) => e.type === "speech.final"), 20_000);
        replyEnd = Date.now();
        await waitFor("傾聴", () => now()?.mode === "listen", 10_000);
      });
      await check(`${cfg.conversationTimeoutMs / 1000}秒たつ前は、待機に戻らない`, async () => {
        await sleep(Math.max(0, cfg.conversationTimeoutMs - 8_000 - (Date.now() - replyEnd)));
        if (now()?.mode !== "listen") throw new Error(`途中で「${MODE[now()?.mode ?? ""] ?? now()?.mode}」になりました`);
      });
      await check(`約${cfg.conversationTimeoutMs / 1000}秒後に、待機中に戻る`, async () => {
        await waitFor("待機中に戻る", () => now()?.mode === "idle", 20_000);
        const took = (Date.now() - replyEnd) / 1000;
        if (took < cfg.conversationTimeoutMs / 1000 - 3 || took > cfg.conversationTimeoutMs / 1000 + 10) throw new Error(`戻るまで ${took.toFixed(0)} 秒かかりました`);
      });
    },
  },
];

// ---- 実行 ----
let failed = 0;
for (const scene of scenes) {
  if (quick && scene.title.includes("何も言わずに")) {
    console.log(`\n${scene.title}\n  - 省きました(--quick)`);
    continue;
  }
  console.log(`\n${scene.title}`);
  const checks: Check[] = [];
  let start: Mark = mark();
  try {
    await reset();
    start = mark();
  } catch (e) {
    console.log(`  × 場面の前の準備に失敗しました: ${(e as Error).message}`);
    failed++;
    continue;
  }
  let broken = false;
  const check = async (name: string, fn: () => void | Promise<void>) => {
    if (broken) { checks.push({ name, ok: false, note: "前の確認が通らなかったため、行いませんでした" }); return; }
    try { await fn(); checks.push({ name, ok: true }); } catch (e) { broken = true; checks.push({ name, ok: false, note: (e as Error).message }); }
  };
  await scene.run(check, () => start);
  for (const c of checks) {
    console.log(`  ${c.ok ? "○" : "×"} ${c.name}${c.note ? `\n      → ${c.note}` : ""}`);
    if (!c.ok) failed++;
  }
  console.log(`  状態の流れ: ${flow(start)}`);
}

stop.abort();
console.log(failed === 0 ? "\n全部通りました。" : `\n通らない確認が ${failed} 件ありました。`);
process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1));
