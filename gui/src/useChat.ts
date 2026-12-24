import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { chatReducer, initialChat, parseChatEvent, toAction } from "./chatReducer.ts";
import type { Bubble } from "./chatReducer.ts";
import { oldestMsg, parseInboxPage, readableUpTo, unseenIds } from "./history.ts";
import { checkBeforeSend, describeSend } from "./chatInput.ts";
import { shouldSendTyping } from "./typingGate.ts";
import type { ChatEvent, InboxPage } from "./types.ts";
import { useEventSource } from "./useEventSource.ts";

// コアは、別サイトからの勝手な送信を防ぐため、JSON と明示した送信だけを受ける
const JSON_HEADERS = { "content-type": "application/json" };

export type ChatApi = {
  bubbles: Bubble[];
  maxChars: number | null;
  notice: string | null;
  send: (text: string) => Promise<boolean>; // 送れたら true(入力欄を空にしてよい)。送れなければ false(理由は notice)
  notifyTyping: (value: string) => void;
  clearNotice: () => void;
  unseen: number[]; // まだ見ていない言葉の番号(古い順)
  away: number; // 画面を離れていた間の、未読の言葉が見つかるたびに増える(知らせる合図)
  loads: number; // 履歴を読んだ回数
  hasOlder: boolean;
  loadOlder: () => void;
  markSeen: (upTo: number) => void; // チャット画面で、この番号まで見せた
};

const MAX_BACK_PAGES = 10; // 未読の始まりまで、さかのぼって読む回数の上限(安全網)

async function fetchPage(query: string): Promise<InboxPage | null> {
  try {
    const r = await fetch(`/inbox${query}`);
    return r.ok ? parseInboxPage(await r.json()) : null;
  } catch { return null; } // 読めなくても、会話はできる
}

// いちばん新しいところから、未読の始まりが入るところまで読む。
async function fetchLatest(): Promise<InboxPage | null> {
  const page = await fetchPage("");
  if (page === null) return null;
  for (let i = 0; i < MAX_BACK_PAGES && page.hasMore && page.firstUnreadId !== null && page.messages[0]!.id > page.firstUnreadId; i++) {
    const older = await fetchPage(`?before=${page.messages[0]!.id}&limit=100`);
    if (older === null || older.messages.length === 0) break;
    page.messages.unshift(...older.messages);
    page.hasMore = older.hasMore;
  }
  return page;
}

const isVisible = () => document.visibilityState === "visible";

// 会話(履歴・送信・入力中の合図)。ホーム画面・チャット画面が共有する(画面を切り替えても、履歴は消えない)。
// onActivity: 応答があるたびに呼ぶ(発言・入力中。3 分の無応答の数え直しに使う)。
// atHome: いまホーム画面か。ホームで流れた返事は、お嬢様が言うので、見せたことにする。
export function useChat(onActivity: () => void, atHome: boolean): ChatApi {
  const [chat, dispatch] = useReducer(chatReducer, initialChat);
  const [notice, setNotice] = useState<string | null>(null);
  const [maxChars, setMaxChars] = useState<number | null>(null);
  const counter = useRef(0);
  // この画面の名札(開いたときに作る。保存しない)。発言に添えて、コアが別の画面へ知らせるとき、自分の発言を見分けるために使う。
  // (http では crypto.randomUUID が使えないので、乱数で作る)
  const clientId = useRef(Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join(""));
  const typing = useRef<{ lastSentAt: number | null; inFlight: boolean }>({ lastSentAt: null, inFlight: false });
  const activity = useRef(onActivity);
  activity.current = onActivity;

  const onChatEvent = (e: ChatEvent) => {
    activity.current();
    const action = toAction(e, clientId.current, () => `s${++counter.current}`);
    if (action === null) return;
    if (action.type === "speech.final" || action.type === "speech.failed") dispatch({ ...action, at: Date.now(), seen: showing() });
    else dispatch(action.type === "me.sent" ? { ...action, at: Date.now() } : action);
  };
  const home = useRef(atHome);
  home.current = atHome;
  const showing = () => home.current && isVisible();
  const { status: link } = useEventSource("/chat/stream", "chat", parseChatEvent, onChatEvent);

  // 履歴は、流れにつながってから読む(先に読むと、つながるまでの間の言葉が抜ける)。画面に戻ったときも読み直す(別の端末で読んだ分も合わせる)。
  const [visible, setVisible] = useState(isVisible);
  useEffect(() => {
    const on = () => setVisible(isVisible());
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  useEffect(() => {
    if (link !== "open" || !visible) return;
    let alive = true;
    void fetchLatest().then((page) => { if (alive && page !== null) dispatch({ type: "history.latest", page, seen: showing() }); });
    return () => { alive = false; };
  }, [link, visible]);

  // 未読があると分かったら、1回だけ知らせる。つなぎ直しただけでは、くり返さない。
  const unseen = unseenIds(chat);
  const [away, setAway] = useState(0);
  const told = useRef(0);
  useEffect(() => { if (!visible) told.current = 0; }, [visible]);
  useEffect(() => {
    if (chat.loads === 0 || !isVisible()) return;
    if (unseen.length > 0 && unseen.length !== told.current) setAway((n) => n + 1);
    told.current = unseen.length;
    // 履歴を読み終えたときだけ動かす
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.loads]);

  // 見せた言葉を、コアへ「ここまで読んだ」と知らせる。失敗したら、次に見せたとき・つなぎ直したときに、また試す。
  const readable = readableUpTo(chat);
  useEffect(() => {
    if (readable === null || link !== "open") return;
    void fetch("/inbox/read", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ upTo: readable }) })
      .then((r) => { if (r.ok) dispatch({ type: "read", upTo: readable }); })
      .catch(() => {});
  }, [readable, link]);

  const olderBusy = useRef(false);
  const oldest = oldestMsg(chat.bubbles);
  const loadOlder = useCallback(() => {
    if (olderBusy.current || oldest === null) return;
    olderBusy.current = true;
    void fetchPage(`?before=${oldest}`)
      .then((page) => { if (page !== null) dispatch({ type: "history.older", page }); })
      .finally(() => { olderBusy.current = false; });
  }, [oldest]);
  const markSeen = useCallback((upTo: number) => dispatch({ type: "seen", upTo }), []);

  // 発言の長さの上限は、コアから読む(画面は、数字を持たない)。読めなければ、送る前の確認だけ省く(コアが断る)。
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await fetch("/chat/limits");
        const v = (await r.json()) as { maxChars?: unknown };
        if (alive && typeof v.maxChars === "number") setMaxChars(v.maxChars);
      } catch { /* 読めなくても、送れる */ }
    })();
    return () => { alive = false; };
  }, []);

  async function send(text: string): Promise<boolean> {
    const problem = checkBeforeSend(text, maxChars);
    if (problem !== null) { setNotice(problem); return false; }
    const id = `m${++counter.current}`;
    setNotice(null);
    activity.current();
    dispatch({ type: "me.sent", id, text, at: Date.now() }); // 返事の言葉が先に届いても、順番が入れ替わらないよう、先に出す
    let status = 0;
    try {
      status = (await fetch("/chat", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ parts: [{ type: "text", text }], clientId: clientId.current }) })).status;
    } catch { /* 届かなかった */ }
    const message = describeSend(status, maxChars); // 0 は、届かなかった
    if (message === null) return true;
    dispatch({ type: "me.unsent", id }); // 送れなかったので、取り消す(入力した文字は、呼ぶ側が戻す)
    setNotice(message);
    return false;
  }

  // 入力が変わるたびに、「入力中」の合図を送ってよいか聞く。失敗は、無視する(取りこぼしても害がない)。同時に送るのは1件だけ。
  function notifyTyping(value: string) {
    const t = typing.current;
    const now = Date.now();
    if (value.trim() !== "") activity.current();
    if (t.inFlight || !shouldSendTyping(value, now, t.lastSentAt)) return;
    t.lastSentAt = now;
    t.inFlight = true;
    fetch("/events", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ type: "user.typing" }) })
      .catch(() => {})
      .finally(() => { t.inFlight = false; });
  }

  return { bubbles: chat.bubbles, maxChars, notice, send, notifyTyping, clearNotice: () => setNotice(null), unseen, away, loads: chat.loads, hasOlder: chat.hasOlder, loadOlder, markSeen };
}
