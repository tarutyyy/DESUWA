import { useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import { SvgCharacter } from "./SvgCharacter.tsx";
import type { Clock } from "./SvgCharacter.tsx";
import { Stage } from "./Stage.tsx";
import { DEFAULT_PLACEMENT } from "./stage.ts";
import { stateOf } from "./stageDebug.ts";
import type { Pose } from "./pose.ts";
import { bookOrigin, DEFAULT_SHAPE } from "./readingBook.ts";
import type { BookShape } from "./readingBook.ts";

// 開発用: 読書の動き(ローネットと本)だけを、見て確かめる(`/#read`)。エンジンを通さず、「読書」の動作を直接入れる。
// 一時停止・倍速・コマ送り・場面へ飛ぶ・最初からやり直す・途中で別の動作にする(本とローネットをしまう)ができる。
const SPEEDS = [0.25, 0.5, 1, 2] as const;
// 本の位置・形のつまみ(readingBook.ts の BookShape)。min / max / step
const KNOBS: { key: keyof BookShape; label: string; min: number; max: number; step: number; unit?: string }[] = [
  { key: "ray", label: "背の向き(12時=0°、左へ。30°=11時、60°=10時)", min: 0, max: 90, step: 1, unit: "°" },
  { key: "dist", label: "背までの距離", min: 100, max: 520, step: 2 },
  { key: "groundX", label: "基準点 x(右へ)", min: 300, max: 720, step: 2 },
  { key: "groundY", label: "基準点 y(下へ)", min: 300, max: 900, step: 2 },
  { key: "height", label: "本の高さ", min: 100, max: 260, step: 2 },
  { key: "length", label: "表紙の長さ", min: 80, max: 200, step: 2 },
  { key: "thick", label: "背の太さ", min: 16, max: 90, step: 1 },
  { key: "pitch", label: "斜め上から見る角度", min: 0, max: 60, step: 1, unit: "°" },
  { key: "open", label: "開く角度(表紙と背表紙のなす角)", min: 30, max: 150, step: 1, unit: "°" },
];
// 場面へ飛ぶ: 一連の何秒目か(pose.ts の READ_* の時刻表と同じ)
const SCENES: [string, number][] = [["ローネット", 0.9], ["閉じた本が現れる", 1.9], ["表紙が開く", 3.0], ["読んでいる", 4.5], ["1ページめくる", 5.6], ["閉じる", 8.0], ["消える", 9.8]];

export function ReadDebug() {
  const [run, setRun] = useState(0); // 変えると、絵を作り直す(最初からやり直す)
  const [read, setRead] = useState(true); // false = 別の動作(窓)。途中で切り替えて、本とローネットをしまう動きを見る
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [shape, setShape] = useState<BookShape>(DEFAULT_SHAPE);
  const shapeRef = useRef(shape); shapeRef.current = shape;
  const clock = useRef<Clock>({ paused: false, speed: 1, advance: 0 }).current;
  clock.paused = paused; clock.speed = speed;
  const pose = useRef<Pose | null>(null);
  const [shown, setShown] = useState<Pose | null>(null);
  useEffect(() => { const id = setInterval(() => setShown(pose.current), 100); return () => clearInterval(id); }, []);

  // 絵の部品は、作り直されないように、同じものを使い続ける
  const Character = useMemo(() => function Character({ values }: { values: Parameters<typeof SvgCharacter>[0]["values"] }) {
    return <SvgCharacter values={values} clock={clock} onFrame={(p) => { pose.current = p; }} bookShape={shapeRef.current} />;
  }, [clock]);

  const origin = bookOrigin(shape);
  const changed = KNOBS.some((k) => shape[k.key] !== DEFAULT_SHAPE[k.key]);
  const restart = (jump = 0) => { setRead(true); clock.advance = jump; setRun((n) => n + 1); };
  const t = shown?.reading?.time ?? null;
  const fmt = (x: number) => x.toFixed(2);

  return (
    <main className="dbg">
      <h1>読書の動きの確認(開発用)</h1>
      <div className="dbg-stage" style={{ "--stage-h": "380px" } as React.CSSProperties}><Stage key={run} state={stateOf(read ? "read" : "window", "neutral")} dozing={false} placement={{ ...DEFAULT_PLACEMENT, y: 0.85 }} size={330} character={Character} /></div>
      <fieldset><legend>本の位置・形(動かしながら探す)</legend>
        {KNOBS.map((k) => (
          <label key={k.key} className="dbg-row">{k.label}: <b>{shape[k.key]}{k.unit ?? ""}</b>
            <input type="range" min={k.min} max={k.max} step={k.step} value={shape[k.key]} onChange={(e) => setShape((s) => ({ ...s, [k.key]: Number(e.target.value) }))} />
          </label>
        ))}
        <div className="dbg-btns"><button type="button" disabled={!changed} onClick={() => setShape(DEFAULT_SHAPE)}>初期値に戻す</button></div>
        <pre aria-label="いまの本の位置・形">{`背の位置(絵の座標): x ${origin[0].toFixed(1)}, y ${origin[1].toFixed(1)}  ← 11時=ray 30\nreadingBook.ts の DEFAULT_SHAPE に貼る値:\n${JSON.stringify(shape)}`}</pre>
      </fieldset>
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
