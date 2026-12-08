import { test } from "node:test";
import assert from "node:assert/strict";
import { createChatFlow } from "./chat-flow.ts";
import { DEFAULT_CONFIG as cfg } from "./engine/config.ts";
import type { EngineEvent } from "./engine/types.ts";

function setup(phrases: readonly string[] = cfg.farewellPhrases) {
  const events: EngineEvent[] = [];
  const flow = createChatFlow({ submit: (e) => events.push(e), farewellPhrases: phrases });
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
  const flow = createChatFlow({ submit: () => { throw new Error("boom"); }, farewellPhrases: cfg.farewellPhrases });
  assert.throws(() => flow.handle({ parts: [{ type: "text", text: "a" }] }), /boom/);
});
