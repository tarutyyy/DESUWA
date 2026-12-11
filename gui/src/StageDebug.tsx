import { useState } from "react";
import { ACTIVITY_LABELS, EXPRESSION_LABELS } from "./labels.ts";
import { Stage } from "./Stage.tsx";
import { SvgCharacter } from "./SvgCharacter.tsx";
import { DEFAULT_PLACEMENT, valuesFor } from "./stage.ts";
import { COMBINATION_COUNT, stateOf } from "./stageDebug.ts";
import { ACTIVITIES, EXPRESSIONS } from "../../core/src/engine/types.ts";
import type { Activity, Expression } from "./types.ts";

// 開発用: エンジンを通さずに、動作・表情・居眠り・×× の目・置き場所を手で選んで、舞台を見る(`/#stage`)。既定は本物の絵(SVG)。
export function StageDebug() {
  const [activity, setActivity] = useState<Activity>("tea");
  const [expression, setExpression] = useState<Expression>("neutral");
  const [dozing, setDozing] = useState(false);
  const [faint, setFaint] = useState(false);
  const [svg, setSvg] = useState(true); // 本物の絵(SVG)で見る。外すと仮の図形
  const [placement, setPlacement] = useState(DEFAULT_PLACEMENT);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const state = stateOf(activity, expression);
  const pick = (a: Activity, e: Expression) => {
    setActivity(a); setExpression(e);
    setSeen((s) => new Set(s).add(`${a}/${e}`));
  };
  const walkAll = () => { // 全部の組み合わせを、順に見る(2.5 秒ごと)
    const all = ACTIVITIES.flatMap((a) => EXPRESSIONS.map((e) => [a, e] as const));
    all.forEach(([a, e], i) => setTimeout(() => pick(a, e), i * 2500));
  };
  const slider = (key: "x" | "y" | "scale", min: number, max: number, step: number) => (
    <label className="dbg-row">{key}
      <input type="range" min={min} max={max} step={step} value={placement[key]} onChange={(ev) => setPlacement({ ...placement, [key]: Number(ev.target.value) })} />
      <output>{placement[key]}</output>
    </label>
  );
  return (
    <main className="dbg">
      <h1>舞台の確認(開発用)</h1>
      <div className="dbg-stage"><Stage state={state} dozing={dozing} faint={faint} placement={placement} character={svg ? SvgCharacter : undefined} size={svg ? 280 : undefined} /></div>
      <fieldset><legend>していること</legend>
        {ACTIVITIES.map((a) => (
          <label key={a}><input type="radio" name="activity" checked={activity === a} onChange={() => pick(a, expression)} />{ACTIVITY_LABELS[a].text}</label>
        ))}
      </fieldset>
      <fieldset><legend>表情</legend>
        {EXPRESSIONS.map((e) => (
          <label key={e}><input type="radio" name="expression" checked={expression === e} onChange={() => pick(activity, e)} />{EXPRESSION_LABELS[e].text}</label>
        ))}
      </fieldset>
      <fieldset><legend>居眠り(回線の不調。上から重ねる)</legend>
        <label><input type="checkbox" checked={dozing} onChange={(ev) => setDozing(ev.target.checked)} />居眠りにする</label>
        <label><input type="checkbox" checked={faint} onChange={(ev) => setFaint(ev.target.checked)} />×× の目にする</label>
      </fieldset>
      <fieldset><legend>絵</legend>
        <label><input type="checkbox" checked={svg} onChange={(ev) => setSvg(ev.target.checked)} />本物の絵(SVG)で見る</label>
      </fieldset>
      <fieldset><legend>置き場所(動作とは別の値)</legend>
        {slider("x", 0, 1, 0.05)}{slider("y", 0.3, 1, 0.05)}{slider("scale", 0.3, 1.5, 0.05)}
        <button type="button" onClick={() => setPlacement(DEFAULT_PLACEMENT)}>もどす</button>
      </fieldset>
      <p>見た組み合わせ: {seen.size} / {COMBINATION_COUNT} <button type="button" onClick={walkAll}>全部を順に見る</button></p>
      <pre aria-label="絵に渡している値">{JSON.stringify(valuesFor(state, dozing, false, 0, faint), null, 1)}</pre>
    </main>
  );
}
