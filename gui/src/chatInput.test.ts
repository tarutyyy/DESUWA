import { test } from "node:test";
import assert from "node:assert/strict";
import { checkBeforeSend, countChars, describeSend, shouldSendOnKey } from "./chatInput.ts";

const key = (o: Partial<Parameters<typeof shouldSendOnKey>[0]> = {}) => ({ key: "Enter", shiftKey: false, isComposing: false, keyCode: 13, ...o });

test("Enter で送る。Shift+Enter は改行。Enter 以外は送らない", () => {
  assert.equal(shouldSendOnKey(key()), true);
  assert.equal(shouldSendOnKey(key({ shiftKey: true })), false);
  assert.equal(shouldSendOnKey(key({ key: "a", keyCode: 65 })), false);
  assert.equal(shouldSendOnKey(key({ key: "Tab", keyCode: 9 })), false);
});

test("タッチ端末(スマホ)では、Enter で送らない(改行になる)", () => {
  assert.equal(shouldSendOnKey(key({ touch: true })), false);
  assert.equal(shouldSendOnKey(key({ touch: false })), true);
});

test("日本語入力の変換中の Enter では送らない(isComposing、または古い仕様の keyCode 229)", () => {
  assert.equal(shouldSendOnKey(key({ isComposing: true })), false);
  assert.equal(shouldSendOnKey(key({ keyCode: 229 })), false);
  assert.equal(shouldSendOnKey(key({ isComposing: true, keyCode: 229 })), false);
});

test("字数は Unicode の1文字ずつ(絵文字・サロゲートペアは1字)", () => {
  assert.equal(countChars(""), 0);
  assert.equal(countChars("あいう"), 3);
  assert.equal(countChars("😀😀"), 2);
  assert.equal(countChars("a😀b"), 3);
});

test("送る前の確認: 空・空白だけは断る。上限ちょうどは通り、超えたら断る。上限が未取得なら、字数は確認しない", () => {
  assert.match(checkBeforeSend("", 10)!, /空/);
  assert.match(checkBeforeSend(" \n\t　", 10)!, /空/);
  assert.equal(checkBeforeSend("あ".repeat(10), 10), null);
  assert.match(checkBeforeSend("あ".repeat(11), 10)!, /長すぎ/);
  assert.equal(checkBeforeSend("😀".repeat(10), 10), null); // 絵文字は1字(length では20)
  assert.match(checkBeforeSend("😀".repeat(11), 10)!, /長すぎ/);
  assert.equal(checkBeforeSend("あ".repeat(100000), null), null);
  assert.match(checkBeforeSend("  ", null)!, /空/);
});

test("送信結果の説明: 202 は成功(null)。413 は上限を添える(未取得なら添えない)。ほかは、やさしい言葉", () => {
  assert.equal(describeSend(202, 10), null);
  assert.match(describeSend(400, 10)!, /空/);
  assert.match(describeSend(413, 65536)!, /65,536 字/);
  assert.equal(describeSend(413, null), "発言が長すぎます。");
  for (const st of [0, 405, 500, 502, 503]) assert.match(describeSend(st, 10)!, /送れませんでした/, String(st)); // 0 = 届かなかった
});
