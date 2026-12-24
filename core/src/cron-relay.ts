// Hermes の cron ジョブ(朝の一言など)の結果を、お嬢様の発言として画面へ流す。
// cron の出力は、Hermes が「出力フォルダ/ジョブ名札/日時.md」に書く。その「## Response」の本文が、お嬢様の言葉。
// コアは、そのフォルダを読み取り専用で見せてもらい、新しいファイルが現れたら中身を /chat/stream へ流す。
// コアが止まっている間にできたファイル(取りこぼし)は、受信箱へ入れるだけで、画面へは流さない(古い言葉を、いまの言葉のように言わないため)。
// 受信箱が無いときは、起動時にすでにあるファイルを「流し済み」とする。
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { ChatEvent } from "./chat-stream.ts";
import type { Timers } from "./driver.ts";
import type { Inbox } from "./inbox.ts";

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
  inbox?: Pick<Inbox, "wants" | "add">; // 指定すると、流す前に受信箱へ入れる。取りこぼしも拾う
  canSpeak?: () => boolean; // いま画面へ流してよいか(ふつうの会話の返事の途中では流さない)
  now?: () => number;
  timers?: Timers; // set は「1回だけ動く」タイマー(tick が毎回、次を置き直す)
  intervalMs?: number;
  log?: (m: string) => void;
}) {
  const now = deps.now ?? Date.now;
  const timers = deps.timers ?? ONE_SHOT_TIMERS;
  const log = deps.log ?? (() => {});
  const inbox = deps.inbox;
  const startedAt = now(); // これより前にできたファイルは、取りこぼし
  const seen = new Set<string>();
  let primed = inbox !== undefined; // 受信箱があれば、流し済みかどうかは受信箱が知っている
  let timer: unknown = null;
  let stopped = false;
  let scanning = false;

  // 「ジョブ名札/日時.md」の並び。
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
      for (const n of names) if (n.endsWith(".md")) out.push(join(job, n));
    }
    // ファイル名が日時なので、ジョブをまたいで古い順になる
    return out.sort((a, b) => (basename(a) < basename(b) ? -1 : basename(a) > basename(b) ? 1 : a < b ? -1 : 1));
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
          st = await stat(join(deps.dir, f));
        } catch {
          continue;
        }
        if (now() - st.mtimeMs < CRON_SETTLE_MS) return; // 書き込み途中かもしれない。次に回す
        const at = Math.floor(st.mtimeMs);
        const late = inbox !== undefined && at < startedAt;
        const wanted = inbox?.wants(f, at) ?? null;
        // 入れ済み・期限切れなら終わり。取りこぼしは、受信箱に確かめられないときも流さない(次の起動で、また拾う)。
        if (wanted === false || (late && wanted === null)) {
          seen.add(f);
          continue;
        }
        let text: string | null;
        try {
          text = extractResponse(await readFile(join(deps.dir, f), "utf8"));
        } catch {
          continue;
        }
        seen.add(f);
        if (text === null) {
          if (!late) log("cron: 言葉の無い結果(失敗・何も言うことがない)のため、流しません");
          continue;
        }
        if (stopped) return; // 読んでいる間に止められた。入れずに、次の起動で拾う
        const id = inbox?.add({ who: "ojo", kind: "cron", text, status: "done", at, source: f }) ?? null;
        if (late) {
          if (id !== null) log(`cron: 止まっている間の定期の言葉を、受信箱へ入れました(${text.length}字)`);
          continue;
        }
        log(`cron: 朝などの定期の言葉を流します(${text.length}字)`); // 本文はログに出さない
        deps.publish({ type: "speech.delta", text });
        deps.publish(id === null ? { type: "speech.final" } : { type: "speech.final", id });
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
