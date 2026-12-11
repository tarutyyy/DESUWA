import { useEffect, useReducer, useRef, useState } from "react";
import { chatReducer, initialChat, parseChatEvent, toAction } from "./chatReducer.ts";
import type { Bubble } from "./chatReducer.ts";
import { checkBeforeSend, describeSend } from "./chatInput.ts";
import { shouldSendTyping } from "./typingGate.ts";
import type { ChatEvent } from "./types.ts";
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
};

// 会話(履歴・送信・入力中の合図)。ホーム画面・チャット画面が共有する(画面を切り替えても、履歴は消えない)。
// onActivity: 応答があるたびに呼ぶ(発言・入力中。3 分の無応答の数え直しに使う)。
export function useChat(onActivity: () => void): ChatApi {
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
    if (action !== null) dispatch(action);
  };
  useEventSource("/chat/stream", "chat", parseChatEvent, onChatEvent);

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
    dispatch({ type: "me.sent", id, text }); // 返事の言葉が先に届いても、順番が入れ替わらないよう、先に出す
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

  return { bubbles: chat.bubbles, maxChars, notice, send, notifyTyping, clearNotice: () => setNotice(null) };
}
