import { Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { countChars, isTouchDevice, shouldSendOnKey } from "./chatInput.ts";
import type { ChatApi } from "./useChat.ts";
import type { StateMessage } from "./labels.ts";
import { ACTIVITY_LABELS, labelOf } from "./labels.ts";
import { SvgCharacter } from "./SvgCharacter.tsx";
import { Stage } from "./Stage.tsx";
import { isThinking } from "./chatReducer.ts";
import { MINI_PLACEMENT } from "./stage.ts";

// チャット画面。テキスト中心。キャラクターは小さく、上の端に残す(居なくなると、状態が分からなくなるため)。
export function ChatScreen({ chat, state, activityStartedAt = null, dozing, faint, linkText, onHome }: { chat: ChatApi; state: StateMessage | null; activityStartedAt?: number | null; dozing: boolean; faint: boolean; linkText: string; onHome: () => void }) {
  const [text, setText] = useState("");
  const [touch] = useState(isTouchDevice); // スマホでは Enter が改行(送るのは、右の送信ボタン)
  const logRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // いちばん下を見ているときだけ、自動で追いかける

  useEffect(() => {
    const el = logRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat.bubbles, state?.mode]);

  async function send() {
    const sent = text;
    stick.current = true;
    setText("");
    if (!(await chat.send(sent))) setText((cur) => (cur === "" ? sent : cur)); // 送れなかったので、入力した文字を戻す
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (shouldSendOnKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode, touch })) {
      e.preventDefault();
      void send();
    }
  }

  const over = chat.maxChars !== null && countChars(text) > chat.maxChars;
  const working = state?.mode === "work" && !dozing && !faint;
  const activityText = state ? labelOf(ACTIVITY_LABELS, state.activity).text : "—";
  return (
    <section className="screen chat-screen" aria-label="チャット画面">
      <header className="chat-head">
        <div className="chat-mini"><Stage character={SvgCharacter} state={state} activityStartedAt={activityStartedAt} dozing={dozing} faint={faint} thinking={isThinking(chat.bubbles)} variant="bare" size={64} placement={MINI_PLACEMENT} /></div>
        <div className="chat-status">
          <strong>{dozing || faint ? linkText : ""}</strong>
          <span className="link" role="status">{dozing || faint ? "" : linkText}</span>
        </div>
        <button type="button" className="screen-btn" onClick={onHome}>ホームへ</button>
      </header>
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
          {working && (
            <div className="work" role="status">
              <span className="dots" aria-hidden="true"><span /><span /><span /></span>
              <span>{activityText}</span>
            </div>
          )}
        </div>
        <div role="alert" className="notice">{chat.notice}</div>
        <div className="composer">
          <textarea
            value={text}
            rows={2}
            placeholder={touch ? "発言を入力" : "発言を入力(Enter で送信、Shift+Enter で改行)"}
            onChange={(e) => { setText(e.target.value); chat.notifyTyping(e.target.value); }}
            onKeyDown={onKeyDown}
            aria-label="発言"
          />
          <button type="button" onClick={() => void send()} disabled={text.trim() === ""} aria-label="送る"><Send size={20} aria-hidden="true" /></button>
        </div>
        {chat.maxChars !== null && <p className="count" data-over={over}>{countChars(text).toLocaleString("ja-JP")} / {chat.maxChars.toLocaleString("ja-JP")} 字</p>}
      </section>
    </section>
  );
}
