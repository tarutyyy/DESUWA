// 受信箱(コアが保存した会話)を、画面の吹き出しの並びに混ぜる。画面から切り離した純粋な関数(試験しやすい)。
// 同じ言葉が、流れ(/chat/stream)と履歴(/inbox)の両方から来るので、番号(msg)で1つにまとめる。
import type { InboxMessage, InboxPage } from "./types.ts";
import type { Bubble, ChatState } from "./chatReducer.ts";

const isLive = (b: Bubble) => b.status === "streaming" || b.status === "waiting";
// 履歴の並びの、いまのところ最後の番号(i 番目より前)。
const floorOf = (bubbles: readonly Bubble[], i: number) => bubbles.slice(0, i).reduce((n, b) => Math.max(n, b.msg ?? 0), 0);

function fromMessage(m: InboxMessage): Bubble {
  return { id: `h${m.id}`, from: m.who, text: m.text, status: m.status, msg: m.id, at: m.at, kind: m.kind, past: true };
}

// 番号の無い吹き出しのうち、この言葉の正体だと分かるもの。無ければ -1。
// - 自分の発言: 番号が届く前に切れたもの。
// - お嬢様の返事: 切れている間に終わったもの。表示中の文字で始まっていれば、同じ返事(まだ1字も出ていなければ、次に来た会話の返事)。
function findSame(bubbles: readonly Bubble[], m: InboxMessage, statuses: readonly Bubble["status"][]): number {
  return bubbles.findIndex((b, i) => {
    if (b.msg !== undefined || b.from !== m.who || !statuses.includes(b.status) || m.id <= floorOf(bubbles, i)) return false;
    if (b.from === "me") return b.text === m.text;
    return b.text === "" ? m.kind === "chat" : m.text.startsWith(b.text);
  });
}

function mergeMessages(bubbles: readonly Bubble[], messages: readonly InboxMessage[], seen: boolean): Bubble[] {
  const list = [...bubbles];
  for (const m of messages) {
    const held = list.findIndex((b) => b.msg === m.id);
    if (held !== -1) { list[held] = { ...list[held]!, at: m.at, kind: m.kind }; continue; }
    const same = findSame(list, m, ["done", "interrupted", "failed"]);
    if (same !== -1) {
      // 切れている間に終わった返事の続き。ホームでは、これからお嬢様が言う(いちばん新しい返事だけ)
      const last = !list.slice(same + 1).some((b) => b.from === "ojo");
      list[same] = { ...list[same]!, text: m.text, status: m.status, msg: m.id, at: m.at, kind: m.kind, seen: seen && last };
      continue;
    }
    if (m.who === "ojo" && findSame(list, m, ["streaming", "waiting"]) !== -1) continue; // いま流れてきている返事。終わりの知らせで、番号が付く
    const at = list.findIndex((b) => (b.msg !== undefined ? b.msg > m.id : b.from === "me" || isLive(b)));
    list.splice(at === -1 ? list.length : at, 0, fromMessage(m));
  }
  return list;
}

// いちばん新しいところの履歴を混ぜる(つながったとき・画面に戻ったとき)。
export function mergeLatest(s: ChatState, page: InboxPage, seen: boolean): ChatState {
  const first = page.messages[0]?.id ?? Infinity;
  const last = page.messages[page.messages.length - 1]?.id ?? 0;
  const inPage = new Set(page.messages.map((m) => m.id));
  const overlaps = s.bubbles.some((b) => b.msg !== undefined && inPage.has(b.msg));
  // 手元の古い分を残すのは、履歴とつながっているときだけ(間が抜けた並びを見せない)。
  // これより前が無いのに手元にあるものは、期限で消えたものなので、画面からも消す。
  const keepOlder = page.hasMore && overlaps;
  const kept = s.bubbles.filter((b) => b.msg === undefined || inPage.has(b.msg) || b.msg > last || keepOlder);
  const hadOlder = kept.some((b) => b.msg !== undefined && b.msg < first);
  return {
    ...s,
    bubbles: mergeMessages(kept, page.messages, seen),
    hasOlder: hadOlder ? s.hasOlder : page.hasMore,
    // 既読は後戻りしない(既読の知らせが届く前の履歴を、あとから受け取ることがある)
    readUpTo: Math.max(s.readUpTo, page.firstUnreadId === null ? last : page.firstUnreadId - 1),
    loads: s.loads + 1,
  };
}

// 「前の言葉を見る」で、さかのぼった分を混ぜる。
export const mergeOlder = (s: ChatState, page: InboxPage): ChatState => ({ ...s, bubbles: mergeMessages(s.bubbles, page.messages, false), hasOlder: page.hasMore });

export const oldestMsg = (bubbles: readonly Bubble[]): number | null => bubbles.find((b) => b.msg !== undefined)?.msg ?? null;

type Unread = Pick<ChatState, "bubbles" | "readUpTo">;
// 既読になっていない、お嬢様の言葉。言葉の無い失敗は数えない(コアと同じ数え方)。
const unreadOf = (s: Unread) => s.bubbles.filter((b) => b.from === "ojo" && b.msg !== undefined && b.msg > s.readUpTo && b.text !== "");

// まだ見ていない言葉の番号(古い順)。数と、「ここから未読」の線の位置に使う。
export const unseenIds = (s: Unread): number[] => unreadOf(s).filter((b) => b.seen !== true).map((b) => b.msg!);

// ここまで既読にしてよい、という番号。無ければ null。
// コアが持つ印は1つだけなので、手前に見ていない言葉が残っていれば、その先は、見ていても既読にしない。
export function readableUpTo(s: Unread): number | null {
  let upTo: number | null = null;
  for (const b of unreadOf(s)) {
    if (b.seen !== true) break;
    upTo = b.msg!;
  }
  return upTo;
}

// ホームでの、お嬢様の知らせの一言(定型文。AI は使わない)。
export const noticeText = (n: number): string => `留守の間に、お伝えしたいことが ${n < 10 ? `${n} つ` : `${n} 件`}ありますの。`;

const WEEK = "日月火水木金土";
export function dayLabel(at: number): string {
  const d = new Date(at);
  return `${d.getMonth() + 1}月${d.getDate()}日(${WEEK[d.getDay()]})`;
}
// 時刻。定期の言葉には、名前も付ける(午前なら「朝の一言」)。
export function timeLabel(b: Pick<Bubble, "kind"> & { at: number }): string {
  const d = new Date(b.at);
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  return b.kind === "cron" ? `${d.getHours() < 12 ? "朝の一言" : "お知らせ"} ${time}` : time;
}

// GET /inbox の答えを読む。形が違えば null(履歴なしで動く)。
export function parseInboxPage(v: unknown): InboxPage | null {
  if (typeof v !== "object" || v === null) return null;
  const { messages, hasMore, unread, firstUnreadId } = v as Record<string, unknown>;
  if (!Array.isArray(messages) || typeof hasMore !== "boolean" || typeof unread !== "number" || !(firstUnreadId === null || typeof firstUnreadId === "number")) return null;
  const ok = messages.every((m: unknown) => {
    if (typeof m !== "object" || m === null) return false;
    const { id, at, who, kind, text, status } = m as Record<string, unknown>;
    return typeof id === "number" && typeof at === "number" && (who === "me" || who === "ojo") && (kind === "chat" || kind === "cron") && typeof text === "string" && (status === "done" || status === "failed");
  });
  return ok ? { messages: messages as InboxMessage[], hasMore, unread, firstUnreadId } : null;
}
