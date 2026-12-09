// 画面(ビルドした静的ファイル)を配る。コアの窓口のどれでもない GET/HEAD だけが、ここへ来る。
// 守ること: 配る元のフォルダの外へは、決して出ない(`..`・エンコードされた `..`・NUL・バックスラッシュ・外へ向くシンボリックリンクを断る)。
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, sep } from "node:path";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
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

export function createStaticFiles(opts: { dir: string }) {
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
    const size = (await stat(file)).size;
    const isAsset = file.startsWith(join(base, "assets") + sep);
    res.writeHead(200, {
      "content-type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
      "content-length": String(size),
      "cache-control": isAsset ? IMMUTABLE : NO_CACHE,
      "x-content-type-options": "nosniff",
    });
    if (req.method === "HEAD") { res.end(); return; }
    const stream = createReadStream(file);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  };
}
