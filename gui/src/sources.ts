// 返事から、根拠資料(URL・出典の一覧・脚注の印)を取り除く。ホーム画面の吹き出しと、音声の読み上げの両方が、これを通した文字を使う。
// (チャット画面は、全文のまま見せる。根拠をたどれるように)
// 取り除くもの:
//  - 出典の見出しの行(「出典:」「参考:」「参照」「ソース」「Sources:」など)と、その下に続く箇条書き・URL だけの行
//  - URL そのもの(括弧・山括弧で囲まれていれば、括弧ごと)。「[名前](URL)」は、名前だけを残す(文が崩れないように)
//  - 脚注の印([1]・[^1]・(出典: …))
// 届いている途中の文字にも使う(書きかけの URL や「[名前](」も落とす)。

const HEADING = /^\s*(?:[#>*\-\s]*)(?:出典|出所|参考(?:文献|資料|リンク|URL)?|参照(?:元)?|引用元|情報源|根拠(?:資料)?|ソース|リンク|sources?|references?|citations?)\s*(?:[:：]\s*(.*))?$/i;
const URL_RE = /https?:\/\/[^\s)）」』>＞]*/g;

// 出典の見出しの下に続く行(箇条書き・番号・URL を含む行・空行)か
function isSourceListLine(line: string): boolean {
  const t = line.trim();
  if (t === "") return true;
  if (/^(?:[-*・•●◦]|\d+[.)．、]|\[\d+\])\s*/.test(t)) return true;
  return /https?:\/\//i.test(t);
}

export function stripSources(text: string): string {
  const lines = text.split("\n");
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = HEADING.exec(line);
    // 見出しだけの行、または「出典: URL…」のように、見出しの後ろが URL・箇条書きだけの行
    if (m !== null && (m[1] === undefined || m[1].trim() === "" || isSourceListLine(m[1]))) {
      while (i + 1 < lines.length && isSourceListLine(lines[i + 1]!)) i++; // 下に続く一覧も、まとめて落とす
      continue;
    }
    kept.push(line);
  }
  return kept
    .join("\n")
    .replace(/\[([^\]\n]*)\]\(\s*https?:\/\/[^)\n]*\)/g, "$1") // [名前](URL) → 名前
    .replace(/\[([^\]\n]*)\]\(\s*https?:\/\/[^)\n]*$/g, "$1") // 書きかけ(閉じ括弧がまだ)
    .replace(/[(（<＜「『]\s*https?:\/\/[^\s)）>＞」』]*\s*[)）>＞」』]?/g, "") // (URL)・<URL>
    .replace(URL_RE, "")
    .replace(/\[\^?\d+\]/g, "") // 脚注の印
    .replace(/[(（]\s*(?:出典|参考|参照|ソース|source)\s*[:：][^)）\n]*[)）]/gi, "") // (出典: …)
    .replace(/[ \t　]+([、。!?!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}
