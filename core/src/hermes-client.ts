// Hermes との通信。いまは run の開始(POST /v1/runs)だけ。返事の受信(/v1/runs/{id}/events)は 3-5 で足す。
// fetch・待つ処理・Idempotency-Key の作り方は外から渡せる(通信を立てずに試験できる)。
// 鍵と発言の本文は、ログにも結果にも出さない。失敗の詳細は、状態コードとエラーの種類(code)だけ。
import { randomUUID } from "node:crypto";
import { createSseParser } from "./sse-parse.ts";

export const START_TIMEOUT_MS = 15_000; // 受け付けの返事だけを待つ通信なので、短くてよい
export const MAX_RETRY_WAIT_MS = 10_000; // Hermes が長く待てと言っても、ここまでしか待たない
export const DEFAULT_RETRY_WAIT_MS = 1_000; // Retry-After が無い・読めないとき
export const IDLE_TIMEOUT_MS = 30_000; // 返事の流れで、何も(生存確認も)来ない時間の上限。Hermes は10秒ごとに生存確認を送る

// Hermes の run の流れから届く1件。種類は中身の event 欄に入っている(SSE の event 行は使われない)。
export type HermesRunEvent = { event: string; [field: string]: unknown };
export type FollowResult =
  | { ok: true } // 流れが最後まで読めて、Hermes 側から閉じた(終わりの印が来たかは、受け取り側が見る)
  | { ok: false; reason: "network" | "rejected" | "idle-timeout" | "aborted"; status?: number };

export type RunStartFailure = "auth" | "rejected" | "unavailable" | "network" | "bad-response";
export type StartRunResult =
  | { ok: true; runId: string }
  | { ok: false; reason: RunStartFailure; status?: number; code?: string };

export function createHermesClient(deps: {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  newKey?: () => string; // Idempotency-Key(発言ごとに新しい値)
  timeoutMs?: number;
  idleMs?: number; // 返事の流れの、無通信の上限
  log?: (m: string) => void;
}) {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const newKey = deps.newKey ?? (() => `desuwa-run-${randomUUID()}`);
  const timeoutMs = deps.timeoutMs ?? START_TIMEOUT_MS;
  const idleMs = deps.idleMs ?? IDLE_TIMEOUT_MS;
  const log = deps.log ?? (() => {});
  const url = `${deps.baseUrl.replace(/\/+$/, "")}/v1/runs`;

  // 1回の試行。失敗は、やり直してよいもの(retry: 待ち時間)と、だめなものに分けて返す。
  type Attempt = { done: StartRunResult; retryAfterMs?: number };
  async function attempt(body: string, key: string): Promise<Attempt> {
    let res: Response;
    try {
      res = await doFetch(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${deps.apiKey}`,
          "content-type": "application/json",
          "idempotency-key": key,
        },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { done: { ok: false, reason: "network" }, retryAfterMs: DEFAULT_RETRY_WAIT_MS };
    }

    if (res.status === 202) {
      try {
        const json = (await res.json()) as { run_id?: unknown };
        if (typeof json.run_id === "string" && json.run_id !== "") return { done: { ok: true, runId: json.run_id } };
      } catch { /* 下で bad-response */ }
      return { done: { ok: false, reason: "bad-response", status: 202 } };
    }

    const code = await errorCode(res);
    const status = res.status;
    if (status === 503) {
      const raw = res.headers.get("retry-after");
      const sec = raw !== null && /^\d+$/.test(raw.trim()) ? Number(raw) : NaN; // 秒の数字だけ読む(日付の形は読まない)
      const waitMs = Number.isFinite(sec) ? Math.min(sec * 1000, MAX_RETRY_WAIT_MS) : DEFAULT_RETRY_WAIT_MS;
      return { done: { ok: false, reason: "unavailable", status, code }, retryAfterMs: waitMs };
    }
    if (status === 401 || status === 403) return { done: { ok: false, reason: "auth", status, code } };
    return { done: { ok: false, reason: "rejected", status, code } };
  }

  // 返事の流れを読む。届いた1件ごとに onEvent を呼ぶ。読めないもの(壊れた JSON など)は読み飛ばす。
  // この関数は投げない。流れが閉じたとき、または失敗したときに、結果を返す。
  // signal: 呼ぶ側から読むのをやめさせる口(返事が長すぎるときの打ち切り用)。止めると reason: "aborted"。
  async function followRun(runId: string, onEvent: (e: HermesRunEvent) => void, signal?: AbortSignal): Promise<FollowResult> {
    const controller = new AbortController();
    let idle = false;
    const onOuterAbort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    else signal?.addEventListener("abort", onOuterAbort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { idle = true; controller.abort(); }, idleMs);
    };
    arm();
    try {
      const res = await doFetch(`${url}/${encodeURIComponent(runId)}/events`, {
        method: "GET",
        headers: { authorization: `Bearer ${deps.apiKey}`, accept: "text/event-stream" },
        signal: controller.signal,
      });
      if (res.status !== 200 || res.body === null) {
        await res.body?.cancel().catch(() => {});
        log(`hermes: 返事の流れを開けませんでした(${res.status})`);
        return { ok: false, reason: "rejected", status: res.status };
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const parser = createSseParser();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return { ok: true };
          arm(); // 生存確認(コメント行)が届いても、ここで数え直される
          for (const ev of parser.push(decoder.decode(value, { stream: true }))) {
            let json: unknown;
            try { json = JSON.parse(ev.data); } catch { continue; }
            if (typeof json !== "object" || json === null || typeof (json as { event?: unknown }).event !== "string") continue;
            try { onEvent(json as HermesRunEvent); } catch (e) { log(`hermes: 返事の受け渡しで失敗: ${(e as Error).message}`); }
          }
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
    } catch {
      const reason = idle ? "idle-timeout" : signal?.aborted ? "aborted" : "network";
      log(`hermes: 返事の流れが途切れました(${reason})`);
      return { ok: false, reason };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onOuterAbort);
    }
  }

  return {
    followRun,
    // run を始める。やり直しは1回だけ(503 と、つながらない場合)。やり直しも同じ Idempotency-Key で、二重には頼まれない。
    // この関数は投げない。結果を返す。
    async startRun(args: { input: string; sessionId: string }): Promise<StartRunResult> {
      const body = JSON.stringify({ input: args.input, session_id: args.sessionId });
      const key = newKey();
      const first = await attempt(body, key);
      if (first.done.ok || first.retryAfterMs === undefined) return report(first.done);
      await sleep(first.retryAfterMs);
      const second = await attempt(body, key);
      return report(second.done);
    },
  };

  function report(r: StartRunResult): StartRunResult {
    if (!r.ok) log(`hermes: run を始められませんでした(${r.reason}${r.status ? ` ${r.status}` : ""}${r.code ? ` ${r.code}` : ""})`);
    return r;
  }
}

// エラーの本文から、種類(code)だけを取り出す。読めなければ undefined。文面(message)は使わない。
async function errorCode(res: Response): Promise<string | undefined> {
  try {
    const json = (await res.json()) as { error?: { code?: unknown } };
    return typeof json.error?.code === "string" ? json.error.code : undefined;
  } catch {
    return undefined;
  }
}
