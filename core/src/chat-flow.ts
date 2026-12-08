// 会話の流れ。受け付けた発言から、エンジンへ渡す出来事を作り、会話ごとのセッション(Hermes の名札)を管理する。
// 3-2: 発言 → 終わりの定型文かどうかを判定 → user.sent。判定に使ったら、本文はここで手放す。
// 3-3: 会話が続いていなければ、新しい session_id を作る。エンジンが「会話が閉じた」と知らせたら手放す。
// 会話が続いているかは、コアが自分では判断しない(エンジンの知らせに従う)。
// このあと 3-4 以降(Hermes の run、返事の終わり)を、ここに足していく。
import type { ChatMessage } from "./chat-handler.ts";
import { isFarewell } from "./engine/farewell.ts";
import type { EngineEvent, EngineNotice } from "./engine/types.ts";

// 次の段階(Hermes へ渡す)へ出す、1回分の発言。
export type ChatTurn = { sessionId: string; message: ChatMessage };

export function createChatFlow(deps: {
  submit: (event: EngineEvent) => void;
  farewellPhrases: readonly string[];
  newSessionId: () => string; // 乱数は外から渡す(試験で決まった値にできる)
  deliver?: (turn: ChatTurn) => void; // 3-4 でつなぐ。それまでは未接続
}) {
  let sessionId: string | null = null;

  return {
    // 受け付けた発言を1つ処理する。どこかで失敗したら、そのまま投げる(呼び出し側が 500 にする)。
    handle(message: ChatMessage): void {
      const farewell = isFarewell(message.parts[0].text, deps.farewellPhrases);
      // 名札の候補は、エンジンへ渡す前に作る(作れなければ、エンジンには何も渡さずに失敗する)。
      const fresh = deps.newSessionId();
      // 先にエンジンへ渡す。時間切れの直前だと、渡す途中で古い会話が閉じて、名札が手放されることがあるため。
      deps.submit({ type: "user.sent", farewell });
      sessionId ??= fresh;
      deps.deliver?.({ sessionId, message });
    },

    // エンジンからの知らせ(driver.onNotice につなぐ)。会話が閉じたら名札を手放す。
    onNotice(notice: EngineNotice): void {
      if (notice.type === "conversation.closed") sessionId = null;
    },

    currentSessionId: () => sessionId,
  };
}
