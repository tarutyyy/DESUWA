// 現在の日付と時刻(日本時間)を返す。モデルは時計を持たないので、「明日」「今夜」などを日付にするときに使う。
import { localParts, weekdayOf } from "./util.mjs";

export const TIME_ZONE = "Asia/Tokyo";

export function currentDateTime(now = new Date(), timeZone = TIME_ZONE) {
  const { date, hour } = localParts(now, timeZone);
  const minute = new Intl.DateTimeFormat("ja-JP", { timeZone, minute: "2-digit" }).format(now).replace(/\D/g, "").padStart(2, "0");
  const zone = timeZone === TIME_ZONE ? "日本時間" : timeZone;
  const slot = hour < 5 ? "深夜" : hour < 11 ? "朝" : hour < 17 ? "昼" : hour < 21 ? "夕方" : "夜";
  const tomorrow = new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  return [
    `現在: ${date}(${weekdayOf(date)}) ${String(hour).padStart(2, "0")}:${minute}(${zone}、${slot})`,
    `今日: ${date}`,
    `明日: ${tomorrow}(${weekdayOf(tomorrow)})`,
  ].join("\n");
}
