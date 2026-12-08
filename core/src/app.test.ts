import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { createApp } from "./app.ts";
import { DEFAULT_CONFIG } from "./engine/config.ts";
import { createSseParser } from "./sse-parse.ts";

const SECRET = "s";

async function start() {
  const app = createApp({ hookSecret: SECRET, engineConfig: DEFAULT_CONFIG });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  return { app, base };
}

async function firstState(base: string) {
  const res = await fetch(`${base}/state/stream`);
  const reader = res.body!.getReader();
  const parser = createSseParser();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error("状態が届く前に切れました");
      const ev = parser.push(decoder.decode(value, { stream: true })).find((e) => e.event === "state");
      if (ev) return JSON.parse(ev.data);
    }
  } finally {
    await reader.cancel();
  }
}

const typing = (base: string) =>
  fetch(`${base}/events`, { method: "POST", body: JSON.stringify({ type: "user.typing" }) });
function hook(base: string, event: string, id: string, status = "ok") {
  const body = Buffer.from(JSON.stringify({ tool_name: "terminal", extra: { tool_call_id: id, status } }));
  return fetch(`${base}/hook`, {
    method: "POST",
    headers: { "x-hermes-event": event, "x-hermes-signature-256": "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex") },
    body,
  });
}

test("【場面8】再起動すると待機中から始まる。前の状態も、会話の続きも持ち越さない", async () => {
  const dir = mkdtempSync(`${tmpdir()}/core-restart-`);
  const cwd = process.cwd();
  process.chdir(dir); // 状態をファイルに残していたら、ここに現れる
  try {
    const first = await start();
    assert.equal((await firstState(first.base)).mode, "idle");
    assert.equal((await typing(first.base)).status, 204);
    assert.equal((await hook(first.base, "pre_tool_call", "c1")).status, 204);
    assert.equal((await firstState(first.base)).mode, "listen"); // 会話が始まっている
    assert.equal(first.app.driver.current().mode, "listen");
    await first.app.stop();

    const second = await start(); // 再起動
    assert.equal(second.app.driver.current().mode, "idle");
    assert.equal(second.app.driver.current().expression, "neutral");
    assert.equal((await firstState(second.base)).mode, "idle");
    await second.app.stop();

    assert.deepEqual(readdirSync(dir), []); // ファイルは何も作られていない
  } finally {
    process.chdir(cwd);
  }
});
