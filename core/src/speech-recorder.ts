// お嬢様の言葉を画面へ流す手前で、1つの返事を1件にまとめて、受信箱へ入れる。
// 先に保存し、そのあとで「終わり」を、番号(id)付きで流す(画面が履歴と見比べて、二重に出さないため)。
// 保存できなかったときは、番号を付けずに、そのまま流す(会話は止めない)。
import type { ChatEvent } from "./chat-stream.ts";
import { MAX_SNAPSHOT_CHARS } from "./chat-stream.ts";
import type { InboxEntry } from "./inbox.ts";

export function createSpeechRecorder(deps: {
  kind: InboxEntry["kind"];
  add: (e: InboxEntry) => number | null;
  publish: (e: ChatEvent) => void;
}) {
  let text = "";
  return (e: ChatEvent) => {
    if (e.type === "speech.delta") {
      if (text.length < MAX_SNAPSHOT_CHARS) text += e.text; // 異常に長い返事は、そこまでで保存する
    } else if (e.type === "speech.final" || e.type === "speech.failed") {
      const said = text;
      text = "";
      const failed = e.type === "speech.failed";
      // 言葉の無いまま無事に終わった返事は、画面にも出ないので、残さない。失敗は、言葉が無くても残す(返事が無かったと分かるように)。
      const id = said.trim() === "" && !failed ? null : deps.add({ who: "ojo", kind: deps.kind, text: said, status: failed ? "failed" : "done" });
      deps.publish(id === null ? e : { ...e, id });
      return;
    }
    deps.publish(e);
  };
}
