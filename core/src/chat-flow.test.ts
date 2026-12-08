import { test } from "node:test";
import assert from "node:assert/strict";
import { createChatFlow } from "./chat-flow.ts";
import { DEFAULT_CONFIG as cfg } from "./engine/config.ts";
import { createEngine } from "./engine/engine.ts";
import { createDriver } from "./driver.ts";
import type { ChatTurn } from "./chat-flow.ts";
import type { EngineEvent } from "./engine/types.ts";
import { fakeClock } from "../test/fake-clock.ts";

function setup(phrases: readonly string[] = cfg.farewellPhrases) {
  const events: EngineEvent[] = [];
  const flow = createChatFlow({ submit: (e) => events.push(e), farewellPhrases: phrases, newSessionId: () => "s" });
  const say = (text: string) => flow.handle({ parts: [{ type: "text", text }] });
  return { events, say };
}

test("普通の発言は、定型文の印なしの user.sent になる", () => {
  const { events, say } = setup();
  say("こんにちは、お嬢様");
  assert.deepEqual(events, [{ type: "user.sent", farewell: false }]);
});

test("定型文は、印つきの user.sent になる。句読点・空白・全角半角・かなの違いは無視する", () => {
  const { events, say } = setup();
  for (const t of ["バイバイ、またあとでね", "バイバイ またあとでね", "ばいばい、またあとでね。", "ﾊﾞｲﾊﾞｲ、またあとでね！", "  バイバイ、 またあとでね  "]) say(t);
  assert.equal(events.length, 5);
  for (const e of events) assert.deepEqual(e, { type: "user.sent", farewell: true });
});

test("定型文を含むだけの発言や、言い換えは、定型文にならない", () => {
  const { events, say } = setup();
  say("バイバイ、またあとでね。今日は楽しかった");
  say("さようなら");
  say("バイバイ");
  assert.deepEqual(events.map((e) => (e as { farewell: boolean }).farewell), [false, false, false]);
});

test("設定した定型文を使う(あとから増やせる)", () => {
  const { events, say } = setup(["おやすみなさい"]);
  say("おやすみなさい");
  say("バイバイ、またあとでね");
  assert.deepEqual(events.map((e) => (e as { farewell: boolean }).farewell), [true, false]);
});

test("エンジンへ渡す出来事に、本文は入らない", () => {
  const { events, say } = setup();
  say("ひみつの話です");
  assert.deepEqual(Object.keys(events[0]!).sort(), ["farewell", "type"]);
  assert.ok(!JSON.stringify(events).includes("ひみつ"));
});

test("渡し先が失敗したら、そのまま投げる", () => {
  const flow = createChatFlow({ submit: () => { throw new Error("boom"); }, farewellPhrases: cfg.farewellPhrases, newSessionId: () => "s" });
  assert.throws(() => flow.handle({ parts: [{ type: "text", text: "a" }] }), /boom/);
});

// ---- 3-3: セッション。本物のエンジンと駆動役(偽の時計)を使う ----
function withEngine() {
  const clock = fakeClock();
  const engine = createEngine({ config: cfg, rng: () => 0.5, now: clock.now() });
  const driver = createDriver({ engine, now: clock.now, timers: clock.once });
  const turns: ChatTurn[] = [];
  let n = 0;
  const ids: string[] = [];
  const flow = createChatFlow({
    submit: (e) => driver.submit(e),
    farewellPhrases: cfg.farewellPhrases,
    newSessionId: () => { const id = `s${++n}`; ids.push(id); return id; },
    deliver: (t) => turns.push(t),
  });
  driver.onNotice((x) => flow.onNotice(x));
  const say = (text: string) => flow.handle({ parts: [{ type: "text", text }] });
  const reply = () => driver.submit({ type: "reply.ended", ok: true });
  return { clock, driver, flow, turns, ids, say, reply };
}
// 名札の「同じ・別」だけを見る形にする(最初に出た名札を A、次に出た別の名札を B … と呼ぶ)
const sessions = (turns: ChatTurn[]) => {
  const seen: string[] = [];
  return turns.map((t) => {
    assert.equal(typeof t.sessionId, "string"); // 名札なし(null)で渡されることはない
    assert.ok(t.sessionId.length > 0);
    if (!seen.includes(t.sessionId)) seen.push(t.sessionId);
    return String.fromCharCode(65 + seen.indexOf(t.sessionId));
  });
};

test("最初の発言で名札ができ、会話が続く間は同じ名札を使い、本文も一緒に渡される", () => {
  const { clock, say, reply, turns } = withEngine();
  say("こんにちは");
  clock.advance(5_000); reply();
  clock.advance(20_000); say("つづきです");
  assert.deepEqual(sessions(turns), ["A", "A"]);
  assert.deepEqual(turns[1]!.message, { parts: [{ type: "text", text: "つづきです" }] });
});

test("「バイバイ」のあと(返事が終わって会話が閉じたあと)の発言は、別の名札になる", () => {
  const { clock, say, reply, turns, flow } = withEngine();
  say("こんにちは"); clock.advance(1_000); reply();
  say("バイバイ、またあとでね");
  assert.equal(flow.currentSessionId(), turns[0]!.sessionId); // 挨拶の返事を待っている間は、まだ同じ名札
  clock.advance(1_000); reply(); // 挨拶が終わって、会話が閉じる
  assert.equal(flow.currentSessionId(), null);
  clock.advance(5_000); say("ただいま");
  assert.deepEqual(sessions(turns), ["A", "A", "B"]);
});

test("60秒の時間切れで会話が閉じたあとの発言も、別の名札になる", () => {
  const { clock, say, reply, turns, flow } = withEngine();
  say("こんにちは"); clock.advance(1_000); reply();
  clock.advance(cfg.conversationTimeoutMs + 1_000); // タイマーが動いて、会話が閉じる
  assert.equal(flow.currentSessionId(), null);
  say("おはよう");
  assert.deepEqual(sessions(turns), ["A", "B"]);
});

test("時間切れの直前(閉じる処理が遅れている)に来た発言でも、閉じたはずの古い名札を使わない", () => {
  const { clock, say, reply, turns, flow } = withEngine();
  say("こんにちは"); clock.advance(1_000); reply();
  clock.set(clock.now() + cfg.conversationTimeoutMs + 1_000); // 期限は過ぎたが、タイマーはまだ動いていない
  assert.equal(flow.currentSessionId(), turns[0]!.sessionId);
  say("おはよう");
  assert.deepEqual(sessions(turns), ["A", "B"]);
  assert.equal(flow.currentSessionId(), turns[1]!.sessionId); // 新しい会話の名札が残っている
  assert.notEqual(turns[1]!.sessionId, turns[0]!.sessionId);
});

test("入力中の合図だけでは、名札は作られない", () => {
  const { driver, flow, ids } = withEngine();
  driver.submit({ type: "user.typing" });
  assert.equal(flow.currentSessionId(), null);
  assert.deepEqual(ids, []);
});

test("名札を作れなかったら、エンジンには何も渡さずに失敗する(お話中のまま残らない)", () => {
  const clock = fakeClock();
  const engine = createEngine({ config: cfg, rng: () => 0.5, now: clock.now() });
  const driver = createDriver({ engine, now: clock.now, timers: clock.once });
  const flow = createChatFlow({
    submit: (e) => driver.submit(e),
    farewellPhrases: cfg.farewellPhrases,
    newSessionId: () => { throw new Error("no random"); },
  });
  clock.advance(2_000);
  assert.throws(() => flow.handle({ parts: [{ type: "text", text: "a" }] }), /no random/);
  assert.equal(driver.current().mode, "idle");
  assert.equal(flow.currentSessionId(), null);
});
