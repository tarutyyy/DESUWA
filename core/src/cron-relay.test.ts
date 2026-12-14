import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatEvent } from "./chat-stream.ts";
import { createCronRelay, extractResponse } from "./cron-relay.ts";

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
