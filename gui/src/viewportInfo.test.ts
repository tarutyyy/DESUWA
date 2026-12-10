import { test } from "node:test";
import assert from "node:assert/strict";
import { fmt, hiddenBottom } from "./viewportInfo.ts";

test("隠れている下の高さ: キーボードで、見える範囲が縮んだぶん", () => {
  assert.equal(hiddenBottom({ layoutH: 812, visTop: 0, visH: 812 }), 0);
  assert.equal(hiddenBottom({ layoutH: 812, visTop: 0, visH: 476 }), 336);
  assert.equal(hiddenBottom({ layoutH: 812, visTop: 120, visH: 476 }), 216); // 画面が上へずれたぶん、隠れている下は、その分減る
  assert.equal(hiddenBottom({ layoutH: 812, visTop: 400, visH: 476 }), 0); // 負にならない
});

test("表示は、小数第1位まで", () => {
  assert.equal(fmt(12.345), "12.3");
  assert.equal(fmt(812), "812");
});
