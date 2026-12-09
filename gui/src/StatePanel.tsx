import type { ReactNode } from "react";
import { ACTIVITY_LABELS, EXPRESSION_LABELS, MODE_LABELS, labelOf, parseState } from "./labels.ts";
import type { Label } from "./labels.ts";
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
  return (
    <section aria-label="お嬢様の状態">
      <div className="top">
        {heading}
        <p className="link" data-status={status} role="status">コア: {LINK_TEXT[status]}</p>
      </div>
      <div className="chips">
        <Chip title="モード" label={data ? labelOf(MODE_LABELS, data.mode) : null} />
        <Chip title="していること" label={data ? labelOf(ACTIVITY_LABELS, data.activity) : null} />
        <Chip title="表情" label={data ? labelOf(EXPRESSION_LABELS, data.expression) : null} />
      </div>
    </section>
  );
}
