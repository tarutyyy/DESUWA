// 返事の中継。Hermes の run の流れを読み、お嬢様の言葉を /chat/stream へ流す。
// 中継の規則: message.delta → speech.delta / run.completed → speech.final / 失敗・中止・中断 → speech.failed。
// ツールのイベント・message.interim・知らないものは読み飛ばす(ツールの動きは /hook から取る)。
// 言葉はここでは保存しない(流すだけ)。
// 返事が長く終わらないときの安全網: 中継を始めてから timeoutMs たっても終わらなければ、失敗として終わらせる(timeout)。
// 返事の終わりは、どんな終わり方でも、1つの返事につき onReplyEnded がちょうど1回呼ばれる。
import type { ChatTurn } from "./chat-flow.ts";
import type { Timers } from "./driver.ts";
import type { ChatEvent } from "./chat-stream.ts";
import type { FollowResult, HermesRunEvent, StartRunResult } from "./hermes-client.ts";

export const REPLY_TIMEOUT_MS = 10 * 60_000; // 1回の返事の長さの上限(安全網)

const REAL_ONCE: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as NodeJS.Timeout) };

// 返事の終わり方。lost: 終わりの印が来ないまま、流れが切れた。not-started: run を始められなかった。timeout: 時間内に終わらなかった。
export type ReplyOutcome = "completed" | "failed" | "cancelled" | "interrupted" | "lost" | "not-started" | "timeout";

const TERMINAL: Record<string, "completed" | "failed" | "cancelled" | "interrupted"> = {
  "run.completed": "completed",
  "run.failed": "failed",
  "run.cancelled": "cancelled",
  "run.interrupted": "interrupted",
};

export function createReplyRelay(deps: {
  follow: (runId: string, onEvent: (e: HermesRunEvent) => void, signal?: AbortSignal) => Promise<FollowResult>;
  publish: (event: ChatEvent) => void;
  onReplyEnded?: (turn: ChatTurn, outcome: ReplyOutcome) => void;
  timeoutMs?: number;
  timers?: Timers; // 打ち切りのタイマー(試験で差し替える)
  log?: (m: string) => void;
}) {
  const log = deps.log ?? (() => {});
  const timeoutMs = deps.timeoutMs ?? REPLY_TIMEOUT_MS;
  const timers = deps.timers ?? REAL_ONCE;
  let stopped = false;
  const lifecycle = new AbortController(); // コアを止めるとき、読みかけの返事の流れも止める
  let chain: Promise<void> = Promise.resolve(); // 返事は1つずつ順に中継する(2つの返事の言葉を混ぜないため)

  async function relayOne(turn: ChatTurn, start: StartRunResult): Promise<ReplyOutcome> {
    if (stopped) return "lost";
    if (!start.ok) {
      deps.publish({ type: "speech.failed" });
      return "not-started";
    }
    let sawDelta = false;
    let outcome: ReplyOutcome | null = null;
    const abort = new AbortController();
    const stopFollowing = () => abort.abort();
    lifecycle.signal.addEventListener("abort", stopFollowing, { once: true });
    const timer = timers.set(() => {
      if (outcome !== null) return;
      outcome = "timeout";
      log("reply-relay: 返事が時間内に終わらないため、失敗として終えます");
      deps.publish({ type: "speech.failed" });
      abort.abort();
    }, timeoutMs);
    try {
      await deps.follow(start.runId, (e) => {
        if (outcome !== null) return; // 終わりのあと(打ち切りのあとも)に来たものは捨てる
        if (e.event === "message.delta") {
          if (typeof e.delta === "string" && e.delta !== "") {
            sawDelta = true;
            deps.publish({ type: "speech.delta", text: e.delta });
          }
          return;
        }
        if (e.event === "replay.truncated") {
          // Hermes が、途中の分を取りこぼしたと知らせてきた。欠けた返事は流さず、失敗として終える。
          outcome = "lost";
          deps.publish({ type: "speech.failed" });
          abort.abort();
          return;
        }
        const terminal = TERMINAL[e.event];
        if (terminal === undefined) return; // ツールのイベント、message.interim、知らないもの
        outcome = terminal;
        if (terminal === "completed") {
          // 少しずつ届かなかった返事(まとめて返すモデル)は、最終の全文を言葉として1回出す
          if (!sawDelta && typeof e.output === "string" && e.output.trim() !== "") {
            deps.publish({ type: "speech.delta", text: e.output });
          }
          deps.publish({ type: "speech.final" });
        } else {
          deps.publish({ type: "speech.failed" });
        }
      }, abort.signal);
    } finally {
      timers.clear(timer);
      lifecycle.signal.removeEventListener("abort", stopFollowing);
    }
    if (outcome === null) {
      if (stopped) return "lost"; // 止められた。画面にも、エンジンにも、何も伝えない
      deps.publish({ type: "speech.failed" }); 
      return "lost";
    }
    return outcome;
  }

  return {
    // 止める。読みかけの返事の流れを閉じ、順番待ちの返事は読まず、以後は何も伝えない。
    stop() {
      stopped = true;
      lifecycle.abort();
    },
    // 順番待ちに入れる。返事の中継が終わると解決する。この関数は投げない。
    enqueue(turn: ChatTurn, start: StartRunResult): Promise<void> {
      const job = chain.then(async () => {
        let outcome: ReplyOutcome;
        try {
          outcome = await relayOne(turn, start);
        } catch (e) {
          log(`reply-relay: 中継で失敗: ${(e as Error).message}`);
          deps.publish({ type: "speech.failed" });
          outcome = "lost";
        }
        if (stopped) return; // 止まったあとは、何も伝えない(止めた駆動役を動かし直さないため)
        try { deps.onReplyEnded?.(turn, outcome); } catch (e) { log(`reply-relay: 終わりの受け渡しで失敗: ${(e as Error).message}`); }
      });
      chain = job;
      return job;
    },
  };
}
