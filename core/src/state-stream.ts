// /state/stream(コア → GUI)の中身。つなぎっぱなしの接続(SSE)へ、状態をまるごと送り続ける。
// 接続の管理は sse-channel.ts と共通。ここは「何を流すか」(いまの状態と、その変化)だけを決める。
import type { Driver, Timers } from "./driver.ts";
import type { EngineState } from "./engine/types.ts";
import type { LinkStatus } from "./link-health.ts";
import { createSseChannel } from "./sse-channel.ts";

export { KEEPALIVE_MS, MAX_CONNECTIONS, MAX_PENDING_BYTES } from "./sse-channel.ts";
export type { Sink } from "./sse-channel.ts";

// 流す中身。activityAgeMs は、いまの動作に入ってからの経過(ミリ秒。送る時点のもの)。
// 途中からつながった画面や、居眠りから戻った画面が、お茶などの一連の動きを、続きから始めるために使う。
// link(Hermes・モデルへのつながりの調子)は、渡されたときだけ付く。エンジンの状態そのものは変えない。
export type StatePayload = EngineState & { activityAgeMs: number; link?: LinkStatus };

export function createStateStream(deps: {
  driver: Driver;
  link?: { current(): LinkStatus; subscribe(listener: (s: LinkStatus) => void): () => void };
  timers?: Timers;
  keepaliveMs?: number;
  maxConnections?: number;
  log?: (m: string) => void;
}) {
  const link = deps.link;
  const payload = (state: EngineState): StatePayload => {
    const base = { ...state, activityAgeMs: deps.driver.activityAgeMs() };
    return link ? { ...base, link: link.current() } : base;
  };
  return createSseChannel<StatePayload>({
    name: "state-stream",
    eventName: "state",
    initial: () => payload(deps.driver.current()),
    subscribe: (listener) => {
      // 状態が変わったときと、つながりの調子が変わったときの、どちらでも、状態をまるごと流す
      const offState = deps.driver.subscribe((state) => listener(payload(state)));
      const offLink = link?.subscribe(() => listener(payload(deps.driver.current())));
      return () => { offState(); offLink?.(); };
    },
    timers: deps.timers,
    keepaliveMs: deps.keepaliveMs,
    maxConnections: deps.maxConnections,
    log: deps.log,
  });
}
