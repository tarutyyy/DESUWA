// ホーム画面の吹き出し。お嬢様の最新の発言を、数秒だけ出す(長くても 3 行。CSS で省略。全文はチャット画面の履歴にある)。
import type { Bubble } from "./chatReducer.ts";

export const BUBBLE_MS = 5000; // 吹き出しが出ている長さ(仮。動かしながら決める)
export const TEA_MURMUR = "美味ですわ"; // お茶を飲み終えたときの、つぶやき(返事ではなく、お嬢様の振る舞い)
export const TAP_HINT = "なにかご用ですの?"; // 返事の履歴がまだ無いときに、キャラクターをタップしたときの一言(仮)

// お嬢様の、いちばん新しい発言。無ければ null。
export function latestReply(bubbles: readonly Bubble[]): Bubble | null {
  for (let i = bubbles.length - 1; i >= 0; i--) if (bubbles[i]!.from === "ojo") return bubbles[i]!;
  return null;
}

// 吹き出しに出す文字。待っている間は「…」。返事の頭の空行は見せない。
export function bubbleLine(b: Bubble): string {
  if (b.status === "waiting") return "…";
  const text = b.text.replace(/^\s+/, "");
  if (b.status === "failed") return text === "" ? "返事が届きませんでしたわ…" : `${text}(途中で途切れました)`;
  return text;
}

// 出し続ける長さ(ミリ秒)。null は、出し続ける(返事を待っている間)。
export function hideDelay(b: Bubble): number | null {
  return b.status === "waiting" ? null : BUBBLE_MS;
}

// 吹き出しの内容が変わったか(新しい返事・言葉が増えた・状態が変わった)を見分ける印。
export function bubbleKey(b: Bubble | null): string {
  return b === null ? "" : `${b.id}|${b.status}|${b.text.length}`;
}

// ホーム画面の吹き出しに、いま何を出すか。返事・タップの一言が出ているときは、それを優先する。何も出ていなくて、お茶のつぶやきの間なら、つぶやきを出す。
export function homeSay(tapLine: string | null, latest: Bubble | null, visible: boolean, murmur: boolean): { text: string; visible: boolean } {
  const line = tapLine ?? (latest === null ? "" : bubbleLine(latest));
  if (visible && line !== "") return { text: line, visible: true };
  if (murmur) return { text: TEA_MURMUR, visible: true };
  return { text: line, visible: false };
}
