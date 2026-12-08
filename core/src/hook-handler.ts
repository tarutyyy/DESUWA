// /hook の受け口の中身。通信から切り離してあるので、サーバーを立てずに試験できる。
// 検査の順: 大きさ → 署名 → JSON → 再送 → 変換 → エンジンへ。
// 受け取った通知は、本文を保存もログ出力もしない。
import type { ToolClassifier } from "./engine/kinds.ts";
import type { EngineEvent } from "./engine/types.ts";
import { verifySignature } from "./hook.ts";
import { translate } from "./translate.ts";

export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_REMEMBERED_DELIVERIES = 1000;

export type HookRequest = {
  body: Buffer;
  signature: string | undefined; // X-Hermes-Signature-256
  eventName: string | undefined; // X-Hermes-Event
  deliveryId: string | undefined; // X-Hermes-Delivery
};

export type HookDeps = {
  secret: string;
  tools: ToolClassifier;
  onEvent: (event: EngineEvent) => void; // エンジンへ渡す(時刻は呼ぶ側が付ける)
  log?: (message: string) => void;
  maxBodyBytes?: number;
};

export type HookResult = { status: 204 | 400 | 401 | 413 };

export function createHookHandler(deps: HookDeps) {
  const log = deps.log ?? (() => {});
  const maxBytes = deps.maxBodyBytes ?? MAX_BODY_BYTES;
  const delivered = new Set<string>(); // 入れた順を覚えている。古いものから消す
  const loggedTools = new Set<string>();
  const ignoredCounts = new Map<string, number>();
  const loggedReasons = new Set<string>();

  function countIgnored(reason: string) {
    ignoredCounts.set(reason, (ignoredCounts.get(reason) ?? 0) + 1);
    if (!loggedReasons.has(reason)) {
      loggedReasons.add(reason);
      log(`hook: 無視(初回のみ表示): ${reason}`);
    }
  }

  function remember(id: string) {
    delivered.add(id);
    if (delivered.size > MAX_REMEMBERED_DELIVERIES) delivered.delete(delivered.values().next().value!);
  }

  function handle(req: HookRequest): HookResult {
    if (req.body.length > maxBytes) return { status: 413 };
    if (!verifySignature(deps.secret, req.body, req.signature)) return { status: 401 };

    let json: unknown;
    try {
      json = JSON.parse(req.body.toString("utf8"));
    } catch {
      return { status: 400 };
    }

    // ヘッダが無い通知は、再送の判定をせずに通す。
    if (req.deliveryId) {
      if (delivered.has(req.deliveryId)) return { status: 204 };
      remember(req.deliveryId);
    }

    const t = translate(req.eventName, json, deps.tools);
    if (!t.ok) {
      countIgnored(t.reason);
      return { status: 204 };
    }
    if (!deps.tools.isKnown(t.toolName) && !loggedTools.has(t.toolName)) {
      loggedTools.add(t.toolName);
      log(`hook: 知らないツール名(作業として扱う): ${t.toolName}`);
    }
    try {
      deps.onEvent(t.event);
    } catch (e) {
      log(`hook: エンジンへの受け渡しで失敗: ${(e as Error).message}`); // 通知の送り手には関係ないので 204 のまま
    }
    return { status: 204 };
  }

  return { handle, ignoredCounts: () => new Map(ignoredCounts) };
}
