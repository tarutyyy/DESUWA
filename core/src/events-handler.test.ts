import { test } from "node:test";
import assert from "node:assert/strict";
import type { EngineEvent } from "./engine/types.ts";
import { createEventsHandler, MAX_EVENTS_BODY_BYTES } from "./events-handler.ts";

function setup() {
  const got: EngineEvent[] = [];
  const h = createEventsHandler({ onEvent: (e) => got.push(e) });
  const post = (body: unknown, method = "POST") =>
    h.handle({ method, body: Buffer.from(typeof body === "string" ? body : JSON.stringify(body)) }).status;
  return { got, post, h };
}

test("user.typing は 204 で、エンジンへ届く", () => {
  const { got, post } = setup();
  assert.equal(post({ type: "user.typing" }), 204);
  assert.deepEqual(got, [{ type: "user.typing" }]);
});

test("POST 以外は 405", () => {
  const { got, post } = setup();
  for (const m of ["GET", "PUT", "DELETE", "OPTIONS"]) assert.equal(post({ type: "user.typing" }, m), 405);
  assert.equal(setup().h.handle({ method: undefined, body: Buffer.from("{}") }).status, 405);
  assert.deepEqual(got, []);
});

test("大きすぎる本文は 413", () => {
  const { got, post } = setup();
  assert.equal(post({ type: "user.typing", pad: "x".repeat(MAX_EVENTS_BODY_BYTES) }), 413);
  assert.deepEqual(got, []);
});

test("壊れた JSON、オブジェクトでない本文は 400", () => {
  const { got, post } = setup();
  for (const b of ["{x", "", "null", "[]", '"user.typing"', "1"]) assert.equal(post(b), 400, b);
  assert.deepEqual(got, []);
});

test("知らない type、user.typing 以外のエンジンの出来事、余計な項目は 400", () => {
  const { got, post } = setup();
  const bad = [
    {}, { type: "x" }, { type: 1 },
    { type: "user.sent", farewell: false }, { type: "reply.ended", ok: true },
    { type: "tool.started", id: "a", kind: "task" }, { type: "user.idle" },
    { type: "user.typing", extra: 1 },
  ];
  for (const b of bad) assert.equal(post(b), 400, JSON.stringify(b));
  assert.deepEqual(got, []);
});

test("エンジン側で例外が出ても 204", () => {
  const logs: string[] = [];
  const h = createEventsHandler({ onEvent: () => { throw new Error("boom"); }, log: (m) => logs.push(m) });
  assert.equal(h.handle({ method: "POST", body: Buffer.from('{"type":"user.typing"}') }).status, 204);
  assert.ok(logs.some((l) => l.includes("boom")));
});
