import type { LinkStatus } from "./useEventSource.ts";

// 切れてから、この時間(ミリ秒)たってもつながらないときだけ、居眠りにする。
// スマートフォンがスリープから戻った直後の、1〜2秒の切断で、ちらつかせないため。動かしながら決める。
export const DOZE_DELAY_MS = 800;

export const DOZE_TEXT = "💤 うとうとしていましたわ…(つなぎ直しています)";
// コアにはつながっているが、Hermes かモデルの調子が悪いとき
export const DOZE_TEXT_DEGRADED = "💤 うとうとしていますわ…(Hermes かモデルの調子が悪いようです)";

// 居眠りにするか。回線が切れて少したった、または、コアが「Hermes・モデルの調子が悪い」と知らせている。
export function isDozing(lineDozing: boolean, link: "ok" | "degraded" | undefined): boolean {
  return lineDozing || link === "degraded";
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
