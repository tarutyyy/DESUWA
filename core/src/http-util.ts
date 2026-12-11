import type { IncomingMessage, ServerResponse } from "node:http";

// 本文を読む。上限を1バイトでも超えたら、溜めるのをやめて、大きすぎる印(max+1 バイト)を返す。
// 接続はここでは切らない(切ると、相手に 413 を返せない)。応答を返したあとで、呼ぶ側が replyStatus で切る。
export function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on("data", (c: Buffer) => {
      if (over) return; // 読み捨てる。メモリには溜めない
      size += c.length;
      if (size > max) {
        over = true;
        chunks.length = 0;
        resolve(Buffer.alloc(max + 1)); // 中身は使わない
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

// 同じ名前のヘッダが複数あっても、最初の値だけを使う。
export const headerOne = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// 本文なしで状態だけを返す。413 のときは、返し終えたあとで接続を切る(残りの本文を読み続けないため)。
export function replyStatus(req: IncomingMessage, res: ServerResponse, status: number) {
  if (status === 413) {
    res.writeHead(status, { connection: "close" }).end();
    res.once("finish", () => req.destroy());
    return;
  }
  res.writeHead(status).end();
}

// 画面から来る POST(/chat・/events)の守り。別のサイトのページが、利用者のブラウザを使って勝手に発言を送る(CSRF)のを防ぐ。
// Content-Type が application/json でなければ 415。別サイトからの通信は、この型だと事前確認(preflight)が要る。
// コアは CORS の許可を出さないので、事前確認で止まり、本文は届かない。
// (Origin と Host の一致では見ない。画面の前に Tailscale や開発用の中継が入ると Host が書き換わり、正しい通信まで断ってしまうため)
export function postGuard(headers: IncomingMessage["headers"]): 415 | null {
  const ct = (headerOne(headers["content-type"]) ?? "").split(";")[0]!.trim().toLowerCase();
  return ct === "application/json" ? null : 415;
}
