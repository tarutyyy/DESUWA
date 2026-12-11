// 今日の天気を取る部品。データ元は複数(Open-Meteo → MET Norway の順に試す。どちらも鍵なし・無料)。
// 地名の検索も、国土地理院 → Open-Meteo の順に試す。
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

// 傘の目安。降水確率(最大。データ元によっては null)と降水量の合計から決める。
export function umbrellaAdvice(maxProb, totalMm) {
  if (maxProb === null) {
    if (totalMm >= 1) return "傘は必要です";
    if (totalMm >= 0.3) return "念のため折りたたみ傘があると安心です";
    return "傘は要りません";
  }
  if (maxProb >= 50 || totalMm >= 1) return "傘は必要です";
  if (maxProb >= 30) return "念のため折りたたみ傘があると安心です";
  return "傘は要りません";
}

// 地名のゆれをそろえる。全角・半角、余分な空白、「〜の天気」「〜周辺」などの付け足しを取る。
export function normalizePlace(input) {
  let s = String(input ?? "").normalize("NFKC").replace(/[「」『』"'“”]/g, "");
  s = s.replace(/(?<=[^\x00-\x7F])\s+(?=[^\x00-\x7F])/g, "").replace(/\s+/g, " ").trim(); // 日本語どうしの間の空白は消す
  for (let i = 0; i < 2; i++) {
    s = s.replace(/(の|は|を)?(天気|予報|天候)(は|を|って)?[?？]?$/, "").replace(/(の)?(周辺|付近|あたり|辺り|近く|方面|の方)$/, "").replace(/[?？!！。、,.\s]+$/, "");
  }
  return s.trim();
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
  const word = normalizePlace(place);
  if (!word) return DEFAULT_PLACE;
  // 順に試す。「大阪」のように市の字が無いと見つからないことがあるので、「市」を付けた探し直しもする。
  const found = (await searchGsi(fetchFn, word)) ?? (await searchOpenMeteo(fetchFn, word)) ?? (await searchOpenMeteo(fetchFn, `${word}市`));
  if (!found) throw new Error(`「${place}」という場所が見つかりませんでした。都道府県と市区町村をつけた日本語(例: 埼玉県富士見市)か、英字名で試してください`);
  return found;
}

const maxOf = (xs) => xs.reduce((m, v) => (v == null ? m : Math.max(m, v)), 0);

// ---- データ元(プロバイダー)。どれも「今日の24時間ぶん」の同じ形を返す ----
// 返す形: { date, weather, tempMax, tempMin, hours: [{ prob: number|null, mm: number } × 24] }(0〜23時。prob は降水確率。出さないデータ元では null)

const localParts = (date, timeZone) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit" }).formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
};

const openMeteo = {
  name: "Open-Meteo",
  async fetchDay(fetchFn, where) {
    const q = new URLSearchParams({
      latitude: String(where.latitude), longitude: String(where.longitude), timezone: where.timezone, forecast_days: "1",
      daily: "weather_code,temperature_2m_max,temperature_2m_min", hourly: "precipitation_probability,precipitation", current: "temperature_2m",
    });
    const data = await getJson(fetchFn, `https://api.open-meteo.com/v1/forecast?${q}`);
    const d = data.daily;
    const prob = data.hourly?.precipitation_probability;
    if (!d?.time?.length || !Array.isArray(prob)) throw new Error("予報の形が想定と違いました");
    const mm = data.hourly.precipitation ?? [];
    const [date, time = "00"] = (data.current?.time ?? `${d.time[0]}T00`).split("T");
    return {
      date: d.time[0], nowHour: Number(time.slice(0, 2)), weather: describeCode(d.weather_code[0]),
      tempMax: Math.round(d.temperature_2m_max[0]), tempMin: Math.round(d.temperature_2m_min[0]),
      hours: Array.from({ length: 24 }, (_, h) => ({ prob: prob[h] ?? 0, mm: mm[h] ?? 0 })),
    };
  },
};

// MET Norway(ノルウェー気象局)。降水確率は出さない。利用規約で、連絡先つきの User-Agent が必須。
const METNO_SEVERITY = [["thunder", 10], ["heavy", 9], ["snow", 8], ["sleet", 8], ["rain", 7], ["showers", 6], ["light", 5], ["fog", 4], ["cloudy", 3], ["partlycloudy", 2], ["fair", 1], ["clearsky", 0]];
export const describeMetSymbol = (code) => {
  const c = String(code ?? "").replace(/_(day|night|polartwilight)$/, "");
  const light = c.includes("light") ? "弱い" : c.includes("heavy") ? "強い" : "";
  if (c.includes("thunder")) return "雷雨";
  if (c.includes("sleet")) return `${light}みぞれ`;
  if (c.includes("snow")) return `${light}雪`;
  if (c.includes("showers")) return `${light}にわか雨`;
  if (c.includes("rain")) return `${light}雨`;
  return ({ clearsky: "快晴", fair: "晴れ", partlycloudy: "薄曇り", cloudy: "曇り", fog: "霧" })[c] ?? "不明";
};
const metSeverity = (code) => (METNO_SEVERITY.find(([k]) => String(code).includes(k)) ?? ["", 0])[1];

const metNorway = {
  name: "MET Norway",
  async fetchDay(fetchFn, where, now) {
    const tz = where.timezone === "auto" ? "UTC" : where.timezone;
    const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${where.latitude.toFixed(4)}&lon=${where.longitude.toFixed(4)}`;
    const data = await getJson((u, o) => fetchFn(u, { ...o, headers: { "User-Agent": "desuwa-weather/1.0 (personal use)" } }), url);
    const series = data.properties?.timeseries;
    if (!Array.isArray(series) || !series.length) throw new Error("予報の形が想定と違いました");
    const today = localParts(now, tz);
    const hours = Array.from({ length: 24 }, () => ({ prob: null, mm: 0 }));
    const temps = [];
    let worst = null;
    for (const e of series) {
      const at = localParts(new Date(e.time), tz);
      if (at.date !== today.date) continue;
      const t = e.data?.instant?.details?.air_temperature;
      if (typeof t === "number") temps.push(t);
      const next = e.data?.next_1_hours;
      hours[at.hour].mm = next?.details?.precipitation_amount ?? 0;
      const sym = next?.summary?.symbol_code;
      if (sym && at.hour >= today.hour && (worst === null || metSeverity(sym) > metSeverity(worst))) worst = sym;
    }
    if (!temps.length || worst === null) throw new Error("今日のぶんの予報がありませんでした");
    return { date: today.date, nowHour: today.hour, weather: describeMetSymbol(worst), tempMax: Math.round(Math.max(...temps)), tempMin: Math.round(Math.min(...temps)), tempRestOnly: true, hours }; // 過ぎた時間の気温は持っていない
  },
};

export const PROVIDERS = [openMeteo, metNorway];

// 層1: 今日の天気を取って、決まった形のデータにする(文章にはしない)。
// 将来、予定の場所ごとの報告や定期報告が、数字をそのまま使えるようにする。
// データ元は順に試し、最初に取れたものを使う。すべて失敗したら、失敗の理由をまとめて投げる。
export async function fetchToday(fetchFn, place, { now = new Date(), providers = PROVIDERS } = {}) {
  const where = await resolvePlace(fetchFn, place);
  const errors = [];
  for (const p of providers) {
    try {
      const day = await p.fetchDay(fetchFn, where, now);
      return summarize(where, day, p.name, errors.length > 0);
    } catch (e) {
      errors.push(`${p.name}: ${e instanceof Error ? e.message : e}`);
    }
  }
  throw new Error(`どのデータ元からも取れませんでした(${errors.join(" / ")})`);
}

// データ元に関わらず同じ規則で、これからの雨・時間帯・傘の目安を出す。
function summarize(where, day, source, fellBack) {
  const rest = day.hours.slice(day.nowHour); // 過ぎた時間の雨は、傘の判断から除く
  const probs = rest.map((h) => h.prob);
  const rainProbMax = probs.some((p) => p !== null) ? maxOf(probs) : null;
  const rainMm = Math.round(rest.reduce((a, h) => a + h.mm, 0) * 10) / 10;
  const band = (from, to) => {
    if (to <= day.nowHour) return null; // 過ぎた時間帯
    const hs = day.hours.slice(Math.max(from, day.nowHour), to);
    const ps = hs.map((h) => h.prob);
    return { prob: ps.some((p) => p !== null) ? maxOf(ps) : null, mm: Math.round(hs.reduce((a, h) => a + h.mm, 0) * 10) / 10 };
  };
  return {
    place: where.name, date: day.date, nowHour: day.nowHour, weather: day.weather, tempMax: day.tempMax, tempMin: day.tempMin, tempRestOnly: day.tempRestOnly === true,
    rainProbMax, // これから今夜までの最大(%)。降水確率を出さないデータ元では null
    rainMm, // これから今夜までの合計(mm)
    bands: { morning: band(6, 12), noon: band(12, 18), night: band(18, 24) },
    umbrella: umbrellaAdvice(rainProbMax, rainMm),
    source, fellBack,
  };
}

// 層2: データを、お嬢様が読む文章にする。
export function formatToday(w) {
  const b = (v) => (v === null ? "(過ぎました)" : v.prob === null ? `雨量 ${v.mm}mm` : `${v.prob}%`);
  const rain = w.rainProbMax === null ? `これからの降水量の合計: ${w.rainMm}mm(降水確率は、このデータ元には無い)` : `これからの降水確率(最大): ${w.rainProbMax}%、これからの降水量の合計: ${w.rainMm}mm`;
  return [
    `場所: ${w.place}`,
    `日付: ${w.date}(今日、現在 ${w.nowHour}時台)`,
    `天気: ${w.weather}`,
    `${w.tempRestOnly ? "これからの気温(過ぎた時間は含まない)" : "気温"}: 最高 ${w.tempMax}℃ / 最低 ${w.tempMin}℃`,
    rain,
    `時間帯ごとの雨(最大): 朝(6〜12時) ${b(w.bands.morning)} / 昼(12〜18時) ${b(w.bands.noon)} / 夜(18〜24時) ${b(w.bands.night)}`,
    `傘の目安(これから今夜まで): ${w.umbrella}`,
    `データ元: ${w.source}${w.fellBack ? "(第1のデータ元が使えなかったため、予備を使った)" : ""}`,
  ].join("\n");
}

// 窓口(server.mjs)が使う入口。取得して文章にする。
export const todayWeather = async (fetchFn, place) => formatToday(await fetchToday(fetchFn, place));
