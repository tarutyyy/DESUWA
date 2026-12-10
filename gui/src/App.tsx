import { useCallback, useEffect, useRef, useState } from "react";
import { ChatScreen } from "./ChatScreen.tsx";
import type { Mode } from "./types.ts";
import { DOZE_TEXT, DOZE_TEXT_DEGRADED } from "./doze.ts";
import { Home } from "./Home.tsx";
import { PositionGuide } from "./PositionGuide.tsx";
import { InputLiftPanel } from "./InputLiftPanel.tsx";
import { clampLift, isGuide } from "./positionGuide.ts";
import { StageDebug } from "./StageDebug.tsx";
import { isStageDebug } from "./stageDebug.ts";
import { AUTO_RETURN_MS, shouldEnterChat, shouldReturnHome } from "./screen.ts";
import type { Screen } from "./screen.ts";
import type { LinkStatus } from "./useEventSource.ts";
import { useChat } from "./useChat.ts";
import { useCoreState } from "./useCoreState.ts";
import { followVisualViewport, lockPageScroll } from "./visualViewport.ts";

const LINK_TEXT: Record<LinkStatus, string> = { connecting: "接続中…", open: "つながっています", closed: "切断中(つなぎ直しています)" };

const GUIDE_KEY = "desuwa.guide";
const readGuide = (): boolean => { try { return localStorage.getItem(GUIDE_KEY) === "1"; } catch { return false; } };

const LIFT_KEY = "desuwa.inputLift";
const readLift = (): number => { try { return clampLift(localStorage.getItem(LIFT_KEY)); } catch { return 0; } };

export function App() {
  // 開発用の合図(/#stage, /#guide)。付け足しただけ(再読み込みなし)でも効くように、ハッシュの変化を見る
  const [hash, setHash] = useState(window.location.hash);
  // 入力欄の位置の目安は、画面の小さなボタンでも切り替えられる(ホーム画面のアプリには、住所を打つ場所が無いため)。選んだ状態は覚えておく
  const [guide, setGuide] = useState(readGuide);
  // 入力欄を、下端から何 px 上げるか(開発用の調整)。CSS の --input-lift に入れる。覚えておく
  const [lift, setLift] = useState(readLift);
  useEffect(() => {
    document.documentElement.style.setProperty("--input-lift", `${lift}px`);
    try { localStorage.setItem(LIFT_KEY, String(lift)); } catch { /* 覚えられなくてもよい */ }
  }, [lift]);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const toggleGuide = () => setGuide((g) => {
    try { localStorage.setItem(GUIDE_KEY, g ? "0" : "1"); } catch { /* 覚えられなくても、切り替えは効く */ }
    return !g;
  });
  if (isStageDebug(hash)) return <StageDebug />; // 開発用: /#stage
  return (
    <>
      <Main />
      {(guide || isGuide(hash)) && <PositionGuide />}
      {(guide || isGuide(hash)) && <InputLiftPanel lift={lift} onChange={setLift} />}
      <button type="button" className="guide-toggle" aria-pressed={guide} onClick={toggleGuide}>目安</button>
    </>
  );
}

function Main() {
  // キーボードに合わせて画面を縮めるのは、チャット画面だけ。ホーム画面は、キーボードに一切反応しない(ちらつきの元になる)。
  const core = useCoreState();
  const lastResponseAt = useRef(Date.now()); // 最後の応答(発言・入力中・作業中)の時刻。3 分の無応答の数え直しに使う
  const touch = useCallback(() => { lastResponseAt.current = Date.now(); }, []);
  const chat = useChat(touch);
  const [screen, setScreen] = useState<Screen>("home");
  useEffect(() => (screen === "chat" ? followVisualViewport() : undefined), [screen]); // キーボードが出ても、入力欄が隠れないようにする
  useEffect(lockPageScroll, []);
  const [date, setDate] = useState(() => new Date());
  const prevMode = useRef<Mode | null>(null);

  const mode = core.state?.mode ?? null;
  const hasConversation = chat.bubbles.length > 0;

  // 調べごと(作業)が始まったら、チャット画面へ
  useEffect(() => {
    if (mode === null) return;
    if (shouldEnterChat(prevMode.current, mode, hasConversation)) { setScreen("chat"); touch(); }
    prevMode.current = mode;
  }, [mode, hasConversation, touch]);

  // 作業中は「応答がある」ので、数え直す。3 分何も無ければ、ホームへ戻る。古時計も、ここで進める。
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      if (mode === "work") lastResponseAt.current = now;
      if (shouldReturnHome(screen, mode, lastResponseAt.current, now, AUTO_RETURN_MS)) setScreen("home");
      setDate(new Date(now));
    }, 5000);
    return () => clearInterval(id);
  }, [mode, screen]);

  const go = (s: Screen) => { touch(); setScreen(s); };
  const linkText = core.lineDozing ? DOZE_TEXT : core.dozing ? DOZE_TEXT_DEGRADED : core.status === "open" ? LINK_TEXT.open : LINK_TEXT.connecting;

  return (
    <main className="app" data-screen={screen}>
      {screen === "home"
        ? <Home chat={chat} state={core.state} dozing={core.dozing} linkText={linkText} date={date} onChat={() => go("chat")} />
        : <ChatScreen chat={chat} state={core.state} dozing={core.dozing} linkText={linkText} onHome={() => go("home")} />}
    </main>
  );
}
