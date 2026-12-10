import { useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import { SvgCharacter } from "./SvgCharacter.tsx";
import type { Clock } from "./SvgCharacter.tsx";
import { Stage } from "./Stage.tsx";
import { DEFAULT_PLACEMENT } from "./stage.ts";
import { stateOf } from "./stageDebug.ts";
import type { Pose } from "./pose.ts";

// 開発用: 読書の動き(ローネットと本)だけを、見て確かめる(`/#read`)。エンジンを通さず、「読書」の動作を直接入れる。
// 一時停止・倍速・コマ送り・場面へ飛ぶ・最初からやり直す・途中で別の動作にする(本とローネットをしまう)ができる。
const SPEEDS = [0.25, 0.5, 1, 2] as const;
// 場面へ飛ぶ: 一連の何秒目か(pose.ts の READ_* の時刻表と同じ)
const SCENES: [string, number][] = [["ローネット", 0.9], ["閉じた本が現れる", 1.9], ["表紙が開く", 3.0], ["読んでいる", 4.5], ["1ページめくる", 5.6], ["閉じる", 8.0], ["消える", 9.8]];

export function ReadDebug() {
  const [run, setRun] = useState(0); // 変えると、絵を作り直す(最初からやり直す)
  const [read, setRead] = useState(true); // false = 別の動作(窓)。途中で切り替えて、本とローネットをしまう動きを見る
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

  const restart = (jump = 0) => { setRead(true); clock.advance = jump; setRun((n) => n + 1); };
  const t = shown?.reading?.time ?? null;
  const fmt = (x: number) => x.toFixed(2);

  return (
    <main className="dbg">
      <h1>読書の動きの確認(開発用)</h1>
      <div className="dbg-stage" style={{ "--stage-h": "380px" } as React.CSSProperties}><Stage key={run} state={stateOf(read ? "read" : "window", "neutral")} dozing={false} placement={{ ...DEFAULT_PLACEMENT, y: 0.85 }} size={330} character={Character} /></div>
      <fieldset><legend>はじめから</legend>
        <div className="dbg-btns">
          <button type="button" onClick={() => restart()}>最初からやり直す</button>
          <button type="button" aria-pressed={!read} onClick={() => setRead((x) => !x)}>{read ? "途中で別の動作(窓)にする" : "読書へ戻す"}</button>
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
      <p>一連の経過: {t === null ? "(本・ローネット無し)" : `${fmt(t)} 秒 / 10.7 秒`}</p>
      <pre aria-label="いまの姿勢">{shown ? JSON.stringify({
        reading: shown.reading && { ローネット濃さ: fmt(shown.reading.lorgnetteVis), ローネットx: fmt(shown.reading.lorgnetteX), ローネットy: fmt(shown.reading.lorgnetteY), 本の濃さ: fmt(shown.reading.bookVis), 本のずれy: fmt(shown.reading.bookDy), 開き度: fmt(shown.reading.open), めくり: shown.reading.flip === null ? "-" : fmt(shown.reading.flip) },
        eye: { 通常の目: fmt(shown.eyeVis), 視線x: fmt(shown.eyeX), 視線y: fmt(shown.eyeY) },
      }, null, 1) : ""}</pre>
    </main>
  );
}
