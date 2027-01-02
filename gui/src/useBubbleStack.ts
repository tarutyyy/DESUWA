import { useCallback, useEffect, useRef, useState } from "react";
import type { Bubble } from "./chatReducer.ts";
import { bubbleLine, TAP_HINT, TEA_MURMUR } from "./bubbleView.ts";
import { HOLD_MS, readMs, splitReply } from "./bubbleStack.ts";

// ホーム画面の吹き出しを、出す順番と時間で動かす。
// - お嬢様の返事を、1〜2 文ずつに分けて(bubbleStack.ts)、順番待ちの列に入れる。読む時間(readMs)ごとに、1個ずつ下から出す。
// - 返事がまだ届いている途中でも、文が終わったぶんから出す(全部届くのを待たない)。
// - 出した吹き出しは、履歴として残す(古いものは、画面側が上へなぞって見る)。最後の1個から約 5 秒で、全体を消す。
// - 返事を待っている間は「…」を出し続ける。タップ・お茶のつぶやきも、同じ列に並べる。
export type SayItem = { id: number; text: string; waiting?: boolean; link?: boolean }; // link = 押すとチャット画面へ移る(未読の知らせ)
export type Notice = { key: number; text: string };
const NOTICE_DELAY_MS = 600; // 画面が落ち着いてから言う
const MAX_ITEMS = 40;

export type BubbleStack = {
  items: SayItem[]; // 古い方が先頭
  visible: boolean;
  tap: () => void; // お嬢様をタップ: 順番待ちがあれば早送り。無ければ、履歴を出して、また消す
  hold: (on: boolean) => void; // 吹き出しをなぞっている間は、消さない
};

export function useBubbleStack(latest: Bubble | null, murmur: boolean, notice: Notice | null = null): BubbleStack {
  const nextId = useRef(1);
  const [items, setItems] = useState<SayItem[]>(() => {
    // この画面を開いた時点で、すでに返事があれば、履歴に入れておく(順番に出し直しはしない)
    if (latest === null) return [];
    if (latest.status === "waiting") return [{ id: nextId.current++, text: "…", waiting: true }];
    return splitReply(bubbleLine(latest), true).map((text) => ({ id: nextId.current++, text }));
  });
  const [visible, setVisible] = useState(latest !== null);
  const queue = useRef<{ text: string; link?: boolean }[]>([]);
  const pumping = useRef(false);
  const nextAt = useRef(0); // 次の吹き出しを出してよい時刻(前のを読む時間が済むまで)
  const pumpT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hideT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const busy = useRef(latest !== null && (latest.status === "waiting" || latest.status === "streaming")); // 返事が、まだ続いている
  const released = useRef<{ id: string | null; n: number }>({ id: latest?.id ?? null, n: Number.POSITIVE_INFINITY }); // 最初からあった返事は、分け直して出さない
  const holding = useRef(false);

  const scheduleHide = useCallback(() => {
    clearTimeout(hideT.current);
    if (holding.current || busy.current) return;
    hideT.current = setTimeout(() => setVisible(false), HOLD_MS);
  }, []);

  const pump = useCallback(() => {
    clearTimeout(pumpT.current);
    const t = queue.current[0];
    if (t === undefined) { pumping.current = false; scheduleHide(); return; }
    pumping.current = true;
    const wait = nextAt.current - Date.now();
    if (wait > 0) { pumpT.current = setTimeout(pump, wait); return; }
    queue.current.shift();
    const { text, link } = t;
    clearTimeout(hideT.current);
    nextAt.current = Date.now() + readMs(text);
    setItems((list) => [...list.filter((i) => !i.waiting), { id: nextId.current++, text, link }].slice(-MAX_ITEMS));
    setVisible(true);
    pumpT.current = setTimeout(pump, queue.current.length > 0 ? readMs(text) : 0);
  }, [scheduleHide]);

  const enqueue = useCallback((lines: string[], link = false) => {
    if (lines.length === 0) return;
    queue.current.push(...lines.map((text) => ({ text, link })));
    if (!pumping.current) pump();
  }, [pump]);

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
    enqueue(fresh);
    if (!busy.current) {
      if (fresh.length === 0 && queue.current.length === 0) setItems((list) => (list.some((i) => i.waiting) ? list.filter((i) => !i.waiting) : list)); // 中身の無い返事で終わった
      if (!pumping.current) scheduleHide();
    }
    // 返事の id・状態・文字が変わったときだけ動かす(latest は、これらから決まる)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, status, text]);

  // お茶を飲み終えたつぶやき: 出始めたときに、1回だけ列に足す
  const wasMurmur = useRef(false);
  useEffect(() => {
    if (murmur && !wasMurmur.current) enqueue([TEA_MURMUR]);
    wasMurmur.current = murmur;
  }, [murmur, enqueue]);

  // 未読の知らせ: 言うのは、合図(key)が変わったときと、この画面を開いたときだけ。未読が無くなったら、残った知らせも消す
  const noticeKey = notice?.key ?? null;
  useEffect(() => {
    if (notice === null) {
      queue.current = queue.current.filter((q) => !q.link);
      setItems((list) => (list.some((i) => i.link) ? list.filter((i) => !i.link) : list));
      return;
    }
    const t = setTimeout(() => enqueue([notice.text], true), NOTICE_DELAY_MS);
    return () => clearTimeout(t);
    // 文(数)が変わっただけでは、言い直さない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeKey, enqueue]);

  // 最初から返事があった画面は、数秒たったら消す
  useEffect(() => { if (latest !== null) scheduleHide(); return () => { clearTimeout(hideT.current); clearTimeout(pumpT.current); }; // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tap = useCallback(() => {
    if (queue.current.length > 0) { nextAt.current = 0; pump(); return; } // 次の吹き出しへ、早送り
    if (items.length === 0 && latest === null) { enqueue([TAP_HINT]); return; }
    setVisible(true);
    scheduleHide();
  }, [items.length, latest, pump, enqueue, scheduleHide]);

  const hold = useCallback((on: boolean) => {
    holding.current = on;
    if (on) clearTimeout(hideT.current);
    else if (!pumping.current) scheduleHide();
  }, [scheduleHide]);

  return { items, visible, tap, hold };
}
