import { test } from "node:test";
import assert from "node:assert/strict";
import { chatReducer, initialChat, parseChatEvent, toAction } from "./chatReducer.ts";
import type { ChatAction, ChatState } from "./chatReducer.ts";
import { latestReply } from "./bubbleView.ts";
import { dayLabel, noticeText, parseInboxPage, readableUpTo, timeLabel, unseenIds } from "./history.ts";
import type { InboxMessage, InboxPage } from "./types.ts";

const run = (s: ChatState, ...actions: ChatAction[]) => actions.reduce(chatReducer, s);
const view = (s: ChatState) => s.bubbles.map((b) => `${b.msg ?? "-"}/${b.status}:${b.text}`);
const ojo = (id: number, text: string, over: Partial<InboxMessage> = {}): InboxMessage => ({ id, at: id * 1000, who: "ojo", kind: "chat", text, status: "done", ...over });
const me = (id: number, text: string): InboxMessage => ojo(id, text, { who: "me" });
const latest = (messages: InboxMessage[], over: Partial<InboxPage> = {}, seen = false): ChatAction => ({ type: "history.latest", page: { messages, hasMore: false, unread: 0, firstUnreadId: null, ...over }, seen });
const sent = (id: string, text: string): ChatAction => ({ type: "me.sent", id, text });
const delta = (text: string): ChatAction => ({ type: "speech.delta", text });

test("開き直すと履歴が戻る。戻した言葉は、お嬢様の新しい発言としては扱わない", () => {
  const s = run(initialChat, { type: "speech.idle" }, latest([me(1, "やあ"), ojo(2, "ごきげんよう")]));
  assert.deepEqual(view(s), ["1/done:やあ", "2/done:ごきげんよう"]);
  assert.equal(latestReply(s.bubbles), null);
  assert.deepEqual(unseenIds(s), []);
});

test("流れと履歴の両方から来ても、1つになる(どちらが先でも)", () => {
  const talk: ChatAction[] = [sent("m1", "やあ"), { type: "me.saved", text: "やあ", msg: 1 }, delta("ごき"), delta("げんよう"), { type: "speech.final", id: 2 }];
  const page = latest([me(1, "やあ"), ojo(2, "ごきげんよう")]);
  for (let i = 1; i <= talk.length; i++) {
    const s = run(initialChat, ...talk.slice(0, i), page, ...talk.slice(i));
    assert.deepEqual(view(s), ["1/done:やあ", "2/done:ごきげんよう"], `${i} 番目のあとに履歴`);
  }
  assert.deepEqual(view(run(initialChat, page, page)), ["1/done:やあ", "2/done:ごきげんよう"]);
});

test("別の画面の発言が、先に履歴で入っていても、二重にならない", () => {
  const s = run(initialChat, latest([me(1, "スマホから")]), { type: "me.sent", id: "s1", text: "スマホから", msg: 1 }, delta("はい"), { type: "speech.final", id: 2 });
  assert.deepEqual(view(s), ["1/done:スマホから", "2/done:はい"]);
});

test("切れている間に終わった返事は、履歴の全文に置き換わる", () => {
  const cut = run(initialChat, sent("m1", "やあ"), delta("ごき"), { type: "speech.idle" });
  assert.deepEqual(view(run(cut, latest([me(1, "やあ"), ojo(2, "ごきげんよう")]))), ["1/done:やあ", "2/done:ごきげんよう"]);
  // 1字も届かないうちに切れた。間に入った定期の言葉を、返事と取り違えない
  const none = run(initialChat, sent("m1", "やあ"), { type: "speech.idle" });
  const s = run(none, latest([me(1, "やあ"), ojo(2, "雨ですわ", { kind: "cron" }), ojo(3, "はい")], {}, true));
  assert.deepEqual(view(s).slice().sort(), ["1/done:やあ", "2/done:雨ですわ", "3/done:はい"]);
  assert.equal(latestReply(s.bubbles)!.text, "はい"); // ホームでは、続きをお嬢様が言う
});

test("保存されなかった途中の返事は、消さずに残す", () => {
  const s = run(initialChat, latest([me(1, "a")]), delta("途中"), { type: "speech.idle" }, latest([me(1, "a"), ojo(2, "別の言葉", { kind: "cron" })]));
  assert.deepEqual(view(s), ["1/done:a", "-/interrupted:途中", "2/done:別の言葉"]);
});

test("離れすぎて間が抜けるときは、手元の古い分を捨てる。期限で消えたものは、画面からも消える", () => {
  const s = run(initialChat, latest([ojo(1, "a"), ojo(2, "b")]));
  const gap = run(s, latest([ojo(60, "y"), ojo(61, "z")], { hasMore: true }));
  assert.deepEqual([view(gap), gap.hasOlder], [["60/done:y", "61/done:z"], true]);
  assert.deepEqual(view(run(s, latest([ojo(2, "b")]))), ["2/done:b"]);
  assert.deepEqual(view(run(s, latest([ojo(2, "b"), ojo(3, "c")], { hasMore: true }))), ["1/done:a", "2/done:b", "3/done:c"]);
});

test("さかのぼった分は、前に入る", () => {
  const s = run(initialChat, latest([ojo(3, "c")], { hasMore: true }), sent("m1", "いま"), { type: "history.older", page: { messages: [ojo(1, "a"), ojo(2, "b")], hasMore: false, unread: 0, firstUnreadId: null } });
  assert.deepEqual(view(s), ["1/done:a", "2/done:b", "3/done:c", "-/done:いま", "-/waiting:"]);
  assert.equal(s.hasOlder, false);
});

test("未読: 見せたところまで既読にできる。手前に見ていない言葉があれば、その先は既読にしない", () => {
  let s = run(initialChat, latest([ojo(1, "読んだ"), ojo(2, "留守1"), me(3, "x"), ojo(4, "留守2"), ojo(5, "", { status: "failed" })], { unread: 2, firstUnreadId: 2 }));
  assert.deepEqual([unseenIds(s), readableUpTo(s)], [[2, 4], null]);
  // ホームで新しい返事を聞いた: 数には入れないが、留守1・2 が残っているので既読にもしない
  s = run(s, delta("はい"), { type: "speech.final", id: 6, seen: true });
  assert.deepEqual([unseenIds(s), readableUpTo(s)], [[2, 4], null]);
  s = run(s, { type: "seen", upTo: 3 });
  assert.deepEqual([unseenIds(s), readableUpTo(s)], [[4], 2]);
  s = run(s, { type: "read", upTo: 2 }, { type: "seen", upTo: 4 });
  assert.deepEqual([unseenIds(s), readableUpTo(s)], [[], 6]);
  s = run(s, { type: "read", upTo: 6 });
  assert.equal(readableUpTo(s), null);
  assert.deepEqual(unseenIds(run(s, latest([ojo(4, "留守2")], { unread: 1, firstUnreadId: 4 }))), []); // 遅れて届いた古い数で、未読に戻さない
});

test("見せていない間に届いた言葉は、未読になる", () => {
  const s = run(initialChat, latest([]), delta("朝ですわ"), { type: "speech.final", id: 1, seen: false });
  assert.deepEqual([unseenIds(s), readableUpTo(s)], [[1], null]);
});

test("番号の受け渡し", () => {
  assert.deepEqual(parseChatEvent('{"type":"speech.final","id":7}'), { type: "speech.final", id: 7 });
  assert.deepEqual(parseChatEvent('{"type":"user.said","text":"a","from":"x","id":3}'), { type: "user.said", text: "a", from: "x", id: 3 });
  assert.deepEqual(toAction({ type: "user.said", text: "a", from: "me", id: 3 }, "me", () => "s"), { type: "me.saved", text: "a", msg: 3 });
  assert.deepEqual(toAction({ type: "user.said", text: "a", from: "x", id: 3 }, "me", () => "s"), { type: "me.sent", id: "s", text: "a", msg: 3 });
});

test("文字: 知らせ・日付・時刻", () => {
  assert.equal(noticeText(2), "留守の間に、お伝えしたいことが 2 つありますの。");
  assert.equal(noticeText(12), "留守の間に、お伝えしたいことが 12 件ありますの。");
  const at = new Date(2026, 11, 24, 7, 5).getTime();
  assert.equal(dayLabel(at), "12月24日(木)");
  assert.deepEqual([timeLabel({ at }), timeLabel({ at, kind: "cron" }), timeLabel({ at: at + 12 * 3600_000, kind: "cron" })], ["7:05", "朝の一言 7:05", "お知らせ 19:05"]);
});

test("GET /inbox の形が違えば、読まない", () => {
  const good = { messages: [ojo(1, "a")], hasMore: false, unread: 1, firstUnreadId: 1 };
  assert.deepEqual(parseInboxPage(good), good);
  for (const bad of [null, [], {}, { ...good, messages: [{ id: 1 }] }, { ...good, firstUnreadId: "1" }, { ...good, messages: [{ ...ojo(1, "a"), who: "x" }] }]) assert.equal(parseInboxPage(bad), null);
});
