import { createHmac, timingSafeEqual } from "node:crypto";

// Hermes の通知の署名(X-Hermes-Signature-256: sha256=<HMAC>)を確かめる。
export function verifySignature(secret: string, body: Buffer, header: string | undefined): boolean {
  if (!header) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
