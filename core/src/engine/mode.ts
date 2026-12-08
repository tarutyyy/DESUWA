// 事実からモードを決める優先順位表。上から順に当てはめ、最初に当たったものが答え。
// 時刻も乱数も使わない。失効の処理は facts.ts 側で済んでいる前提。
import type { Facts } from "./facts.ts";
import type { Mode } from "./types.ts";

export function decideMode(f: Facts): Mode {
  if (f.typingUntil !== null) return "listen"; // 1. 入力中: 聞く姿勢を最優先
  if (f.tools.length > 0) return "work"; // 2. ツール実行中
  if (f.talking) return "talk"; // 3. お話中
  if (f.lastActivityAt !== null) return "listen"; // 4. 会話中(返事待ちなど)
  return "idle"; // 5. 放っておかれている
}
