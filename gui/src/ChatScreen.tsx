import { Send } from "lucide-react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { countChars, isTouchDevice, shouldSendOnKey } from "./chatInput.ts";
import type { ChatApi } from "./useChat.ts";
import type { StateMessage } from "./labels.ts";
import { ACTIVITY_LABELS, labelOf } from "./labels.ts";
import { SvgCharacter } from "./SvgCharacter.tsx";
import { Stage } from "./Stage.tsx";
import { isThinking } from "./chatReducer.ts";
import { dayLabel, oldestMsg, timeLabel } from "./history.ts";
import { MINI_PLACEMENT } from "./stage.ts";

// チャット画面。テキスト中心。キャラクターは小さく、上の端に残す(居なくなると、状態が分からなくなるため)。
export function ChatScreen({ chat, state, activityStartedAt = null, dozing, faint, linkText, onHome, onTouch }: { chat: ChatApi; state: StateMessage | null; activityStartedAt?: number | null; dozing: boolean; faint: boolean; linkText: string; onHome: () => void; onTouch: () => void }) {
  const [text, setText] = useState("");
  const [touch] = useState(isTouchDevice); // スマホでは Enter が改行(送るのは、右の送信ボタン)
  const logRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // いちばん下を見ているときだけ、自動で追いかける

  // 「ここから未読」の線。開いたとき(と、離れていた間の未読が見つかったとき)に引いて、この画面を離れるまで残す。
  const [line, setLine] = useState<number | null>(chat.unseen[0] ?? null);
  // 履歴が混ざったのと同じ描画で決める(あとにすると、先にいちばん下まで進んで、全部を見せたことになる)。
  const [drawnFor, setDrawnFor] = useState(chat.loads);
  if (drawnFor !== chat.loads) { setDrawnFor(chat.loads); if (chat.unseen.length > 0) setLine(chat.unseen[0]!); }

  // 画面が見えていて、最後まで表示された言葉までを、見せたことにする。
  const { markSeen } = chat;
  const checkSeen = useCallback(() => {
    const el = logRef.current;
    if (!el || document.visibilityState !== "visible") return;
    const bottom = el.getBoundingClientRect().bottom + 2;
    let upTo = 0;
    for (const m of el.querySelectorAll<HTMLElement>("[data-msg]")) if (m.getBoundingClientRect().bottom <= bottom) upTo = Math.max(upTo, Number(m.dataset.msg));
    if (upTo > 0) markSeen(upTo);
  }, [markSeen]);

  // さかのぼって読み足したときは、見ていた場所を動かさない。
  const fromBottom = useRef<number | null>(null);
  const oldest = oldestMsg(chat.bubbles);
  useLayoutEffect(() => {
    const el = logRef.current;
    if (el && fromBottom.current !== null) el.scrollTop = el.scrollHeight - fromBottom.current;
    fromBottom.current = null;
  }, [oldest]);

  // 線が引かれたら、そこを見せる。線が無ければ、いちばん下(stick の初期値)。
  useLayoutEffect(() => {
    const el = logRef.current, at = el?.querySelector<HTMLElement>(".unread");
    if (!el || !at) return;
    el.scrollTop += at.getBoundingClientRect().top - el.getBoundingClientRect().top - 50;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  }, [line]);

  useEffect(() => {
    const el = logRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
    checkSeen();
  }, [chat.bubbles, state?.mode, checkSeen]);
  useEffect(() => {
    document.addEventListener("visibilitychange", checkSeen);
    return () => document.removeEventListener("visibilitychange", checkSeen);
  }, [checkSeen]);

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

  // 日付が変わるところに、日付を出す。時刻の無いもの(届いている途中)は、前と同じ日とみなす
  let shown = "";
  const rows = chat.bubbles.map((b) => {
    const day = b.at === undefined ? shown : dayLabel(b.at);
    const changed = day !== shown;
    shown = day;
    return { b, day: changed ? day : null };
  });
  const over = chat.maxChars !== null && countChars(text) > chat.maxChars;
  const working = state?.mode === "work" && !dozing && !faint;
  const activityText = state ? labelOf(ACTIVITY_LABELS, state.activity).text : "—";
  return (
    <section className="screen chat-screen" aria-label="チャット画面">
      <header className="chat-head">
        <div className="chat-mini"><Stage character={SvgCharacter} state={state} activityStartedAt={activityStartedAt} dozing={dozing} faint={faint} thinking={isThinking(chat.bubbles)} variant="bare" size={64} placement={MINI_PLACEMENT} /></div>
        <div className="chat-status">
          <strong>{dozing || faint ? linkText : ""}</strong>
          <span className="link" role="status">{dozing || faint ? "" : chat.unseen.length > 0 ? `未読 あと ${chat.unseen.length} 件` : linkText}</span>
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
            checkSeen();
          }}
          onPointerDown={onTouch} // 履歴を読んでいる間に、ホームへ戻さない
          onWheel={onTouch}
        >
          {chat.bubbles.length === 0 && <p className="empty">話しかけてみましょう。</p>}
          {chat.hasOlder && (
            <button type="button" className="screen-btn older" onClick={() => { const el = logRef.current; fromBottom.current = el ? el.scrollHeight - el.scrollTop : null; stick.current = false; onTouch(); chat.loadOlder(); }}>前の言葉を見る</button>
          )}
          {rows.map(({ b, day }) => (
            <Fragment key={b.id}>
            {day !== null && <p className="day">{day}</p>}
            {b.msg !== undefined && b.msg === line && <div className="unread">ここから未読</div>}
            <div className="bubble" data-msg={b.msg} data-from={b.from} data-status={b.status} aria-label={b.status === "waiting" ? "お嬢様は考えています" : undefined}>
              {b.status === "waiting" ? "…" : b.text.replace(/^\s+/, "")}{/* 返事の頭の空行は、見せない(モデルが付けることがある) */}
              {b.status === "failed" && <small className="failed">{b.text === "" ? "" : " "}(返事が届きませんでした)</small>}
              {b.status === "interrupted" && <small className="failed">{b.text === "" ? "" : " "}(つながりが切れている間に終わりました。続きが欠けているかもしれません)</small>}
            </div>
            {b.at !== undefined && <small className="time" data-from={b.from}>{timeLabel({ kind: b.kind, at: b.at })}</small>}
            </Fragment>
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
