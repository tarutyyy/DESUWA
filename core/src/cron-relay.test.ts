import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatEvent } from "./chat-stream.ts";
import { ONE_SHOT_TIMERS, createCronRelay, extractResponse } from "./cron-relay.ts";
import { createInbox } from "./inbox.ts";

const body = (r: string) => `# Cron Job: x\n\n## Prompt\n\n本文の依頼\n\n**Response Characters:** 5\n## Response\n\n${r}\n`;
async function put(dir: string, job: string, name: string, text: string, ageMs = 60_000) {
  await mkdir(join(dir, job), { recursive: true });
  const f = join(dir, job, name);
  await writeFile(f, text);
  const t = new Date(Date.now() - ageMs);
  await utimes(f, t, t);
}

test("extractResponse: Response の本文だけを取り出す。無い・SILENT・失敗は null", () => {
  assert.equal(extractResponse(body("おはようございますわ")), "おはようございますわ");
  assert.equal(extractResponse(body("[SILENT]")), null);
  assert.equal(extractResponse(body("[CRON_FAILURE]\nだめ")), null);
  assert.equal(extractResponse("# Cron Job\n\n## Error\n\nboom"), null);
});

test("起動時にあるファイルは流さず、そのあと現れたファイルだけを流す", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cron-"));
  await put(dir, "j1", "2026-12-12_07-00-00.md", body("きのうの言葉"));
  const out: ChatEvent[] = [];
  const relay = createCronRelay({ dir, publish: (e) => out.push(e) });
  await relay.scan(); // 基準づくり
  assert.deepEqual(out, []);
  await put(dir, "j1", "2026-12-13_07-00-00.md", body("おはようございますわ"));
  await relay.scan();
  assert.deepEqual(out, [{ type: "speech.delta", text: "おはようございますわ" }, { type: "speech.final" }]);
  await relay.scan(); // 二度は流さない
  assert.equal(out.length, 2);
});

test("会話の返事の最中は流さず、終わってから流す", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cron-"));
  const out: ChatEvent[] = [];
  let can = false;
  const relay = createCronRelay({ dir, publish: (e) => out.push(e), canSpeak: () => can });
  await relay.scan();
  await put(dir, "j1", "a.md", body("おはよう"));
  await relay.scan();
  assert.deepEqual(out, []);
  can = true;
  await relay.scan();
  assert.equal(out.length, 2);
});

test("書き込み直後のファイルは待つ。言葉の無い結果は流さない", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cron-"));
  const out: ChatEvent[] = [];
  const relay = createCronRelay({ dir, publish: (e) => out.push(e) });
  await relay.scan();
  await put(dir, "j1", "a.md", body("おはよう"), 0);
  await relay.scan();
  assert.deepEqual(out, []);
  await put(dir, "j1", "a.md", body("おはよう"), 60_000);
  await put(dir, "j1", "b.md", "## Error\n\nx", 60_000);
  await relay.scan();
  assert.equal(out.length, 2); // a だけ
});

test("フォルダが無くても落ちない", async () => {
  const relay = createCronRelay({ dir: "/nonexistent-cron-dir", publish: () => assert.fail() });
  await relay.scan();
  await relay.scan();
});

test("既定のタイマーは1回だけ動く(くり返し型だと、確認のたびにタイマーが増え続けて、箱のメモリが尽きる)", async () => {
  let fired = 0;
  const h = ONE_SHOT_TIMERS.set(() => { fired++; }, 5);
  await new Promise((r) => setTimeout(r, 60));
  ONE_SHOT_TIMERS.clear(h);
  assert.equal(fired, 1);
});

test("start のあと、確認が何度回っても、置かれているタイマーは常に1つだけ", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cron-"));
  const live = new Set<number>();
  let id = 0;
  const pending: Array<() => void> = [];
  const timers = {
    set: (fn: () => void) => { const n = ++id; live.add(n); pending.push(() => { live.delete(n); fn(); }); return n; },
    clear: (h: unknown) => { live.delete(h as number); },
  };
  const relay = createCronRelay({ dir, publish: () => {}, timers });
  relay.start();
  for (let i = 0; i < 5; i++) {
    pending.shift()!();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(live.size, 1);
  }
  relay.stop();
});

// ---- 受信箱があるとき ----
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
// 受信箱を3時間前に作り、いまコアが起動した、という場面。ageMs は、いまから見たファイルの古さ。
async function withInbox(createdAgoMs = 3 * HOUR) {
  const dir = await mkdtemp(join(tmpdir(), "cron-"));
  const real = Date.now();
  const clock = { t: real - createdAgoMs };
  const inbox = createInbox({ path: ":memory:", now: () => clock.t, timers: { set: () => 0, clear: () => {} } });
  clock.t = real;
  const out: ChatEvent[] = [];
  const logs: string[] = [];
  const boot = (over: Partial<Parameters<typeof createCronRelay>[0]> = {}) =>
    createCronRelay({ dir, inbox, publish: (e) => out.push(e), now: () => clock.t, log: (m) => logs.push(m), ...over });
  const texts = () => inbox.page(null, 99)!.messages.map((m) => m.text);
  return { dir, clock, inbox, out, logs, boot, texts };
}

test("止まっている間の言葉は、受信箱へ古い順に1回だけ入り、画面へは流さない。本文はログに出ない", async () => {
  const { dir, out, logs, boot, texts } = await withInbox();
  await put(dir, "a", "2026-12-24_09-00-00.md", body("あと"), 1 * HOUR);
  await put(dir, "b", "2026-12-24_08-00-00.md", body("さき"), 2 * HOUR);
  await put(dir, "a", "2026-12-24_07-30-00.md", body("[SILENT]"), 2.5 * HOUR);
  await boot().scan();
  await boot().scan(); // もう一度起動しても増えない
  assert.deepEqual(texts(), ["さき", "あと"]);
  assert.deepEqual(out, []);
  assert.ok(logs.length === 2 && !/さき|あと/.test(logs.join()));
});

test("受信箱を作る前の言葉は入れない", async () => {
  const { dir, boot, texts } = await withInbox();
  await put(dir, "j", "old.md", body("むかし"), 4 * HOUR);
  await boot().scan();
  assert.deepEqual(texts(), []);
});

test("期限で消えた言葉は、ファイルが残っていても、よみがえらない", async () => {
  const { dir, clock, inbox, boot, texts } = await withInbox(40 * DAY);
  await put(dir, "j", "old.md", body("期限切れ"), 31 * DAY);
  await put(dir, "j", "z.md", body("期限内"), 29 * DAY);
  await boot().scan();
  assert.deepEqual(texts(), ["期限内"]);
  clock.t += 2 * DAY;
  await boot().scan();
  assert.equal(inbox.page(null, 9)!.unread, 1); // 消すのは1日1回の掃除の役。ここでは増えないことだけを見る
});

test("動いている間の言葉は、番号付きで画面へも流す。受信箱が使えなければ、番号なしで流し、取りこぼしは流さない", async () => {
  const { dir, clock, inbox, out, boot } = await withInbox();
  const relay = boot();
  clock.t += HOUR;
  await put(dir, "j", "n.md", body("いま"), -HOUR / 2);
  await relay.scan();
  await relay.scan();
  assert.deepEqual(out, [{ type: "speech.delta", text: "いま" }, { type: "speech.final", id: 1 }]);

  out.length = 0;
  inbox.close();
  const broken = boot(); // いまの「n.md」は、この起動から見ると取りこぼし
  clock.t += HOUR;
  await put(dir, "j", "o.md", body("つぎ"), -1.5 * HOUR);
  await broken.scan();
  assert.deepEqual(out, [{ type: "speech.delta", text: "つぎ" }, { type: "speech.final" }]);
});
