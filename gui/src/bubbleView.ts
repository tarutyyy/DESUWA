// ホーム画面の吹き出しに出す文字。お嬢様の最新の発言(分けて、出す順番は bubbleStack.ts / useBubbleStack.ts。全文はチャット画面の履歴にある)。
import type { Bubble } from "./chatReducer.ts";
import { stripSources } from "./sources.ts";

export const TEA_MURMUR = "美味ですわ"; // お茶を飲み終えたときの、つぶやき(返事ではなく、お嬢様の振る舞い)
export const TAP_HINT = "なにかご用ですの?"; // 返事の履歴がまだ無いときに、キャラクターをタップしたときの一言(仮)

// お嬢様の、いちばん新しい発言。無ければ null。履歴から戻した言葉は数えない(古い言葉を、ホームで言い直さないため)。
export function latestReply(bubbles: readonly Bubble[]): Bubble | null {
  for (let i = bubbles.length - 1; i >= 0; i--) if (bubbles[i]!.from === "ojo" && !bubbles[i]!.past) return bubbles[i]!;
  return null;
}

// 吹き出しに出す文字(音声の読み上げも、これと同じ文字)。待っている間は「…」。返事の頭の空行は見せない。根拠資料(URL・出典の一覧)は、ここで落とす。
export function bubbleLine(b: Bubble): string {
  if (b.status === "waiting") return "…";
  const text = stripSources(b.text).replace(/^\s+/, "");
  if (b.status === "failed") return text === "" ? "返事が届きませんでしたわ…" : `${text}(途中で途切れました)`;
  return text;
}
