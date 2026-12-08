// 会話の流れ。受け付けた発言から、エンジンへ渡す出来事を作る。
// 3-2: 発言 → 終わりの定型文かどうかを判定 → user.sent。判定に使ったら、本文はここで手放す(どこにも残さない)。
// このあと 3-3(セッション)、3-4 以降(Hermes の run、返事の終わり)を、ここに足していく。
import type { ChatMessage } from "./chat-handler.ts";
import { isFarewell } from "./engine/farewell.ts";
import type { EngineEvent } from "./engine/types.ts";

export function createChatFlow(deps: {
  submit: (event: EngineEvent) => void;
  farewellPhrases: readonly string[];
}) {
  return {
    // 受け付けた発言を1つ処理する。渡し先で失敗したら、そのまま投げる(呼び出し側が 500 にする)。
    handle(message: ChatMessage): void {
      const farewell = isFarewell(message.parts[0].text, deps.farewellPhrases);
      deps.submit({ type: "user.sent", farewell });
    },
  };
}
