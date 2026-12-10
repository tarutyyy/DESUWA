import { test } from "node:test";
import assert from "node:assert/strict";
import { BOOK_OPEN, BOOK_ORIGIN, bookMarkup } from "./readingBook.ts";

test("本の絵: 閉じたとき・開いたとき・めくっているとき、どの角度でも、数でない値(NaN)が出ない", () => {
  for (const open of [0, 0.5, 10, 30, 60, BOOK_OPEN, 120]) {
    for (const flip of [null, 0.08, 0.5, 0.92]) {
      const m = bookMarkup(open, flip);
      assert.ok(m.length > 500, `open=${open}`);
      assert.ok(!/NaN|Infinity/.test(m), `open=${open} flip=${flip}`);
    }
  }
});

test("本の絵: 開くと、紙の縁(クリーム色の面)が見えるようになる。閉じているあいだの絵とは違う", () => {
  const closed = bookMarkup(0, null), open = bookMarkup(BOOK_OPEN, null);
  assert.notEqual(closed, open);
  assert.ok(open.includes("rgb(") && open.includes("#e6c46a")); // 金の飾りが使われている
  assert.notEqual(bookMarkup(BOOK_OPEN, 0.5), open); // めくっている1枚は、開いただけの絵に足される
});

test("本の絵: 背は、お嬢様から見て11時の線の上(球体の右下)にある", () => {
  assert.ok(BOOK_ORIGIN[0] > 509 && BOOK_ORIGIN[0] < 800 && BOOK_ORIGIN[1] > 700 && BOOK_ORIGIN[1] < 880);
});
