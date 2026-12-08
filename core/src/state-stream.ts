// /state/stream(コア → GUI)の中身。つなぎっぱなしの接続(SSE)へ、状態をまるごと送り続ける。
// 接続の管理は sse-channel.ts と共通。ここは「何を流すか」(いまの状態と、その変化)だけを決める。
import type { Driver, Timers } from "./driver.ts";
import { createSseChannel } from "./sse-channel.ts";

export { KEEPALIVE_MS, MAX_CONNECTIONS, MAX_PENDING_BYTES } from "./sse-channel.ts";
export type { Sink } from "./sse-channel.ts";

export function createStateStream(deps: {
  driver: Driver;
  timers?: Timers;
  keepaliveMs?: number;
  maxConnections?: number;
  log?: (m: string) => void;
}) {
  return createSseChannel({
    name: "state-stream",
    eventName: "state",
    initial: () => deps.driver.current(),
    subscribe: (listener) => deps.driver.subscribe(listener),
    timers: deps.timers,
    keepaliveMs: deps.keepaliveMs,
    maxConnections: deps.maxConnections,
    log: deps.log,
  });
}
