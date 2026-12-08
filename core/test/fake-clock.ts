// 試験専用: 偽の時計とタイマー。advance(ms) で時間を進め、期限が来たタイマーを時刻順に動かす。
// once は1回だけ動くタイマー(駆動役用)、repeat は一定間隔で繰り返すタイマー(生きている印用)。
export function fakeClock(start = 1_000_000) {
  let t = start;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void; every: number | null }>();
  const delays: number[] = [];
  const make = (every: boolean) => ({
    set: (fn: () => void, ms: number) => {
      const id = nextId++;
      delays.push(ms);
      pending.set(id, { at: t + ms, fn, every: every ? ms : null });
      return id;
    },
    clear: (h: unknown) => { pending.delete(h as number); },
  });
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      const due = [...pending.entries()].filter(([, p]) => p.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, p] = due;
      t = Math.max(t, p.at);
      if (p.every === null) pending.delete(id); else p.at += Math.max(p.every, 1);
      p.fn();
    }
    t = end;
  };
  const once = make(false);
  return {
    now: () => t,
    set: (v: number) => { t = v; },
    advance,
    once,
    timers: once, // driver.test 用の別名
    repeat: make(true),
    pending,
    delays,
    count: () => pending.size,
  };
}
