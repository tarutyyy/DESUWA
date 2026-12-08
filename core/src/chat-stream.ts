// /chat/stream(コア → GUI)の中身。お嬢様の言葉を、つなぎっぱなしの接続(SSE)で流す。
// 流す中身の形をここで決める。3-1 の段階では、まだ誰も publish しないので、生存確認だけが届く。
import type { Timers } from "./driver.ts";
import { createSseChannel } from "./sse-channel.ts";

export type ChatEvent =
  | { type: "speech.delta"; text: string } // 言葉の続き(少しずつ)
  | { type: "speech.final" } // 返事が最後まで届いた
  | { type: "speech.failed" }; // 返事が失敗した

export function createChatStream(deps: {
  timers?: Timers;
  keepaliveMs?: number;
  maxConnections?: number;
  log?: (m: string) => void;
}) {
  const listeners = new Set<(e: ChatEvent) => void>();
  const channel = createSseChannel<ChatEvent>({
    name: "chat-stream",
    eventName: "chat",
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    ...deps,
  });
  return {
    ...channel,
    // つながっている画面すべてへ流す。誰もつながっていなければ、何も起きない。
    publish(event: ChatEvent) {
      for (const l of [...listeners]) l(event);
    },
  };
}
