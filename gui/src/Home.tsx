import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Send } from "lucide-react";
import type { StateMessage } from "./labels.ts";
import { bubbleKey, bubbleLine, hideDelay, latestReply, TAP_HINT } from "./bubbleView.ts";
import { Stage } from "./Stage.tsx";
import { HOME_PLACEMENT } from "./stage.ts";
import type { ChatApi } from "./useChat.ts";

// ホーム画面。キャラクターが大きくいて、タップや短い入力で、軽く話せる。放っておいても、振る舞いを眺められる。
// 上下の「使えない余白」(切り欠き・ホームバー)には、何も置かない(env(safe-area-inset-*) の内側に置く)。
export function Home({ chat, state, dozing, linkText, date, onChat }: { chat: ChatApi; state: StateMessage | null; dozing: boolean; linkText: string; date: Date; onChat: () => void }) {
  const [text, setText] = useState("");
  const [tapLine, setTapLine] = useState<string | null>(null); // タップしたときの一言(返事が無いときだけ)
  const [visible, setVisible] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // お嬢様の返事が出る・伸びる・終わるたびに、吹き出しを出して、数秒後に消す(待っている間は、出し続ける)
  const latest = latestReply(chat.bubbles);
  const key = bubbleKey(latest);
  useEffect(() => {
    if (latest === null) return;
    setTapLine(null);
    setVisible(true);
    clearTimeout(timer.current);
    const delay = hideDelay(latest);
    if (delay !== null) timer.current = setTimeout(() => setVisible(false), delay);
    return () => clearTimeout(timer.current);
    // key が変わったときだけ動かす(latest は、key から決まる)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // 入力欄を押した瞬間に iPhone が「隠れる」と見て画面をずらすのを防ぐ: 押した指でそのまま、ずらし無しで入力を始める。
  useEffect(() => {
    const el = input.current;
    if (el === null) return;
    const start = (e: TouchEvent) => { if (document.activeElement !== el) { e.preventDefault(); el.focus({ preventScroll: true }); } };
    el.addEventListener("touchstart", start, { passive: false });
    return () => el.removeEventListener("touchstart", start);
  }, []);

  function tap() {
    clearTimeout(timer.current);
    if (latest === null) setTapLine(TAP_HINT);
    setVisible(true);
    timer.current = setTimeout(() => setVisible(false), hideDelay(latest ?? { id: "", from: "ojo", text: "", status: "done" }) ?? 5000);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const sent = text;
    setText("");
    if (!(await chat.send(sent))) setText((cur) => (cur === "" ? sent : cur));
  }

  const line = tapLine ?? (latest === null ? "" : bubbleLine(latest));
  return (
    <section className="screen home" aria-label="ホーム画面">
      {/* 背景(Room)は、いったん外している。復活させるときは <Room date={date} /> をここへ。 */}
      <div className="home-top">
        <span className="chip-link" data-dozing={dozing} role="status">{linkText}</span>
        <button type="button" className="screen-btn" onClick={onChat}>チャット画面へ</button>
      </div>
      <div className="home-stage">
        <Stage state={state} dozing={dozing} variant="bare" size={280} placement={HOME_PLACEMENT} />
        <button type="button" className="home-touch" onClick={tap} aria-label="お嬢様に触れる" />
        {dozing && <span className="zzz" aria-hidden="true">Zzz</span>}
      </div>
      <div className="say" data-visible={visible && line !== ""} role="status">
        <span className="say-text">{line}</span>
      </div>
      <div className="dock">
        {chat.notice !== null && <p className="dock-notice" role="alert">{chat.notice}</p>}
        <form className="inputbar" onSubmit={(e) => void submit(e)}>
          <input
            ref={input}
            value={text}
            placeholder="お嬢様に話しかける"
            autoComplete="off"
            aria-label="発言"
            onChange={(e) => { setText(e.target.value); chat.notifyTyping(e.target.value); }}
          />
          <button type="submit" className="send" disabled={text.trim() === ""} aria-label="送る"><Send size={20} aria-hidden="true" /></button>
        </form>
      </div>
    </section>
  );
}
