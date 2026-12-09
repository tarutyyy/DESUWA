// 会話の履歴の組み立て。画面から切り離した純粋な関数(試験しやすい)。
// /chat/stream の出来事を、吹き出しの並びにする。言葉を足す・スナップショットで置き換える・終わる/失敗する。
import type { ChatEvent } from "./types.ts";

export type Bubble = {
  id: string;
  from: "me" | "ojo";
  text: string;
  status: "streaming" | "done" | "failed"; // me は、常に done
};
export type ChatState = { bubbles: Bubble[]; nextId: number };
export type ChatAction =
  | ChatEvent
  | { type: "me.sent"; id: string; text: string } // 自分の発言(送る前に出す)
  | { type: "me.unsent"; id: string }; // 送れなかったので、取り消す

export const initialChat: ChatState = { bubbles: [], nextId: 1 };

// 話している最中の(まだ終わっていない)返事の位置。無ければ -1。
function streamingIndex(bubbles: Bubble[]): number {
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i]!;
    if (b.from === "ojo" && b.status === "streaming") return i;
  }
  return -1;
}

function patch(s: ChatState, i: number, p: Partial<Bubble>): ChatState {
  return { ...s, bubbles: s.bubbles.map((b, k) => (k === i ? { ...b, ...p } : b)) };
}

function begin(s: ChatState, text: string, status: Bubble["status"]): ChatState {
  const b: Bubble = { id: `o${s.nextId}`, from: "ojo", text, status };
  return { bubbles: [...s.bubbles, b], nextId: s.nextId + 1 };
}

export function chatReducer(s: ChatState, a: ChatAction): ChatState {
  switch (a.type) {
    case "me.sent":
      return { ...s, bubbles: [...s.bubbles, { id: a.id, from: "me", text: a.text, status: "done" }] };
    case "me.unsent":
      return { ...s, bubbles: s.bubbles.filter((b) => b.id !== a.id) };
    case "speech.delta": {
      const i = streamingIndex(s.bubbles);
      return i === -1 ? begin(s, a.text, "streaming") : patch(s, i, { text: s.bubbles[i]!.text + a.text });
    }
    case "speech.snapshot": {
      // つなぎ直したときの「ここまでの全文」。表示中の返事を、丸ごと置き換える(二重にならない)
      const i = streamingIndex(s.bubbles);
      return i === -1 ? begin(s, a.text, "streaming") : patch(s, i, { text: a.text });
    }
    case "speech.final": {
      const i = streamingIndex(s.bubbles);
      return i === -1 ? s : patch(s, i, { status: "done" }); // 言葉が無いまま終わった返事は、何も出さない
    }
    case "speech.failed": {
      const i = streamingIndex(s.bubbles);
      return i === -1 ? begin(s, "", "failed") : patch(s, i, { status: "failed" }); // 言葉が無くても、失敗は知らせる
    }
  }
}

// /chat/stream のデータ(JSON の文字)を、出来事にする。形が違えば null(無視する)。
export function parseChatEvent(data: string): ChatEvent | null {
  let v: unknown;
  try { v = JSON.parse(data); } catch { return null; }
  if (typeof v !== "object" || v === null) return null;
  const { type, text } = v as Record<string, unknown>;
  if ((type === "speech.delta" || type === "speech.snapshot") && typeof text === "string") return { type, text };
  if (type === "speech.final" || type === "speech.failed") return { type };
  return null;
}
