// ホーム画面の背景の時間帯。区切りは仮(あとで調整してよい): 昼 6:00–16:00 / 夕方 16:00–19:00 / 夜 19:00–6:00
export type TimeOfDay = "day" | "evening" | "night";

export function timeOfDay(date: Date): TimeOfDay {
  const h = date.getHours();
  if (h >= 6 && h < 16) return "day";
  if (h >= 16 && h < 19) return "evening";
  return "night";
}
