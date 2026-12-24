import { useCallback, useEffect, useRef, useState } from "react";
import { ChatScreen } from "./ChatScreen.tsx";
import type { Mode } from "./types.ts";
import { DOZE_TEXT, FAINT_TEXT } from "./doze.ts";
import { Home } from "./Home.tsx";
// 調査盤(お嬢様の上下の限界の調査)は、調査を終えたので、無効にしてある(再開するときは、下の「調査盤」のコメントを外す)。
// import { CharacterLimits } from "./CharacterLimits.tsx";
import { ViewportDebug } from "./ViewportDebug.tsx";
// import { clampFeet } from "./limits.ts";
import { StageDebug } from "./StageDebug.tsx";
import { isPerfDebug, isReadDebug, isStageDebug, isTeaDebug } from "./stageDebug.ts";
import { PerfDebug } from "./PerfDebug.tsx";
import { perfOn } from "./perfRun.ts";
import { ReadDebug } from "./ReadDebug.tsx";
import { TeaDebug } from "./TeaDebug.tsx";
import { AUTO_RETURN_MS, shouldEnterChat, shouldReturnHome } from "./screen.ts";
import type { Screen } from "./screen.ts";
import type { LinkStatus } from "./useEventSource.ts";
import { useChat } from "./useChat.ts";
import { useCoreState } from "./useCoreState.ts";
import { followVisualViewport, lockPageScroll } from "./visualViewport.ts";

const LINK_TEXT: Record<LinkStatus, string> = { connecting: "", open: "つながっています", closed: "切断中(つなぎ直しています)" };

export function App() {
  // 開発用の合図(/#stage)。付け足しただけ(再読み込みなし)でも効くように、ハッシュの変化を見る
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  if (isStageDebug(hash)) return <StageDebug />; // 開発用: /#stage
  if (isTeaDebug(hash)) return <TeaDebug />; // 開発用: /#tea(お茶を飲む動きの確認)
  if (isReadDebug(hash)) return <ReadDebug />; // 開発用: /#read(読書の動きの確認)
  if (isPerfDebug(hash)) return <PerfDebug />; // 開発用: /#perf(起動の計測の結果)
  return (
    <>
      <Main />
      {perfOn() && <a href="#perf" style={{ position: "fixed", zIndex: 10000, right: 8, top: "calc(env(safe-area-inset-top, 0px) + 8px)", padding: "6px 10px", borderRadius: 14, background: "rgba(0,0,0,.45)", color: "#fff", font: "600 11px system-ui, sans-serif", textDecoration: "none" }}>計測</a>}
    </>
  );
}

function Main() {
  // キーボードに合わせて画面を縮めるのは、チャット画面だけ。ホーム画面は、キーボードに一切反応しない(ちらつきの元になる)。
  const core = useCoreState();
  const lastResponseAt = useRef(Date.now()); // 最後の応答(発言・入力中・作業中)の時刻。3 分の無応答の数え直しに使う
  const touch = useCallback(() => { lastResponseAt.current = Date.now(); }, []);
  const [screen, setScreen] = useState<Screen>("home");
  const chat = useChat(touch, screen === "home");
  useEffect(() => (screen === "chat" ? followVisualViewport() : undefined), [screen]); // キーボードが出ても、入力欄が隠れないようにする
  useEffect(lockPageScroll, []);
  const [date, setDate] = useState(() => new Date());
  const prevMode = useRef<Mode | null>(null);

  const mode = core.state?.mode ?? null;
  const hasConversation = chat.bubbles.some((b) => !b.past); // 履歴があるだけでは、会話中と数えない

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

  // 開発用の調査(お嬢様の上下の限界)。「調査」ボタンで出し入れし、足もとの高さ(下端から px)は覚えておく
  // ---- 調査盤(無効)。再開するときは、この塊と、下の 2 か所(描画の <CharacterLimits> と「調査」ボタン、Home の feetPx)のコメントを外す ----
  // const [limits, setLimits] = useState(() => { try { return localStorage.getItem("desuwa.limits") === "1"; } catch { return false; } });
  // const [feet, setFeet] = useState<number | null>(() => { try { const v = localStorage.getItem("desuwa.feet"); return v === null ? null : clampFeet(v, window.innerHeight); } catch { return null; } });
  // const toggleLimits = () => setLimits((on) => { try { localStorage.setItem("desuwa.limits", on ? "0" : "1"); } catch { /* 覚えられなくてもよい */ } return !on; });
  const [vpOn, setVpOn] = useState(() => { try { return localStorage.getItem("desuwa.vp") === "1"; } catch { return false; } });
  const toggleVp = () => setVpOn((on) => { try { localStorage.setItem("desuwa.vp", on ? "0" : "1"); } catch { /* 覚えられなくてもよい */ } return !on; });
  // const changeFeet = (n: number | null) => { setFeet(n); try { if (n === null) localStorage.removeItem("desuwa.feet"); else localStorage.setItem("desuwa.feet", String(n)); } catch { /* 同上 */ } };
  const go = (s: Screen) => { touch(); setScreen(s); };
  const linkText = core.lineDozing ? DOZE_TEXT : core.faint ? FAINT_TEXT : core.status === "open" ? LINK_TEXT.open : LINK_TEXT.connecting;

  return (
    <main className="app" data-screen={screen}>
      {/* 調査盤(無効): {screen === "home" && limits && <CharacterLimits feet={feet} onFeet={changeFeet} />} */}
      {/* 「枠」は開発用。本番のビルドには出さない(チャット画面の左上と重なるため) */}
      {import.meta.env.DEV && vpOn && <ViewportDebug />}
      {import.meta.env.DEV && <button type="button" className="vp-toggle" aria-pressed={vpOn} onClick={toggleVp}>枠</button>}
      {/* 調査盤の「調査」ボタン(無効): <button type="button" className="limits-toggle" aria-pressed={limits} onClick={toggleLimits}>調査</button> */}
      {screen === "home"
        ? <Home chat={chat} state={core.state} activityStartedAt={core.activityStartedAt} dozing={core.lineDozing} faint={core.faint} linkText={linkText} linked={core.status === "open" && !core.lineDozing && !core.faint} date={date} onChat={() => go("chat")} /* feetPx={limits ? feet : null}(調査盤が無効のあいだは渡さない) */ />
        : <ChatScreen chat={chat} state={core.state} activityStartedAt={core.activityStartedAt} dozing={core.lineDozing} faint={core.faint} linkText={linkText} onHome={() => go("home")} onTouch={touch} />}
    </main>
  );
}
