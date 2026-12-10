// エンジンの駆動役。エンジンは時計を持たないので、ここが「次に状態が変わる時刻」にタイマーを1つだけ置き、
// 状態が変わったときだけ聞き手へ知らせる。時計とタイマーは外から渡す(試験で偽物を渡せる)。
import type { Engine, EngineEvent, EngineNotice, EngineState } from "./engine/types.ts";

export type Timers = {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

export type DriverDeps = {
  engine: Engine;
  now: () => number;
  timers?: Timers;
  log?: (message: string) => void;
};

export type StateListener = (state: EngineState) => void;
export type NoticeListener = (notice: EngineNotice) => void;

// setTimeout が扱える上限(約24.8日)より十分小さく抑える。
export const MAX_WAIT_MS = 2 ** 30;

const REAL_TIMERS: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as NodeJS.Timeout),
};

const keyOf = (s: EngineState) => `${s.mode}|${s.activity}|${s.expression}`;
// 動作(モードと動作)が替わった時刻を測るための鍵。表情だけが替わっても、動作は続いている。
const sceneKeyOf = (s: EngineState) => `${s.mode}|${s.activity}`;

export function createDriver(deps: DriverDeps) {
  const { engine, now } = deps;
  const timers = deps.timers ?? REAL_TIMERS;
  const log = deps.log ?? (() => {});
  const stateListeners = new Set<StateListener>();
  const noticeListeners = new Set<NoticeListener>();
  let timer: unknown = null;
  let lastKey = keyOf(engine.snapshot());
  let sceneKey = sceneKeyOf(engine.snapshot());
  let sceneSince = now(); // いまの動作に入った時刻

  const safely = (what: string, f: () => void) => {
    try {
      f();
    } catch (e) {
      log(`driver: ${what}で失敗: ${(e as Error).message}`); // 1つの聞き手の失敗で、全体を止めない
    }
  };

  function reschedule() {
    if (timer !== null) timers.clear(timer);
    timer = null;
    const at = engine.nextWakeAt();
    if (at === null) return;
    // 早く起きても「まだ早い」だけで済むよう、最低1ms は待つ。
    const delay = Math.min(Math.max(at - now(), 1), MAX_WAIT_MS);
    timer = timers.set(onTimer, delay);
  }

  function publish(notices: EngineNotice[]) {
    const state = engine.snapshot();
    const key = keyOf(state);
    if (sceneKeyOf(state) !== sceneKey) {
      sceneKey = sceneKeyOf(state);
      sceneSince = now(); // 聞き手へ知らせる前に決める(知らせを受けた側が、経過 0 から読めるように)
    }
    if (key !== lastKey) {
      lastKey = key;
      for (const l of [...stateListeners]) safely("状態の配信", () => l(state));
    }
    for (const n of notices) for (const l of [...noticeListeners]) safely("通知の配信", () => l(n));
  }

  function onTimer() {
    timer = null;
    publish(engine.advance(now()));
    reschedule();
  }

  reschedule(); // 起動時に、待機中の切り替えのタイマーを置く

  return {
    submit(event: EngineEvent) {
      publish(engine.handle(event, now()));
      reschedule();
    },
    current: (): EngineState => engine.snapshot(),
    // いまの動作に入ってからの経過(ミリ秒)。途中からつながった画面が、動作の続きから始められるように。
    activityAgeMs: (): number => Math.max(0, now() - sceneSince),
    subscribe(listener: StateListener): () => void {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    onNotice(listener: NoticeListener): () => void {
      noticeListeners.add(listener);
      return () => noticeListeners.delete(listener);
    },
    stop() {
      if (timer !== null) timers.clear(timer);
      timer = null;
    },
  };
}
export type Driver = ReturnType<typeof createDriver>;
