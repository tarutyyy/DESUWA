import type { IncomingMessage } from "node:http";

// 本文を読む。上限を1バイトでも超えたら、そこで読むのをやめて、大きすぎる印(max+1 バイト)を返す。
export function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        resolve(Buffer.alloc(max + 1)); // 中身は使わない
        req.destroy();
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
