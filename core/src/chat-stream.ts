// /chat/stream(コア → GUI)の中身。お嬢様の言葉を、つなぎっぱなしの接続(SSE)で流す。
// 流す中身の形をここで決める。
// 話している最中の返事だけ、そこまでの言葉をメモリに持つ。途中でつながった画面へ、最初の1件として送り直すため。
// 返事が終われば(成功でも失敗でも)捨てる。ファイルには書かず、ログにも出さず、止めれば消える。
import type { Timers } from "./driver.ts";
import { createSseChannel } from "./sse-channel.ts";

export type ChatEvent =
  | { type: "speech.snapshot"; text: string } // 途中でつながった画面だけに届く「ここまでの全文」。画面は、表示中の返事をこれで丸ごと置き換える
  | { type: "user.said"; text: string; from: string | null; id?: number } // 受け付けた発言。つながっている全部の画面へ流す(別の端末の発言を出すため)。from は、送った画面の名札(無ければ null。保存しない)。id は、受信箱の番号(保存できたときだけ)
  | { type: "speech.idle" } // つながった直後で、いま話している返事が無いときだけ届く。切れている間に終わった返事を、画面が閉じるための知らせ
  | { type: "speech.delta"; text: string } // 言葉の続き(少しずつ)
  | { type: "speech.final"; id?: number } // 返事が最後まで届いた。id は、受信箱の番号(保存できたときだけ)
  | { type: "speech.failed"; id?: number }; // 返事が失敗した

// 1つの返事について持っておく言葉の上限(字)。ふつうの返事は、この十分の一にも届かない。超えたら、その返事では送り直さない。
export const MAX_SNAPSHOT_CHARS = 1_000_000;

export function createChatStream(deps: {
  maxSnapshotChars?: number;
  timers?: Timers;
  keepaliveMs?: number;
  maxConnections?: number;
  log?: (m: string) => void;
}) {
  const maxSnapshotChars = deps.maxSnapshotChars ?? MAX_SNAPSHOT_CHARS;
  const log = deps.log ?? (() => {});
  const listeners = new Set<(e: ChatEvent) => void>();
  // いま話している返事の、ここまでの言葉。つなぎ直すたびに連結しなくて済むよう、断片のまま持つ。
  let pieces: string[] = [];
  let length = 0;
  let overflowed = false;
  const forget = () => { pieces = []; length = 0; overflowed = false; };
  const { maxSnapshotChars: _omit, ...channelDeps } = deps;
  const channel = createSseChannel<ChatEvent>({
    name: "chat-stream",
    eventName: "chat",
    // 接続の登録と同じ瞬間に決まる(間に言葉は挟まらない)。話している返事があれば、ここまでの全文(snapshot)。
    // 無ければ、「いまは無い」(idle)。上限超えで持っていない返事は、どちらとも言えないので、何も送らない。
    initial: () => (overflowed ? undefined : length > 0 ? { type: "speech.snapshot", text: pieces.join("") } : { type: "speech.idle" }),
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    ...channelDeps,
  });
  return {
    ...channel,
    // つながっている画面すべてへ流す。誰もつながっていなくても、途中までの言葉は持っておく。
    publish(event: ChatEvent) {
      if (event.type === "speech.delta") {
        if (!overflowed) {
          if (length + event.text.length > maxSnapshotChars) {
            overflowed = true;
            pieces = []; // 持てないので、手放す
            log("chat-stream: 返事が長すぎるため、この返事は、つなぎ直しの送り直しをしません");
          } else {
            pieces.push(event.text);
            length += event.text.length;
          }
        }
      } else if (event.type === "speech.final" || event.type === "speech.failed") {
        forget(); // 返事が終わったら捨てる
      }
      for (const l of [...listeners]) l(event);
    },
    // 止めるとき: 接続を閉じ、持っている言葉も捨てる。
    closeAll() {
      channel.closeAll();
      forget();
    },
  };
}
