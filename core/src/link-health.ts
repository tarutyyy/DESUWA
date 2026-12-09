// 回線の調子(Hermes とモデルへのつながり)。画面の「居眠り」の条件の1つ。エンジンの状態ではない。
// 不調の見つけ方は2通り: ①Hermes の /health の定期の確認(2回続けて失敗で不調) ②返事の終わり方(失敗系で不調、完了で回復)。
// モデルの不調は、話しかけられたときの返事でしか分からない(確かめるだけでモデルを呼ぶと、使用量の枠を使うため、定期の確認はしない)。
// 返事の失敗による不調は、次の返事が成功するか、ttlMs(既定 5 分)たてば、回復と見なす(話しかけられない限り確かめようがないため)。
import type { Timers } from "./driver.ts";
import type { ReplyOutcome } from "./reply-relay.ts";

export type LinkStatus = "ok" | "degraded";
export const HEALTH_FAILS_TO_DEGRADE = 2; // /health がこの回数続けて失敗したら不調
export const REPLY_FAILURE_TTL_MS = 5 * 60_000; // 返事の失敗による不調が続く長さ(仮の値。動かしながら決める)

// 不調の印になる返事の終わり方。cancelled / interrupted は、不調ではない(止めた・割り込まれた)ので、どちらにも数えない。
const FAILING: ReadonlySet<ReplyOutcome> = new Set<ReplyOutcome>(["not-started", "failed", "lost", "timeout"]);

const REAL_ONCE: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as NodeJS.Timeout) };

export function createLinkHealth(deps: {
  timers?: Timers; // 1回だけ動くタイマー(返事の失敗の期限用)
  ttlMs?: number;
  failsToDegrade?: number;
  log?: (m: string) => void;
}) {
  const timers = deps.timers ?? REAL_ONCE;
  const ttlMs = deps.ttlMs ?? REPLY_FAILURE_TTL_MS;
  const failsToDegrade = deps.failsToDegrade ?? HEALTH_FAILS_TO_DEGRADE;
  const log = deps.log ?? (() => {});
  const listeners = new Set<(s: LinkStatus) => void>();
  let healthFails = 0;
  let replyFailed = false;
  let expiry: unknown = null;
  let last: LinkStatus = "ok";

  const status = (): LinkStatus => (healthFails >= failsToDegrade || replyFailed ? "degraded" : "ok");
  function settle() {
    const s = status();
    if (s === last) return;
    last = s;
    log(`link: ${s === "degraded" ? "不調" : "回復"}(Hermes の確認の失敗 ${healthFails} 回続き、返事の失敗 ${replyFailed ? "あり" : "なし"})`);
    for (const l of [...listeners]) {
      try { l(s); } catch (e) { log(`link: 聞き手で失敗: ${(e as Error).message}`); }
    }
  }
  function clearExpiry() {
    if (expiry !== null) timers.clear(expiry);
    expiry = null;
  }

  return {
    current: status,
    subscribe(l: (s: LinkStatus) => void): () => void {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    // Hermes の /health の結果を1回分。成功で数え直す。
    reportHealth(ok: boolean) {
      healthFails = ok ? 0 : healthFails + 1;
      settle();
    },
    // 返事が1つ終わったとき。失敗系なら不調(期限つき)、完了なら回復。ほかは何もしない。
    reportReply(outcome: ReplyOutcome) {
      if (outcome === "completed") {
        replyFailed = false;
        clearExpiry();
      } else if (FAILING.has(outcome)) {
        replyFailed = true;
        clearExpiry(); // 新しい失敗で、期限を数え直す
        expiry = timers.set(() => { expiry = null; replyFailed = false; settle(); }, ttlMs);
      } else {
        return;
      }
      settle();
    },
    stop() {
      clearExpiry();
      listeners.clear();
    },
  };
}
