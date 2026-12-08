import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG as cfg, resolveConfig } from "./config.ts";
import { applyEvent, EMPTY_FACTS, expire } from "./facts.ts";
import type { Facts } from "./facts.ts";
import { isFarewell, normalizeForFarewell } from "./farewell.ts";
import { decideMode } from "./mode.ts";

const phrases = cfg.farewellPhrases;

test("定型文と完全に同じなら、一致する", () => {
  assert.equal(isFarewell("バイバイ、またあとでね", phrases), true);
});

test("句読点・空白・全角半角・ひらがな・大小の違いがあっても、一致する", () => {
  assert.equal(isFarewell("バイバイ またあとでね!", phrases), true);
  assert.equal(isFarewell("  バイバイ、 またあとでね。 ", phrases), true);
  assert.equal(isFarewell("ばいばい、またあとでね", phrases), true);
  assert.equal(isFarewell("ﾊﾞｲﾊﾞｲ、またあとでね", phrases), true); // 半角カナ
  assert.equal(isFarewell("bye", ["ＢＹＥ"]), true); // 全角英字・大小
});

test("一部を含むだけの発言は、一致しない。空は一致しない", () => {
  assert.equal(isFarewell("バイバイって言わないで", phrases), false);
  assert.equal(isFarewell("バイバイ、またあとでね。ところで", phrases), false);
  assert.equal(isFarewell("", phrases), false);
  assert.equal(isFarewell("、、、", [""]), false); // 揃えて空になる発言は、空の定型文とも一致しない
});

test("揃え方: 長音記号は残る", () => {
  assert.equal(normalizeForFarewell("バイバイ、またあとでね"), "ばいばいまたあとでね");
  assert.equal(normalizeForFarewell("コーヒー"), "こーひー");
});

test("設定: farewellPhrases の検査", () => {
  assert.deepEqual(resolveConfig({ farewellPhrases: ["おやすみ", "バイバイ"] }).farewellPhrases, ["おやすみ", "バイバイ"]);
  assert.throws(() => resolveConfig({ farewellPhrases: [] }), /farewellPhrases/);
  assert.throws(() => resolveConfig({ farewellPhrases: "バイバイ" }), /farewellPhrases/);
  assert.throws(() => resolveConfig({ farewellPhrases: ["!!!"] }), /farewellPhrases/); // 揃えると空
  assert.throws(() => resolveConfig({ farewellPhrases: [1] }), /farewellPhrases/);
});

test("設定: 初期値の配列を、呼び出し側が書き換えても初期値は変わらない", () => {
  resolveConfig({}).farewellPhrases.push("x");
  assert.deepEqual(cfg.farewellPhrases, ["バイバイ、またあとでね"]);
});

// ---- 会話の流れ(部品をつなげて確かめる) ----
test("定型文を送り、返事が終わると、会話が閉じて待機になる", () => {
  let facts: Facts = EMPTY_FACTS;
  const notices: string[] = [];
  const feed = (r: ReturnType<typeof applyEvent>) => { facts = r.facts; notices.push(...r.notices.map((n) => n.type)); };

  feed(applyEvent(facts, { type: "user.typing" }, 0, cfg));
  assert.equal(decideMode(facts), "listen");
  feed(applyEvent(facts, { type: "user.sent", farewell: isFarewell("バイバイ、またあとでね", phrases) }, 1000, cfg));
  assert.equal(decideMode(facts), "talk");
  assert.deepEqual(notices, []); // 返事が終わるまでは閉じない
  feed(applyEvent(facts, { type: "reply.ended", ok: true }, 3000, cfg));
  assert.deepEqual(notices, ["conversation.closed"]);
  assert.equal(decideMode(facts), "idle");
});

test("定型文でなければ、返事が終わっても会話は閉じない。時間切れで閉じて待機になる", () => {
  let facts: Facts = EMPTY_FACTS;
  facts = applyEvent(facts, { type: "user.sent", farewell: isFarewell("お願いします", phrases) }, 0, cfg).facts;
  facts = applyEvent(facts, { type: "reply.ended", ok: true }, 2000, cfg).facts;
  assert.equal(decideMode(facts), "listen"); // 会話は続いている
  const r = expire(facts, 2000 + cfg.conversationTimeoutMs, cfg);
  assert.deepEqual(r.notices, [{ type: "conversation.closed" }]);
  assert.equal(decideMode(r.facts), "idle");
});
