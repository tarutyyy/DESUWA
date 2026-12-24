import { useCallback, useEffect, useRef, useState } from "react";
import type { Bubble } from "./chatReducer.ts";
import { bubbleLine, TAP_HINT, TEA_MURMUR } from "./bubbleView.ts";
import { HOLD_MS, readMs, splitReply } from "./bubbleStack.ts";
import { createSayPlayer } from "./sayPlayer.ts";
import type { Job, Phase } from "./sayPlayer.ts";
import type { Voice } from "./voice.ts";

// ホーム画面の吹き出しを、出す順番と時間で動かす。
// - お嬢様の返事を、1〜2 文ずつに分けて(bubbleStack.ts)、順番待ちの列に入れる。
// - 1個ずつ、音声(voice)と そろえて出す(sayPlayer.ts): 音が鳴り始めたら吹き出しを出し、鳴り終わったら次へ進む。
//   声が出せないとき・声を付けない分(つぶやき・タップの一言)は、読む時間(readMs)で進む。
// - 返事がまだ届いている途中でも、文が終わったぶんから列に入れる(全部届くのを待たない)。
// - 出した吹き出しは、履歴として残す(古いものは、画面側が上へなぞって見る)。最後の1個が済んでから約 5 秒で、全体を消す。
// - 返事を待っている間は「…」を出し続ける。
export type SayItem = { id: number; text: string; waiting?: boolean; link?: boolean }; // link = 押すとチャット画面へ移る(未読の知らせ)
export type Notice = { key: number; text: string };
const NOTICE_DELAY_MS = 600; // 画面が落ち着いてから言う
const MAX_ITEMS = 40;

export type BubbleStack = {
  items: SayItem[]; // 古い方が先頭
  visible: boolean;
  phase: Phase; // いまの進み: idle / loading(音を用意中) / speaking(鳴っている) / reading(声なしで読んでいる)
  tap: () => void; // お嬢様をタップ: 順番待ちがあれば早送り。無ければ、履歴を出して、また消す
  hold: (on: boolean) => void; // 吹き出しをなぞっている間は、消さない
};

export function useBubbleStack(latest: Bubble | null, murmur: boolean, voice: Voice, notice: Notice | null = null): BubbleStack {
  const nextId = useRef(1);
  const [items, setItems] = useState<SayItem[]>(() => {
    // この画面を開いた時点で、すでに返事があれば、履歴に入れておく(順番に出し直しはしない。声も出さない)
    if (latest === null) return [];
    if (latest.status === "waiting") return [{ id: nextId.current++, text: "…", waiting: true }];
    return splitReply(bubbleLine(latest), true).map((text) => ({ id: nextId.current++, text }));
  });
  const [visible, setVisible] = useState(latest !== null);
  const [phase, setPhase] = useState<Phase>("idle");
  const player = useRef<ReturnType<typeof createSayPlayer> | null>(null);
  const hideT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const busy = useRef(latest !== null && (latest.status === "waiting" || latest.status === "streaming")); // 返事が、まだ続いている
  const released = useRef<{ id: string | null; n: number }>({ id: latest?.id ?? null, n: Number.POSITIVE_INFINITY }); // 最初からあった返事は、分け直して出さない
  const holding = useRef(false);

  const scheduleHide = useCallback(() => {
    clearTimeout(hideT.current);
    if (holding.current || busy.current || (player.current?.busy() ?? false)) return;
    hideT.current = setTimeout(() => setVisible(false), HOLD_MS);
  }, []);

  // 再生役。画面が開いている間だけ生きる(閉じたら、鳴っている音も止める)
  useEffect(() => {
    player.current = createSayPlayer({
      voice,
      readMs,
      onPhase: setPhase,
      onDrained: scheduleHide,
      show: (text, link) => {
        clearTimeout(hideT.current);
        setItems((list) => [...list.filter((i) => !i.waiting), { id: nextId.current++, text, link }].slice(-MAX_ITEMS));
        setVisible(true);
      },
    });
    return () => { player.current?.stop(); player.current = null; clearTimeout(hideT.current); };
  }, [voice, scheduleHide]);

  const enqueue = useCallback((jobs: Job[]) => {
    if (jobs.length === 0) return;
    clearTimeout(hideT.current);
    player.current?.enqueue(jobs);
  }, []);

  // 返事が出る・伸びる・終わるたびに、新しく出せる分を列に足す
  const id = latest?.id ?? null, status = latest?.status ?? null, text = latest?.text ?? "";
  useEffect(() => {
    if (latest === null) return;
    busy.current = latest.status === "waiting" || latest.status === "streaming";
    if (latest.status === "waiting") {
      clearTimeout(hideT.current);
      setItems((list) => (list.some((i) => i.waiting) ? list : [...list, { id: nextId.current++, text: "…", waiting: true }].slice(-MAX_ITEMS)));
      setVisible(true);
      return;
    }
    if (released.current.id !== latest.id) released.current = { id: latest.id, n: 0 };
    const chunks = splitReply(bubbleLine(latest), !busy.current);
    const fresh = chunks.slice(released.current.n);
    released.current.n = Math.max(released.current.n, chunks.length);
    // 失敗した返事の「途切れました」の注記は、読み上げない
    enqueue(fresh.map((t) => ({ text: t, speak: latest.status !== "failed" })));
    if (!busy.current) {
      if (fresh.length === 0 && !(player.current?.busy() ?? false)) setItems((list) => (list.some((i) => i.waiting) ? list.filter((i) => !i.waiting) : list)); // 中身の無い返事で終わった
      scheduleHide();
    }
    // 返事の id・状態・文字が変わったときだけ動かす(latest は、これらから決まる)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, status, text]);

  // お茶を飲み終えたつぶやき: 出始めたときに、1回だけ列に足す(声は付けない)
  const wasMurmur = useRef(false);
  useEffect(() => {
    if (murmur && !wasMurmur.current) enqueue([{ text: TEA_MURMUR, speak: false }]);
    wasMurmur.current = murmur;
  }, [murmur, enqueue]);

  // 未読の知らせ(声は付けない): 言うのは、合図(key)が変わったときと、この画面を開いたときだけ。未読が無くなったら、残った知らせも消す
  const noticeKey = notice?.key ?? null;
  useEffect(() => {
    if (notice === null) {
      player.current?.dropLinks();
      setItems((list) => (list.some((i) => i.link) ? list.filter((i) => !i.link) : list));
      return;
    }
    const t = setTimeout(() => enqueue([{ text: notice.text, speak: false, link: true }]), NOTICE_DELAY_MS);
    return () => clearTimeout(t);
    // 文(数)が変わっただけでは、言い直さない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeKey, enqueue]);

  // 最初から返事があった画面は、数秒たったら消す
  useEffect(() => { if (latest !== null) scheduleHide(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tap = useCallback(() => {
    if ((player.current?.pending() ?? 0) > 0) { player.current?.skip(); return; } // 次の吹き出しへ、早送り(鳴っている音は止める)
    if (items.length === 0 && latest === null) { enqueue([{ text: TAP_HINT, speak: false }]); return; }
    setVisible(true);
    scheduleHide();
  }, [items.length, latest, enqueue, scheduleHide]);

  const hold = useCallback((on: boolean) => {
    holding.current = on;
    if (on) clearTimeout(hideT.current);
    else scheduleHide();
  }, [scheduleHide]);

  return { items, visible, phase, tap, hold };
}
