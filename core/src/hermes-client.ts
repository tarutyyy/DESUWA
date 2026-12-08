// Hermes との通信。いまは run の開始(POST /v1/runs)だけ。返事の受信(/v1/runs/{id}/events)は 3-5 で足す。
// fetch・待つ処理・Idempotency-Key の作り方は外から渡せる(通信を立てずに試験できる)。
// 鍵と発言の本文は、ログにも結果にも出さない。失敗の詳細は、状態コードとエラーの種類(code)だけ。
import { randomUUID } from "node:crypto";

export const START_TIMEOUT_MS = 15_000; // 受け付けの返事だけを待つ通信なので、短くてよい
export const MAX_RETRY_WAIT_MS = 10_000; // Hermes が長く待てと言っても、ここまでしか待たない
export const DEFAULT_RETRY_WAIT_MS = 1_000; // Retry-After が無い・読めないとき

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
  log?: (m: string) => void;
}) {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const newKey = deps.newKey ?? (() => `desuwa-run-${randomUUID()}`);
  const timeoutMs = deps.timeoutMs ?? START_TIMEOUT_MS;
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

  return {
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
