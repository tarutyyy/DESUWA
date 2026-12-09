// 画面(ビルドした静的ファイル)を配る。コアの窓口のどれでもない GET/HEAD だけが、ここへ来る。
// 守ること: 配る元のフォルダの外へは、決して出ない(`..`・エンコードされた `..`・NUL・バックスラッシュ・外へ向くシンボリックリンクを断る)。
import { createReadStream } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, sep } from "node:path";
import { gzip } from "node:zlib";
import { promisify } from "node:util";

const gzipAsync = promisify(gzip);
// 圧縮して配る種類(文字のもの)。画像・フォント・.riv などは、すでに詰まっているので、そのまま配る。
const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".webmanifest", ".map", ".txt", ".svg", ".wasm"]);
const MIN_COMPRESS = 1024; // これより小さいものは、圧縮しても得が少ない
// HTTP(暗号化なし)のブラウザは br を使わないので、gzip だけ対応する。

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".riv": "application/octet-stream", // Rive の絵(フェーズ6)
  ".wasm": "application/wasm",
};
const IMMUTABLE = "public, max-age=31536000, immutable"; // ビルド結果の assets/ は、名前にハッシュが付く
const NO_CACHE = "no-cache"; // index.html などは、毎回確かめる(更新がすぐ届く)

// URL の道筋を、安全な部品の並びにする。危ないものは null(断る)。
export function safeSegments(rawUrl: string): string[] | null {
  const q = rawUrl.search(/[?#]/);
  const rawPath = q === -1 ? rawUrl : rawUrl.slice(0, q);
  if (!rawPath.startsWith("/") || rawPath.includes("\\")) return null;
  let decoded: string;
  try { decoded = decodeURIComponent(rawPath); } catch { return null; }
  if (decoded.includes("\0") || decoded.includes("\\")) return null; // エンコードされた NUL・バックスラッシュも断る
  const parts = decoded.split("/").filter((s) => s !== "");
  for (const p of parts) if (p === ".." || p === "." || p.startsWith(".")) return null; // 親・自分・隠しファイル
  return parts;
}

// Accept-Encoding に gzip が含まれ、q=0 で断られていないか
export function acceptsGzip(header: string | undefined): boolean {
  if (!header) return false;
  return header.split(",").some((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(";");
    if (name!.trim() !== "gzip") return false;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    return q === undefined || Number(q.slice(2)) > 0;
  });
}

export function createStaticFiles(opts: { dir: string }) {
  // 圧縮した結果を覚える(ファイルが変わったら、大きさと更新時刻が変わるので、作り直す)。配るファイルは少ない。
  const gzCache = new Map<string, { mtimeMs: number; size: number; buf: Buffer }>();
  async function gzipped(file: string, st: { mtimeMs: number; size: number }): Promise<Buffer> {
    const hit = gzCache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.buf;
    const buf = await gzipAsync(await readFile(file), { level: 9 });
    gzCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, buf });
    return buf;
  }
  async function root(): Promise<string | null> {
    try {
      return await realpath(opts.dir); // 毎回調べ直す(あとからフォルダができても、配れる)
    } catch { return null; }
  }

  // 実在するファイルの実体のパス。外へ出るもの・ファイルでないものは null。
  async function resolveFile(base: string, parts: string[]): Promise<string | null> {
    try {
      const real = await realpath(join(base, ...parts));
      if (real !== base && !real.startsWith(base + sep)) return null; // シンボリックリンクで外へ向いている
      return (await stat(real)).isFile() ? real : null;
    } catch { return null; }
  }

  function notFound(res: ServerResponse) {
    res.writeHead(404, { "x-content-type-options": "nosniff" }).end();
  }

  return async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD" }).end();
      return;
    }
    const parts = safeSegments(req.url ?? "/");
    if (parts === null) { res.writeHead(400, { "x-content-type-options": "nosniff" }).end(); return; }
    const base = await root();
    if (base === null) { notFound(res); return; }
    let file = parts.length === 0 ? null : await resolveFile(base, parts);
    // 拡張子のない、見つからない URL は、画面(index.html)を返す。拡張子のあるものは、本当に無いので 404。
    if (file === null && (parts.length === 0 || extname(parts[parts.length - 1]!) === "")) file = await resolveFile(base, ["index.html"]);
    if (file === null) { notFound(res); return; }
    const st = await stat(file);
    const ext = extname(file).toLowerCase();
    const isAsset = file.startsWith(join(base, "assets") + sep);
    const compress = COMPRESSIBLE.has(ext) && st.size >= MIN_COMPRESS;
    const body = compress && acceptsGzip(req.headers["accept-encoding"]) ? await gzipped(file, st) : null;
    res.writeHead(200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "content-length": String(body ? body.length : st.size),
      "cache-control": isAsset ? IMMUTABLE : NO_CACHE,
      "x-content-type-options": "nosniff",
      ...(compress ? { vary: "Accept-Encoding" } : {}),
      ...(body ? { "content-encoding": "gzip" } : {}),
    });
    if (req.method === "HEAD") { res.end(); return; }
    if (body) { res.end(body); return; }
    const stream = createReadStream(file);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  };
}
