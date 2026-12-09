import { test } from "node:test";
import assert from "node:assert/strict";
import { chatReducer, initialChat, parseChatEvent } from "./chatReducer.ts";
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

test("idle: 終わっていない返事が無ければ、何も変えない(同じ状態を返す)", () => {
  assert.equal(chatReducer(initialChat, idle), initialChat);
  const done = run(delta("あ"), final);
  assert.equal(chatReducer(done, idle), done);
});

test("自分の発言の追加と取り消し。返事の吹き出しとは混ざらない", () => {
  const s = run({ type: "me.sent", id: "m1", text: "こんにちは" }, delta("はい"), { type: "me.sent", id: "m2", text: "もう一度" }, { type: "me.unsent", id: "m1" });
  assert.deepEqual(view(s), ["ojo/streaming:はい", "me/done:もう一度"]);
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
