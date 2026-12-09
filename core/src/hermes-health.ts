// Hermes の /health(認証なし・モデルは使わない)を、一定間隔で見る。結果を onResult へ渡すだけ(判断は link-health.ts)。
// 通信の取りこぼしや遅れで、前の確認が終わらないうちに次を始めない。止めたあとに届いた結果は捨てる。
import type { Timers } from "./driver.ts";
import { REAL_TIMERS } from "./sse-channel.ts";

export const HEALTH_INTERVAL_MS = 5_000;
export const HEALTH_TIMEOUT_MS = 3_000;

export function createHermesHealthPoller(deps: {
  baseUrl: string;
  onResult: (ok: boolean) => void;
  fetch?: typeof fetch;
  timers?: Timers; // 一定間隔で繰り返すタイマー
  intervalMs?: number;
  timeoutMs?: number;
}) {
  const doFetch = deps.fetch ?? fetch;
  const timers = deps.timers ?? REAL_TIMERS;
  const url = `${deps.baseUrl.replace(/\/+$/, "")}/health`;
  let timer: unknown = null;
  let inflight = false;
  let stopped = false;

  async function probe(): Promise<void> {
    if (inflight || stopped) return;
    inflight = true;
    let ok = false;
    try {
      const res = await doFetch(url, { method: "GET", signal: AbortSignal.timeout(deps.timeoutMs ?? HEALTH_TIMEOUT_MS) });
      await res.body?.cancel().catch(() => {});
      ok = res.ok;
    } catch {
      ok = false;
    } finally {
      inflight = false;
    }
    if (!stopped) deps.onResult(ok);
  }

  return {
    probe,
    start() {
      if (timer !== null || stopped) return;
      void probe();
      timer = timers.set(() => { void probe(); }, deps.intervalMs ?? HEALTH_INTERVAL_MS);
    },
    stop() {
      stopped = true;
      if (timer !== null) timers.clear(timer);
      timer = null;
    },
  };
}
