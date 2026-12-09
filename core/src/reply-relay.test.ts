import { test } from "node:test";
import assert from "node:assert/strict";
import type { ChatTurn } from "./chat-flow.ts";
import type { ChatEvent } from "./chat-stream.ts";
import type { FollowResult, HermesRunEvent } from "./hermes-client.ts";
import { createReplyRelay } from "./reply-relay.ts";
import type { ReplyOutcome } from "./reply-relay.ts";
import { fakeClock } from "../test/fake-clock.ts";

const turn = (text = "a"): ChatTurn => ({ sessionId: "s", message: { parts: [{ type: "text", text }] } });
const started = (id = "r1") => ({ ok: true as const, runId: id });
const delta = (d: unknown): HermesRunEvent => ({ event: "message.delta", delta: d });

// 台本どおりのイベントを流す偽の follow
function setup(script: Record<string, HermesRunEvent[]>, result: FollowResult = { ok: true }) {
  const out: ChatEvent[] = [];
  const ended: ReplyOutcome[] = [];
  const logs: string[] = [];
  const followed: string[] = [];
  const relay = createReplyRelay({
    follow: async (id, onEvent) => { followed.push(id); for (const e of script[id] ?? []) onEvent(e); return result; },
    publish: (e) => out.push(e),
    onReplyEnded: (_t, o) => ended.push(o),
    log: (m) => logs.push(m),
  });
  return { relay, out, ended, logs, followed };
}

test("message.delta は speech.delta に、run.completed は speech.final になる", async () => {
  const { relay, out, ended } = setup({ r1: [delta("ごきげん"), delta("よう"), { event: "run.completed", output: "ごきげんよう" }] });
  await relay.enqueue(turn(), started());
  assert.deepEqual(out, [
    { type: "speech.delta", text: "ごきげん" }, { type: "speech.delta", text: "よう" }, { type: "speech.final" },
  ]);
  assert.deepEqual(ended, ["completed"]);
});

test("失敗・中止・中断は、それぞれ speech.failed になる", async () => {
  for (const [ev, outcome] of [["run.failed", "failed"], ["run.cancelled", "cancelled"], ["run.interrupted", "interrupted"]] as const) {
    const { relay, out, ended } = setup({ r1: [delta("あ"), { event: ev, error: "x" }] });
    await relay.enqueue(turn(), started());
    assert.deepEqual(out, [{ type: "speech.delta", text: "あ" }, { type: "speech.failed" }], ev);
    assert.deepEqual(ended, [outcome]);
  }
});

test("ツールのイベント・message.interim・知らないもの・形の悪い delta は読み飛ばす", async () => {
  const { relay, out } = setup({ r1: [
    { event: "tool.started", tool: "terminal" }, { event: "tool.completed" },
    { event: "message.interim", text: "途中の独り言" }, { event: "unknown.thing" },
    delta(5), delta(null), { event: "message.delta" }, delta(""),
    delta("本文"), { event: "run.completed" },
  ] });
  await relay.enqueue(turn(), started());
  assert.deepEqual(out, [{ type: "speech.delta", text: "本文" }, { type: "speech.final" }]);
});

test("delta が1つも来なかったときは、最終の全文を言葉として1回出す。全文が空なら出さない", async () => {
  const a = setup({ r1: [{ event: "run.completed", output: "まとめて返事" }] });
  await a.relay.enqueue(turn(), started());
  assert.deepEqual(a.out, [{ type: "speech.delta", text: "まとめて返事" }, { type: "speech.final" }]);
  const b = setup({ r1: [{ event: "run.completed", output: "  " }] });
  await b.relay.enqueue(turn(), started());
  assert.deepEqual(b.out, [{ type: "speech.final" }]);
  const c = setup({ r1: [delta("少しずつ"), { event: "run.completed", output: "少しずつ" }] }); // 二重には出さない
  await c.relay.enqueue(turn(), started());
  assert.deepEqual(c.out, [{ type: "speech.delta", text: "少しずつ" }, { type: "speech.final" }]);
});

test("終わりの印のあとに来たものは捨てる", async () => {
  const { relay, out } = setup({ r1: [delta("あ"), { event: "run.completed" }, delta("遅れた"), { event: "run.failed" }] });
  await relay.enqueue(turn(), started());
  assert.deepEqual(out, [{ type: "speech.delta", text: "あ" }, { type: "speech.final" }]);
});

test("終わりの印が来ないまま流れが切れたら、speech.failed(lost)", async () => {
  const { relay, out, ended } = setup({ r1: [delta("あ")] }, { ok: false, reason: "network" });
  await relay.enqueue(turn(), started());
  assert.deepEqual(out, [{ type: "speech.delta", text: "あ" }, { type: "speech.failed" }]);
  assert.deepEqual(ended, ["lost"]);
});

test("run を始められなかったときは、流れを読まずに speech.failed(not-started)", async () => {
  const { relay, out, ended, followed } = setup({});
  await relay.enqueue(turn(), { ok: false, reason: "auth", status: 401 });
  assert.deepEqual(out, [{ type: "speech.failed" }]);
  assert.deepEqual(ended, ["not-started"]);
  assert.deepEqual(followed, []);
});

test("返事は1つずつ順に中継する。1つ目が終わるまで、2つ目の流れは読まない", async () => {
  const out: ChatEvent[] = [];
  const log: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const relay = createReplyRelay({
    follow: async (id, onEvent) => {
      log.push(`start ${id}`);
      onEvent(delta(`${id}-a`));
      if (id === "r1") await gate; // 1つ目は、ここで止まる
      onEvent(delta(`${id}-b`)); onEvent({ event: "run.completed" });
      log.push(`end ${id}`);
      return { ok: true };
    },
    publish: (e) => out.push(e),
  });
  const first = relay.enqueue(turn(), started("r1"));
  const second = relay.enqueue(turn(), started("r2"));
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(log, ["start r1"]); // 2つ目はまだ
  release();
  await Promise.all([first, second]);
  assert.deepEqual(log, ["start r1", "end r1", "start r2", "end r2"]);
  assert.deepEqual(out.map((e) => (e as { text?: string }).text ?? e.type), ["r1-a", "r1-b", "speech.final", "r2-a", "r2-b", "speech.final"]);
});

test("1つの中継が例外で失敗しても、次の返事は中継される", async () => {
  const out: ChatEvent[] = [];
  const ended: ReplyOutcome[] = [];
  const relay = createReplyRelay({
    follow: async (id, onEvent) => { if (id === "r1") throw new Error("boom"); onEvent({ event: "run.completed" }); return { ok: true }; },
    publish: (e) => out.push(e), onReplyEnded: (_t, o) => ended.push(o), log: () => {},
  });
  await relay.enqueue(turn(), started("r1"));
  await relay.enqueue(turn(), started("r2"));
  assert.deepEqual(ended, ["lost", "completed"]);
  assert.deepEqual(out, [{ type: "speech.failed" }, { type: "speech.final" }]);
});

// ---- 安全網: 返事が時間内に終わらないとき ----
// 止められるまで待ち続ける偽の follow(本物と同じく、signal で止まる)
function hangingFollow(onEventRef: { current?: (e: HermesRunEvent) => void } = {}) {
  return (_id: string, onEvent: (e: HermesRunEvent) => void, signal?: AbortSignal): Promise<FollowResult> => {
    onEventRef.current = onEvent;
    return new Promise((resolve) => signal?.addEventListener("abort", () => resolve({ ok: false, reason: "aborted" })));
  };
}

test("時間内に終わらない返事は、失敗(timeout)として終える。画面へは speech.failed が1回、終わりの通知も1回", async () => {
  const clock = fakeClock();
  const out: ChatEvent[] = [];
  const ended: ReplyOutcome[] = [];
  const ref: { current?: (e: HermesRunEvent) => void } = {};
  const relay = createReplyRelay({ follow: hangingFollow(ref), publish: (e) => out.push(e), onReplyEnded: (_t, o) => ended.push(o), timeoutMs: 600_000, timers: clock.once });
  const job = relay.enqueue(turn(), started());
  await new Promise((r) => setTimeout(r, 5));
  ref.current!(delta("途中まで"));
  clock.advance(599_999);
  assert.deepEqual(ended, []); // まだ打ち切らない
  clock.advance(1);
  await job;
  assert.deepEqual(ended, ["timeout"]);
  assert.deepEqual(out, [{ type: "speech.delta", text: "途中まで" }, { type: "speech.failed" }]);
  ref.current!(delta("遅れて届いた")); // 打ち切りのあとに来たものは捨てる
  ref.current!({ event: "run.completed" });
  assert.equal(out.length, 2);
  assert.equal(clock.count(), 0);
});

test("時間内に終われば、タイマーは片付く(打ち切りは起きない)。始められなかった返事には、タイマーを置かない", async () => {
  const clock = fakeClock();
  const ended: ReplyOutcome[] = [];
  const relay = createReplyRelay({
    follow: async (_id, onEvent) => { onEvent({ event: "run.completed" }); return { ok: true }; },
    publish: () => {}, onReplyEnded: (_t, o) => ended.push(o), timeoutMs: 1000, timers: clock.once,
  });
  await relay.enqueue(turn(), started());
  assert.equal(clock.count(), 0);
  clock.advance(5000);
  await relay.enqueue(turn(), { ok: false, reason: "auth" });
  assert.equal(clock.count(), 0);
  assert.deepEqual(ended, ["completed", "not-started"]);
});

test("打ち切りは返事ごとに数える。順番待ちの間は数えず、1つ目が終わってから2つ目の分を数え始める", async () => {
  const clock = fakeClock();
  const ended: ReplyOutcome[] = [];
  const relay = createReplyRelay({ follow: hangingFollow(), publish: () => {}, onReplyEnded: (_t, o) => ended.push(o), timeoutMs: 1000, timers: clock.once });
  const first = relay.enqueue(turn(), started("r1"));
  const second = relay.enqueue(turn(), started("r2"));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(clock.count(), 1); // 数えているのは1つ目だけ
  clock.advance(1000);
  await first;
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(clock.count(), 1); // 2つ目の分が、ここから
  clock.advance(999);
  assert.deepEqual(ended, ["timeout"]);
  clock.advance(1);
  await second;
  assert.deepEqual(ended, ["timeout", "timeout"]);
});

test("Hermes が取りこぼしを知らせてきたら、欠けた返事は流さず、失敗(lost)で終える。流れも閉じる", async () => {
  const out: ChatEvent[] = [];
  const ended: ReplyOutcome[] = [];
  let aborted = false;
  const relay = createReplyRelay({
    follow: async (_id, onEvent, signal) => {
      signal?.addEventListener("abort", () => { aborted = true; });
      onEvent(delta("途中"));
      onEvent({ event: "replay.truncated" });
      onEvent(delta("つづき")); // 取りこぼしのあとのものは捨てる
      onEvent({ event: "run.completed" });
      return { ok: true };
    },
    publish: (e) => out.push(e), onReplyEnded: (_t, o) => ended.push(o),
  });
  await relay.enqueue(turn(), started());
  assert.deepEqual(out, [{ type: "speech.delta", text: "途中" }, { type: "speech.failed" }]);
  assert.deepEqual(ended, ["lost"]);
  assert.equal(aborted, true);
});

test("止めると、読みかけの返事の流れが閉じ、順番待ちの返事は読まれず、画面にもエンジンにも何も伝わらない", async () => {
  const out: ChatEvent[] = [];
  const ended: ReplyOutcome[] = [];
  const followed: string[] = [];
  const relay = createReplyRelay({
    follow: (id, _onEvent, signal) => {
      followed.push(id);
      return new Promise((resolve) => signal?.addEventListener("abort", () => resolve({ ok: false, reason: "aborted" })));
    },
    publish: (e) => out.push(e), onReplyEnded: (_t, o) => ended.push(o),
  });
  const first = relay.enqueue(turn(), started("r1"));
  const second = relay.enqueue(turn(), started("r2"));
  await new Promise((r) => setTimeout(r, 5));
  relay.stop();
  await Promise.all([first, second]);
  assert.deepEqual(followed, ["r1"]); // 2つ目は読まれない
  assert.deepEqual(out, []);
  assert.deepEqual(ended, []);
});
