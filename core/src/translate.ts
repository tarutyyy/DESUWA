// Hermes の通知 → エンジンの出来事。入れたら出てくるだけの部品(通信も設定ファイルも知らない)。
// 本文は、使う3項目(ツール名・呼び出しの ID・成否)だけを取り出し、残りは見ずに捨てる。
import type { ToolClassifier } from "./engine/kinds.ts";
import type { EngineEvent } from "./engine/types.ts";

export type Translated =
  | { ok: true; event: EngineEvent; toolName: string } // toolName: 未知の名前のログ用
  | { ok: false; reason: string }; // 無視する。理由はログ用(本文は含めない)

const ignore = (reason: string): Translated => ({ ok: false, reason });

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const nonEmptyString = (v: unknown): v is string => typeof v === "string" && v.length > 0;

// eventName: X-Hermes-Event ヘッダの値。body: JSON として読んだ本文。
export function translate(eventName: string | undefined, body: unknown, tools: ToolClassifier): Translated {
  if (eventName !== "pre_tool_call" && eventName !== "post_tool_call") {
    return ignore("使わない通知");
  }
  if (!isObject(body)) return ignore("本文がオブジェクトでない");
  const extra = body.extra;
  if (!isObject(extra)) return ignore("extra がない");
  const id = extra.tool_call_id;
  if (!nonEmptyString(id)) return ignore("tool_call_id がない");
  const name = body.tool_name;
  if (!nonEmptyString(name)) return ignore("tool_name がない");

  if (eventName === "pre_tool_call") {
    return { ok: true, toolName: name, event: { type: "tool.started", id, kind: tools.classify(name) } };
  }
  // 成功は status が "ok" のときだけ。error も、知らない値も、失敗として扱う。
  return { ok: true, toolName: name, event: { type: "tool.finished", id, ok: extra.status === "ok" } };
}
