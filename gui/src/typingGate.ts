// 「入力中」の合図(user.typing)を、いつ送るか。画面から切り離した純粋な関数(時計は引数で渡すので、試験しやすい)。
// コアは、合図を受けてから 3 秒(typingHoldMs)だけ「入力中」を続ける。それより短い間隔で送れば、打ち続けている間は途切れない。
export const TYPING_INTERVAL_MS = 2000; // 仮。コアの 3 秒より短く、通信は少なく

// text: いまの入力欄の中身。lastSentAt: 前回、合図を送った時刻(まだなら null)。
export function shouldSendTyping(text: string, now: number, lastSentAt: number | null, intervalMs: number = TYPING_INTERVAL_MS): boolean {
  if (text.trim() === "") return false; // 空・空白だけは、入力中ではない(やめたなら、コアが3秒で戻す)
  return lastSentAt === null || now - lastSentAt >= intervalMs;
}
