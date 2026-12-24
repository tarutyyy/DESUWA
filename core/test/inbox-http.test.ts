// 受信箱の窓口を、本物の通信で確かめる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.ts";
import { DEFAULT_CONFIG } from "../src/engine/config.ts";
import type { InboxPage } from "../src/inbox.ts";

const JSON_TYPE = { "content-type": "application/json" };
async function start(over: Partial<Parameters<typeof createApp>[0]>) {
  const app = createApp({ hookSecret: "s", engineConfig: DEFAULT_CONFIG, ...over });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown, headers: Record<string, string> = JSON_TYPE) => fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) });
  return { app, base, post, say: (text: string) => post("/chat", { parts: [{ type: "text", text }], clientId: "c1" }) };
}
const page = async (base: string, q = "") => (await (await fetch(`${base}/inbox${q}`)).json()) as InboxPage;

test("【通し】画面が1つも無いときの定期の言葉が、あとで未読で読める。既読にすると、再起動しても既読のまま", async () => {
  const dir = mkdtempSync(join(tmpdir(), "inbox-http-"));
  const inbox = { path: join(dir, "inbox.db") };
  const cron = join(dir, "cron");
  mkdirSync(join(cron, "job"), { recursive: true });
  const ticks: (() => void)[] = [];
  const first = await start({ inbox, now: () => Date.now() + 60_000, cron: { dir: cron, timers: { set: (fn) => ticks.push(fn), clear: () => {} } } });
  try {
    first.app.startCron();
    ticks.shift()!(); // 起動時の確認(いまあるファイルを覚える)
    while (ticks.length === 0) await new Promise((r) => setTimeout(r, 5));
    writeFileSync(join(cron, "job", "2026-12-24.md"), "# x\n\n## Response\n\n雨ですわ\n");
    ticks.shift()!();
    while (ticks.length === 0) await new Promise((r) => setTimeout(r, 5));

    assert.equal((await first.say("おはよう")).status, 202);
    const p = await page(first.base);
    assert.deepEqual(p.messages.map((m) => [m.id, m.who, m.kind, m.text]), [[1, "ojo", "cron", "雨ですわ"], [2, "me", "chat", "おはよう"]]);
    assert.deepEqual([p.unread, p.firstUnreadId, p.hasMore], [1, 1, false]);
    const read = await first.post("/inbox/read", { upTo: 1 });
    assert.deepEqual([read.status, await read.json()], [200, { unread: 0 }]);
  } finally { await first.app.stop(); }

  const second = await start({ inbox });
  try {
    const p = await page(second.base);
    assert.deepEqual([p.messages.length, p.unread], [2, 0]);
  } finally { await second.app.stop(); }
});

test("窓口の守り: 形の違い・別サイトからの送信よけ・溜めさせない", async () => {
  const { app, base, post } = await start({ inbox: { path: ":memory:" } });
  try {
    assert.equal((await fetch(`${base}/inbox`)).headers.get("cache-control"), "no-store");
    assert.equal((await fetch(`${base}/inbox?before=x`)).status, 400);
    assert.equal((await post("/inbox", {})).status, 405);
    assert.equal((await fetch(`${base}/inbox/read`)).status, 405);
    assert.equal((await post("/inbox/read", { upTo: 1 }, { "content-type": "text/plain" })).status, 415);
    assert.equal((await post("/inbox/read", { upTo: 0 })).status, 400);
    assert.equal((await post("/inbox/read", { upTo: "x".repeat(2000) })).status, 413);
  } finally { await app.stop(); }
});

test("保存場所が使えなくても、発言は受け付ける。受信箱だけが 503 になる。指定しなければ、窓口は無い", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "inbox-http-")), "file");
  writeFileSync(file, "x");
  const broken = await start({ inbox: { path: join(file, "inbox.db") } });
  try {
    assert.equal((await broken.say("やあ")).status, 202);
    assert.equal((await fetch(`${broken.base}/inbox`)).status, 503);
    assert.equal((await broken.post("/inbox/read", { upTo: 1 })).status, 503);
  } finally { await broken.app.stop(); }
  const none = await start({});
  try { assert.equal((await fetch(`${none.base}/inbox`)).status, 404); } finally { await none.app.stop(); }
});
