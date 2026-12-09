import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import { acceptsGzip, createStaticFiles, safeSegments } from "./static-files.ts";
import { createApp } from "./app.ts";
import { DEFAULT_CONFIG } from "./engine/config.ts";

let tmp: string, dir: string, server: Server, base: string;

// 生の道筋を、そのまま送る(fetch は ".." を整えてしまうので、net で直接送る)
import { connect } from "node:net";
function raw(method: string, path: string): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  return new Promise((resolve, reject) => {
    const port = Number(new URL(base).port);
    const s = connect(port, "127.0.0.1", () => s.write(`${method} ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
    let data = "";
    s.on("data", (d) => { data += d.toString(); });
    s.on("end", () => {
      const [head, ...rest] = data.split("\r\n\r\n");
      const lines = head!.split("\r\n");
      const headers: Record<string, string> = {};
      for (const l of lines.slice(1)) { const i = l.indexOf(":"); headers[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim(); }
      resolve({ status: Number(lines[0]!.split(" ")[1]), headers, body: rest.join("\r\n\r\n") });
    });
    s.on("error", reject);
  });
}

// 追加の見出しを付けて送り、本文を生のバイトで受ける
function rawWithHeaders(path: string, extra: Record<string, string>, method = "GET"): Promise<{ status: number; headers: Record<string, string>; bodyBuf: Buffer }> {
  return new Promise((resolve, reject) => {
    const port = Number(new URL(base).port);
    const s = connect(port, "127.0.0.1", () => s.write(`${method} ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n${Object.entries(extra).map(([k, v]) => `${k}: ${v}\r\n`).join("")}\r\n`));
    const chunks: Buffer[] = [];
    s.on("data", (d: Buffer) => chunks.push(d));
    s.on("end", () => {
      const all = Buffer.concat(chunks);
      const i = all.indexOf("\r\n\r\n");
      const lines = all.subarray(0, i).toString().split("\r\n");
      const headers: Record<string, string> = {};
      for (const l of lines.slice(1)) { const j = l.indexOf(":"); headers[l.slice(0, j).toLowerCase()] = l.slice(j + 1).trim(); }
      resolve({ status: Number(lines[0]!.split(" ")[1]), headers, bodyBuf: all.subarray(i + 4) });
    });
    s.on("error", reject);
  });
}

before(async () => {
  tmp = mkdtempSync(join(tmpdir(), "static-"));
  dir = join(tmp, "dist");
  mkdirSync(join(dir, "assets"), { recursive: true });
  writeFileSync(join(dir, "index.html"), "<h1>INDEX</h1>");
  writeFileSync(join(dir, "assets", "app-abc.js"), "console.log(1)");
  writeFileSync(join(dir, "assets", "app-abc.css"), "a{}");
  writeFileSync(join(dir, "assets", "big-abc.js"), "console.log(\"hello\");\n".repeat(500));
  writeFileSync(join(dir, "assets", "pic-abc.png"), Buffer.alloc(4000, 7));
  writeFileSync(join(dir, "favicon.svg"), "<svg/>");
  writeFileSync(join(dir, "data.bin"), "x");
  writeFileSync(join(dir, ".secret"), "hidden");
  writeFileSync(join(tmp, "outside.txt"), "OUTSIDE");
  symlinkSync(join(tmp, "outside.txt"), join(dir, "link.txt"));
  symlinkSync(tmp, join(dir, "linkdir"));
  const serve = createStaticFiles({ dir });
  server = createServer((req, res) => { void serve(req, res); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(tmp, { recursive: true, force: true });
});

test("道筋の分解: 危ないものは null、普通のものは部品に分ける", () => {
  assert.deepEqual(safeSegments("/"), []);
  assert.deepEqual(safeSegments("/assets/a.js?x=1#h"), ["assets", "a.js"]);
  assert.deepEqual(safeSegments("/%E3%81%82.png"), ["あ.png"]);
  for (const bad of ["/../x", "/a/../x", "/%2e%2e/x", "/%2E%2E%2fx", "/a%00b", "/a\\b", "/a%5Cb", "/%", "/.env", "/a/.git/x", "x"]) {
    assert.equal(safeSegments(bad), null, bad);
  }
});

test("/ は index.html。種類は html、見出しは no-cache と nosniff", async () => {
  const r = await raw("GET", "/");
  assert.equal(r.status, 200);
  assert.equal(r.body, "<h1>INDEX</h1>");
  assert.equal(r.headers["content-type"], "text/html; charset=utf-8");
  assert.equal(r.headers["cache-control"], "no-cache");
  assert.equal(r.headers["x-content-type-options"], "nosniff");
});

test("assets/ は、種類ごとの MIME と、長い immutable のキャッシュ", async () => {
  const js = await raw("GET", "/assets/app-abc.js");
  assert.equal(js.headers["content-type"], "text/javascript; charset=utf-8");
  assert.equal(js.headers["cache-control"], "public, max-age=31536000, immutable");
  assert.equal(js.body, "console.log(1)");
  assert.equal((await raw("GET", "/assets/app-abc.css")).headers["content-type"], "text/css; charset=utf-8");
  const svg = await raw("GET", "/favicon.svg");
  assert.equal(svg.headers["content-type"], "image/svg+xml");
  assert.equal(svg.headers["cache-control"], "no-cache");
  assert.equal((await raw("GET", "/data.bin")).headers["content-type"], "application/octet-stream"); // 知らない種類
});

test("拡張子のない見つからない URL は index.html。拡張子のある見つからない URL は 404", async () => {
  const a = await raw("GET", "/nanika/oku");
  assert.equal(a.status, 200);
  assert.equal(a.body, "<h1>INDEX</h1>");
  assert.equal((await raw("GET", "/assets/")).status, 200); // フォルダも、画面
  assert.equal((await raw("GET", "/assets/nai.js")).status, 404);
  assert.equal((await raw("GET", "/nai.png")).status, 404);
});

test("HEAD は、本文なしで同じ見出し。GET と HEAD 以外は 405", async () => {
  const h = await raw("HEAD", "/assets/app-abc.js");
  assert.equal(h.status, 200);
  assert.equal(h.headers["content-length"], "14");
  assert.equal(h.body, "");
  const p = await raw("POST", "/");
  assert.equal(p.status, 405);
  assert.equal(p.headers["allow"], "GET, HEAD");
});

test("外へ出る指定は断る: .. ・エンコードされた .. ・NUL・バックスラッシュ・隠しファイル", async () => {
  for (const bad of ["/../outside.txt", "/assets/../../outside.txt", "/%2e%2e/outside.txt", "/%2e%2e%2foutside.txt", "/..%2foutside.txt", "/a%00.js", "/a%5C..%5Coutside.txt", "/.secret", "/%"]) {
    const r = await raw("GET", bad);
    assert.equal(r.status, 400, `${bad} → ${r.status}`);
    assert.ok(!r.body.includes("OUTSIDE") && !r.body.includes("hidden"));
  }
});

test("外へ向くシンボリックリンク(ファイルも、フォルダも)は断る", async () => {
  const f = await raw("GET", "/link.txt");
  assert.equal(f.status, 404);
  assert.ok(!f.body.includes("OUTSIDE"));
  const d = await raw("GET", "/linkdir/outside.txt");
  assert.equal(d.status, 404);
  assert.ok(!d.body.includes("OUTSIDE"));
});

test("配る元のフォルダが無いときは 404(窓口だけの動きのまま)。あとからできれば配れる", async () => {
  const later = join(tmp, "later");
  const serve = createStaticFiles({ dir: later });
  const s = createServer((req, res) => { void serve(req, res); });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}/`;
  try {
    assert.equal((await fetch(url)).status, 404);
    mkdirSync(later);
    writeFileSync(join(later, "index.html"), "late");
    assert.equal(await (await fetch(url)).text(), "late");
  } finally { s.closeAllConnections(); await new Promise<void>((r) => s.close(() => r())); }
});

test("【コアに組み込み】窓口が先: /health・/chat/limits は今までどおり。それ以外の GET は画面。guiDir なしなら 404", async () => {
  for (const guiDir of [dir, undefined]) {
    const app = createApp({ hookSecret: "s", engineConfig: DEFAULT_CONFIG, guiDir });
    await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
    const u = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    try {
      assert.equal(await (await fetch(`${u}/health`)).text(), '{"status":"ok"}');
      assert.equal((await fetch(`${u}/chat/limits`)).headers.get("content-type"), "application/json");
      const root = await fetch(`${u}/`);
      assert.equal(root.status, guiDir ? 200 : 404);
      if (guiDir) assert.equal(await root.text(), "<h1>INDEX</h1>");
      assert.equal((await fetch(`${u}/chat`, { method: "GET" })).status, 405); // 窓口の応答のまま(画面にならない)
    } finally { await app.stop(); }
  }
});

test("gzip: 対応していて、文字のもので、1KB 以上なら圧縮する。中身は元に戻り、Vary が付く", async () => {
  const plain = "console.log(\"hello\");\n".repeat(500);
  const r = await fetch(`${base}/assets/big-abc.js`, { headers: { "accept-encoding": "gzip" } }); // fetch は自動で展開する
  assert.equal(r.status, 200);
  assert.equal(await r.text(), plain);
  const h = await rawWithHeaders("/assets/big-abc.js", { "Accept-Encoding": "gzip, deflate, br" });
  assert.equal(h.headers["content-encoding"], "gzip");
  assert.equal(h.headers["vary"], "Accept-Encoding");
  assert.ok(Number(h.headers["content-length"]) < plain.length / 5);
  assert.equal(h.headers["cache-control"], "public, max-age=31536000, immutable");
  assert.equal(gunzipSync(h.bodyBuf).toString(), plain);
  assert.equal(h.bodyBuf.length, Number(h.headers["content-length"]));
});

test("gzip: 対応していない・断られている・小さい・画像のときは、そのまま(Vary は文字のものにだけ付く)", async () => {
  const none = await rawWithHeaders("/assets/big-abc.js", {});
  assert.equal(none.headers["content-encoding"], undefined);
  assert.equal(none.headers["vary"], "Accept-Encoding");
  assert.equal(none.bodyBuf.length, "console.log(\"hello\");\n".repeat(500).length);
  const refused = await rawWithHeaders("/assets/big-abc.js", { "Accept-Encoding": "gzip;q=0" });
  assert.equal(refused.headers["content-encoding"], undefined);
  const small = await rawWithHeaders("/assets/app-abc.js", { "Accept-Encoding": "gzip" });
  assert.equal(small.headers["content-encoding"], undefined);
  const png = await rawWithHeaders("/assets/pic-abc.png", { "Accept-Encoding": "gzip" });
  assert.equal(png.headers["content-encoding"], undefined);
  assert.equal(png.headers["vary"], undefined);
});

test("gzip: HEAD は本文なしで、圧縮後の大きさを返す", async () => {
  const get = await rawWithHeaders("/assets/big-abc.js", { "Accept-Encoding": "gzip" });
  const head = await rawWithHeaders("/assets/big-abc.js", { "Accept-Encoding": "gzip" }, "HEAD");
  assert.equal(head.headers["content-encoding"], "gzip");
  assert.equal(head.headers["content-length"], get.headers["content-length"]);
  assert.equal(head.bodyBuf.length, 0);
});

test("acceptsGzip: gzip の有無と q 値", () => {
  assert.equal(acceptsGzip(undefined), false);
  assert.equal(acceptsGzip(""), false);
  assert.equal(acceptsGzip("br"), false);
  assert.equal(acceptsGzip("gzip"), true);
  assert.equal(acceptsGzip("gzip, deflate, br"), true);
  assert.equal(acceptsGzip("GZIP;q=0.5"), true);
  assert.equal(acceptsGzip("gzip;q=0"), false);
  assert.equal(acceptsGzip("identity, gzip ; q=0"), false);
});
