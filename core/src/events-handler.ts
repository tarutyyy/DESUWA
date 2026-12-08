// /events(GUI → コア)の受け口の中身。通信から切り離してあるので、サーバーを立てずに試験できる。
// 受け取るのは { "type": "user.typing" } だけ。user.sent などは、会話の窓口(フェーズ3)から作る。
import type { EngineEvent } from "./engine/types.ts";

export const MAX_EVENTS_BODY_BYTES = 1024;

export type EventsRequest = { method: string | undefined; body: Buffer };
export type EventsResult = { status: 204 | 400 | 405 | 413 };

export function createEventsHandler(deps: { onEvent: (event: EngineEvent) => void; log?: (m: string) => void }) {
  const log = deps.log ?? (() => {});
  return {
    handle(req: EventsRequest): EventsResult {
      if (req.method !== "POST") return { status: 405 };
      if (req.body.length > MAX_EVENTS_BODY_BYTES) return { status: 413 };
      let json: unknown;
      try {
        json = JSON.parse(req.body.toString("utf8"));
      } catch {
        return { status: 400 };
      }
      if (typeof json !== "object" || json === null || Array.isArray(json)) return { status: 400 };
      const keys = Object.keys(json);
      if (keys.length !== 1 || (json as Record<string, unknown>).type !== "user.typing") return { status: 400 };
      try {
        deps.onEvent({ type: "user.typing" });
      } catch (e) {
        log(`events: エンジンへの受け渡しで失敗: ${(e as Error).message}`);
      }
      return { status: 204 };
    },
  };
}
