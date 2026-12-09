import { PlaceholderCharacter } from "./PlaceholderCharacter.tsx";
import { DEFAULT_PLACEMENT, placementStyle, valuesFor } from "./stage.ts";
import type { Placement } from "./stage.ts";
import type { EngineState } from "./types.ts";

// 舞台。エンジンの状態と居眠りを、絵が受け取る値へ変えて、置き場所(動作とは別の値)に置く。
// 絵の部品は character で差し替えられる(いまは仮の図形。Rive の絵ができたら、同じ値を受け取る部品を渡す)。
export function Stage({ state, dozing, placement = DEFAULT_PLACEMENT, character: Character = PlaceholderCharacter }: {
  state: EngineState | null;
  dozing: boolean;
  placement?: Placement;
  character?: typeof PlaceholderCharacter;
}) {
  return (
    <div className="stage" role="img" aria-label="お嬢様">
      <div className="stage-character" style={placementStyle(placement)}>
        <Character values={valuesFor(state, dozing)} />
      </div>
    </div>
  );
}
