import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG as cfg } from "./config.ts";
import { applyEvent, EMPTY_FACTS, expire, nextExpiry } from "./facts.ts";
import type { Facts } from "./facts.ts";
import type { EngineEvent, EngineNotice } from "./types.ts";

const closed: EngineNotice[] = [{ type: "conversation.closed" }];

// 出来事を順に入れる小道具
function run(steps: [number, EngineEvent][], start: Facts = EMPTY_FACTS) {
  let facts = start;
  const notices: EngineNotice[] = [];
  for (const [now, e] of steps) {
    const r = applyEvent(facts, e, now, cfg);
    facts = r.facts;
    notices.push(...r.notices);
  }
  return { facts, notices };
}

test("入力中: 合図から typingHoldMs だけ有効で、時間が来ると消える", () => {
  const { facts } = run([[1000, { type: "user.typing" }]]);
  assert.equal(facts.typingUntil, 1000 + cfg.typingHoldMs);
  assert.equal(facts.lastActivityAt, 1000); // 会話も始まる
  assert.equal(expire(facts, 3999, cfg).facts.typingUntil, 4000);
  assert.equal(expire(facts, 4000, cfg).facts.typingUntil, null);
});

test("入力中の合図が続くと、期限が延びる", () => {
  const { facts } = run([[0, { type: "user.typing" }], [2000, { type: "user.typing" }]]);
  assert.equal(facts.typingUntil, 2000 + cfg.typingHoldMs);
});

test("送信すると入力中が消え、お話中になる", () => {
  const { facts } = run([[0, { type: "user.typing" }], [500, { type: "user.sent", farewell: false }]]);
  assert.equal(facts.typingUntil, null);
  assert.equal(facts.talking, true);
  const ended = applyEvent(facts, { type: "reply.ended", ok: true }, 2000, cfg).facts;
  assert.equal(ended.talking, false);
  assert.equal(ended.lastActivityAt, 2000);
});

test("ツール: 開始で追加、終了で削除、知らない id の終了は無視", () => {
  const a = run([[0, { type: "tool.started", id: "t1", kind: "research" }]]).facts;
  assert.deepEqual(a.tools, [{ id: "t1", kind: "research", expiresAt: cfg.toolExpiryMs }]);
  assert.equal(a.lastActivityAt, null); // 会話していないので、会話は始まらない
  const b = applyEvent(a, { type: "tool.finished", id: "zzz", ok: true }, 10, cfg).facts;
  assert.equal(b, a);
  const c = applyEvent(a, { type: "tool.finished", id: "t1", ok: true }, 10, cfg).facts;
  assert.deepEqual(c.tools, []);
});

test("ツール: 終了の通知が来なければ toolExpiryMs で消える", () => {
  const { facts } = run([[0, { type: "tool.started", id: "t1", kind: "task" }]]);
  assert.equal(expire(facts, cfg.toolExpiryMs - 1, cfg).facts.tools.length, 1);
  assert.equal(expire(facts, cfg.toolExpiryMs, cfg).facts.tools.length, 0);
});

test("会話: 最後の操作から conversationTimeoutMs で閉じ、知らせが出る", () => {
  const { facts } = run([[0, { type: "user.typing" }]]);
  const t = cfg.conversationTimeoutMs;
  assert.deepEqual(expire(facts, t - 1, cfg).notices, []);
  const r = expire(facts, t, cfg);
  assert.deepEqual(r.notices, closed);
  assert.equal(r.facts.lastActivityAt, null);
});

test("会話: お話中は切れず、返事が終わってから数え直す", () => {
  const { facts } = run([[0, { type: "user.sent", farewell: false }]]);
  assert.equal(nextExpiry(facts, cfg), null);
  assert.deepEqual(expire(facts, 10 * cfg.conversationTimeoutMs, cfg).notices, []);
  const ended = applyEvent(facts, { type: "reply.ended", ok: true }, 200_000, cfg).facts;
  assert.equal(nextExpiry(ended, cfg), 200_000 + cfg.conversationTimeoutMs);
});

test("会話: ツール実行中は切れず、終了から数え直す", () => {
  const { facts } = run([
    [0, { type: "user.sent", farewell: false }],
    [100, { type: "tool.started", id: "t1", kind: "task" }],
    [200, { type: "reply.ended", ok: true }],
  ]);
  assert.equal(expire(facts, 100_000, cfg).notices.length, 0); // ツールがあるので閉じない
  const done = applyEvent(facts, { type: "tool.finished", id: "t1", ok: true }, 50_000, cfg).facts;
  assert.equal(nextExpiry(done, cfg), 50_000 + cfg.conversationTimeoutMs);
});

test("会話: ツールが失効したら、その時刻から数え直す", () => {
  const { facts } = run([
    [0, { type: "user.sent", farewell: false }],
    [0, { type: "tool.started", id: "t1", kind: "task" }],
    [10, { type: "reply.ended", ok: true }],
  ]);
  const r = expire(facts, cfg.toolExpiryMs, cfg);
  assert.deepEqual(r.notices, []);
  assert.equal(r.facts.lastActivityAt, cfg.toolExpiryMs);
  assert.equal(nextExpiry(r.facts, cfg), cfg.toolExpiryMs + cfg.conversationTimeoutMs);
});

test("終わりの挨拶: 返事が終わると会話が閉じ、知らせが出る", () => {
  const sent = run([[0, { type: "user.sent", farewell: true }]]);
  assert.equal(sent.facts.farewellPending, true);
  assert.deepEqual(sent.notices, []);
  const r = applyEvent(sent.facts, { type: "reply.ended", ok: true }, 3000, cfg);
  assert.deepEqual(r.notices, closed);
  assert.equal(r.facts.lastActivityAt, null);
  assert.equal(r.facts.farewellPending, false);
  assert.equal(r.facts.talking, false);
});

test("返事が失敗で終わると、実行中のツールの印を消す(完了なら残す)", () => {
  const steps: [number, EngineEvent][] = [
    [0, { type: "user.sent", farewell: false }],
    [10, { type: "tool.started", id: "a", kind: "task" }],
  ];
  const failed = run([...steps, [5000, { type: "reply.ended", ok: false }]]);
  assert.deepEqual(failed.facts.tools, []);
  assert.equal(failed.facts.talking, false);
  const done = run([...steps, [5000, { type: "reply.ended", ok: true }]]);
  assert.equal(done.facts.tools.length, 1);
});

test("次の失効時刻: 何もなければ null、複数あれば一番近いもの", () => {
  assert.equal(nextExpiry(EMPTY_FACTS, cfg), null);
  const { facts } = run([
    [0, { type: "user.typing" }],
    [0, { type: "tool.started", id: "t1", kind: "write" }],
  ]);
  assert.equal(nextExpiry(facts, cfg), cfg.typingHoldMs);
});

test("入れた事実は書き換えられない(元の値は変わらない)", () => {
  const before = structuredClone(EMPTY_FACTS);
  applyEvent(EMPTY_FACTS, { type: "user.typing" }, 5, cfg);
  assert.deepEqual(EMPTY_FACTS, before);
});

// ---- 1-5: 時間の境目 ----

// 事実に対して、時刻を細かく刻んで expire を呼ぶ
function stepExpire(start: Facts, from: number, to: number, step: number) {
  let facts = start;
  const notices: EngineNotice[] = [];
  for (let t = from; t <= to; t += step) {
    const r = expire(facts, t, cfg);
    facts = r.facts;
    notices.push(...r.notices);
  }
  return { facts, notices };
}

test("大きく時間が飛んでも、取りこぼさず全部片づく", () => {
  const { facts } = run([
    [0, { type: "user.typing" }],
    [0, { type: "tool.started", id: "t1", kind: "research" }],
  ]);
  const r = expire(facts, 10 * 60_000, cfg);
  assert.equal(r.facts.typingUntil, null);
  assert.deepEqual(r.facts.tools, []);
  assert.equal(r.facts.lastActivityAt, null); // ツール失効から数え直した上で、会話も閉じた
  assert.deepEqual(r.notices, closed);
});

test("同時に切れても、知らせは1回だけ", () => {
  const { facts } = run([[0, { type: "user.typing" }]]);
  const at = cfg.conversationTimeoutMs;
  const first = expire(facts, at, cfg);
  assert.deepEqual(first.notices, closed);
  assert.deepEqual(expire(first.facts, at + 1000, cfg).notices, []); // もう一度呼んでも出ない
});

test("刻んで進めても、一度に飛ばしても同じ結果", () => {
  const { facts } = run([
    [0, { type: "user.typing" }],
    [1000, { type: "tool.started", id: "t1", kind: "write" }],
    [1500, { type: "tool.finished", id: "t1", ok: true }],
  ]);
  const end = 5 * 60_000;
  const stepped = stepExpire(facts, 1500, end, 500);
  const jumped = expire(facts, end, cfg);
  assert.deepEqual(stepped.facts, jumped.facts);
  assert.deepEqual(stepped.notices, jumped.notices);
});

test("ツールが失効する時刻に会話の期限が重なっても、数え直しが優先される", () => {
  // 会話の最後の操作が 0、ツールは 0 に開始。ツール失効(120秒)後に、そこから60秒数え直す。
  const { facts } = run([
    [0, { type: "user.sent", farewell: false }],
    [0, { type: "tool.started", id: "t1", kind: "task" }],
    [0, { type: "reply.ended", ok: true }],
  ]);
  const at = cfg.toolExpiryMs + cfg.conversationTimeoutMs;
  assert.deepEqual(expire(facts, at - 1, cfg).notices, []);
  assert.deepEqual(expire(facts, at, cfg).notices, closed);
});
