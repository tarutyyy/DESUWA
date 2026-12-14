import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { MessageCircle, Send } from "lucide-react";
import { isTouchDevice, shouldSendOnKey } from "./chatInput.ts";
import type { StateMessage } from "./labels.ts";
import { bubbleKey, hideDelay, homeSay, latestReply, TAP_HINT } from "./bubbleView.ts";
import type { Pose } from "./pose.ts";
import { mark } from "./perfRun.ts";
import { SvgCharacter } from "./SvgCharacter.tsx";
import { floorColor, Room } from "./Room.tsx";
import { Stage } from "./Stage.tsx";
import { isThinking } from "./chatReducer.ts";
import { HOME_PLACEMENT } from "./stage.ts";
import { placementYAboveInput, placementYOf } from "./limits.ts";
import type { ChatApi } from "./useChat.ts";

// ホーム画面。キャラクターが大きくいて、タップや短い入力で、軽く話せる。放っておいても、振る舞いを眺められる。
// 上下の「使えない余白」(切り欠き・ホームバー)には、何も置かない(env(safe-area-inset-*) の内側に置く)。
export function Home({ chat, state, activityStartedAt = null, dozing, faint, linkText, linked, date, onChat, feetPx = null }: { chat: ChatApi; state: StateMessage | null; activityStartedAt?: number | null; dozing: boolean; faint: boolean; linkText: string; linked: boolean; date: Date; onChat: () => void; feetPx?: number | null }) {
  // 部屋が届かない下の余白(ホームバーの安全領域)を、床の色で塗る。ページの奥(html)と、アドレスバーの色(theme-color)も同じ色にする
  const floor = floorColor(date);
  useEffect(() => {
    const root = document.documentElement;
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = meta?.getAttribute("content") ?? null;
    root.style.setProperty("--room-floor", floor);
    meta?.setAttribute("content", floor);
    return () => { root.style.removeProperty("--room-floor"); if (before !== null) meta?.setAttribute("content", before); };
  }, [floor]);
  const [text, setText] = useState("");
  const [touch] = useState(isTouchDevice); // スマホでは Enter が改行(送るのは、右の送信ボタン)
  const input = useRef<HTMLTextAreaElement>(null);
  // 計測(?perf): ホーム画面が組み上がった時点と、画面に描かれた時点(2 フレーム待つ)
  useEffect(() => { mark("home-mounted"); const id = requestAnimationFrame(() => requestAnimationFrame(() => mark("home-painted"))); return () => cancelAnimationFrame(id); }, []);
  // 文字が増えたら、欄を縦に伸ばす(上限は CSS の max-height。超えたら、欄の中でスクロール)
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    // scrollHeight には枠線が入らない(box-sizing: border-box なので、そのままだと 2px 足りず、1行でもスクロールバーが出る)
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [text]);
  const [tapLine, setTapLine] = useState<string | null>(null); // タップしたときの一言(返事が無いときだけ)
  const [visible, setVisible] = useState(false);
  const [murmur, setMurmur] = useState(false); // お茶を飲み終えて、つぶやいている間(絵の姿勢が決める)
  const onPose = useCallback((p: Pose) => setMurmur(p.murmur), []);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const root = useRef<HTMLElement>(null);
  // お嬢様の下限は、入力欄(の上端)にそろえる(入力欄の 25px 上)。描く前に測って、最初から正しい位置に置く(ずれて滑らないように)
  const [belowY, setBelowY] = useState<number | null>(null);
  const [settled, setSettled] = useState(false); // 最初の位置が決まって、1コマ描かれるまでは、位置の変化をなめらかにしない(82% の元の位置から滑って降りてこないように)
  useLayoutEffect(() => {
    const sec = root.current;
    const bar = sec?.querySelector(".inputbar");
    if (!sec || !bar) return;
    const measure = () => {
      const h = sec.clientHeight;
      if (h > 0) setBelowY(placementYAboveInput(bar.getBoundingClientRect().top - sec.getBoundingClientRect().top, h));
    };
    measure();
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setSettled(true)));
    const ro = new ResizeObserver(measure);
    ro.observe(sec); ro.observe(bar);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);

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

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (shouldSendOnKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode, touch })) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  }

  // 開発用の調査盤が、足もとの高さ(下端から px)を指定しているときだけ、置き場所を変える
  const placement = feetPx !== null ? { ...HOME_PLACEMENT, y: placementYOf(feetPx, window.innerHeight) } : belowY !== null ? { ...HOME_PLACEMENT, y: belowY } : HOME_PLACEMENT;
  const say = homeSay(tapLine, latest, visible, murmur);
  return (
    <section ref={root} className="screen home" data-settled={settled} aria-label="ホーム画面">
      <Room date={date} swinging={linked} />
      {/* つながりの状態は、古時計の振り子で見せる(つながっている間だけ揺れる)。画面には出さず、文章は読み上げ用に残す。チャット画面へは、入力欄の吹き出しアイコンで切り替える */}
      <span className="sr-only" role="status">{linkText}</span>
      <div className="home-stage">
        <Stage character={SvgCharacter} state={state} activityStartedAt={activityStartedAt} dozing={dozing} faint={faint} thinking={isThinking(chat.bubbles)} onPose={onPose} variant="bare" size={280} placement={placement} />
        <button type="button" className="home-touch" style={{ top: `${placement.y * 100}%` }} onClick={tap} aria-label="お嬢様に触れる" />
        {dozing && <span className="zzz" aria-hidden="true">Zzz</span>}
      </div>
      <div className="say" data-visible={say.visible} role="status">
        <span className="say-text">{say.text}</span>
      </div>
      <div className="dock">
        {chat.notice !== null && <p className="dock-notice" role="alert">{chat.notice}</p>}
        <form className="inputbar" onSubmit={(e) => void submit(e)}>
          <textarea
            ref={input}
            rows={1}
            value={text}
            placeholder="お嬢様に話しかける"
            autoComplete="off"
            aria-label="発言"
            onChange={(e) => { setText(e.target.value); chat.notifyTyping(e.target.value); }}
            onKeyDown={onKeyDown}
          />
          {/* 何も入力していないときは、チャット画面へ移る吹き出し。入力が始まったら、送る紙飛行機 */}
          {text.trim() === ""
            ? <button key="chat" type="button" className="send" onClick={onChat} aria-label="チャット画面へ"><MessageCircle size={20} aria-hidden="true" /></button>
            : <button key="send" type="submit" className="send" aria-label="送る"><Send size={20} aria-hidden="true" /></button>}
        </form>
      </div>
    </section>
  );
}
