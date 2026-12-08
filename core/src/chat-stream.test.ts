import { test } from "node:test";
import assert from "node:assert/strict";
import { createChatStream } from "./chat-stream.ts";
import { KEEPALIVE_MS, MAX_CONNECTIONS } from "./sse-channel.ts";
import type { Sink } from "./sse-channel.ts";
import { fakeClock } from "../test/fake-clock.ts";

function fakeSink() {
  const chunks: string[] = [];
  const sink: Sink = { write: (c) => { chunks.push(c); return true; }, end: () => {}, writableLength: 0 };
  return { sink, chunks };
}

test("接続直後は何も届かない。生きている印だけが15秒ごとに届く", () => {
  const clock = fakeClock();
  const s = createChatStream({ timers: clock.repeat });
  const a = fakeSink();
  assert.equal(s.connect(a.sink).accepted, true);
  assert.deepEqual(a.chunks, []);
  clock.advance(KEEPALIVE_MS * 2 + 1);
  assert.deepEqual(a.chunks, [": keepalive\n\n", ": keepalive\n\n"]);
});

test("publish すると、つながっている全部の画面へ、同じ形で届く", () => {
  const clock = fakeClock();
  const s = createChatStream({ timers: clock.repeat });
  const a = fakeSink(), b = fakeSink();
  s.connect(a.sink); s.connect(b.sink);
  s.publish({ type: "speech.delta", text: "ごきげんよう" });
  s.publish({ type: "speech.final" });
  s.publish({ type: "speech.failed" });
  assert.deepEqual(a.chunks, b.chunks);
  assert.deepEqual(a.chunks, [
    'event: chat\ndata: {"type":"speech.delta","text":"ごきげんよう"}\n\n',
    'event: chat\ndata: {"type":"speech.final"}\n\n',
    'event: chat\ndata: {"type":"speech.failed"}\n\n',
  ]);
});

test("切れた画面には届かない。つながる前の言葉は届かない", () => {
  const clock = fakeClock();
  const s = createChatStream({ timers: clock.repeat });
  s.publish({ type: "speech.delta", text: "前" });
  const a = fakeSink();
  const r = s.connect(a.sink);
  assert.ok(r.accepted);
  assert.deepEqual(a.chunks, []);
  r.disconnect();
  s.publish({ type: "speech.delta", text: "後" });
  assert.deepEqual(a.chunks, []);
  assert.equal(s.count(), 0);
});

test("接続数の上限を超えたら、断る", () => {
  const clock = fakeClock();
  const s = createChatStream({ timers: clock.repeat });
  for (let i = 0; i < MAX_CONNECTIONS; i++) assert.equal(s.connect(fakeSink().sink).accepted, true);
  assert.equal(s.connect(fakeSink().sink).accepted, false);
});
