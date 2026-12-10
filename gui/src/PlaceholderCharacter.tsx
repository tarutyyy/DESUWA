import { HairFront } from "./Hair.tsx";
import type { CharacterValues } from "./stage.ts";

// 仮の絵(球体と、黒一色の2つの目)。Rive の絵ができたら、同じ値(CharacterValues)を受け取る RiveCharacter に差し替える。
// 動きのなめらかさは CSS の transition に任せる(呼吸・揺れ・まばたきは、CSS のアニメーション)。
export function PlaceholderCharacter({ values }: { values: CharacterValues }) {
  const { lookX, lookY, eyeOpen, worry, happy, bodyMotion } = values;
  const eye = (cx: number, side: -1 | 1) => (
    <g style={{ transform: `translate(${cx + lookX * 9}px, ${106 + lookY * 8}px) rotate(${-side * worry * 22}deg)` }} className="eye">
      <g opacity={1 - happy}>
        <ellipse rx="9.5" ry={14 * Math.max(eyeOpen, 0.08)} fill="#000" className="ball" />
      </g>
      <path d="M-11 5Q0 -11 11 5" fill="none" stroke="#000" strokeWidth="5" strokeLinecap="round" opacity={happy} />
    </g>
  );
  return (
    <svg viewBox="0 0 200 200" className="character" data-motion={bodyMotion} aria-hidden="true">
      <ellipse cx="100" cy="186" rx="62" ry="8" fill="rgba(0,0,0,.28)" />
      <g className="body">
        <circle cx="100" cy="110" r="72" fill="#f4e9dc" />
        <HairFront />
        <g className="blink">{eye(74, -1)}{eye(126, 1)}</g>
      </g>
    </svg>
  );
}
