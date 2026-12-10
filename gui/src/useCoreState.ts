import { useEffect, useMemo, useState } from "react";
import { isDozing, watchDoze } from "./doze.ts";
import { parseState } from "./labels.ts";
import type { StateMessage } from "./labels.ts";
import { useEventSource } from "./useEventSource.ts";
import type { LinkStatus } from "./useEventSource.ts";

// コアの状態(/state/stream)と、居眠りかどうか。ホーム画面・チャット画面が共有する(画面を切り替えても、つなぎ直さない)。
// 居眠り = 回線が切れて少したった、または、コアが「Hermes・モデルの調子が悪い」と知らせている(つながっている間だけ。切れている間の link は古い)。
export function useCoreState(): { state: StateMessage | null; status: LinkStatus; lineDozing: boolean; dozing: boolean; activityStartedAt: number | null } {
  const { data, status } = useEventSource("/state/stream", "state", parseState);
  const [lineDozing, setLineDozing] = useState(false);
  useEffect(() => watchDoze(status, setLineDozing), [status]);
  const dozing = isDozing(lineDozing, status === "open" ? data?.link : undefined);
  // いまの動作に入った時刻(こちらの時計で)。知らせに付いてきた経過を、受け取った時刻から引いて求める。
  // 居眠りから戻ったときや、途中からつないだときに、お茶などを最初からやり直さず、続きから始めるのに使う。
  const activityStartedAt = useMemo(() => (data === null ? null : performance.now() - data.activityAgeMs), [data]);
  return { state: data, status, lineDozing, dozing, activityStartedAt };
}
