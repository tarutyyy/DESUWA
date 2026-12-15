import { useCallback, useEffect, useRef } from "react";
import type { Bubble } from "./chatReducer.ts";
import { bubbleLine } from "./bubbleView.ts";

// ホーム画面の吹き出し(お嬢様の返事)を、声にする。コアの /tts(Irodori-TTS)へ文字を送り、返ってきた音を鳴らす。
// - 返事が「完成した」ときに1回だけ鳴らす(途中は鳴らさない)。この画面を開いた時点で既にあった返事は鳴らさない。
// - 合成は CPU で数秒〜十数秒かかる。新しい返事が来たら、古い合成の結果は捨てる。
// - 声が出せない(コアが /tts を持たない・合成の失敗)ときは、黙る。吹き出しの文字は、いつも通り出る。
// - スマホは、利用者の操作の後でないと音を鳴らせない。unlock() を、タップ・送信の操作の中で呼ぶ。
export function useSpeech(latest: Bubble | null): { unlock: () => void } {
  const audio = useRef<HTMLAudioElement | null>(null);
  const spoken = useRef<string | null>(latest?.id ?? null); // 最初からあった返事は、鳴らさない
  const ctl = useRef<AbortController | null>(null);
  const url = useRef<string | null>(null);

  const unlock = useCallback(() => {
    if (audio.current === null) audio.current = new Audio();
    const a = audio.current;
    // 無音を一瞬鳴らして、この要素に「鳴らしてよい」の許しをもらう
    a.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
    void a.play().catch(() => {});
  }, []);

  const id = latest?.id ?? null;
  const done = latest?.status === "done";
  const text = latest !== null && done ? bubbleLine(latest) : "";
  useEffect(() => {
    if (id === null || !done || text === "" || spoken.current === id) return;
    spoken.current = id;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    void (async () => {
      try {
        const res = await fetch("/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }), signal: c.signal });
        if (!res.ok) return;
        const blob = await res.blob();
        if (c.signal.aborted) return;
        if (url.current !== null) URL.revokeObjectURL(url.current);
        url.current = URL.createObjectURL(blob);
        audio.current ??= new Audio();
        audio.current.src = url.current;
        await audio.current.play();
      } catch {
        // 黙る(中断・合成の失敗・自動再生の拒否)
      }
    })();
  }, [id, done, text]);

  useEffect(() => () => {
    ctl.current?.abort();
    audio.current?.pause();
    if (url.current !== null) URL.revokeObjectURL(url.current);
  }, []);

  return { unlock };
}
