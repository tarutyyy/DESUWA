// Hermes のツール名 → 動作の種類。エンジンの外(コアが通知を変換するとき)から使う。
// 知らない名前は「作業(task)」。名前を知らなくても、止まったり落ちたりしない。
import type { ToolKind } from "./types.ts";

// 完全一致の表。「観測」は lab の実際の通知で確認した名前、「推測」は名前からの推測。
const EXACT: Record<string, ToolKind> = {
  // 調べる
  read_file: "research", // 観測
  skill_view: "research", // 観測
  search_files: "research", // 推測
  web_search: "research", // 推測
  web_extract: "research", // 推測
  skills_list: "research", // 推測
  session_search: "research", // 推測
  // 書く
  write_file: "write", // 推測
  patch: "write", // 推測
  memory: "write", // 推測
  // 作業
  terminal: "task", // 観測
  delegate_task: "task", // 観測
};

// 前の部分でまとめる名前(外部ツールなど)。
const PREFIX: [string, ToolKind][] = [["mcp_", "task"]];

export function classifyTool(name: string | null | undefined): ToolKind {
  if (!name) return "task";
  if (Object.hasOwn(EXACT, name)) return EXACT[name]!;
  for (const [prefix, kind] of PREFIX) if (name.startsWith(prefix)) return kind;
  return "task";
}

// 表にない名前か(コアが、名前だけを1回ログに出すために使う)。
export function isKnownTool(name: string | null | undefined): boolean {
  if (!name) return false;
  return Object.hasOwn(EXACT, name) || PREFIX.some(([p]) => name.startsWith(p));
}

// 設定(engine.json の toolKinds)で足した名前を、組み込みの表より優先する分類を作る。
// 部品には、この関数を引数で渡す(部品は設定を読まない)。
export type ToolClassifier = {
  classify: (name: string | null | undefined) => ToolKind;
  isKnown: (name: string | null | undefined) => boolean;
};

export function makeClassifier(overrides: Record<string, ToolKind> = {}): ToolClassifier {
  const has = (name: string) => Object.hasOwn(overrides, name);
  return {
    classify: (name) => (name && has(name) ? overrides[name]! : classifyTool(name)),
    isKnown: (name) => (!!name && has(name)) || isKnownTool(name),
  };
}
