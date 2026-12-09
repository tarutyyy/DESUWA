import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { DOZE_TEXT, DOZE_TEXT_DEGRADED, isDozing, watchDoze } from "./doze.ts";
import { ACTIVITY_LABELS, EXPRESSION_LABELS, MODE_LABELS, labelOf, parseState } from "./labels.ts";
import type { Label } from "./labels.ts";
import { Stage } from "./Stage.tsx";
import { useEventSource } from "./useEventSource.ts";
import type { LinkStatus } from "./useEventSource.ts";

const LINK_TEXT: Record<LinkStatus, string> = { connecting: "接続中…", open: "つながっています", closed: "切断中(つなぎ直しています)" };

function Chip({ title, label }: { title: string; label: Label | null }) {
  return (
    <div className="chip" data-tone={label?.tone ?? "gray"} data-empty={label === null}>
      <span className="chip-title">{title}</span>
      <span className="chip-text">{label?.text ?? "—"}</span>
    </div>
  );
}

// 状態の表示。意味は、色だけでなく、必ず文字でも出す。
export function StatePanel({ heading }: { heading?: ReactNode }) {
  const { data, status } = useEventSource("/state/stream", "state", parseState);
  // 切れて少したってもつながらないときだけ、居眠り(エンジンの状態ではなく、回線の状態。上から重ねる)
  const [lineDozing, setLineDozing] = useState(false);
  useEffect(() => watchDoze(status, setLineDozing), [status]);
  // 回線の居眠りに加えて、コアが「Hermes・モデルの調子が悪い」と知らせているときも居眠り(つながっている間だけ。切れている間の link は古い)
  const dozing = isDozing(lineDozing, status === "open" ? data?.link : undefined);
  // 切れた直後(居眠りの前)は、ちらつかないよう「接続中」と出す
  const linkText = lineDozing ? DOZE_TEXT : dozing ? DOZE_TEXT_DEGRADED : LINK_TEXT[status === "closed" ? "connecting" : status];
  return (
    <section aria-label="お嬢様の状態" data-dozing={dozing}>
      <div className="top">
        {heading}
        <p className="link" data-status={dozing ? "closed" : status} role="status">{dozing ? linkText : `コア: ${linkText}`}</p>
      </div>
      <Stage state={data} dozing={dozing} />
      <div className="chips">
        <Chip title="モード" label={data ? labelOf(MODE_LABELS, data.mode) : null} />
        <Chip title="していること" label={data ? labelOf(ACTIVITY_LABELS, data.activity) : null} />
        <Chip title="表情" label={data ? labelOf(EXPRESSION_LABELS, data.expression) : null} />
      </div>
    </section>
  );
}
