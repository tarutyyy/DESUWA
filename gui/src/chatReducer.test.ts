import { test } from "node:test";
import assert from "node:assert/strict";
import { chatReducer, initialChat, isThinking, parseChatEvent, toAction } from "./chatReducer.ts";
import type { ChatAction, ChatState } from "./chatReducer.ts";

// 状態を凍らせて渡す(書き換える実装なら、例外で落ちる)
const freeze = (s: ChatState): ChatState => { s.bubbles.forEach(Object.freeze); Object.freeze(s.bubbles); return Object.freeze(s); };
const run = (...actions: ChatAction[]) => actions.reduce((s, a) => freeze(chatReducer(freeze(s), a)), initialChat);
const view = (s: ChatState) => s.bubbles.map((b) => `${b.from}/${b.status}:${b.text}`);
const delta = (text: string): ChatAction => ({ type: "speech.delta", text });
const snapshot = (text: string): ChatAction => ({ type: "speech.snapshot", text });
const final: ChatAction = { type: "speech.final" };
const failed: ChatAction = { type: "speech.failed" };
const idle: ChatAction = { type: "speech.idle" };

test("言葉を足していき、final で閉じる。次の返事は、別の吹き出し", () => {
  assert.deepEqual(view(run(delta("ごきげん"), delta("よう"))), ["ojo/streaming:ごきげんよう"]);
  assert.deepEqual(view(run(delta("ごきげん"), delta("よう"), final)), ["ojo/done:ごきげんよう"]);
  assert.deepEqual(view(run(delta("一"), final, delta("二"), final)), ["ojo/done:一", "ojo/done:二"]);
});

test("言葉の無いまま終わった返事(final)は、何も出さない。言葉の無い失敗(failed)は、失敗の吹き出しを出す", () => {
  assert.deepEqual(view(run(final)), []);
  assert.deepEqual(view(run(failed)), ["ojo/failed:"]);
});

test("途中までの言葉があって失敗したら、その言葉を残して failed にする", () => {
  assert.deepEqual(view(run(delta("途中"), failed)), ["ojo/failed:途中"]);
});

test("snapshot: 表示中の返事の文字で始まっていれば、同じ返事の続きとして丸ごと置き換える(二重にならない)", () => {
  assert.deepEqual(view(run(delta("ごきげん"), snapshot("ごきげんよう、お"), delta("嬢様"), final)), ["ojo/done:ごきげんよう、お嬢様"]);
  assert.deepEqual(view(run(delta("ごきげん"), snapshot("ごきげん"))), ["ojo/streaming:ごきげん"]); // 同じ内容でも、二重にならない
});

test("snapshot: 表示中の返事の文字で始まっていなければ、別の返事。古い方は interrupted で閉じ、新しい吹き出しを作る", () => {
  assert.deepEqual(view(run(delta("一つ目"), snapshot("二つ目"), final)), ["ojo/interrupted:一つ目", "ojo/done:二つ目"]);
});

test("snapshot: 表示中の返事が無ければ、新しい吹き出しを作る", () => {
  assert.deepEqual(view(run(snapshot("ここまで"), delta("続き"))), ["ojo/streaming:ここまで続き"]);
  assert.deepEqual(view(run(delta("前"), final, snapshot("次"))), ["ojo/done:前", "ojo/streaming:次"]);
});

test("idle: 終わっていない返事は interrupted で閉じる。そのあとの言葉は、新しい吹き出しへ", () => {
  assert.deepEqual(view(run(delta("途中"), idle, delta("次"), final)), ["ojo/interrupted:途中", "ojo/done:次"]);
});

test("idle: 終わっていない返事が無ければ、何も変えない(同じ内容を返す)", () => {
  assert.deepEqual(chatReducer(initialChat, idle), initialChat);
  const done = run(delta("あ"), final);
  assert.deepEqual(chatReducer(done, idle), done);
});

test("自分の発言の追加と取り消し。取り消すと、返事を待つ「…」も一緒に消える", () => {
  const s = run({ type: "me.sent", id: "m1", text: "こんにちは" }, delta("はい"), { type: "me.sent", id: "m2", text: "もう一度" }, { type: "me.unsent", id: "m1" });
  assert.deepEqual(view(s), ["ojo/streaming:はい", "me/done:もう一度", "ojo/waiting:"]); // m1 は、取り消された(「…」が先に返事になっていたので、その返事は残る)
  assert.deepEqual(view(run({ type: "me.sent", id: "m1", text: "a" }, { type: "me.unsent", id: "m1" })), []);
  assert.deepEqual(view(run({ type: "me.unsent", id: "ない" })), []); // 無い id の取り消しは、何も起きない
});

test("返事の吹き出しの id は、重ならない(自分の発言の id とも)", () => {
  const ids = run({ type: "me.sent", id: "m1", text: "a" }, delta("1"), final, delta("2"), final, failed).bubbles.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("parseChatEvent: 5種類を読み、壊れたデータ・知らない種類・形違いは null", () => {
  assert.deepEqual(parseChatEvent('{"type":"speech.delta","text":"あ"}'), { type: "speech.delta", text: "あ" });
  assert.deepEqual(parseChatEvent('{"type":"speech.snapshot","text":""}'), { type: "speech.snapshot", text: "" });
  assert.deepEqual(parseChatEvent('{"type":"speech.final"}'), { type: "speech.final" });
  assert.deepEqual(parseChatEvent('{"type":"speech.failed"}'), { type: "speech.failed" });
  assert.deepEqual(parseChatEvent('{"type":"speech.idle"}'), { type: "speech.idle" });
  for (const bad of ["", "{", "null", "[]", "1", '"x"', '{"type":"speech.delta"}', '{"type":"speech.delta","text":1}', '{"type":"speech.snapshot"}', '{"type":"nanika"}', "{}"]) {
    assert.equal(parseChatEvent(bad), null, bad);
  }
});

const said = (id: string, text: string): ChatAction => ({ type: "me.sent", id, text });

test("送ると、すぐに返事を待つ「…」が出る。最初の言葉が来ると、その吹き出しが返事になる(新しい吹き出しは増えない)", () => {
  assert.deepEqual(view(run(said("m1", "こんにちは"))), ["me/done:こんにちは", "ojo/waiting:"]);
  assert.deepEqual(view(run(said("m1", "こんにちは"), delta("はい"))), ["me/done:こんにちは", "ojo/streaming:はい"]);
  assert.deepEqual(view(run(said("m1", "こんにちは"), delta("はい"), delta("、"), final)), ["me/done:こんにちは", "ojo/done:はい、"]);
});

test("言葉が無いまま終わった返事(final)は、「…」を消す。失敗(failed)は、「…」が失敗の吹き出しになる", () => {
  assert.deepEqual(view(run(said("m1", "a"), final)), ["me/done:a"]);
  assert.deepEqual(view(run(said("m1", "a"), failed)), ["me/done:a", "ojo/failed:"]);
  assert.deepEqual(view(run(said("m1", "a"), delta("途中"), failed)), ["me/done:a", "ojo/failed:途中"]);
});

test("発言が重なったとき、先に届く返事は先の「…」へ、次の返事は次の「…」へ入る(順番が入れ替わらない)", () => {
  const s = run(said("m1", "いち"), said("m2", "に"), delta("1-a"), delta("1-b"), final, delta("2-a"), final);
  assert.deepEqual(view(s), ["me/done:いち", "ojo/done:1-a1-b", "me/done:に", "ojo/done:2-a"]);
  // 最初の返事に言葉が無ければ、先の「…」だけが消える
  assert.deepEqual(view(run(said("m1", "いち"), said("m2", "に"), final, delta("2-a"))), ["me/done:いち", "me/done:に", "ojo/streaming:2-a"]);
});

test("idle: 待っている「…」も、切れている間に終わったものとして閉じる(interrupted)。そのあとの言葉は、新しい吹き出しへ", () => {
  assert.deepEqual(view(run(said("m1", "a"), idle)), ["me/done:a", "ojo/interrupted:"]);
  assert.deepEqual(view(run(said("m1", "a"), idle, delta("次"))), ["me/done:a", "ojo/interrupted:", "ojo/streaming:次"]);
});

test("snapshot: 待っている「…」があれば、それが返事になる。別の返事なら、古い方を閉じて、「…」が新しい返事になる", () => {
  assert.deepEqual(view(run(said("m1", "a"), snapshot("ここまで"))), ["me/done:a", "ojo/streaming:ここまで"]);
  assert.deepEqual(view(run(delta("一つ目"), said("m2", "b"), snapshot("二つ目"))), ["ojo/interrupted:一つ目", "me/done:b", "ojo/streaming:二つ目"]);
});

test("toAction: 別の画面の発言は、自分の発言と同じ形(me.sent)にして出す。自分の名札のものは、無視する。ほかの出来事は、そのまま", () => {
  const ids = ["s1", "s2"]; const next = () => ids.shift()!;
  assert.deepEqual(toAction({ type: "user.said", text: "ほかの端末", from: "other" }, "mine", next), { type: "me.sent", id: "s1", text: "ほかの端末" });
  assert.deepEqual(toAction({ type: "user.said", text: "名札なし(道具など)", from: null }, "mine", next), { type: "me.sent", id: "s2", text: "名札なし(道具など)" });
  assert.equal(toAction({ type: "user.said", text: "自分", from: "mine" }, "mine", next), null);
  assert.deepEqual(toAction({ type: "speech.delta", text: "あ" }, "mine", next), { type: "speech.delta", text: "あ" });
  assert.deepEqual(toAction({ type: "speech.idle" }, "mine", next), { type: "speech.idle" });
});

test("別の画面の発言のあと、返事が届くまでの流れ: 発言 →「…」→ 返事。自分の発言のエコーは、二重にならない", () => {
  const myId = "mine"; let n = 0; const next = () => `s${++n}`;
  const feed = (...events: Parameters<typeof toAction>[0][]) => events.reduce((st, e) => { const a = toAction(e, myId, next); return a === null ? st : freeze(chatReducer(freeze(st), a)); }, initialChat);
  assert.deepEqual(view(feed({ type: "user.said", text: "スマホから", from: "phone" }, { type: "speech.delta", text: "はい" }, { type: "speech.final" })), ["me/done:スマホから", "ojo/done:はい"]);
  // 自分の送信: 画面が先に me.sent で出し、流れてきた自分の名札の発言は無視される
  const mine = run(said("m1", "自分"));
  const echoed = [{ type: "user.said", text: "自分", from: myId } as const].reduce((st, e) => { const a = toAction(e, myId, next); return a === null ? st : chatReducer(st, a); }, mine);
  assert.deepEqual(view(echoed), ["me/done:自分", "ojo/waiting:"]);
});

test("parseChatEvent: user.said は、文字の本文と、文字か null の名札が揃っているときだけ読む", () => {
  assert.deepEqual(parseChatEvent('{"type":"user.said","text":"あ","from":"abc"}'), { type: "user.said", text: "あ", from: "abc" });
  assert.deepEqual(parseChatEvent('{"type":"user.said","text":"あ","from":null}'), { type: "user.said", text: "あ", from: null });
  for (const bad of ['{"type":"user.said","text":"あ"}', '{"type":"user.said","from":"a"}', '{"type":"user.said","text":1,"from":"a"}', '{"type":"user.said","text":"あ","from":1}']) {
    assert.equal(parseChatEvent(bad), null, bad);
  }
});

test("isThinking: 返事の最初の言葉を待つ間だけ true", () => {
  const waiting = run({ type: "me.sent", id: "m1", text: "こんにちは" });
  assert.equal(isThinking(waiting.bubbles), true);
  assert.equal(isThinking(chatReducer(waiting, delta("はい")).bubbles), false);
  assert.equal(isThinking(initialChat.bubbles), false);
});
