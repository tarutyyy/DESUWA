// 返事の中継。Hermes の run の流れを読み、お嬢様の言葉を /chat/stream へ流す。
// 中継の規則: message.delta → speech.delta / run.completed → speech.final / 失敗・中止・中断 → speech.failed。
// ツールのイベント・message.interim・知らないものは読み飛ばす(ツールの動きは /hook から取る)。
// 言葉はここでは保存しない(流すだけ)。エンジンへの reply.ended は、onReplyEnded を使って 3-6 でつなぐ。
import type { ChatTurn } from "./chat-flow.ts";
import type { ChatEvent } from "./chat-stream.ts";
import type { FollowResult, HermesRunEvent, StartRunResult } from "./hermes-client.ts";

// 返事の終わり方。lost: 終わりの印が来ないまま、流れが切れた。not-started: run を始められなかった。
export type ReplyOutcome = "completed" | "failed" | "cancelled" | "interrupted" | "lost" | "not-started";

const TERMINAL: Record<string, Exclude<ReplyOutcome, "lost" | "not-started">> = {
  "run.completed": "completed",
  "run.failed": "failed",
  "run.cancelled": "cancelled",
  "run.interrupted": "interrupted",
};

export function createReplyRelay(deps: {
  follow: (runId: string, onEvent: (e: HermesRunEvent) => void) => Promise<FollowResult>;
  publish: (event: ChatEvent) => void;
  onReplyEnded?: (turn: ChatTurn, outcome: ReplyOutcome) => void;
  log?: (m: string) => void;
}) {
  const log = deps.log ?? (() => {});
  let chain: Promise<void> = Promise.resolve(); // 返事は1つずつ順に中継する(2つの返事の言葉を混ぜないため)

  async function relayOne(turn: ChatTurn, start: StartRunResult): Promise<ReplyOutcome> {
    if (!start.ok) {
      deps.publish({ type: "speech.failed" });
      return "not-started";
    }
    let sawDelta = false;
    let outcome: ReplyOutcome | null = null;
    await deps.follow(start.runId, (e) => {
      if (outcome !== null) return; // 終わりのあとに来たものは捨てる
      if (e.event === "message.delta") {
        if (typeof e.delta === "string" && e.delta !== "") {
          sawDelta = true;
          deps.publish({ type: "speech.delta", text: e.delta });
        }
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
    });
    if (outcome === null) {
      deps.publish({ type: "speech.failed" }); // 3-7 で、続きから取り直すようにする
      return "lost";
    }
    return outcome;
  }

  return {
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
        try { deps.onReplyEnded?.(turn, outcome); } catch (e) { log(`reply-relay: 終わりの受け渡しで失敗: ${(e as Error).message}`); }
      });
      chain = job;
      return job;
    },
  };
}
