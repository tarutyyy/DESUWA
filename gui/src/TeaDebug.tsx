import { useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import { SvgCharacter } from "./SvgCharacter.tsx";
import type { Clock } from "./SvgCharacter.tsx";
import { Stage } from "./Stage.tsx";
import { DEFAULT_PLACEMENT } from "./stage.ts";
import { stateOf } from "./stageDebug.ts";
import type { Pose } from "./pose.ts";
import { TEA_MURMUR } from "./bubbleView.ts";

// 開発用: お茶を飲む動きだけを、見て確かめる(`/#tea`)。エンジンを通さず、「お茶」の動作を直接入れる。
// 一時停止・倍速・コマ送り・場面へ飛ぶ・最初からやり直す・途中で別の動作にする(カップをしまう)ができる。
const SPEEDS = [0.25, 0.5, 1, 2] as const;
// 場面へ飛ぶ: 一連の何秒目か(pose.ts の TEA_* の時刻表と同じ)
const SCENES: [string, number][] = [["皿の上", 1.2], ["運び始め", 2.2], ["口もとへ着いた", 3.4], ["ひと口", 5.6], ["笑顔・戻す", 8.2], ["元の目", 10.2]];

export function TeaDebug() {
  const [run, setRun] = useState(0); // 変えると、絵を作り直す(最初からやり直す)
  const [tea, setTea] = useState(true); // false = 別の動作(読書)。途中で切り替えて、カップをしまう動きを見る
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const clock = useRef<Clock>({ paused: false, speed: 1, advance: 0 }).current;
  clock.paused = paused; clock.speed = speed;
  const pose = useRef<Pose | null>(null);
  const [shown, setShown] = useState<Pose | null>(null);
  useEffect(() => { const id = setInterval(() => setShown(pose.current), 100); return () => clearInterval(id); }, []);

  // 絵の部品は、作り直されないように、同じものを使い続ける
  const Character = useMemo(() => function Character({ values }: { values: Parameters<typeof SvgCharacter>[0]["values"] }) {
    return <SvgCharacter values={values} clock={clock} onFrame={(p) => { pose.current = p; }} />;
  }, [clock]);

  const restart = (jump = 0) => { setTea(true); clock.advance = jump; setRun((n) => n + 1); };
  const t = shown?.tea?.time ?? null;
  const fmt = (x: number) => x.toFixed(2);

  return (
    <main className="dbg">
      <h1>お茶を飲む動きの確認(開発用)</h1>
      <div className="dbg-stage" style={{ "--stage-h": "380px" } as React.CSSProperties}><Stage key={run} state={stateOf(tea ? "tea" : "read", "neutral")} dozing={false} placement={{ ...DEFAULT_PLACEMENT, y: 0.85 }} size={330} character={Character} /></div>
      <fieldset><legend>はじめから</legend>
        <div className="dbg-btns">
          <button type="button" onClick={() => restart()}>最初からやり直す</button>
          <button type="button" aria-pressed={!tea} onClick={() => setTea((x) => !x)}>{tea ? "途中で別の動作(読書)にする" : "お茶へ戻す"}</button>
        </div>
      </fieldset>
      <fieldset><legend>場面へ飛ぶ</legend>
        <div className="dbg-btns">{SCENES.map(([name, sec]) => <button key={name} type="button" onClick={() => restart(sec)}>{name}({sec}秒)</button>)}</div>
      </fieldset>
      <fieldset><legend>時間</legend>
        <div className="dbg-btns">
          <button type="button" aria-pressed={paused} onClick={() => setPaused((x) => !x)}>{paused ? "再生" : "一時停止"}</button>
          {SPEEDS.map((s) => <button key={s} type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)}>{s}倍</button>)}
          <button type="button" onClick={() => { clock.advance = 0.1; }}>+0.1秒</button>
          <button type="button" onClick={() => { clock.advance = 1; }}>+1秒</button>
        </div>
      </fieldset>
      <div className="say" data-visible={shown?.murmur === true} style={{ position: "static", marginBottom: 8 }}><span className="say-text">{TEA_MURMUR}</span></div>
      <p>一連の経過: {t === null ? "(カップ無し)" : `${fmt(t)} 秒 / 11.4 秒`}</p>
      <pre aria-label="いまの姿勢">{shown ? JSON.stringify({
        cup: shown.tea && { 濃さ: fmt(shown.tea.vis), x: fmt(shown.tea.cupX), y: fmt(shown.tea.cupY), 傾き度: fmt((shown.tea.cupTilt * 180) / Math.PI), 大きさ: fmt(shown.tea.cupScale), 湯気: fmt(shown.tea.steam) },
        eye: { 通常の目: fmt(shown.eyeVis), 喜びの弧: fmt(shown.happy), 開き: fmt(shown.eyeOpen), 視線x: fmt(shown.eyeX), 視線y: fmt(shown.eyeY) },
      }, null, 1) : ""}</pre>
    </main>
  );
}
