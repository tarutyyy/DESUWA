// 切れたあと、つなぎ直すまでの待ち(ミリ秒)。つながらない間は、だんだん長く、最大10秒おき。
// React に依存しない(手元の Node で試験できる)。
export const RETRY_WAITS_MS = [1000, 2000, 4000, 8000, 10000];
export const retryWait = (failures: number) => RETRY_WAITS_MS[Math.min(Math.max(failures, 1), RETRY_WAITS_MS.length) - 1]!;

