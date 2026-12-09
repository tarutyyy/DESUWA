// 試験専用: 小さな偽の Hermes サーバー(本物の通信。自分のパソコンの中の、空いている口だけを使う)。
// Docker は要らない。本物の Hermes v0.23.6 の決まり(gateway/platforms/api_server_runs.py)に合わせてある:
//   POST /v1/runs            鍵(Bearer)が違えば 401。Idempotency-Key は、1〜255字の見える ASCII(空は可)。
//                            同じキーで同じ内容なら、同じ run を返す(replayed: true)。内容が違えば 409。
//                            input が文字列でなければ 400。受け付けたら 202 {run_id, status, replayed}。
//   GET /v1/runs/{id}/events 流れは「: open」で始まる。各イベントは「id: <seq>」と「data: {event, seq, …}」(event: 行は無い)。
//                            Last-Event-ID(または ?last_seq)があれば、その次の番号から送り直す。
//                            残っている最古の番号が、要求の次より先なら、番号の無い replay.truncated を先に送る。
//                            終わりの印のあとは「: stream closed」で閉じる。知らない run は 404。
// 試験は、run をあとから操る(emit・finish・cut)。台本は固定せず、操作で組み立てる。
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

const TERMINAL = new Set(["run.completed", "run.failed", "run.cancelled", "run.interrupted"]);
const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};
const errorBody = (code: string, message = code) => ({ error: { message, type: "invalid_request_error", code } });

export type StartFailure = { status: number; code?: string; retryAfter?: string };
type Sub = { res: ServerResponse; lastEventId: string | null };

export class FakeRun {
  readonly id: string;
  readonly input: string;
  readonly sessionId: string | undefined;
  terminal = false;
  readonly attachments: { lastEventId: string | null }[] = []; // 返事の流れへつながれた回数と、そのときの Last-Event-ID
  private nextSeq = 0;
  private backlog: { seq: number; event: Record<string, unknown> }[] = [];
  private subs = new Set<Sub>();
  private backlogLimit: number;
  private chunkBytes: number | null;
  constructor(id: string, input: string, sessionId: string | undefined, backlogLimit: number, chunkBytes: number | null) {
    this.id = id; this.input = input; this.sessionId = sessionId;
    this.backlogLimit = backlogLimit; this.chunkBytes = chunkBytes;
  }
  get subscribers() { return this.subs.size; }

  private frame(seq: number, event: Record<string, unknown>) {
    return `id: ${seq}\ndata: ${JSON.stringify({ ...event, seq })}\n\n`;
  }
  // 1件を、残して、つながっている全員へ送る。
  emit(fields: { event: string; [k: string]: unknown }) {
    if (this.terminal) return;
    const seq = this.nextSeq++;
    const event = { ...fields, run_id: this.id, timestamp: 0 };
    this.backlog.push({ seq, event });
    while (this.backlog.length > this.backlogLimit) this.backlog.shift();
    for (const s of this.subs) this.write(s, this.frame(seq, event));
    if (TERMINAL.has(fields.event)) {
      this.terminal = true;
      for (const s of [...this.subs]) { this.write(s, ": stream closed\n\n"); s.res.end(); this.subs.delete(s); }
    }
  }
  delta(text: string) { this.emit({ event: "message.delta", delta: text }); }
  complete(output = "") { this.emit({ event: "run.completed", output }); }
  fail() { this.emit({ event: "run.failed", error: "x" }); }
  // つながっている流れを、突然切る(ソケットごと壊す)。run は、そのまま続く。
  cut() { for (const s of [...this.subs]) { s.res.destroy(); this.subs.delete(s); } }

  private write(s: Sub, text: string) {
    if (this.chunkBytes === null) { s.res.write(text); return; }
    const bytes = Buffer.from(text); // 通信の区切りを、文字の途中にも入れる
    for (let i = 0; i < bytes.length; i += this.chunkBytes) s.res.write(bytes.subarray(i, i + this.chunkBytes));
  }

  attach(res: ServerResponse, rawLast: string | null) {
    const parsed = rawLast === null ? NaN : Number(rawLast.trim());
    const last = Number.isInteger(parsed) ? Math.max(-1, parsed) : -1;
    this.attachments.push({ lastEventId: rawLast });
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const sub: Sub = { res, lastEventId: rawLast };
    this.write(sub, ": open\n\n");
    const replay = this.backlog.filter((b) => b.seq > last);
    if (replay.length > 0 && replay[0]!.seq > last + 1) {
      const truncated: Record<string, unknown> = { event: "replay.truncated", run_id: this.id, timestamp: 0, oldest_retained_seq: replay[0]!.seq };
      if (rawLast !== null) truncated.requested_seq = last;
      this.write(sub, `data: ${JSON.stringify(truncated)}\n\n`); // 番号(seq・id)は付かない
    }
    for (const b of replay) this.write(sub, this.frame(b.seq, b.event));
    if (this.terminal) { this.write(sub, ": stream closed\n\n"); res.end(); return; }
    this.subs.add(sub);
    res.on("close", () => this.subs.delete(sub));
  }
  closeAll() { for (const s of [...this.subs]) s.res.destroy(); this.subs.clear(); }
}

export async function startFakeHermes(opts: {
  apiKey?: string;
  backlogLimit?: number; // これより古いイベントは捨てる(取りこぼしの試験用)
  chunkBytes?: number; // 流れを、このバイト数ずつに区切って送る(文字の途中の区切りの試験用)
} = {}) {
  const apiKey = opts.apiKey ?? "test-key";
  const runs: FakeRun[] = [];
  const requests: { method: string; path: string; headers: IncomingMessage["headers"] }[] = [];
  const idem = new Map<string, { fingerprint: string; run: FakeRun }>();
  const startFailures: StartFailure[] = []; // 次の受け付けに、順に返す失敗
  let dropNext = false;
  let onRun: ((run: FakeRun) => void) | null = null;
  const waiters: { n: number; resolve: (r: FakeRun) => void }[] = [];
  const sockets = new Set<import("node:net").Socket>();

  const server: Server = createServer((req, res) => {
    requests.push({ method: req.method ?? "", path: req.url ?? "", headers: req.headers });
    if (req.headers.authorization !== `Bearer ${apiKey}`) {
      json(res, 401, errorBody("gateway_auth_failed"));
      return;
    }
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "POST" && url.pathname === "/v1/runs") {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => startRun(req, res, Buffer.concat(chunks).toString("utf8")));
      return;
    }
    const m = /^\/v1\/runs\/([^/]+)\/events$/.exec(url.pathname);
    if (req.method === "GET" && m) {
      const run = runs.find((r) => r.id === decodeURIComponent(m[1]!));
      if (!run) { json(res, 404, errorBody("run_not_found")); return; }
      const raw = (req.headers["last-event-id"] as string | undefined) ?? url.searchParams.get("last_seq");
      run.attach(res, raw ?? null);
      return;
    }
    json(res, 404, errorBody("not_found"));
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });

  function startRun(req: IncomingMessage, res: ServerResponse, raw: string) {
    const failure = startFailures.shift();
    if (failure) {
      json(res, failure.status, errorBody(failure.code ?? "failed"), failure.retryAfter ? { "retry-after": failure.retryAfter } : {});
      return;
    }
    const key = String(req.headers["idempotency-key"] ?? "").trim();
    if (key.length > 255 || [...key].some((c) => c.charCodeAt(0) < 33 || c.charCodeAt(0) > 126)) {
      json(res, 400, errorBody("invalid_idempotency_key"));
      return;
    }
    let body: { input?: unknown; session_id?: unknown };
    try { body = JSON.parse(raw); } catch { json(res, 400, errorBody("invalid_json", "Invalid JSON")); return; }
    if (typeof body.input !== "string" || body.input === "") { json(res, 400, errorBody("invalid_input")); return; }
    const fingerprint = JSON.stringify([body.input, body.session_id ?? null]);
    const seen = key === "" ? undefined : idem.get(key);
    if (seen) {
      if (seen.fingerprint !== fingerprint) { json(res, 409, errorBody("idempotency_key_conflict")); return; }
      json(res, 202, { run_id: seen.run.id, status: "started", replayed: true }, { "idempotency-replayed": "true" });
      return;
    }
    const run = new FakeRun(`run_${runs.length + 1}`, body.input, typeof body.session_id === "string" ? body.session_id : undefined,
      opts.backlogLimit ?? Infinity, opts.chunkBytes ?? null);
    runs.push(run);
    if (key !== "") idem.set(key, { fingerprint, run });
    onRun?.(run);
    for (const w of [...waiters]) if (runs.length >= w.n) { waiters.splice(waiters.indexOf(w), 1); w.resolve(runs[w.n - 1]!); }
    if (dropNext) { dropNext = false; req.socket.destroy(); return; } // run は作ったが、返事が届かない
    json(res, 202, { run_id: run.id, status: "started", replayed: false });
  }

  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url, apiKey, runs, requests,
    failNextStarts: (...f: StartFailure[]) => { startFailures.push(...f); },
    dropNextStartResponse: () => { dropNext = true; },
    onRun: (fn: (run: FakeRun) => void) => { onRun = fn; },
    // n 番目の run ができるのを待つ(1から数える)
    nextRun: (n: number) => (runs.length >= n ? Promise.resolve(runs[n - 1]!) : new Promise<FakeRun>((resolve) => waiters.push({ n, resolve }))),
    async close() {
      for (const r of runs) r.closeAll();
      for (const s of sockets) s.destroy();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
