import type { LinkStatus } from "./useEventSource.ts";

// 切れてから、この時間(ミリ秒)たってもつながらないときだけ、居眠りにする。
// スマートフォンがスリープから戻った直後の、1〜2秒の切断で、ちらつかせないため。動かしながら決める。
export const DOZE_DELAY_MS = 800;

export const DOZE_TEXT = "💤 うとうとしていましたわ…(つなぎ直しています)";
// コアにはつながっているが、Hermes かモデルの調子が悪いとき(居眠りではなく、×× の目)
export const FAINT_TEXT = "×× Hermes かモデルの調子が悪いようです";

// ×× の目にするか。コアが「Hermes・モデルの調子が悪い」と知らせていて、回線は切れていない(切れている間の link は古い)。
export function isFaint(lineDozing: boolean, link: "ok" | "degraded" | undefined): boolean {
  return !lineDozing && link === "degraded";
}

// 回線の状態を見て、居眠りかどうかを setDozing へ知らせる。やめるときの関数を返す。
// 切れたら(closed)、delayMs 後に居眠りへ。つながったら(closed 以外)すぐ起きる。
export function watchDoze(status: LinkStatus, setDozing: (dozing: boolean) => void, delayMs: number = DOZE_DELAY_MS): () => void {
  if (status !== "closed") {
    setDozing(false);
    return () => {};
  }
  const timer = setTimeout(() => setDozing(true), delayMs);
  return () => clearTimeout(timer);
}
