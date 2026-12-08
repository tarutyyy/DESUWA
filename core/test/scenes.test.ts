// 受け入れの場面(docs/mvp-requirements.md の4章)のうち、エンジンで確かめられるもの。
// 場面5は欠番、場面9は常時運用(フェーズ5)、場面2の吹き出しはコアと画面(フェーズ3・4)の仕事。
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG as cfg } from "../src/engine/config.ts";
import { createEngine } from "../src/engine/engine.ts";
import { isFarewell } from "../src/engine/farewell.ts";
import type { EngineEvent, EngineNotice, EngineState } from "../src/engine/types.ts";

const lcg = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;

// 本番の時計役と同じ動き: nextWakeAt の時刻で advance し、出来事は時刻を指定して入れる。
function sim(seed = 1, start = 0) {
  const e = createEngine({ config: cfg, rng: lcg(seed), now: start });
  const notices: EngineNotice[] = [];
  const history: { t: number; state: EngineState }[] = [{ t: start, state: e.snapshot() }];
  const go = (t: number, event?: EngineEvent): EngineState => {
    for (;;) {
      const next = e.nextWakeAt();
      if (next === null || next > t) break;
      notices.push(...e.advance(next));
      history.push({ t: next, state: e.snapshot() });
    }
    if (event) notices.push(...e.handle(event, t));
    else notices.push(...e.advance(t));
    const s = e.snapshot();
    history.push({ t, state: s });
    return s;
  };
  return { e, go, notices, history };
}

const typing: EngineEvent = { type: "user.typing" };
const sent = (text = "こんにちは"): EngineEvent => ({ type: "user.sent", farewell: isFarewell(text, cfg.farewellPhrases) });
const replyEnded = (ok = true): EngineEvent => ({ type: "reply.ended", ok });
const toolStart = (id: string, kind: "research" | "write" | "task"): EngineEvent => ({ type: "tool.started", id, kind });
const toolEnd = (id: string, ok = true): EngineEvent => ({ type: "tool.finished", id, ok });
const closed = (n: EngineNotice[]) => n.filter((x) => x.type === "conversation.closed").length;

test("場面1 放っておく: 数分のあいだ、待機の4つの動作が切り替わりながら続く", () => {
  const s = sim();
  s.go(5 * 60_000);
  const states = s.history.map((h) => h.state);
  assert.ok(states.every((x) => x.mode === "idle" && x.expression === "neutral"));
  assert.deepEqual(new Set(states.map((x) => x.activity)), new Set(["tea", "read", "snack", "window"]));
  // 切り替わった回数(同じ動作が続けて選ばれないことは、1-7 のテストで確かめている)
  const seq = states.map((x) => x.activity).filter((a, i, arr) => i === 0 || a !== arr[i - 1]);
  assert.ok(seq.length >= 8, `切り替え回数: ${seq.length}`); // 5分で、平均30秒ごと → 約10回
});

test("場面2 話しかける: 入力で傾聴、送信でお話。返事のあとも、すぐ待機へは戻らない", () => {
  const s = sim();
  assert.equal(s.go(10_000, typing).mode, "listen");
  s.go(11_000, sent()); // 傾聴の最低表示時間のあいだ
  assert.equal(s.go(11_500).mode, "talk");
  assert.equal(s.go(14_000, replyEnded()).mode, "listen"); // 返事が終わったら、聞く姿勢
  assert.equal(s.go(14_000 + 30_000).mode, "listen"); // 30秒たっても、お茶を飲み始めない
  assert.equal(s.go(14_000 + cfg.conversationTimeoutMs - 1).mode, "listen");
  assert.equal(s.go(14_000 + cfg.conversationTimeoutMs).mode, "idle"); // 60秒の無操作で戻る
  const between = s.history.filter((h) => h.t >= 10_000 && h.t < 14_000 + cfg.conversationTimeoutMs);
  assert.ok(between.every((h) => h.state.mode !== "idle"));
});

test("場面3 調べ物を頼む: 調べる動作になり、終わると返事と喜びの表情になる", () => {
  const s = sim();
  s.go(10_000, sent("〇〇について調べて"));
  assert.equal(s.go(12_000, toolStart("t1", "research")).activity, "research");
  assert.equal(s.go(12_000).mode, "work");
  assert.equal(s.go(15_000, toolEnd("t1")).mode, "talk"); // ツールは終わり、返事を話す
  assert.equal(s.go(15_000).expression, "neutral"); // まだ返事の途中。喜ばない
  const after = s.go(16_000, replyEnded());
  assert.equal(after.expression, "joy");
  assert.equal(s.go(16_000 + cfg.expressionRevertMs).expression, "neutral"); // 時間で戻る
});

test("場面4 作業中に割り込む: 入力でその場で傾聴。やめると作業へ戻る", () => {
  const s = sim();
  s.go(10_000, sent());
  assert.equal(s.go(12_000, toolStart("t1", "task")).mode, "work");
  const t = s.go(14_000, typing);
  assert.deepEqual([t.mode, t.activity], ["listen", "listening"]);
  assert.equal(s.go(14_000 + cfg.typingHoldMs - 1).mode, "listen"); // 入力が続いているあいだ
  const back = s.go(14_000 + cfg.typingHoldMs); // 入力をやめて約3秒
  assert.deepEqual([back.mode, back.activity], ["work", "task"]);
});

test("場面4 作業中に割り込む: 送信したあと、作業が続いていれば作業へ戻る", () => {
  const s = sim();
  s.go(10_000, sent());
  s.go(12_000, toolStart("t1", "task"));
  s.go(14_000, typing);
  s.go(15_000, sent("もう1つお願い"));
  assert.equal(s.go(15_500).mode, "work"); // ツールが動いているので、お話より作業が優先
});

test("場面6 失敗: ツールが失敗すると、困りの表情になり、時間で戻る", () => {
  const s = sim();
  s.go(10_000, toolStart("t1", "task"));
  assert.equal(s.go(11_000, toolEnd("t1", false)).expression, "trouble");
  assert.equal(s.go(11_000 + cfg.expressionRevertMs - 1).expression, "trouble");
  assert.equal(s.go(11_000 + cfg.expressionRevertMs).expression, "neutral");
});

test("場面6 失敗: 返事が失敗したときも、困りの表情になる", () => {
  const s = sim();
  s.go(10_000, sent());
  assert.equal(s.go(12_000, replyEnded(false)).expression, "trouble");
});

test("場面7 会話の終わり: 定型文を送ると、返事のあとで待機に戻る", () => {
  const s = sim();
  s.go(10_000, typing);
  assert.equal(s.go(11_000, sent("バイバイ、またあとでね")).mode, "listen"); // 返事を待つあいだは閉じない
  assert.equal(s.go(11_500).mode, "talk"); // 返事を話す
  assert.equal(closed(s.notices), 0);
  assert.equal(s.go(14_000, replyEnded()).mode, "idle"); // 返事が終わると、待機へ
  assert.equal(closed(s.notices), 1);
  assert.equal(s.go(14_000 + cfg.conversationTimeoutMs * 2).mode, "idle");
  assert.equal(closed(s.notices), 1); // 通知は1回だけ
});

test("場面7 会話の終わり: 何も言わずに離れても、約60秒後に待機へ戻る", () => {
  const s = sim();
  s.go(10_000, typing);
  assert.equal(s.go(10_000 + cfg.conversationTimeoutMs - 1).mode, "listen");
  assert.equal(s.go(10_000 + cfg.conversationTimeoutMs).mode, "idle");
  assert.equal(closed(s.notices), 1);
});

test("場面8 再起動: 作り直したエンジンは、待機から始まる(前の状態を持ち越さない)", () => {
  const before = sim();
  before.go(10_000, sent());
  before.go(12_000, toolStart("t1", "task"));
  before.go(13_000, toolEnd("t1", false));
  assert.equal(before.e.snapshot().expression, "trouble");

  const after = sim(1, 20_000); // コアの再起動 = 新しいエンジン
  assert.deepEqual([after.e.snapshot().mode, after.e.snapshot().expression], ["idle", "neutral"]);
  assert.equal(after.notices.length, 0);
  assert.ok(after.e.nextWakeAt()! > 20_000);
});
