// ホーム画面の吹き出しの積み上げ。純粋な部分(文章の分け方・読む時間・見た目の決め方)だけを置く。画面は SayStack.tsx、出す順番は useBubbleStack.ts。

export const CHUNK_MAX = 38; // 吹き出し1個の文字数の上限(だいたい 2 行)
export const CLEAR_COUNT = 2; // 透明度なしで見せる数(新しい方から)
export const HOLD_MS = 5000; // 最後の吹き出しが出てから、全体が消えるまで
export const LOOK = { blurPx: 0.6, dim: 0.12, peekPx: 14, peekDim: 0.08, peekScale: 0.06 } as const;

// 読む時間(次の吹き出しを出すまで)。短くても 2.2 秒。
export function readMs(text: string): number {
  return Math.max(2200, 1400 + text.length * 70);
}

const END = /[。！？!?]+[」』）)”]*/y; // 文の終わり(閉じカッコまで含める)

// 返事を、1〜2 文ずつの吹き出しに分ける。
// - 「。！？」と改行で文に切る。長すぎる文は「、」で(無ければ上限で)切る。短い文は、上限の文字数まで・最大 2 文までくっつける。
// - final=false(まだ届いている途中)のときは、文が終わっていない末尾と、まだ次の文とくっつくかもしれない最後の1個は、出さない。
//   (出した分は、あとで文字が増えても変わらない。先頭から、同じ並びになる)
export function splitReply(text: string, final: boolean, max: number = CHUNK_MAX): string[] {
  const lines = text.replace(/^\s+/, "").split("\n");
  const units: string[] = [];
  lines.forEach((line, li) => {
    const lastLine = li === lines.length - 1;
    let rest = line.trim();
    while (rest !== "") {
      let end = -1;
      for (let i = 0; i < rest.length; i++) {
        END.lastIndex = i;
        const m = END.exec(rest);
        if (m !== null) { end = i + m[0].length; break; }
      }
      if (end === -1) { // 文の終わりが無い: 行の最後なら、まだ続くかもしれない
        if (final || !lastLine) units.push(...cut(rest, max));
        break;
      }
      units.push(...cut(rest.slice(0, end), max));
      rest = rest.slice(end).trim();
    }
  });
  const chunks: { t: string; n: number }[] = [];
  for (const u of units) {
    const last = chunks[chunks.length - 1];
    if (last !== undefined && last.n < 2 && (last.t + u).length <= max) { last.t += u; last.n++; } else chunks.push({ t: u, n: 1 });
  }
  const closed = final || chunks.length === 0 || chunks[chunks.length - 1]!.n === 2 ? chunks : chunks.slice(0, -1);
  return closed.map((c) => c.t);
}

// 1 つの文が上限より長いとき、「、」の位置(無ければ上限)で切る。
function cut(sentence: string, max: number): string[] {
  const out: string[] = [];
  let rest = sentence;
  while (rest.length > max) {
    let at = rest.lastIndexOf("、", max - 1);
    if (at < 8) at = max - 1;
    out.push(rest.slice(0, at + 1));
    rest = rest.slice(at + 1);
  }
  if (rest !== "") out.push(rest);
  return out;
}

export type Look = { blur: number; opacity: number; peek: number };
// 見た目は、「下の端から何個ぶん離れているか」(k。いちばん新しいものが 0)で決める。位置で決まるので、なぞったときも、なめらかにつながる。
//   k < clear-1: 透明度なし / clear-1 → clear: ほんの少しだけ薄く / clear → clear+1: 3番目のうしろに回り込む(peek: 0〜1) / それ以上: 消える
export function lookAt(k: number, clear: number = CLEAR_COUNT): Look {
  const c = (x: number) => Math.min(1, Math.max(0, x));
  const b = c(k - (clear - 1));
  const peek = c(k - clear);
  const gone = c((clear + 1.25 - k) / 0.25);
  return { blur: b * LOOK.blurPx, opacity: (1 - LOOK.dim * b - LOOK.peekDim * peek) * gone, peek };
}
