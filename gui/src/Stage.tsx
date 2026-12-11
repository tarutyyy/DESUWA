import type React from "react";
import { PlaceholderCharacter } from "./PlaceholderCharacter.tsx";
import { DEFAULT_PLACEMENT, placementStyle, valuesFor } from "./stage.ts";
import type { Placement } from "./stage.ts";
import type { EngineState } from "./types.ts";
import type { Pose } from "./pose.ts";
import type { CharacterValues } from "./stage.ts";

// 舞台。エンジンの状態と居眠りを、絵が受け取る値へ変えて、置き場所(動作とは別の値)に置く。
// 絵の部品は character で差し替えられる(既定は仮の図形。本番は、同じ値を受け取る SvgCharacter を渡す)。
// variant: box = 枠つきの舞台(開発用の確認など)/ bare = 枠も背景もない(ホーム・チャット画面。背景は、画面の側が持つ)。size: 基準の大きさ(幅、ピクセル)。
export function Stage({ state, dozing, faint = false, thinking = false, activityStartedAt = null, placement = DEFAULT_PLACEMENT, character: Character = PlaceholderCharacter, onPose, variant = "box", size }: {
  state: EngineState | null;
  dozing: boolean;
  faint?: boolean; // ×× の目(Hermes かモデルの調子が悪いとき)
  thinking?: boolean; // 返事の最初の言葉を待っている間(右上を眺めて、思案する)
  activityStartedAt?: number | null; // いまの動作に入った時刻(performance.now の時計で)。分からなければ null(動作の最初から始める)
  placement?: Placement;
  character?: (props: { values: CharacterValues; onFrame?: (p: Pose) => void }) => React.ReactNode;
  onPose?: (p: Pose) => void; // 絵が毎コマ作る姿勢(お茶のつぶやきなど、画面の側が見たいとき)
  variant?: "box" | "bare";
  size?: number;
}) {
  return (
    <div className="stage" data-variant={variant} role="img" aria-label="お嬢様" style={size === undefined ? undefined : ({ "--char-w": `${size}px` } as React.CSSProperties)}>
      <div className="stage-character" style={placementStyle(placement)}>
        <Character values={valuesFor(state, dozing, thinking, activityStartedAt === null ? 0 : (performance.now() - activityStartedAt) / 1000, faint)} onFrame={onPose} />
      </div>
    </div>
  );
}
