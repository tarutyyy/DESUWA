import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, loadConfig, resolveConfig } from "./config.ts";

test("空の設定は初期値になる", () => {
  assert.deepEqual(resolveConfig({}), DEFAULT_CONFIG);
  assert.equal(DEFAULT_CONFIG.conversationTimeoutMs, 60_000);
});

test("一部だけ上書きできる", () => {
  const c = resolveConfig({ typingHoldMs: 5000 });
  assert.equal(c.typingHoldMs, 5000);
  assert.equal(c.minDisplayMs, DEFAULT_CONFIG.minDisplayMs);
});

test("不正な値は項目名つきのエラー", () => {
  assert.throws(() => resolveConfig({ typingHoldMs: -1 }), /typingHoldMs/);
  assert.throws(() => resolveConfig({ typingHoldMs: "3" }), /typingHoldMs/);
  assert.throws(() => resolveConfig({ typingHoldMs: NaN }), /typingHoldMs/);
  assert.throws(() => resolveConfig({ typingHold: 1 }), /typingHold/);
  assert.throws(() => resolveConfig(null), /オブジェクト/);
});

test("待機の最小が最大より大きいとエラー", () => {
  assert.throws(() => resolveConfig({ idleSwitchMinMs: 50_000 }), /idleSwitchMinMs/);
});

test("待機の切り替え間隔の下限が 0 だとエラー(待機の動作が止まるため)", () => {
  assert.throws(() => resolveConfig({ idleSwitchMinMs: 0, idleSwitchMaxMs: 0 }), /idleSwitchMinMs/);
  assert.throws(() => resolveConfig({ idleSwitchMinMs: 0 }), /idleSwitchMinMs/);
  assert.equal(resolveConfig({ idleSwitchMinMs: 1, idleSwitchMaxMs: 1 }).idleSwitchMinMs, 1);
});

test("ファイルから読む。無ければ初期値、壊れていればエラー", () => {
  const dir = mkdtempSync(join(tmpdir(), "engine-cfg-"));
  assert.deepEqual(loadConfig(join(dir, "none.json")), DEFAULT_CONFIG);
  writeFileSync(join(dir, "a.json"), '{"expressionRevertMs": 7000}');
  assert.equal(loadConfig(join(dir, "a.json")).expressionRevertMs, 7000);
  writeFileSync(join(dir, "bad.json"), "{");
  assert.throws(() => loadConfig(join(dir, "bad.json")), /JSON/);
});

test("toolKinds: 足した名前を読める。種類が違う・形が違うとエラー", () => {
  assert.deepEqual(DEFAULT_CONFIG.toolKinds, {});
  assert.deepEqual(resolveConfig({ toolKinds: { my_tool: "write" } }).toolKinds, { my_tool: "write" });
  assert.throws(() => resolveConfig({ toolKinds: { my_tool: "fly" } }), /toolKinds\.my_tool/);
  assert.throws(() => resolveConfig({ toolKinds: ["a"] }), /toolKinds/);
  assert.throws(() => resolveConfig({ toolKinds: null }), /toolKinds/);
  assert.throws(() => resolveConfig(JSON.parse('{"toolKinds":{"__proto__":"task"}}')), /__proto__/);
  // 初期値を書き換えられない
  resolveConfig({}).toolKinds.x = "task";
  assert.deepEqual(DEFAULT_CONFIG.toolKinds, {});
});
