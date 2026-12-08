// 終わりの定型文の判定。エンジンの外の部品: コアが発言を通し、結果を user.sent の farewell に入れる。
// 発言は、ここで比べるあいだだけ使い、どこにも残さない。

// 比べる前に揃える: 全角半角、英字の大小、空白と句読点・記号、カタカナとひらがな。
export function normalizeForFarewell(text: string): string {
  return text
    .normalize("NFKC") // 全角英数・半角カナなどをそろえる
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, "") // 空白・句読点・記号を除く
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)); // カタカナ → ひらがな
}

// 揃えたあと、定型文のどれかと完全に一致するか。「含む」では判定しない。
export function isFarewell(text: string, phrases: readonly string[]): boolean {
  const t = normalizeForFarewell(text);
  if (t === "") return false;
  return phrases.some((p) => normalizeForFarewell(p) === t);
}
