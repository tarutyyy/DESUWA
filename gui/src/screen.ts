// 画面(ホーム / チャット)の切り替えの判定。画面から切り離した純粋な関数(試験しやすい)。
// design-direction.md の決め: 調べごとを頼むと、チャット画面へ。3 分間、何も応答がなければ、ホーム画面へ自動で戻る。
// 「応答」= 発言(自分・お嬢様)、入力中、作業中。作業が続いている間は戻さない。手で切り替えるボタンも別にある。
import type { Mode } from "./types.ts";

export type Screen = "home" | "chat";
export const AUTO_RETURN_MS = 3 * 60_000; // 仮の値(3 分)。動かしながら決める

// 作業が始まったら、チャット画面へ切り替えてよいか。
// 会話をしているとき(この画面で、発言のやりとりがあったとき)だけ。会話のない裏の作業では、ホームのまま。
// prevMode が null(最初の状態)でも、作業中なら切り替える(作業の途中で画面を開いたとき)。
export function shouldEnterChat(prevMode: Mode | null, mode: Mode, hasConversation: boolean): boolean {
  return hasConversation && mode === "work" && prevMode !== "work";
}

// チャット画面から、ホーム画面へ自動で戻してよいか。
// 作業中(mode が work)は戻さない。最後の応答から limitMs たったら戻す。
export function shouldReturnHome(screen: Screen, mode: Mode | null, lastResponseAt: number, now: number, limitMs: number = AUTO_RETURN_MS): boolean {
  return screen === "chat" && mode !== "work" && now - lastResponseAt >= limitMs;
}
