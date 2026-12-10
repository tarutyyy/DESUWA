import { test } from "node:test";
import assert from "node:assert/strict";
import { BOOK_OPEN, BOOK_ORIGIN, DEFAULT_SHAPE, bookMarkup, bookOrigin } from "./readingBook.ts";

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

test("本の絵: 背は、お嬢様から見て11時のあたり(12時から27°)の線の上(球体の右下)にある", () => {
  assert.ok(BOOK_ORIGIN[0] > 509 && BOOK_ORIGIN[0] < 800 && BOOK_ORIGIN[1] > 700 && BOOK_ORIGIN[1] < 880);
});

// 立体の組み間違い(面の向きの取り違えなど)で、本が空洞に見える・欠ける、を防ぐ
test("本の絵: どの開きでも、表紙の飾りと背の帯があり、全体が見える大きさに収まる(空洞・欠けがない)", () => {
  for (const open of [0, 20, 45, 70, 90, 120]) {
    const m = bookMarkup(open, null);
    assert.ok((m.match(/stroke="#e6c46a"/g) ?? []).length >= 5, `open=${open}: 金の飾りが足りない`);
    const nums = [...m.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((x) => [Number(x[1]), Number(x[2])] as const);
    const xs = nums.map((p) => p[0]), ys = nums.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    assert.ok(w > 70 && w < 260 && h > 150 && h < 300, `open=${open}: 幅 ${w} 高さ ${h}`);
  }
});

test("本の絵: 閉じたときも、上に紙の面(長方形)が見える。表紙の外の面が、背より左に広がる", () => {
  const closed = bookMarkup(0, null);
  assert.ok(closed.includes("rgb(") && /fill="rgb\(2[0-9]{2},2[0-9]{2},/.test(closed), "紙の上の面(クリーム色)が無い");
  const xs = [...closed.matchAll(/[ML](-?[\d.]+) /g)].map((x) => Number(x[1]));
  assert.ok(Math.min(...xs) < -40, "表紙の外の面が、背の左へ伸びていない");
});

test("本の置き場所: 向き・距離のつまみで動く。既定値は、12時から27°(11時のあたり)の線の上", () => {
  assert.deepEqual(bookOrigin(), BOOK_ORIGIN);
  assert.ok(bookOrigin({ ...DEFAULT_SHAPE, ray: 60 })[0] > BOOK_ORIGIN[0]); // 10時のほうが、より横(画面の右)
  assert.ok(bookOrigin({ ...DEFAULT_SHAPE, dist: 500 })[0] > BOOK_ORIGIN[0]);
  assert.ok(bookMarkup(90, null, { ...DEFAULT_SHAPE, thick: 80 }) !== bookMarkup(90, null)); // 形のつまみも、絵に効く
});
