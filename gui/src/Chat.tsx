import { useEffect, useReducer, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { chatReducer, initialChat, parseChatEvent, toAction } from "./chatReducer.ts";
import type { ChatEvent } from "./types.ts";
import { checkBeforeSend, countChars, describeSend, shouldSendOnKey } from "./chatInput.ts";
import { shouldSendTyping } from "./typingGate.ts";
import { useEventSource } from "./useEventSource.ts";

export function Chat() {
  const [chat, dispatch] = useReducer(chatReducer, initialChat);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [maxChars, setMaxChars] = useState<number | null>(null);
  const counter = useRef(0);
  // この画面の名札(開いたときに作る。保存しない)。発言に添えて、コアが別の画面へ知らせるとき、自分の発言を見分けるために使う。
  // (http では crypto.randomUUID が使えないので、乱数で作る)
  const clientId = useRef(Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join(""));
  const logRef = useRef<HTMLDivElement>(null);
  const typing = useRef<{ lastSentAt: number | null; inFlight: boolean }>({ lastSentAt: null, inFlight: false });
  const stick = useRef(true); // いちばん下を見ているときだけ、自動で追いかける

  const onChatEvent = (e: ChatEvent) => {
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

  useEffect(() => {
    const el = logRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat.bubbles]);

  async function send() {
    const problem = checkBeforeSend(text, maxChars);
    if (problem !== null) { setNotice(problem); return; }
    const sent = text;
    const id = `m${++counter.current}`;
    setNotice(null);
    setText("");
    stick.current = true;
    dispatch({ type: "me.sent", id, text: sent }); // 返事の言葉が先に届いても、順番が入れ替わらないよう、先に出す
    let status = 0;
    try {
      status = (await fetch("/chat", { method: "POST", body: JSON.stringify({ parts: [{ type: "text", text: sent }], clientId: clientId.current }) })).status;
    } catch { /* 届かなかった */ }
    const message = describeSend(status, maxChars); // 0 は、届かなかった
    if (message === null) return;
    dispatch({ type: "me.unsent", id }); // 送れなかったので、取り消して、入力した文字を戻す
    setText((cur) => (cur === "" ? sent : cur));
    setNotice(message);
  }

  // 入力が変わるたびに、「入力中」の合図を送ってよいか聞く。失敗は、無視する(取りこぼしても害がない)。同時に送るのは1件だけ。
  function notifyTyping(value: string) {
    const t = typing.current;
    const now = Date.now();
    if (t.inFlight || !shouldSendTyping(value, now, t.lastSentAt)) return;
    t.lastSentAt = now;
    t.inFlight = true;
    fetch("/events", { method: "POST", body: JSON.stringify({ type: "user.typing" }) })
      .catch(() => {})
      .finally(() => { t.inFlight = false; });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (shouldSendOnKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) {
      e.preventDefault();
      void send();
    }
  }

  const over = maxChars !== null && countChars(text) > maxChars;
  return (
    <section className="chat" aria-label="会話">
      <div
        className="log"
        ref={logRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {chat.bubbles.length === 0 && <p className="empty">話しかけてみましょう。</p>}
        {chat.bubbles.map((b) => (
          <div key={b.id} className="bubble" data-from={b.from} data-status={b.status} aria-label={b.status === "waiting" ? "お嬢様は考えています" : undefined}>
            {b.status === "waiting" ? "…" : b.text.replace(/^\s+/, "")}{/* 返事の頭の空行は、見せない(モデルが付けることがある) */}
            {b.status === "failed" && <small className="failed">{b.text === "" ? "" : " "}(返事が届きませんでした)</small>}
            {b.status === "interrupted" && <small className="failed">{b.text === "" ? "" : " "}(つながりが切れている間に終わりました。続きが欠けているかもしれません)</small>}
          </div>
        ))}
      </div>
      <div role="alert" className="notice">{notice}</div>
      <div className="composer">
        <textarea
          value={text}
          rows={2}
          placeholder="発言を入力(Enter で送信、Shift+Enter で改行)"
          onChange={(e) => { setText(e.target.value); notifyTyping(e.target.value); }}
          onKeyDown={onKeyDown}
          aria-label="発言"
        />
        <button type="button" onClick={() => void send()} disabled={text.trim() === ""}>送信</button>
      </div>
      {maxChars !== null && <p className="count" data-over={over}>{countChars(text).toLocaleString("ja-JP")} / {maxChars.toLocaleString("ja-JP")} 字</p>}
    </section>
  );
}
