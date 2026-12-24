import { useEffect, useRef, useState } from "react";
import { CLEAR_COUNT, lookAt, LOOK } from "./bubbleStack.ts";
import type { SayItem } from "./useBubbleStack.ts";

// 吹き出しの積み上げ。領域の大きさは固定(伸びない)。お嬢様の頭の真上に下の端をそろえ、新しいものが下に入って、古いものを押し上げる。
// 見た目は、下の端からの位置で決める(lookAt): 新しい2つは、はっきり。3つ目は、ほんの少しだけ薄く。4つ目は、3つ目のうしろに重なって、上のふちだけが出る。5つ目以降は、見えない。
// 上へなぞると、隠れた過去が、位置に応じて、なめらかに現れる(column-reverse: scrollTop = 0 が、いちばん新しい)。
const HEAD_TOP = 0.13; // 髪のてっぺんは、キャラクターの絵の上から、約 13%
const GAP_PX = 14; // 頭と、いちばん新しい吹き出しのしっぽの、すき間

function Item({ item, onLink }: { item: SayItem; onLink: () => void }) {
  const [enter, setEnter] = useState(true); // 入ってくるときは、高さ 0 から伸ばす(ほかのものが、なめらかに押し上がる)
  useEffect(() => { const id = requestAnimationFrame(() => requestAnimationFrame(() => setEnter(false))); return () => cancelAnimationFrame(id); }, []);
  return (
    <div className="say-item" data-enter={enter} data-waiting={item.waiting === true}>
      <div className="say-in">{item.link
        ? <button type="button" className="say-bubble say-link" onClick={onLink}>{item.text}<b>押して読む</b></button>
        : <div className="say-bubble">{item.text}</div>}</div>
    </div>
  );
}

export function SayStack({ items, visible, onHold, onLink }: { items: readonly SayItem[]; visible: boolean; onHold: (on: boolean) => void; onLink: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const stack = useRef<HTMLDivElement>(null);
  const wheelT = useRef(0);

  // 新しいものが入ったら、いちばん下(最新)へ戻す
  const newest = items.length === 0 ? 0 : items[items.length - 1]!.id;
  useEffect(() => { stack.current?.scrollTo({ top: 0, behavior: "smooth" }); }, [newest]);

  // 見えている間は、毎コマ、頭の位置に合わせて置き、位置から見た目を決める
  useEffect(() => {
    if (!visible) return;
    let raf = 0;
    const paint = () => {
      raf = requestAnimationFrame(paint);
      const b = box.current, s = stack.current, sec = b?.parentElement;
      if (!b || !s || !sec) return;
      const ch = sec.querySelector(".stage-character");
      if (ch) {
        const r = ch.getBoundingClientRect();
        b.style.bottom = `${Math.round(sec.getBoundingClientRect().bottom - (r.top + r.height * HEAD_TOP) + GAP_PX)}px`;
      }
      const els = [...s.children] as HTMLElement[]; // 新しいものが先頭
      if (els.length === 0) return;
      const bottom = s.getBoundingClientRect().bottom;
      const avg = els.reduce((n, el) => n + (el.firstElementChild as HTMLElement).scrollHeight, 0) / els.length || 80;
      els.forEach((el, i) => {
        const rect = el.getBoundingClientRect();
        const look = lookAt(Math.max(0, (bottom - rect.bottom) / avg), CLEAR_COUNT);
        const bubble = el.querySelector<HTMLElement>(".say-bubble")!;
        el.style.zIndex = String(els.length - i);
        let shift = 0;
        if (look.peek > 0 && i > 0) shift = els[i - 1]!.getBoundingClientRect().top - rect.top - LOOK.peekPx; // すぐ下の吹き出しの上端より、peekPx だけ上に出す
        bubble.style.transform = look.peek > 0 ? `translateY(${(shift * look.peek).toFixed(1)}px) scale(${(1 - LOOK.peekScale * look.peek).toFixed(3)})` : "";
        bubble.style.filter = [look.blur > 0.01 ? `blur(${look.blur.toFixed(2)}px)` : "", look.peek > 0 ? `brightness(${(1 - 0.1 * look.peek).toFixed(2)})` : ""].join(" ").trim() || "none";
        bubble.style.opacity = look.opacity.toFixed(3);
      });
    };
    paint();
    return () => cancelAnimationFrame(raf);
  }, [visible]);

  return (
    <div ref={box} className="say-box" data-hidden={!visible}>
      <div
        ref={stack}
        className="say-stack"
        role="log"
        aria-live="polite"
        onPointerDown={() => onHold(true)}
        onPointerUp={() => onHold(false)}
        onPointerCancel={() => onHold(false)}
        onWheel={() => { onHold(true); window.clearTimeout(wheelT.current); wheelT.current = window.setTimeout(() => onHold(false), 600); }}
      >
        {[...items].reverse().map((it) => <Item key={it.id} item={it} onLink={onLink} />)}
      </div>
    </div>
  );
}
