// /chat(GUI → コア)の受け口の中身。通信から切り離してあるので、サーバーを立てずに試験できる。
// 発言は「部品の並び」で受ける。いまは文字の部品がちょうど1つだけ。画像などは、あとから足せる形にしてある。
// 知らない部品・余計な項目は、黙って捨てずに断る(厳しく検査しておけば、あとで足すときに迷わない)。

// 1回の発言の長さの上限。Hermes が黙って切り捨てる境目(65,536字)に合わせてある。
// 「字」は Unicode の1文字(絵文字も1字)。Hermes(Python)の数え方と同じ。
export const DEFAULT_MAX_CHARS = 65_536;
// 通信量の上限。文字数の検査より前に、異常に大きい通信を止める安全網。
// 4バイト文字で上限いっぱい+JSON のエスケープを入れても、正しい発言を巻き込まない大きさ。
export const MAX_CHAT_BODY_BYTES = 512 * 1024;

export type ChatPart = { type: "text"; text: string };
export type ChatMessage = { parts: [ChatPart] };

export type ChatRequest = { method: string | undefined; body: Buffer };
export type ChatResult = { status: 202 | 400 | 405 | 413 | 500 };

// Unicode の1文字ずつで数える(JavaScript の length は絵文字を2と数えるので使わない)。
export function countChars(text: string): number {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

export function createChatHandler(deps: {
  onMessage: (message: ChatMessage) => void;
  maxChars?: number;
  log?: (m: string) => void;
}) {
  const maxChars = deps.maxChars ?? DEFAULT_MAX_CHARS;
  const log = deps.log ?? (() => {});
  const isObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const onlyKeys = (o: Record<string, unknown>, keys: string[]) => {
    const own = Object.keys(o);
    return own.length === keys.length && keys.every((k) => k in o);
  };

  return {
    // GUI へ配る上限。GUI は自分では数字を持たず、これを読む。
    limits: () => ({ maxChars }),

    handle(req: ChatRequest): ChatResult {
      if (req.method !== "POST") return { status: 405 };
      if (req.body.length > MAX_CHAT_BODY_BYTES) return { status: 413 };
      let json: unknown;
      try {
        json = JSON.parse(req.body.toString("utf8"));
      } catch {
        return { status: 400 };
      }
      if (!isObject(json) || !onlyKeys(json, ["parts"])) return { status: 400 };
      const parts = json.parts;
      if (!Array.isArray(parts) || parts.length !== 1) return { status: 400 };
      const part = parts[0] as unknown;
      if (!isObject(part) || !onlyKeys(part, ["type", "text"]) || part.type !== "text") return { status: 400 };
      const text = part.text;
      if (typeof text !== "string" || text.trim() === "") return { status: 400 };
      // 長さ(JavaScript の length は、数え方によらず「字数以上」なので、足りていれば数えずに通せる)
      if (text.length > maxChars && countChars(text) > maxChars) return { status: 413 };
      try {
        deps.onMessage({ parts: [{ type: "text", text }] });
      } catch (e) {
        log(`chat: 発言の受け渡しで失敗: ${(e as Error).message}`);
        return { status: 500 };
      }
      return { status: 202 };
    },
  };
}
