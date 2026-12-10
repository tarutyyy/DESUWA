// エンジンの設定(時間はすべてミリ秒)。初期値は仮。動かしながら調整する。
import { readFileSync } from "node:fs";
import { normalizeForFarewell } from "./farewell.ts";
import { TOOL_KINDS } from "./types.ts";
import type { ToolKind } from "./types.ts";

export type EngineConfig = {
  conversationTimeoutMs: number; // 会話が終わったとみなすまでの無操作時間
  typingHoldMs: number; // 入力中の合図が途切れてから「傾聴」を続ける時間
  minDisplayMs: number; // 一度出した動作を最低でも見せる時間
  idleSwitchMinMs: number; // 待機中の動作切り替え間隔(下限)
  idleSwitchMaxMs: number; // 待機中の動作切り替え間隔(上限)
  expressionRevertMs: number; // 表情が通常へ戻るまでの時間
  toolExpiryMs: number; // ツール終了の通知が来ないときの打ち切り時間
  farewellPhrases: string[]; // 終わりの定型文(コアが判定に使う)
  toolKinds: Record<string, ToolKind>; // ツール名 → 種類。組み込みの表より優先。あとから足す用
};

export const DEFAULT_CONFIG: EngineConfig = {
  conversationTimeoutMs: 60_000,
  typingHoldMs: 3_000,
  minDisplayMs: 1_500,
  idleSwitchMinMs: 20_000,
  idleSwitchMaxMs: 40_000,
  expressionRevertMs: 5_000,
  toolExpiryMs: 120_000,
  farewellPhrases: ["バイバイ、またあとでね"],
  toolKinds: {},
};

// 一部だけ書かれた設定を、初期値で埋めて検査する。
export function resolveConfig(input: unknown = {}): EngineConfig {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("設定はオブジェクトで書いてください");
  }
  const given = input as Record<string, unknown>;
  for (const key of Object.keys(given)) {
    if (!(key in DEFAULT_CONFIG)) throw new Error(`知らない設定項目です: ${key}`);
  }
  const out: Record<string, unknown> = { ...DEFAULT_CONFIG, farewellPhrases: [...DEFAULT_CONFIG.farewellPhrases], toolKinds: {} };
  if ("farewellPhrases" in given) {
    const v = given.farewellPhrases;
    if (!Array.isArray(v) || v.length === 0 || v.some((p) => typeof p !== "string" || normalizeForFarewell(p) === "")) {
      throw new Error(`farewellPhrases は、記号や空白だけでない文字列の配列(1つ以上)にしてください: ${JSON.stringify(v)}`);
    }
    out.farewellPhrases = [...v];
  }
  if ("toolKinds" in given) {
    const v = given.toolKinds;
    if (typeof v !== "object" || v === null || Array.isArray(v)) {
      throw new Error(`toolKinds は「ツール名: 種類」のオブジェクトにしてください: ${JSON.stringify(v)}`);
    }
    const kinds: Record<string, ToolKind> = {};
    for (const [name, kind] of Object.entries(v)) {
      if (name === "__proto__") throw new Error("toolKinds に __proto__ は使えません");
      if (!(TOOL_KINDS as readonly unknown[]).includes(kind)) {
        throw new Error(`toolKinds.${name} は ${TOOL_KINDS.join(" / ")} のどれかにしてください: ${JSON.stringify(kind)}`);
      }
      kinds[name] = kind as ToolKind;
    }
    out.toolKinds = kinds;
  }
  for (const key of Object.keys(DEFAULT_CONFIG)) {
    if (key === "farewellPhrases" || key === "toolKinds" || !(key in given)) continue;
    const v = given[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
      throw new Error(`${key} は0以上の数値にしてください: ${JSON.stringify(v)}`);
    }
    out[key] = v;
  }
  const cfg = out as EngineConfig;
  // 0 だと、切り替えた直後の「次の切り替え時刻」が「いま」になり、次に起きる時刻が決まらず、待機の動作が止まる(verify/Idle.lean の no_stall)
  if (cfg.idleSwitchMinMs < 1) {
    throw new Error("idleSwitchMinMs は 1 以上にしてください(0 だと待機の動作が止まります)");
  }
  if (cfg.idleSwitchMinMs > cfg.idleSwitchMaxMs) {
    throw new Error("idleSwitchMinMs は idleSwitchMaxMs 以下にしてください");
  }
  return cfg;
}

// ファイルから読む。ファイルが無ければ初期値のまま。
export function loadConfig(path: string): EngineConfig {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return resolveConfig({});
    throw e;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`${path} が JSON として読めません`);
  }
  return resolveConfig(json);
}
