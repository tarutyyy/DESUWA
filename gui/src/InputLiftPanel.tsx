import { clampLift } from "./positionGuide.ts";

// 開発用の調整盤。入力欄を、ページの下端から何 px 上げるかを、数字で決める(0 = 下端にぴったり)。
// 決めた値は、CSS の --input-lift に入り(ホーム画面の入力欄の下の余白になる)、App が覚える。
export function InputLiftPanel({ lift, onChange }: { lift: number; onChange: (n: number) => void }) {
  return (
    <div className="lift-panel" role="group" aria-label="入力欄の高さの調整">
      <span>下端から</span>
      <button type="button" aria-label="1px 下げる" onClick={() => onChange(clampLift(lift - 1))}>−</button>
      <input type="number" inputMode="numeric" min={0} max={200} value={lift} aria-label="下端からの高さ(px)" onChange={(e) => onChange(clampLift(e.target.value))} />
      <button type="button" aria-label="1px 上げる" onClick={() => onChange(clampLift(lift + 1))}>＋</button>
      <span>px</span>
      <button type="button" onClick={() => onChange(0)}>0</button>
    </div>
  );
}
