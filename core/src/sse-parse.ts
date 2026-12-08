// SSE(サーバーが送り続ける文字の流れ)の読み取り。入れたら出てくるだけの部品。
// 通信の区切りがイベントの途中に入っても壊れない。改行は \n、\r\n、\r のどれでもよい。
export type SseEvent = { event: string; data: string }; // event の初期値は "message"

export type SseParser = {
  // 文字を渡すと、できあがったイベントを返す(コメントだけの行は、イベントにならない)。
  push(chunk: string): SseEvent[];
};

export function createSseParser(): SseParser {
  let buffer = "";
  let event = "";
  let data: string[] = [];
  let hasData = false;
  let skipLf = false; // 直前が \r で終わっていたら、次の先頭の \n は読み飛ばす

  function line(l: string, out: SseEvent[]) {
    if (l === "") {
      if (hasData) out.push({ event: event || "message", data: data.join("\n") });
      event = ""; data = []; hasData = false;
      return;
    }
    if (l.startsWith(":")) return; // コメント(生きている印など)
    const i = l.indexOf(":");
    const field = i === -1 ? l : l.slice(0, i);
    let value = i === -1 ? "" : l.slice(i + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") { data.push(value); hasData = true; }
    // id、retry などは使わない
  }

  return {
    push(chunk) {
      const out: SseEvent[] = [];
      if (skipLf && chunk.startsWith("\n")) chunk = chunk.slice(1);
      if (chunk !== "") skipLf = false;
      buffer += chunk;
      for (;;) {
        const m = /\r\n|\n|\r/.exec(buffer);
        if (!m) break;
        // 末尾が \r だけのときは、次に \n が続くかもしれない。行としては確定させる。
        if (m[0] === "\r" && m.index + 1 === buffer.length) skipLf = true;
        line(buffer.slice(0, m.index), out);
        buffer = buffer.slice(m.index + m[0].length);
      }
      return out;
    },
  };
}
