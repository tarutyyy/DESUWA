// 受信箱: 会話の本文を、期限つきで、コアの中(SQLite)に保存する。
// 目的は2つ。画面が見ていない間のお嬢様の言葉を、あとで読めるようにすること。画面を開き直しても、履歴が戻ること。
// 守ること:
//   - 保存に失敗しても、会話は止めない(どの関数も投げない。失敗は null で返す)。
//   - 本文は、ログに出さない。
//   - 期限を過ぎたものは、未読でも消す。
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Timers } from "./driver.ts";
import { REAL_TIMERS } from "./sse-channel.ts";

export const DEFAULT_RETENTION_DAYS = 30;
export const DEFAULT_PAGE = 50;
export const MAX_PAGE = 100;
export const MAX_READ_BODY_BYTES = 1024;
const DAY_MS = 24 * 60 * 60_000;

export type InboxEntry = {
  who: "me" | "ojo"; // me = 旦那様、ojo = お嬢様(画面の吹き出しと同じ呼び方)
  kind: "chat" | "cron"; // cron = 朝の一言などの、定期の言葉
  text: string;
  status: "done" | "failed"; // failed = 返事が途中で終わった(届いたところまで)
  at?: number; // 言葉ができた時刻。省くと、いま
  source?: string; // 定期の言葉の、元のファイル名。同じ名前のものは、2度は入らない
};
export type InboxMessage = Omit<InboxEntry, "source"> & { id: number; at: number };
export type InboxPage = {
  messages: InboxMessage[]; // 古い順
  hasMore: boolean; // これより前が、まだあるか
  unread: number;
  firstUnreadId: number | null;
};

// 未読に数えるもの。言葉の無い失敗は、数えない(読むものが無いため)。
const UNREAD = "who = 'ojo' AND text <> '' AND id > (SELECT read_up_to FROM marker)";

function open(path: string, now: number): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // secure_delete: 期限で消した本文を、ファイルの空き領域に残さない。
  // AUTOINCREMENT: 全部消えたあとも、番号を使い回さない(使い回すと、新しい言葉が「既読」になる)。
  // source: 定期の言葉の元のファイル名。同じものを2度入れないための印。
  // cron_since: 受信箱をはじめて作った時刻。それより前の定期の言葉は、流し済みとして扱う(古い言葉があふれないように)。
  db.exec(`
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      who TEXT NOT NULL,
      kind TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL,
      source TEXT UNIQUE
    );
    CREATE INDEX IF NOT EXISTS messages_at ON messages (at);
    CREATE TABLE IF NOT EXISTS marker (one INTEGER PRIMARY KEY CHECK (one = 1), read_up_to INTEGER NOT NULL);
    INSERT OR IGNORE INTO marker VALUES (1, 0);
    CREATE TABLE IF NOT EXISTS cron_since (one INTEGER PRIMARY KEY CHECK (one = 1), at INTEGER NOT NULL);
  `);
  db.prepare("INSERT OR IGNORE INTO cron_since VALUES (1, ?)").run(now);
  return db;
}

export function createInbox(deps: {
  path: string;
  retentionDays?: number;
  now?: () => number;
  timers?: Timers; // set は「一定間隔で繰り返す」タイマー
  log?: (m: string) => void;
}) {
  const now = deps.now ?? Date.now;
  const timers = deps.timers ?? REAL_TIMERS;
  const log = deps.log ?? (() => {});
  const retentionDays = deps.retentionDays ?? DEFAULT_RETENTION_DAYS;
  if (!Number.isInteger(retentionDays) || retentionDays < 1) throw new Error("受信箱の保存日数は、1 以上の整数にしてください");

  function attempt<T>(what: string, fn: () => T): T | null {
    try {
      return fn();
    } catch (e) {
      log(`inbox: ${what}で失敗: ${(e as Error).message}`);
      return null;
    }
  }

  let db = attempt("開く処理", () => open(deps.path, now()));
  if (db === null) log("inbox: 保存せずに動きます");
  const use = <T>(what: string, fn: (db: DatabaseSync) => T): T | null => {
    const d = db;
    return d === null ? null : attempt(what, () => fn(d));
  };

  const oldest = () => now() - retentionDays * DAY_MS; // これより前のものは、期限切れ

  function purge() {
    use("期限切れの削除", (d) => {
      const { changes } = d.prepare("DELETE FROM messages WHERE at < ?").run(oldest());
      if (Number(changes) > 0) log(`inbox: ${retentionDays} 日を過ぎた ${changes} 件を消しました`);
    });
  }
  purge();
  const timer = db === null ? null : timers.set(purge, DAY_MS);

  return {
    // 1件入れて、番号を返す。入れられなければ null。
    add: (e: InboxEntry): number | null =>
      use("保存", (d) =>
        Number(d.prepare("INSERT INTO messages (at, who, kind, text, status, source) VALUES (?, ?, ?, ?, ?, ?)").run(e.at ?? now(), e.who, e.kind, e.text, e.status, e.source ?? null).lastInsertRowid)),

    // その定期の言葉を、これから入れるべきか(まだ無く、期限内で、受信箱を作ったあとのもの)。分からなければ null。
    // 期限で消した言葉は、元のファイルが残っていても、同じ期限でここで断るので、よみがえらない。
    wants: (source: string, at: number): boolean | null =>
      use("定期の言葉の照合", (d) =>
        at >= oldest() &&
        at >= (d.prepare("SELECT at FROM cron_since").get() as { at: number }).at &&
        d.prepare("SELECT 1 FROM messages WHERE source = ?").get(source) === undefined),

    // before より前の、新しいほうから limit 件。before を省くと、いちばん新しいところから。
    page: (before: number | null, limit: number): InboxPage | null =>
      use("読み出し", (d) => {
        const rows = d
          .prepare("SELECT id, at, who, kind, text, status FROM messages WHERE id < ? ORDER BY id DESC LIMIT ?")
          .all(before ?? Number.MAX_SAFE_INTEGER, limit + 1) as unknown as InboxMessage[];
        const u = d.prepare(`SELECT count(*) AS n, min(id) AS first FROM messages WHERE ${UNREAD}`).get() as { n: number; first: number | null };
        return {
          messages: rows.slice(0, limit).reverse().map((r) => ({ ...r })),
          hasMore: rows.length > limit,
          unread: u.n,
          firstUnreadId: u.first,
        };
      }),

    // ここまで読んだ。後戻りはしない。まだ無い番号を言われても、いまある最後までにとどめる。残りの未読の数を返す。
    markRead: (upTo: number): number | null =>
      use("既読の記録", (d) => {
        d.prepare("UPDATE marker SET read_up_to = max(read_up_to, min(?, (SELECT coalesce(max(id), 0) FROM messages)))").run(upTo);
        return (d.prepare(`SELECT count(*) AS n FROM messages WHERE ${UNREAD}`).get() as { n: number }).n;
      }),

    close() {
      if (timer !== null) timers.clear(timer);
      use("閉じる処理", (d) => d.close());
      db = null;
    },
  };
}
export type Inbox = ReturnType<typeof createInbox>;

// GET /inbox の問い合わせを読む。形が違えば null(400 にする)。
export function parsePageQuery(q: URLSearchParams): { before: number | null; limit: number } | null {
  const num = (name: string): number | null | undefined => {
    const v = q.get(name);
    if (v === null) return undefined;
    const n = /^[1-9][0-9]*$/.test(v) ? Number(v) : NaN;
    return Number.isSafeInteger(n) ? n : null;
  };
  const before = num("before");
  const limit = num("limit");
  if (before === null || limit === null) return null;
  return { before: before ?? null, limit: Math.min(limit ?? DEFAULT_PAGE, MAX_PAGE) };
}

// POST /inbox/read の本文 { "upTo": 番号 } を読む。形が違えば null。
export function parseReadBody(body: Buffer): number | null {
  let v: unknown;
  try { v = JSON.parse(body.toString("utf8")); } catch { return null; }
  if (typeof v !== "object" || v === null || Array.isArray(v) || Object.keys(v).length !== 1) return null;
  const { upTo } = v as Record<string, unknown>;
  return typeof upTo === "number" && Number.isSafeInteger(upTo) && upTo >= 1 ? upTo : null;
}
