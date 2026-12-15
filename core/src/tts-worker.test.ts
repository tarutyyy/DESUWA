import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { createWorker, wavFromPcm } from "./tts-worker.ts";

// 偽の worker: 起きたら ready を出し、synthesize を受けたら chunk と end(または error)を返す
function fake(opts: { failText?: string } = {}) {
  const stdin = new PassThrough(), stdout = new PassThrough(), stderr = new PassThrough();
  const proc = Object.assign(new EventEmitter(), { stdin, stdout, stderr, kill: () => {} });
  let spawns = 0;
  const sent: any[] = [];
  stdin.on("data", (d: Buffer) => {
    for (const line of d.toString().split("\n").filter(Boolean)) {
      const m = JSON.parse(line);
      sent.push(m);
      if (m.text === opts.failText) stdout.write(`${JSON.stringify({ type: "error", id: m.id, error: { code: "internal", message: "x" } })}\n`);
      else {
        stdout.write(`${JSON.stringify({ type: "chunk", id: m.id, seq: 0, pcm: Buffer.from([1, 0, 2, 0]).toString("base64") })}\n`);
        stdout.write(`${JSON.stringify({ type: "end", id: m.id, seed: 1, samples: 2, stop: "complete" })}\n`);
      }
    }
  });
  const spawn = () => { spawns++; setImmediate(() => stdout.write('{"type":"ready","protocol":4,"model":{"sample_rate":48000}}\n')); return proc as any; };
  return { spawn, sent, spawns: () => spawns };
}

test("wav の頭が正しい", () => {
  const w = wavFromPcm(Buffer.from([1, 0, 2, 0]), 48000);
  assert.equal(w.toString("ascii", 0, 4), "RIFF");
  assert.equal(w.readUInt32LE(24), 48000);
  assert.equal(w.readUInt32LE(40), 4);
  assert.equal(w.length, 48);
});

test("合成して wav を返し、worker は1回だけ起こす・順に処理する", async () => {
  const f = fake();
  const w = createWorker({ command: "x", args: [], spawn: f.spawn });
  const [a, b] = await Promise.all([w.synthesize("あ", { instructions: "ゆっくり" }), w.synthesize("い")]);
  assert.equal(a.readUInt32LE(40), 4);
  assert.equal(b.toString("ascii", 0, 4), "RIFF");
  assert.equal(f.spawns(), 1);
  assert.deepEqual(f.sent.map((m) => m.id), ["1", "2"]);
  assert.equal(f.sent[0].voice, "none");
  assert.equal(f.sent[0].instructions, "ゆっくり");
  assert.equal(f.sent[1].instructions, undefined);
});

test("worker の error は失敗になり、次の合成は続けられる", async () => {
  const f = fake({ failText: "だめ" });
  const w = createWorker({ command: "x", args: [], spawn: f.spawn });
  await assert.rejects(w.synthesize("だめ"), /internal/);
  assert.equal((await w.synthesize("よい")).toString("ascii", 0, 4), "RIFF");
});
