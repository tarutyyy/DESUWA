import { test } from "node:test";
import assert from "node:assert/strict";
import { stripSources } from "./sources.ts";
import { bubbleLine } from "./bubbleView.ts";

test("URL を落とす(括弧ごと・文末の URL も)", () => {
  assert.equal(stripSources("明日は晴れですわ。(https://www.jma.go.jp/bosai/)傘は要りませんの。"), "明日は晴れですわ。傘は要りませんの。");
  assert.equal(stripSources("詳しくは https://example.com/a?b=1 をご覧なさいな。"), "詳しくは をご覧なさいな。");
  assert.equal(stripSources("<https://example.com> です"), " です");
});

test("[名前](URL) は、名前だけ残す", () => {
  assert.equal(stripSources("[気象庁](https://www.jma.go.jp/)の予報ですわ。"), "気象庁の予報ですわ。");
});

test("出典の見出しと、その下の一覧を落とす。本文は残す", () => {
  const t = "結論は A ですわ。\n\n出典:\n- https://a.example/1\n- [B社](https://b.example/2)\n\nというわけですの。";
  assert.equal(stripSources(t), "結論は A ですわ。\n\nというわけですの。");
  assert.equal(stripSources("結論ですわ。\n参考: https://a.example/x"), "結論ですわ。");
  assert.equal(stripSources("結論ですわ。\n## 参考文献\n1. https://a.example/x\n2. https://b.example/y"), "結論ですわ。");
});

test("ふつうの文の「参考」は落とさない", () => {
  assert.equal(stripSources("参考になりまして?"), "参考になりまして?");
  assert.equal(stripSources("参考にしてくださいな。"), "参考にしてくださいな。");
});

test("脚注の印・(出典: …) を落とす", () => {
  assert.equal(stripSources("気温は 20 度ですわ[1]。"), "気温は 20 度ですわ。");
  assert.equal(stripSources("気温は 20 度ですわ(出典: 気象庁)。"), "気温は 20 度ですわ。");
});

test("届いている途中の書きかけも落とす", () => {
  assert.equal(stripSources("予報は https://www.jma"), "予報は");
  assert.equal(stripSources("[気象庁](https://www.jma"), "気象庁");
});

test("bubbleLine を通すと、ホーム画面の文字から根拠が消える", () => {
  const b = { id: "o1", from: "ojo" as const, text: "晴れですわ。\n出典: https://x.example", status: "done" as const };
  assert.equal(bubbleLine(b), "晴れですわ。");
});
