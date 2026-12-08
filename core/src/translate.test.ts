import { test } from "node:test";
import assert from "node:assert/strict";
import { makeClassifier } from "./engine/kinds.ts";
import { translate } from "./translate.ts";

const tools = makeClassifier();
const pre = (extra: unknown = { tool_call_id: "c1" }, name: unknown = "read_file") => ({ tool_name: name, extra });

test("pre_tool_call は tool.started になる(種類つき)", () => {
  const r = translate("pre_tool_call", pre(), tools);
  assert.deepEqual(r, { ok: true, toolName: "read_file", event: { type: "tool.started", id: "c1", kind: "research" } });
});

test("post_tool_call は status が ok のときだけ成功", () => {
  const f = (status: unknown) => translate("post_tool_call", pre({ tool_call_id: "c1", status }), tools);
  assert.deepEqual((f("ok") as any).event, { type: "tool.finished", id: "c1", ok: true });
  assert.deepEqual((f("error") as any).event, { type: "tool.finished", id: "c1", ok: false });
  assert.deepEqual((f("???") as any).event, { type: "tool.finished", id: "c1", ok: false });
  assert.deepEqual((f(undefined) as any).event, { type: "tool.finished", id: "c1", ok: false });
});

test("使わない通知・未指定は無視する", () => {
  for (const name of ["on_session_start", "on_session_end", "pre_llm_call", "", undefined]) {
    assert.equal(translate(name, pre(), tools).ok, false);
  }
});

test("形が壊れた本文は、例外を出さずに無視する", () => {
  const bad: unknown[] = [null, "x", 1, [], {}, pre(null), pre("x"), pre({}), pre({ tool_call_id: "" }),
    pre({ tool_call_id: 5 }), pre({ tool_call_id: "c" }, null), pre({ tool_call_id: "c" }, ""), pre({ tool_call_id: "c" }, 7)];
  for (const b of bad) {
    const r = translate("pre_tool_call", b, tools);
    assert.equal(r.ok, false, JSON.stringify(b));
  }
});

test("無視の理由に、本文の中身は入らない", () => {
  const r = translate("pre_tool_call", { tool_name: "x", extra: { tool_call_id: 5, secret: "ひみつ" } }, tools);
  assert.equal(r.ok, false);
  assert.doesNotMatch(JSON.stringify(r), /ひみつ/);
});

test("出来事には、使う項目以外が入らない", () => {
  const body = { tool_name: "terminal", tool_input: { command: "ひみつ" }, result: "ひみつ", extra: { tool_call_id: "c9", status: "ok", x: "ひみつ" } };
  for (const ev of ["pre_tool_call", "post_tool_call"]) {
    assert.doesNotMatch(JSON.stringify(translate(ev, body, tools)), /ひみつ/);
  }
});

test("渡した分類の関数が使われる(設定で足した名前が効く)", () => {
  const custom = makeClassifier({ my_tool: "write", read_file: "task" });
  assert.equal((translate("pre_tool_call", pre({ tool_call_id: "a" }, "my_tool"), custom) as any).event.kind, "write");
  assert.equal((translate("pre_tool_call", pre(), custom) as any).event.kind, "task"); // 組み込みより優先
  assert.equal((translate("pre_tool_call", pre({ tool_call_id: "a" }, "new_thing"), tools) as any).event.kind, "task");
});

test("isKnown: 設定で足した名前も、知っている名前になる", () => {
  const custom = makeClassifier({ my_tool: "write" });
  assert.equal(custom.isKnown("my_tool"), true);
  assert.equal(custom.isKnown("terminal"), true);
  assert.equal(custom.isKnown("mcp_foo"), true);
  assert.equal(custom.isKnown("new_thing"), false);
  assert.equal(custom.isKnown(undefined), false);
});

test("実機の通知(再生用データ)から本文を組み直して通すと、期待の出来事になる", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const dir = join(import.meta.dirname, "..", "test", "fixtures");
  let tools_seen = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const fx = JSON.parse(readFileSync(join(dir, file), "utf8"));
    for (const r of fx.records) {
      const body = { tool_name: r.tool, extra: { tool_call_id: r.call, status: r.status } };
      const got = translate(r.event, body, tools);
      if (r.event === "pre_tool_call") {
        tools_seen++;
        assert.deepEqual((got as any).event, { type: "tool.started", id: r.call, kind: tools.classify(r.tool) });
      } else if (r.event === "post_tool_call") {
        assert.deepEqual((got as any).event, { type: "tool.finished", id: r.call, ok: r.status === "ok" });
      } else {
        assert.equal(got.ok, false);
      }
    }
  }
  assert.ok(tools_seen > 0);
});
