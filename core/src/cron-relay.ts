// Hermes の cron ジョブ(朝の一言など)の結果を、お嬢様の発言として画面へ流す。
// cron の出力は、Hermes が「出力フォルダ/ジョブ名札/日時.md」に書く。その「## Response」の本文が、お嬢様の言葉。
// コアは、そのフォルダを読み取り専用で見せてもらい、新しいファイルが現れたら中身を /chat/stream へ流す。
// 起動時にすでにあるファイルは「流し済み」とする(再起動のたびに、古い言葉を言い直さないため)。
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ChatEvent } from "./chat-stream.ts";
import type { Timers } from "./driver.ts";

export const CRON_SCAN_INTERVAL_MS = 15_000;
// 1回だけ動くタイマー。tick が終わるたびに次を置くので、くり返し型(setInterval)だと、毎回タイマーが増え続ける。
export const ONE_SHOT_TIMERS: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as NodeJS.Timeout),
};
// 書き込み途中のファイルを読まないための待ち。これより新しいファイルは、次の確認まで待つ。
export const CRON_SETTLE_MS = 3_000;
// 「何も言うことがない」の合図(Hermes の約束)。流さない。
const SILENT = "[SILENT]";

// ファイルの全文から、お嬢様の言葉を取り出す。取り出せない(失敗の記録など)・言うことが無いときは null。
export function extractResponse(markdown: string): string | null {
  const m = /^## Response\s*\n([\s\S]*)$/m.exec(markdown);
  if (!m) return null;
  const text = m[1]!.trim();
  if (text === "" || text === SILENT || text.startsWith("[CRON_FAILURE]")) return null;
  return text;
}

export function createCronRelay(deps: {
  dir: string; // cron の出力フォルダ(ジョブごとの小フォルダが並ぶ)
  publish: (e: ChatEvent) => void;
  canSpeak?: () => boolean; // いま画面へ流してよいか(ふつうの会話の返事の途中では流さない)
  now?: () => number;
  timers?: Timers; // set は「1回だけ動く」タイマー(tick が毎回、次を置き直す)
  intervalMs?: number;
  log?: (m: string) => void;
}) {
  const now = deps.now ?? Date.now;
  const timers = deps.timers ?? ONE_SHOT_TIMERS;
  const log = deps.log ?? (() => {});
  const seen = new Set<string>();
  let primed = false;
  let timer: unknown = null;
  let stopped = false;
  let scanning = false;

  async function listFiles(): Promise<string[]> {
    const out: string[] = [];
    let jobs: string[];
    try {
      jobs = await readdir(deps.dir);
    } catch {
      return out; // フォルダがまだ無い・見えない
    }
    for (const job of jobs) {
      let names: string[];
      try {
        names = await readdir(join(deps.dir, job));
      } catch {
        continue;
      }
      for (const n of names) if (n.endsWith(".md")) out.push(join(deps.dir, job, n));
    }
    return out.sort(); // 名前に日時が入っているので、古い順
  }

  // 1回の確認。新しいファイルを古い順に、1つずつ流す。
  async function scan(): Promise<void> {
    if (scanning || stopped) return;
    scanning = true;
    try {
      const files = await listFiles();
      if (!primed) {
        for (const f of files) seen.add(f);
        primed = true;
        return;
      }
      for (const f of files) {
        if (seen.has(f) || stopped) continue;
        if (deps.canSpeak && !deps.canSpeak()) return; // 会話の返事の最中。次の確認で流す(順番を保つ)
        let st;
        try {
          st = await stat(f);
        } catch {
          continue;
        }
        if (now() - st.mtimeMs < CRON_SETTLE_MS) return; // 書き込み途中かもしれない。次に回す
        let text: string | null;
        try {
          text = extractResponse(await readFile(f, "utf8"));
        } catch {
          continue;
        }
        seen.add(f);
        if (text === null) {
          log("cron: 言葉の無い結果(失敗・何も言うことがない)のため、流しません");
          continue;
        }
        log(`cron: 朝などの定期の言葉を流します(${text.length}字)`); // 本文はログに出さない
        deps.publish({ type: "speech.delta", text });
        deps.publish({ type: "speech.final" });
      }
    } catch (e) {
      log(`cron: 確認で失敗: ${(e as Error).message}`);
    } finally {
      scanning = false;
    }
  }

  function tick() {
    if (stopped) return;
    void scan().finally(() => {
      if (!stopped) timer = timers.set(tick, deps.intervalMs ?? CRON_SCAN_INTERVAL_MS);
    });
  }

  return {
    scan, // 試験用にも公開する
    start() {
      if (timer !== null || stopped) return;
      timer = timers.set(tick, 0);
    },
    stop() {
      stopped = true;
      if (timer !== null) timers.clear(timer);
      timer = null;
    },
  };
}
