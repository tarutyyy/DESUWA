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

// 国土地理院の住所検索(鍵なし・無料)。「埼玉県富士見市」「渋谷区」のような日本の住所を、日本語のまま引ける。
// 「赤羽」のように同じ名前が全国にある語や、施設名(〜ドーム)は、行政の名前(都道府県・市区町村)で1つに決まらないので使わない(null を返す)。
async function searchGsi(fetchFn, word) {
  const data = await getJson(fetchFn, `https://msearch.gsi.go.jp/address-search/AddressSearch?${new URLSearchParams({ q: word })}`);
  if (!Array.isArray(data)) return null;
  const titles = new Map();
  for (const x of data) {
    const t = x?.properties?.title;
    if (typeof t === "string" && t.endsWith(word) && /[都道府県市区町村]$/.test(t) && Array.isArray(x.geometry?.coordinates)) titles.set(t, x.geometry.coordinates);
  }
  if (titles.size !== 1) return null;
  const [[name, [longitude, latitude]]] = titles;
  return { name, latitude, longitude, timezone: "Asia/Tokyo" };
}

// Open-Meteo の地名検索。日本の地名のほか、外国の都市や英字名も引ける。
async function searchOpenMeteo(fetchFn, name) {
  const q = new URLSearchParams({ name, count: "1", language: "ja" });
  const data = await getJson(fetchFn, `https://geocoding-api.open-meteo.com/v1/search?${q}`);
  const hit = data.results?.[0];
  if (!hit) return null;
  // 日本は「都道府県+市区町村+地名」、外国は「地名(国名)」
  const label = hit.country_code === "JP"
    ? [hit.admin1, hit.admin2, hit.name].filter((v, i, a) => v && a.indexOf(v) === i).join("")
    : `${hit.name}${hit.country ? `(${hit.country})` : ""}`;
  return { name: label, latitude: hit.latitude, longitude: hit.longitude, timezone: hit.timezone ?? "auto" };
}

export async function resolvePlace(fetchFn, place) {
  if (!place || !place.trim()) return DEFAULT_PLACE;
  const word = place.trim();
  // 順に試す。「大阪」のように市の字が無いと見つからないことがあるので、「市」を付けた探し直しもする。
  const found = (await searchGsi(fetchFn, word)) ?? (await searchOpenMeteo(fetchFn, word)) ?? (await searchOpenMeteo(fetchFn, `${word}市`));
  if (!found) throw new Error(`「${place}」という場所が見つかりませんでした。都道府県と市区町村をつけた日本語(例: 埼玉県富士見市)か、英字名で試してください`);
  return found;
}

const maxOf = (xs) => xs.reduce((m, v) => (v == null ? m : Math.max(m, v)), 0);

// 層1: 今日の天気を取って、決まった形のデータにする(文章にはしない)。
// 将来、予定の場所ごとの報告や定期報告が、数字をそのまま使えるようにする。
export async function fetchToday(fetchFn, place) {
  const where = await resolvePlace(fetchFn, place);
  const q = new URLSearchParams({
    latitude: String(where.latitude), longitude: String(where.longitude), timezone: where.timezone, forecast_days: "1",
    daily: "weather_code,temperature_2m_max,temperature_2m_min",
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
  const rainProbMax = maxOf(hours.slice(nowHour));
  const rainMm = Math.round(hourMm.slice(nowHour).reduce((a, v) => a + (v ?? 0), 0) * 10) / 10;
  // 時間帯ごとの降水確率(最大)。過ぎた時間帯は null。
  const band = (from, to) => (to <= nowHour ? null : maxOf(hours.slice(Math.max(from, nowHour), to)));
  return {
    place: where.name,
    date: d.time[0],
    nowHour,
    weather: describeCode(d.weather_code[0]),
    tempMax: Math.round(d.temperature_2m_max[0]),
    tempMin: Math.round(d.temperature_2m_min[0]),
    rainProbMax, // これから今夜までの最大(%)
    rainMm, // これから今夜までの合計(mm)
    bands: { morning: band(6, 12), noon: band(12, 18), night: band(18, 24) },
    umbrella: umbrellaAdvice(rainProbMax, rainMm),
  };
}

// 層2: データを、お嬢様が読む文章にする。
export function formatToday(w) {
  const b = (v) => (v === null ? "(過ぎました)" : `${v}%`);
  return [
    `場所: ${w.place}`,
    `日付: ${w.date}(今日)`,
    `天気: ${w.weather}`,
    `気温: 最高 ${w.tempMax}℃ / 最低 ${w.tempMin}℃`,
    `これからの降水確率(最大): ${w.rainProbMax}%、これからの降水量の合計: ${w.rainMm}mm(現在 ${w.nowHour}時台)`,
    `時間帯ごとの降水確率(最大): 朝(6〜12時) ${b(w.bands.morning)} / 昼(12〜18時) ${b(w.bands.noon)} / 夜(18〜24時) ${b(w.bands.night)}`,
    `傘の目安(これから今夜まで): ${w.umbrella}`,
  ].join("\n");
}

// 窓口(server.mjs)が使う入口。取得して文章にする。
export const todayWeather = async (fetchFn, place) => formatToday(await fetchToday(fetchFn, place));
