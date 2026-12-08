// /state/stream(コア → GUI)の中身。つなぎっぱなしの接続(SSE)へ、状態をまるごと送り続ける。
// 書き込む先(Sink)と、タイマーは外から渡す。通信を立てずに試験できる。
import type { Driver } from "./driver.ts";
import type { Timers } from "./driver.ts";

export type Sink = {
  write(chunk: string): boolean; // false: 相手が読み切れていない
  end(): void;
  readonly writableLength: number; // まだ送れていないバイト数
};

export const KEEPALIVE_MS = 15_000;
export const MAX_CONNECTIONS = 20;
export const MAX_PENDING_BYTES = 16 * 1024;

const REAL_TIMERS: Timers = {
  set: (fn, ms) => setInterval(fn, ms),
  clear: (h) => clearInterval(h as NodeJS.Timeout),
};

export function createStateStream(deps: {
  driver: Driver;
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

    function send(chunk: string) {
      if (closed) return;
      try {
        const ok = sink.write(chunk);
        if (!ok && sink.writableLength > MAX_PENDING_BYTES) {
          log("state-stream: 詰まった接続を切りました");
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
    send(`event: state\ndata: ${JSON.stringify(deps.driver.current())}\n\n`); // 接続直後に、いまの状態
    unsubscribe = deps.driver.subscribe((s) => send(`event: state\ndata: ${JSON.stringify(s)}\n\n`));
    timer = timers.set(() => send(": keepalive\n\n"), keepaliveMs);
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
