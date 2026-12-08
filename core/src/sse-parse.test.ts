import { test } from "node:test";
import assert from "node:assert/strict";
import { createSseParser } from "./sse-parse.ts";

const run = (chunks: string[]) => {
  const p = createSseParser();
  return chunks.flatMap((c) => p.push(c));
};

test("event と data から、1つのイベントができる", () => {
  assert.deepEqual(run(['event: state\ndata: {"a":1}\n\n']), [{ event: "state", data: '{"a":1}' }]);
});

test("event が無ければ message になる", () => {
  assert.deepEqual(run(["data: x\n\n"]), [{ event: "message", data: "x" }]);
});

test("通信が途中で区切れても、同じ結果になる(1文字ずつでも)", () => {
  const text = 'event: state\ndata: {"a":1}\n\nevent: state\ndata: {"a":2}\n\n';
  const expected = [{ event: "state", data: '{"a":1}' }, { event: "state", data: '{"a":2}' }];
  assert.deepEqual(run([text]), expected);
  assert.deepEqual(run([...text]), expected);
  assert.deepEqual(run([text.slice(0, 7), text.slice(7, 30), text.slice(30)]), expected);
});

test("複数のイベントが1回で届く", () => {
  assert.equal(run(["data: 1\n\ndata: 2\n\ndata: 3\n\n"]).length, 3);
});

test("コメント(生きている印)だけでは、イベントにならない。次のイベントは読める", () => {
  assert.deepEqual(run([": keepalive\n\n", ": keepalive\n\ndata: x\n\n"]), [{ event: "message", data: "x" }]);
});

test("data が複数行なら、改行でつながる", () => {
  assert.deepEqual(run(["data: a\ndata: b\n\n"]), [{ event: "message", data: "a\nb" }]);
});

test("改行は \\r\\n や \\r でもよい。\\r と \\n の間で区切れても壊れない", () => {
  assert.deepEqual(run(["event: s\r\ndata: x\r\n\r\n"]), [{ event: "s", data: "x" }]);
  assert.deepEqual(run(["event: s\rdata: x\r\r"]), [{ event: "s", data: "x" }]);
  assert.deepEqual(run(["event: s\r", "\ndata: x\r", "\n\r", "\n"]), [{ event: "s", data: "x" }]);
});

test("区切りの空行がまだ来ていないイベントは、出てこない", () => {
  const p = createSseParser();
  assert.deepEqual(p.push("event: s\ndata: x\n"), []);
  assert.deepEqual(p.push("\n"), [{ event: "s", data: "x" }]);
});

test("使わない項目(id、retry、知らない名前)は読み飛ばす。コロン後の空白は1つだけ取る", () => {
  assert.deepEqual(run(["id: 5\nretry: 100\nfoo: bar\ndata:  x\n\n"]), [{ event: "message", data: " x" }]);
  assert.deepEqual(run(["data:x\n\n"]), [{ event: "message", data: "x" }]);
});

test("data の無いイベントは出てこない。次のイベントに混ざらない", () => {
  assert.deepEqual(run(["event: lonely\n\ndata: x\n\n"]), [{ event: "message", data: "x" }]);
});
