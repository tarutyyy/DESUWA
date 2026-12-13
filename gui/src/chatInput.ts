// 入力欄の判定。画面から切り離した純粋な関数(試験しやすい)。

// Enter で送るか。Shift+Enter は改行。日本語入力の変換中(isComposing、または古い仕様の keyCode 229)は、送らない。
// タッチ操作の端末(スマホ)は、Shift キーが無く改行できなくなるので、Enter は常に改行にする(送るのは、送信ボタン)。
export function shouldSendOnKey(e: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number; touch?: boolean }): boolean {
  return e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && e.touch !== true;
}

// 主な操作が、指(タッチ)の端末か。画面が実行されているときだけ呼ぶ。
export function isTouchDevice(): boolean {
  try { return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches; } catch { return false; }
}

// Unicode の1文字ずつで数える(コアと同じ数え方。length は絵文字を2と数える)。
export function countChars(text: string): number {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

// 発言を送る前の確認。問題があれば、その説明を返す(null なら送ってよい)。上限は、コアから読んだ値(未取得なら null=確認しない)。
export function checkBeforeSend(text: string, maxChars: number | null): string | null {
  if (text.trim() === "") return "発言が空です。";
  if (maxChars !== null && countChars(text) > maxChars) return describeSend(413, maxChars);
  return null;
}

// 発言を送った結果(HTTP の状態)の説明。null は成功。
export function describeSend(status: number, maxChars: number | null): string | null {
  if (status === 202) return null;
  if (status === 400) return "発言が空か、形が正しくありません。";
  if (status === 413) return maxChars === null ? "発言が長すぎます。" : `発言が長すぎます(上限は ${maxChars.toLocaleString("ja-JP")} 字)。`;
  return "発言を送れませんでした。しばらくしてから、もう一度お試しください。";
}
