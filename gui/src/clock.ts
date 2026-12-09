// 古時計の針の角度。おおまかな時刻を 15 分きざみで出す(細かい時刻は見せない)。
export function handAngles(date: Date): { hour: number; minute: number } {
  let h = date.getHours();
  let m = Math.round(date.getMinutes() / 15) * 15;
  if (m === 60) { m = 0; h += 1; }
  return { hour: ((h % 12) + m / 60) * 30, minute: m * 6 };
}
