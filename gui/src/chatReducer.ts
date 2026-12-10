// 会話の履歴の組み立て。画面から切り離した純粋な関数(試験しやすい)。
// /chat/stream の出来事を、吹き出しの並びにする。言葉を足す・スナップショットで置き換える・終わる/失敗する。
import type { ChatEvent } from "./types.ts";

export type Bubble = {
  id: string;
  from: "me" | "ojo";
  text: string;
  // waiting = 送ったあと、最初の言葉をまだ待っている(「…」を出す)。interrupted = つながりが切れている間に終わった(続きが欠けているかもしれない)。me は常に done
  status: "waiting" | "streaming" | "done" | "failed" | "interrupted";
};
export type ChatState = { bubbles: Bubble[]; nextId: number };
export type ChatAction =
  | ChatEvent
  | { type: "me.sent"; id: string; text: string } // 発言(自分の画面から送る前に、または別の画面から届いたとき)。続けて、返事を待つ「…」を出す
  | { type: "me.unsent"; id: string }; // 送れなかったので、取り消す(「…」も一緒に)

export const initialChat: ChatState = { bubbles: [], nextId: 1 };

const waitingId = (meId: string) => `r:${meId}`;

// 話している最中の(まだ終わっていない)返事の位置。無ければ -1。
function streamingIndex(bubbles: Bubble[]): number {
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i]!;
    if (b.from === "ojo" && b.status === "streaming") return i;
  }
  return -1;
}

// いま、最初の言葉を待っている(「…」が出ている)か。お嬢様が思案している間。
export const isThinking = (bubbles: Bubble[]): boolean => bubbles.some((b) => b.from === "ojo" && b.status === "waiting");

// 返事を待っている「…」のうち、いちばん古いもの。返事は発言の順に来るので、先に届く返事は、先の「…」へ入る。無ければ -1。
function waitingIndex(bubbles: Bubble[]): number {
  return bubbles.findIndex((b) => b.from === "ojo" && b.status === "waiting");
}

function patch(s: ChatState, i: number, p: Partial<Bubble>): ChatState {
  return { ...s, bubbles: s.bubbles.map((b, k) => (k === i ? { ...b, ...p } : b)) };
}

function begin(s: ChatState, text: string, status: Bubble["status"]): ChatState {
  const b: Bubble = { id: `o${s.nextId}`, from: "ojo", text, status };
  return { bubbles: [...s.bubbles, b], nextId: s.nextId + 1 };
}

// 新しい返事が、言葉と一緒に始まる: 待っている「…」があれば、それを返事にする。無ければ、新しい吹き出し。
function startReply(s: ChatState, text: string): ChatState {
  const w = waitingIndex(s.bubbles);
  return w === -1 ? begin(s, text, "streaming") : patch(s, w, { text, status: "streaming" });
}

export function chatReducer(s: ChatState, a: ChatAction): ChatState {
  switch (a.type) {
    case "me.sent":
      return {
        ...s,
        bubbles: [
          ...s.bubbles,
          { id: a.id, from: "me", text: a.text, status: "done" },
          { id: waitingId(a.id), from: "ojo", text: "", status: "waiting" },
        ],
      };
    case "me.unsent":
      return { ...s, bubbles: s.bubbles.filter((b) => b.id !== a.id && !(b.id === waitingId(a.id) && b.status === "waiting")) }; // 返事が始まっていれば、その返事は残す
    case "user.said":
      return s; // 別の画面の発言かどうかは、画面(toAction)が決めて、me.sent にして渡す
    case "speech.delta": {
      const i = streamingIndex(s.bubbles);
      return i === -1 ? startReply(s, a.text) : patch(s, i, { text: s.bubbles[i]!.text + a.text });
    }
    case "speech.snapshot": {
      // つなぎ直したときの「ここまでの全文」。表示中の返事の文字で始まっていれば、同じ返事の続きなので、丸ごと置き換える(二重にならない)。
      // そうでなければ、切れている間に前の返事が終わって、次の返事が始まっていたので、古い方は閉じて、新しい返事にする。
      const i = streamingIndex(s.bubbles);
      if (i === -1) return startReply(s, a.text);
      if (a.text.startsWith(s.bubbles[i]!.text)) return patch(s, i, { text: a.text });
      return startReply(patch(s, i, { status: "interrupted" }), a.text);
    }
    case "speech.idle": {
      // つながった直後の「いまは話していない」。まだ終わっていない返事(待っている「…」も)は、切れている間に終わったので、閉じる。
      return {
        ...s,
        bubbles: s.bubbles.map((b) => (b.from === "ojo" && (b.status === "streaming" || b.status === "waiting") ? { ...b, status: "interrupted" } : b)),
      };
    }
    case "speech.final": {
      const i = streamingIndex(s.bubbles);
      if (i !== -1) return patch(s, i, { status: "done" });
      const w = waitingIndex(s.bubbles);
      // 言葉が無いまま終わった返事は、何も出さない(「…」を消す)
      return w === -1 ? s : { ...s, bubbles: s.bubbles.filter((_, k) => k !== w) };
    }
    case "speech.failed": {
      const i = streamingIndex(s.bubbles);
      if (i !== -1) return patch(s, i, { status: "failed" });
      const w = waitingIndex(s.bubbles);
      return w === -1 ? begin(s, "", "failed") : patch(s, w, { status: "failed" }); // 言葉が無くても、失敗は知らせる
    }
  }
}

// /chat/stream の出来事を、履歴への操作にする。別の画面の発言(名札が違うもの)は、自分の発言と同じ形にして出す。
// 自分の名札の発言は、送った瞬間に出してあるので、無視する(二重にしない)。
export function toAction(e: ChatEvent, myClientId: string, newId: () => string): ChatAction | null {
  if (e.type !== "user.said") return e;
  if (e.from === myClientId) return null;
  return { type: "me.sent", id: newId(), text: e.text };
}

// /chat/stream のデータ(JSON の文字)を、出来事にする。形が違えば null(無視する)。
export function parseChatEvent(data: string): ChatEvent | null {
  let v: unknown;
  try { v = JSON.parse(data); } catch { return null; }
  if (typeof v !== "object" || v === null) return null;
  const { type, text, from } = v as Record<string, unknown>;
  if ((type === "speech.delta" || type === "speech.snapshot") && typeof text === "string") return { type, text };
  if (type === "user.said" && typeof text === "string" && (typeof from === "string" || from === null)) return { type, text, from };
  if (type === "speech.final" || type === "speech.failed" || type === "speech.idle") return { type };
  return null;
}
