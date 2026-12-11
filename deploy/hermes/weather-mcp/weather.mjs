// 今日の天気を取る部品。データ元は Open-Meteo(鍵なし・無料)。
// 外へ出る通信は fetch だけを引数で受けるので、試験では偽物に差し替えられる。

// 初期の場所(場所の指定がないときに使う)
export const DEFAULT_PLACE = { name: "東京都北区赤羽", latitude: 35.78188, longitude: 139.72087, timezone: "Asia/Tokyo" };

const WEATHER_CODES = new Map([
  [0, "快晴"], [1, "晴れ"], [2, "薄曇り"], [3, "曇り"], [45, "霧"], [48, "霧"],
  [51, "弱い霧雨"], [53, "霧雨"], [55, "強い霧雨"], [56, "凍る霧雨"], [57, "凍る霧雨"],
  [61, "弱い雨"], [63, "雨"], [65, "強い雨"], [66, "凍る雨"], [67, "凍る雨"],
  [71, "弱い雪"], [73, "雪"], [75, "強い雪"], [77, "雪あられ"],
  [80, "にわか雨"], [81, "強めのにわか雨"], [82, "激しいにわか雨"], [85, "にわか雪"], [86, "強いにわか雪"],
  [95, "雷雨"], [96, "雹を伴う雷雨"], [99, "激しい雹を伴う雷雨"],
]);
export const describeCode = (code) => WEATHER_CODES.get(code) ?? "不明";

// 傘の目安。降水確率(最大)と降水量の合計から決める。
export function umbrellaAdvice(maxProb, totalMm) {
  if (maxProb >= 50 || totalMm >= 1) return "傘は必要です";
  if (maxProb >= 30) return "念のため折りたたみ傘があると安心です";
  return "傘は要りません";
}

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

export async function resolvePlace(fetchFn, place) {
  if (!place || !place.trim()) return DEFAULT_PLACE;
  const search = async (name) => {
    const q = new URLSearchParams({ name, count: "1", language: "ja" });
    const data = await getJson(fetchFn, `https://geocoding-api.open-meteo.com/v1/search?${q}`);
    return data.results?.[0];
  };
  const word = place.trim();
  // 「大阪」のように市の字が無いと見つからないことがあるので、見つからなければ「市」を付けて探す
  const hit = (await search(word)) ?? (await search(`${word}市`));
  if (!hit) throw new Error(`「${place}」という場所が見つかりませんでした`);
  const name = [hit.admin1, hit.admin2, hit.name].filter((v, i, a) => v && a.indexOf(v) === i).join("");
  return { name, latitude: hit.latitude, longitude: hit.longitude, timezone: hit.timezone ?? "auto" };
}

const maxOf = (xs) => xs.reduce((m, v) => (v == null ? m : Math.max(m, v)), 0);

// 今日の天気を、お嬢様が読む文章にして返す。
export async function todayWeather(fetchFn, place) {
  const where = await resolvePlace(fetchFn, place);
  const q = new URLSearchParams({
    latitude: String(where.latitude), longitude: String(where.longitude), timezone: where.timezone, forecast_days: "1",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum",
    hourly: "precipitation_probability,precipitation",
    current: "temperature_2m",
  });
  const data = await getJson(fetchFn, `https://api.open-meteo.com/v1/forecast?${q}`);
  const d = data.daily;
  if (!d?.time?.length || !data.hourly?.precipitation_probability) throw new Error("予報の形が想定と違いました");
  const hours = data.hourly.precipitation_probability;
  const hourMm = data.hourly.precipitation ?? [];
  // いまの時刻(その場所の)。過ぎた時間の雨は、傘の判断から除く。
  const nowHour = Number((data.current?.time ?? "T00").split("T")[1].slice(0, 2));
  const prob = maxOf(hours.slice(nowHour));
  const mm = Math.round(hourMm.slice(nowHour).reduce((a, v) => a + (v ?? 0), 0) * 10) / 10;
  const band = (from, to) => (to <= nowHour ? "(過ぎました)" : `${maxOf(hours.slice(Math.max(from, nowHour), to))}%`);
  return [
    `場所: ${where.name}`,
    `日付: ${d.time[0]}(今日)`,
    `天気: ${describeCode(d.weather_code[0])}`,
    `気温: 最高 ${Math.round(d.temperature_2m_max[0])}℃ / 最低 ${Math.round(d.temperature_2m_min[0])}℃`,
    `これからの降水確率(最大): ${prob}%、これからの降水量の合計: ${mm}mm(現在 ${nowHour}時台)`,
    `時間帯ごとの降水確率(最大): 朝(6〜12時) ${band(6, 12)} / 昼(12〜18時) ${band(12, 18)} / 夜(18〜24時) ${band(18, 24)}`,
    `傘の目安(これから今夜まで): ${umbrellaAdvice(prob, mm)}`,
  ].join("\n");
}
