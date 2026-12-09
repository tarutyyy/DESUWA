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

// 話している返事が無いときにつながると、最初に届く(切れている間に終わった返事を、画面が閉じるため)
const IDLE = 'event: chat\ndata: {"type":"speech.idle"}\n\n';

test("接続直後は「いまは話していない(idle)」だけが届く。そのあと、生きている印が15秒ごとに届く", () => {
  const clock = fakeClock();
  const s = createChatStream({ timers: clock.repeat });
  const a = fakeSink();
  assert.equal(s.connect(a.sink).accepted, true);
  assert.deepEqual(a.chunks, [IDLE]);
  clock.advance(KEEPALIVE_MS * 2 + 1);
  assert.deepEqual(a.chunks, [IDLE, ": keepalive\n\n", ": keepalive\n\n"]);
});

test("publish すると、つながっている全部の画面へ、同じ形で届く", () => {
  const clock = fakeClock();
  const s = createChatStream({ timers: clock.repeat });
  const a = fakeSink(), b = fakeSink();
  s.connect(a.sink); s.connect(b.sink);
  a.chunks.length = 0; b.chunks.length = 0; // つながった直後の idle は、別の試験で確かめる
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

test("切れた画面には届かない。つながる前の言葉は、続きとしては届かない(話している最中の返事だけ、スナップショットで届く)", () => {
  const clock = fakeClock();
  const s = createChatStream({ timers: clock.repeat });
  s.publish({ type: "speech.final" }); // 話している返事は無い
  s.publish({ type: "speech.delta", text: "前" });
  const a = fakeSink();
  const r = s.connect(a.sink);
  assert.ok(r.accepted);
  assert.deepEqual(a.chunks, ['event: chat\ndata: {"type":"speech.snapshot","text":"前"}\n\n']);
  a.chunks.length = 0;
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

// ---- 3-8: 途中でつながった画面へ、ここまでの言葉を送り直す ----
const lines = (chunks: string[]) => chunks.filter((c) => c.startsWith("event:")).map((c) => JSON.parse(c.split("data: ")[1]!));

test("返事の途中でつながった画面には、最初に「ここまでの全文」が届き、続きが重なりなく届く", () => {
  const s = createChatStream({ timers: fakeClock().repeat });
  s.publish({ type: "speech.delta", text: "ごきげん" });
  s.publish({ type: "speech.delta", text: "よう" });
  const late = fakeSink();
  s.connect(late.sink);
  s.publish({ type: "speech.delta", text: "、お嬢様" });
  s.publish({ type: "speech.final" });
  assert.deepEqual(lines(late.chunks), [
    { type: "speech.snapshot", text: "ごきげんよう" },
    { type: "speech.delta", text: "、お嬢様" },
    { type: "speech.final" },
  ]);
});

test("すでにつながっている画面には、スナップショットは届かない。つなぎ直すたびに、そこまでの分が増える", () => {
  const s = createChatStream({ timers: fakeClock().repeat });
  const first = fakeSink();
  s.connect(first.sink);
  s.publish({ type: "speech.delta", text: "あ" });
  const second = fakeSink();
  s.connect(second.sink);
  s.publish({ type: "speech.delta", text: "い" });
  const third = fakeSink();
  s.connect(third.sink);
  assert.deepEqual(lines(first.chunks), [{ type: "speech.idle" }, { type: "speech.delta", text: "あ" }, { type: "speech.delta", text: "い" }]);
  assert.deepEqual(lines(second.chunks), [{ type: "speech.snapshot", text: "あ" }, { type: "speech.delta", text: "い" }]);
  assert.deepEqual(lines(third.chunks), [{ type: "speech.snapshot", text: "あい" }]);
});

test("言葉がまだ無いとき、返事が終わったあと(成功・失敗とも)は、言葉は送り直さず、idle だけが届く", () => {
  const s = createChatStream({ timers: fakeClock().repeat });
  const none = fakeSink();
  s.connect(none.sink);
  assert.deepEqual(none.chunks, [IDLE]);
  for (const end of ["speech.final", "speech.failed"] as const) {
    s.publish({ type: "speech.delta", text: "途中" });
    s.publish({ type: end });
    const after = fakeSink();
    s.connect(after.sink);
    assert.deepEqual(after.chunks, [IDLE], end);
  }
});

test("誰もつながっていない間の言葉も持っておく。次の返事は、前の返事と混ざらない", () => {
  const s = createChatStream({ timers: fakeClock().repeat });
  s.publish({ type: "speech.delta", text: "一つ目" });
  s.publish({ type: "speech.final" });
  s.publish({ type: "speech.delta", text: "二つ目" });
  const a = fakeSink();
  s.connect(a.sink);
  assert.deepEqual(lines(a.chunks), [{ type: "speech.snapshot", text: "二つ目" }]);
});

test("上限を超えた返事は、送り直さない(ログに中身は出ない)。次の返事からは、また送り直す", () => {
  const logs: string[] = [];
  const s = createChatStream({ timers: fakeClock().repeat, maxSnapshotChars: 5, log: (m) => logs.push(m) });
  s.publish({ type: "speech.delta", text: "ひみつの" });
  s.publish({ type: "speech.delta", text: "ことば" }); // 合わせて7字 > 5
  const a = fakeSink();
  s.connect(a.sink);
  assert.deepEqual(a.chunks, []);
  assert.equal(logs.length, 1);
  assert.ok(!logs[0]!.includes("ひみつ"));
  s.publish({ type: "speech.final" });
  s.publish({ type: "speech.delta", text: "12345" }); // ちょうど上限は持てる
  const b = fakeSink();
  s.connect(b.sink);
  assert.deepEqual(lines(b.chunks), [{ type: "speech.snapshot", text: "12345" }]);
});

test("止めると、持っていた言葉も捨てる", () => {
  const s = createChatStream({ timers: fakeClock().repeat });
  s.publish({ type: "speech.delta", text: "途中" });
  s.closeAll();
  const a = fakeSink();
  s.connect(a.sink);
  assert.deepEqual(a.chunks, [IDLE]); // 捨てたので、話している返事は無い
});
