// 共通の小さな道具。通信は fetch を引数で受けるので、試験では偽物に差し替えられる。

export const maxOf = (xs) => xs.reduce((m, v) => (v == null ? m : Math.max(m, v)), 0);
export const maxOrNull = (xs) => { const v = xs.filter((x) => x != null); return v.length ? Math.max(...v) : null; };
export const round1 = (n) => Math.round(n * 10) / 10;

const attempt = async (fetchFn, url) => {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};
// 失敗したら、1回だけやり直す。
export async function getJson(fetchFn, url) {
  try {
    return await attempt(fetchFn, url);
  } catch {
    return await attempt(fetchFn, url);
  }
}

// ある時刻の、その土地での日付(YYYY-MM-DD)と時(0〜23)。
export function localParts(date, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit" }).formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

const dayNumber = (ymd) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86400000);
export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);
export const weekdayOf = (ymd) => "日月火水木金土"[new Date(`${ymd}T00:00:00Z`).getUTCDay()];
export const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
