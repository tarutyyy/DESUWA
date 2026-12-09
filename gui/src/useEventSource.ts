import { useEffect, useRef, useState } from "react";

export type LinkStatus = "connecting" | "open" | "closed"; // 接続中 / つながっている / 切断中(つなぎ直している)

// 切れたあと、つなぎ直すまでの待ち(ミリ秒)。つながらない間は、だんだん長く、最大10秒おき。
export const RETRY_WAITS_MS = [1000, 2000, 4000, 8000, 10000];
export const retryWait = (failures: number) => RETRY_WAITS_MS[Math.min(Math.max(failures, 1), RETRY_WAITS_MS.length) - 1]!;

// つなぎっぱなしの口(SSE)を読む。
// ブラウザの EventSource は、ネットワークが切れたときは自分でつなぎ直すが、相手が「200 以外」で答えたとき
// (間の中継が 502/500 を返す、コアの再起動中など)は、あきらめて二度とつながない。そのため、あきらめたら、こちらで作り直す。
// onMessage は、読めた値を、1件ずつ受け取る(言葉の続きのように、足していく流れで使う)。
// parse は、イベントのデータ(文字)を値にする。読めなければ null を返し、前の値のままにする。
export function useEventSource<T>(url: string, eventName: string, parse: (data: string) => T | null, onMessage?: (value: T) => void) {
  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<LinkStatus>("connecting");
  const parseRef = useRef(parse);
  parseRef.current = parse;
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;
  useEffect(() => {
    let es: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let disposed = false;
    const connect = () => {
      const source = new EventSource(url);
      es = source;
      source.onopen = () => { failures = 0; setStatus("open"); };
      source.onerror = () => {
        setStatus("closed");
        if (source.readyState !== EventSource.CLOSED) return; // ブラウザが自分でつなぎ直す
        source.close();
        failures++;
        if (!disposed) timer = setTimeout(connect, retryWait(failures));
      };
      source.addEventListener(eventName, (e) => {
        const v = parseRef.current((e as MessageEvent<string>).data);
        if (v === null) console.warn(`${url}: 読めないデータを無視しました`);
        else {
          setData(v);
          onMessageRef.current?.(v); // 1件ずつ、取りこぼさずに渡す(state は、まとめて更新されることがあるため)
        }
      });
    };
    connect();
    return () => { disposed = true; clearTimeout(timer); es?.close(); }; // 画面が無くなるときに、接続を閉じる
  }, [url, eventName]);
  return { data, status };
}
