// 事実の記録と失効。関数だけで、何も覚えない(時計も乱数も持たない)。
// 「いま何が起きているか」だけを扱い、どの状態で見せるかは mode.ts 以降の仕事。
import type { EngineConfig } from "./config.ts";
import type { EngineEvent, EngineNotice, ToolKind } from "./types.ts";

export type RunningTool = { id: string; kind: ToolKind; expiresAt: number };

export type Facts = {
  typingUntil: number | null; // 入力中が有効な時刻まで。null = 入力中でない
  tools: readonly RunningTool[]; // 実行中のツール
  talking: boolean; // お話中(送信から返事の終了まで)
  lastActivityAt: number | null; // 会話中の最後の操作。null = 会話していない
  farewellPending: boolean; // 終わりの挨拶の返事を待っている
};

export type FactsResult = { facts: Facts; notices: EngineNotice[] };

export const EMPTY_FACTS: Facts = {
  typingUntil: null,
  tools: [],
  talking: false,
  lastActivityAt: null,
  farewellPending: false,
};

const CLOSED: EngineNotice = { type: "conversation.closed" };

const conversationActive = (f: Facts) => f.lastActivityAt !== null;

// 会話の期限。お話中・ツール実行中は切れない(終わった時点から数え直す)。
function conversationDeadline(f: Facts, cfg: EngineConfig): number | null {
  if (f.lastActivityAt === null || f.talking || f.tools.length > 0) return null;
  return f.lastActivityAt + cfg.conversationTimeoutMs;
}

function closeConversation(f: Facts): Facts {
  return { ...f, lastActivityAt: null, farewellPending: false };
}

export function applyEvent(f: Facts, e: EngineEvent, now: number, cfg: EngineConfig): FactsResult {
  switch (e.type) {
    case "user.typing":
      return { facts: { ...f, typingUntil: now + cfg.typingHoldMs, lastActivityAt: now }, notices: [] };

    case "user.sent":
      return {
        facts: { ...f, typingUntil: null, talking: true, lastActivityAt: now, farewellPending: e.farewell },
        notices: [],
      };

    case "reply.ended": {
      // 失敗で終わった返事には、もう道具の終了通知は来ない(Hermes が落ちた等)。実行中の印を消して、すぐ作業から戻す。
      const next = { ...f, talking: false, lastActivityAt: now, tools: e.ok ? f.tools : [] };
      if (f.farewellPending) return { facts: closeConversation(next), notices: [CLOSED] };
      return { facts: next, notices: [] };
    }

    case "tool.started": {
      const tool: RunningTool = { id: e.id, kind: e.kind, expiresAt: now + cfg.toolExpiryMs };
      return { facts: { ...f, tools: [...f.tools.filter((t) => t.id !== e.id), tool] }, notices: [] };
    }

    case "tool.finished": {
      if (!f.tools.some((t) => t.id === e.id)) return { facts: f, notices: [] };
      const tools = f.tools.filter((t) => t.id !== e.id);
      return { facts: { ...f, tools, lastActivityAt: conversationActive(f) ? now : null }, notices: [] };
    }
  }
}

// 時間が進んだときの失効。now までに切れたものを片づける。
export function expire(f: Facts, now: number, cfg: EngineConfig): FactsResult {
  let facts = f;

  // ツール: 通知が来ないまま期限が来たものを消す。会話中なら、その時刻から数え直す。
  const expired = facts.tools.filter((t) => t.expiresAt <= now);
  if (expired.length > 0) {
    const latest = Math.max(...expired.map((t) => t.expiresAt));
    facts = {
      ...facts,
      tools: facts.tools.filter((t) => t.expiresAt > now),
      lastActivityAt: conversationActive(facts) ? Math.max(facts.lastActivityAt!, latest) : null,
    };
  }

  // 入力中
  if (facts.typingUntil !== null && facts.typingUntil <= now) {
    facts = { ...facts, typingUntil: null };
  }

  // 会話
  const deadline = conversationDeadline(facts, cfg);
  if (deadline !== null && deadline <= now) {
    return { facts: closeConversation(facts), notices: [CLOSED] };
  }
  return { facts, notices: [] };
}

// 次に何かが失効する時刻。なければ null。
export function nextExpiry(f: Facts, cfg: EngineConfig): number | null {
  const times: number[] = [];
  if (f.typingUntil !== null) times.push(f.typingUntil);
  for (const t of f.tools) times.push(t.expiresAt);
  const d = conversationDeadline(f, cfg);
  if (d !== null) times.push(d);
  return times.length === 0 ? null : Math.min(...times);
}
