import { test } from "node:test";
import assert from "node:assert/strict";
import { CHUNK_MAX, lookAt, readMs, splitReply } from "./bubbleStack.ts";

const LONG = "お待たせいたしましたわ。ご依頼の件、3つの資料を読み比べましたの。まず、A社の案は費用が安い代わりに、保守の期間が短いようですわ。次に、B社の案は、費用は高めですけれど、サポートが手厚くて安心ですの。";

test("分け方: 短い返事は、そのまま1個", () => {
  assert.deepEqual(splitReply("あら、おはようございますわ!今日は何からやっつけましょうか?", true), ["あら、おはようございますわ!今日は何からやっつけましょうか?"]);
  assert.deepEqual(splitReply("", true), []);
});

test("分け方: 長い返事は、上限以内で、最大2文ずつ。つなげると元に戻る", () => {
  const chunks = splitReply(LONG, true);
  assert.ok(chunks.length >= 3);
  for (const c of chunks) assert.ok(c.length <= CHUNK_MAX, c);
  assert.equal(chunks.join(""), LONG);
  assert.equal(chunks[0], "お待たせいたしましたわ。ご依頼の件、3つの資料を読み比べましたの。"); // 2文で 33 文字: 上限以内なので、くっつく
});

test("分け方: 短い文は2文までくっつく(3文は、くっつけない)", () => {
  assert.deepEqual(splitReply("はい。いいえ。たぶん。", true), ["はい。いいえ。", "たぶん。"]);
});

test("分け方: 1文が上限より長いときは、「、」で切る", () => {
  const s = "これはとても長い一文でして、読点がいくつもあって、どこで切れば読みやすいかをよく考えて切りますの、おわり。";
  const chunks = splitReply(s, true, 20);
  assert.equal(chunks.join(""), s);
  for (const c of chunks) assert.ok(c.length <= 20, c);
  assert.ok(chunks[0]!.endsWith("、"));
});

test("分け方: 閉じカッコは、文の終わりといっしょに切る", () => {
  assert.deepEqual(splitReply("「ごきげんよう。」と申しましたの。", true, 12), ["「ごきげんよう。」", "と申しましたの。"]);
});

test("分け方: 改行でも切る", () => {
  assert.deepEqual(splitReply("一行め\nに行きますわ", true, 4), ["一行め", "に行きま", "すわ"]);
});

test("分け方: 届いている途中は、文が終わっていない末尾と、まだくっつくかもしれない最後を出さない", () => {
  assert.deepEqual(splitReply("お待たせいたしましたわ。ご依頼の", false), []); // 1文め: まだ次とくっつくかもしれない
  assert.deepEqual(splitReply("お待たせいたしましたわ。ご依頼の件、3つの資料を読み比べましたの。まず、", false), ["お待たせいたしましたわ。ご依頼の件、3つの資料を読み比べましたの。"]); // 2文そろった塊だけ
  assert.deepEqual(splitReply("はい。いいえ。たぶん", false), ["はい。いいえ。"]); // 2文そろった塊は、もう変わらない
  assert.deepEqual(splitReply("はい。いいえ。たぶん", true), ["はい。いいえ。", "たぶん"]); // 終われば、残りも出す
});

test("分け方: 途中で出した分は、文字が増えても、先頭から変わらない", () => {
  const full = splitReply(LONG, true);
  for (let n = 1; n <= LONG.length; n++) {
    const part = splitReply(LONG.slice(0, n), false);
    assert.deepEqual(part, full.slice(0, part.length), `${n} 文字目`);
  }
});

test("読む時間: 短くても 2.2 秒。長いほど、長い", () => {
  assert.equal(readMs("はい。"), 2200);
  assert.ok(readMs("あ".repeat(38)) > readMs("あ".repeat(20)));
});

test("見た目: 新しい2つははっきり、3つ目はほんの少し、4つ目はうしろに回り込み、5つ目は消える", () => {
  assert.deepEqual(lookAt(0), { blur: 0, opacity: 1, peek: 0 });
  assert.deepEqual(lookAt(1), { blur: 0, opacity: 1, peek: 0 });
  const third = lookAt(2);
  assert.ok(third.opacity > 0.85 && third.opacity < 1 && third.blur > 0 && third.blur < 1 && third.peek === 0);
  const fourth = lookAt(3);
  assert.equal(fourth.peek, 1);
  assert.ok(fourth.opacity > 0.7 && fourth.opacity < third.opacity);
  assert.equal(lookAt(4).opacity, 0);
});

test("見た目: なぞって動かしたときは、途中の値でなめらかにつながる", () => {
  const a = lookAt(2.2), b = lookAt(2.6);
  assert.ok(a.peek > 0 && a.peek < b.peek && b.peek < 1);
  assert.ok(lookAt(3.5).opacity < lookAt(3.1).opacity);
});
