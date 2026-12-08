// つなぎっぱなしの接続(SSE)の管理。/state/stream と /chat/stream で共通に使う。
// 上限・生存確認・詰まった接続の切り捨てをここで持つ。何を流すかは、呼ぶ側が決める。
// 書き込む先(Sink)と、タイマーは外から渡す。通信を立てずに試験できる。
import type { Timers } from "./driver.ts";

export type Sink = {
  write(chunk: string): boolean; // false: 相手が読み切れていない
  end(): void;
  readonly writableLength: number; // まだ送れていないバイト数
};

export const KEEPALIVE_MS = 15_000;
export const MAX_CONNECTIONS = 20;
export const MAX_PENDING_BYTES = 16 * 1024;

export const REAL_TIMERS: Timers = {
  set: (fn, ms) => setInterval(fn, ms),
  clear: (h) => clearInterval(h as NodeJS.Timeout),
};

// SSE の1件分。event 名と、JSON にした中身。
const frame = (eventName: string, value: unknown) => `event: ${eventName}\ndata: ${JSON.stringify(value)}\n\n`;

export function createSseChannel<T>(deps: {
  name: string; // ログ用
  eventName: string; // SSE の event 名
  initial?: () => T | undefined; // 接続直後に1回送る値(無ければ送らない)
  subscribe: (listener: (value: T) => void) => () => void; // 流す値の購読。戻り値は購読の解除
  timers?: Timers; // set は「一定間隔で繰り返す」タイマー
  keepaliveMs?: number;
  maxConnections?: number;
  log?: (m: string) => void;
}) {
  const timers = deps.timers ?? REAL_TIMERS;
  const keepaliveMs = deps.keepaliveMs ?? KEEPALIVE_MS;
  const maxConnections = deps.maxConnections ?? MAX_CONNECTIONS;
  const log = deps.log ?? (() => {});
  const connections = new Set<{ close: () => void }>();

  // 接続を登録する。断ったとき(上限)は false。切れたときは、返した関数を呼んで片付ける。
  function connect(sink: Sink): { accepted: false } | { accepted: true; disconnect: () => void } {
    if (connections.size >= maxConnections) return { accepted: false };

    let closed = false;
    let unsubscribe: () => void = () => {};
    let timer: unknown = null;
    const conn = { close: () => disconnect(true) };

    function write(chunk: string) {
      if (closed) return;
      try {
        const ok = sink.write(chunk);
        if (!ok && sink.writableLength > MAX_PENDING_BYTES) {
          log(`${deps.name}: 詰まった接続を切りました`);
          disconnect(true);
        }
      } catch {
        disconnect(false); // 書けない = もう切れている
      }
    }

    function disconnect(endSink: boolean) {
      if (closed) return;
      closed = true;
      unsubscribe();
      if (timer !== null) timers.clear(timer);
      connections.delete(conn);
      if (endSink) {
        try { sink.end(); } catch { /* すでに閉じている */ }
      }
    }

    connections.add(conn);
    const first = deps.initial?.();
    if (first !== undefined) write(frame(deps.eventName, first)); // 接続直後に、いまの値
    unsubscribe = deps.subscribe((v) => write(frame(deps.eventName, v)));
    timer = timers.set(() => write(": keepalive\n\n"), keepaliveMs);
    if (closed) { unsubscribe(); timers.clear(timer); } // 最初の書き込みで切れていた場合の後始末

    return { accepted: true, disconnect: () => disconnect(false) };
  }

  return {
    connect,
    count: () => connections.size,
    closeAll() {
      for (const c of [...connections]) c.close();
    },
  };
}
