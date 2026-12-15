// 声の合成(声の箱 tts-server.ts への中継)。画面から文字を受け取り、音(wav)を返す。
// CPU の推論は遅い(短い一言でも数秒〜十数秒)ので、(1) 同時には1つだけ合成する (2) 同じ文字は覚えておく (3) 長い文は切り詰める。
import { createHash } from "node:crypto";

export const MAX_TTS_BODY_BYTES = 8 * 1024;
export const MAX_TTS_CHARS = 200; // 読み上げる長さの上限(字)。超えた分は読まない(吹き出しも長くて 3 行)
const CACHE_MAX = 32;

export type TtsDeps = {
  baseUrl: string;
  instructions?: string; // 話し方の指示(参照音声なしで、声の調子を決める)
  fetch?: typeof fetch;
  timeoutMs?: number; // 1回の合成の待ち時間の上限
  log?: (m: string) => void;
};

export type TtsResult =
  | { status: 200; audio: Buffer; contentType: string }
  | { status: 400 | 405 | 413 | 502 | 504 };

// 読み上げ用に整える: 記号・URL・コード片を落とし、空白をつめ、長ければ文の切れ目で切る。
export function speakable(raw: string): string {
  const t = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[`*_#>~|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length <= MAX_TTS_CHARS) return t;
  const cut = t.slice(0, MAX_TTS_CHARS);
  const end = Math.max(cut.lastIndexOf("。"), cut.lastIndexOf("!"), cut.lastIndexOf("?"), cut.lastIndexOf("!"), cut.lastIndexOf("?"));
  return end > 20 ? cut.slice(0, end + 1) : cut;
}

export function createTts(deps: TtsDeps) {
  const doFetch = deps.fetch ?? fetch;
  const log = deps.log ?? (() => {});
  const cache = new Map<string, Buffer>(); // 挿入順 = 古い順(LRU のかわり)
  const inflight = new Map<string, Promise<TtsResult>>(); // 同じ文字の合成は、1回にまとめる
  let chain: Promise<unknown> = Promise.resolve(); // 合成は順に1つずつ(CPU を独り占めされないよう)

  async function synth(text: string): Promise<TtsResult> {
    const body: Record<string, unknown> = { text };
    if (deps.instructions) body.instructions = deps.instructions;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), deps.timeoutMs ?? 120_000);
    try {
      const res = await doFetch(`${deps.baseUrl}/synth`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: ac.signal,
      });
      if (!res.ok) {
        log(`tts: 合成が ${res.status} で失敗`);
        return { status: 502 };
      }
      return { status: 200, audio: Buffer.from(await res.arrayBuffer()), contentType: "audio/wav" };
    } catch (e) {
      if (ac.signal.aborted) {
        log("tts: 合成が時間切れ");
        return { status: 504 };
      }
      log(`tts: 合成で失敗: ${(e as Error).message}`);
      return { status: 502 };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async handle(req: { method: string | undefined; body: Buffer }): Promise<TtsResult> {
      if (req.method !== "POST") return { status: 405 };
      if (req.body.length > MAX_TTS_BODY_BYTES) return { status: 413 };
      let text: string;
      try {
        const json = JSON.parse(req.body.toString("utf8")) as unknown;
        const t = typeof json === "object" && json !== null ? (json as Record<string, unknown>).text : undefined;
        if (typeof t !== "string") return { status: 400 };
        text = speakable(t);
      } catch {
        return { status: 400 };
      }
      if (text === "") return { status: 400 };
      const key = createHash("sha256").update(text).digest("hex");
      const hit = cache.get(key);
      if (hit) {
        cache.delete(key);
        cache.set(key, hit);
        return { status: 200, audio: hit, contentType: "audio/wav" };
      }
      let p = inflight.get(key);
      if (!p) {
        p = chain.then(() => synth(text)).then((r) => {
          if (r.status === 200) {
            cache.set(key, r.audio);
            if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
          }
          return r;
        }).finally(() => inflight.delete(key));
        inflight.set(key, p);
        chain = p.catch(() => {});
      }
      return p;
    },
  };
}
