// エンジンの設定(時間はすべてミリ秒)。初期値は仮。動かしながら調整する。
import { readFileSync } from "node:fs";

export type EngineConfig = {
  conversationTimeoutMs: number; // 会話が終わったとみなすまでの無操作時間
  typingHoldMs: number; // 入力中の合図が途切れてから「傾聴」を続ける時間
  minDisplayMs: number; // 一度出した動作を最低でも見せる時間
  idleSwitchMinMs: number; // 待機中の動作切り替え間隔(下限)
  idleSwitchMaxMs: number; // 待機中の動作切り替え間隔(上限)
  expressionRevertMs: number; // 表情が通常へ戻るまでの時間
  toolExpiryMs: number; // ツール終了の通知が来ないときの打ち切り時間
};

export const DEFAULT_CONFIG: EngineConfig = {
  conversationTimeoutMs: 60_000,
  typingHoldMs: 3_000,
  minDisplayMs: 1_500,
  idleSwitchMinMs: 20_000,
  idleSwitchMaxMs: 40_000,
  expressionRevertMs: 5_000,
  toolExpiryMs: 120_000,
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
  const out: Record<string, number> = { ...DEFAULT_CONFIG };
  for (const key of Object.keys(DEFAULT_CONFIG)) {
    if (!(key in given)) continue;
    const v = given[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
      throw new Error(`${key} は0以上の数値にしてください: ${JSON.stringify(v)}`);
    }
    out[key] = v;
  }
  const cfg = out as EngineConfig;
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
