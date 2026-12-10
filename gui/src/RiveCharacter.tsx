import { useEffect, useRef } from "react";
import { Rive } from "@rive-app/canvas";
import type { ViewModelInstance } from "@rive-app/canvas";
import type { CharacterValues } from "./stage.ts";

// Rive の絵(character/ で作った character.riv)。PlaceholderCharacter と同じ値(CharacterValues)を受け取る。
// 値の単位変換はここで行う: 絵の座標(1024四方)の長さや、目の傾き(ラジアン)にする。
// まばたきは、絵の側で自動に入れる(stage.ts の約束)。
const LOOK_X_PX = 22; // 目が横に動く最大の幅(絵の座標)
const LOOK_Y_PX = 18;
const WORRY_RAD = 0.38; // 困りの最大の傾き(約22度)
const BLINK_MS = 130;

const num = (vm: ViewModelInstance, name: string, v: number) => { const p = vm.number(name); if (p) p.value = v; };

function apply(vm: ViewModelInstance, v: CharacterValues, blinking: boolean) {
  const sh = vm.boolean("shaking"); if (sh) sh.value = v.bodyMotion === "shake";
  num(vm, "eyeX", v.lookX * LOOK_X_PX);
  num(vm, "eyeY", v.lookY * LOOK_Y_PX);
  num(vm, "eyeOpen", blinking ? 0.08 : Math.max(v.eyeOpen, 0.08));
  num(vm, "worryL", v.worry * WORRY_RAD);
  num(vm, "worryR", -v.worry * WORRY_RAD);
  num(vm, "happy", v.happy); // 喜びの目(弧)の濃さ
  num(vm, "eyeVis", 1 - v.happy); // 通常の目の濃さ(弧と入れ替わる)
}

export function RiveCharacter({ values }: { values: CharacterValues }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const vmRef = useRef<ViewModelInstance | null>(null);
  const blinking = useRef(false);
  const latest = useRef(values);
  latest.current = values;
  const push = () => { if (vmRef.current) apply(vmRef.current, latest.current, blinking.current); };

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const rive = new Rive({
      src: "/character.riv",
      canvas: el,
      autoplay: true,
      stateMachines: "State Machine 1",
      autoBind: true,
      onLoad() {
        rive.resizeDrawingSurfaceToCanvas();
        vmRef.current = rive.viewModelInstance;
        push();
      },
    });
    const ro = new ResizeObserver(() => rive.resizeDrawingSurfaceToCanvas());
    ro.observe(el);
    let timer: ReturnType<typeof setTimeout>;
    const blink = () => { // 3〜6秒おきに、まばたき
      timer = setTimeout(() => {
        blinking.current = true; push();
        timer = setTimeout(() => { blinking.current = false; push(); blink(); }, BLINK_MS);
      }, 3000 + Math.random() * 3000);
    };
    blink();
    return () => { clearTimeout(timer); ro.disconnect(); vmRef.current = null; rive.cleanup(); };
  }, []);

  useEffect(push, [values]);

  return <canvas ref={canvas} className="character" style={{ width: "100%", aspectRatio: "1 / 1", display: "block" }} aria-hidden="true" />;
}
