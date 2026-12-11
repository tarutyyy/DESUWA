// 天気のデータ元。どれも「ある日の予報」を、決まった形で返す。
//   気象庁(jma): 日本だけ。天気の文章と降水確率(6時間ごと。先の日は1日ぶん)。地域の単位の予報。
//   Open-Meteo / MET Norway(detail): 地点の予報。気温・時間ごとの雨量。MET Norway は降水確率が無く、Open-Meteo の予備。
// detail の形: { source, weather, tempMax, tempMin, tempRestOnly, hours: [{ prob: number|null, mm } × 24] }
// jma の形:    { source, area, weather: string|null, probs: (number|null)[24], dailyPop: number|null }
import { getJson, localParts } from "./util.mjs";

const WEATHER_CODES = new Map([
  [0, "快晴"], [1, "晴れ"], [2, "薄曇り"], [3, "曇り"], [45, "霧"], [48, "霧"],
  [51, "弱い霧雨"], [53, "霧雨"], [55, "強い霧雨"], [56, "凍る霧雨"], [57, "凍る霧雨"],
  [61, "弱い雨"], [63, "雨"], [65, "強い雨"], [66, "凍る雨"], [67, "凍る雨"],
  [71, "弱い雪"], [73, "雪"], [75, "強い雪"], [77, "雪あられ"],
  [80, "にわか雨"], [81, "強めのにわか雨"], [82, "激しいにわか雨"], [85, "にわか雪"], [86, "強いにわか雪"],
  [95, "雷雨"], [96, "雹を伴う雷雨"], [99, "激しい雹を伴う雷雨"],
]);
export const describeCode = (code) => WEATHER_CODES.get(code) ?? "不明";

// ---------- Open-Meteo ----------
export const openMeteo = {
  name: "Open-Meteo",
  async fetchDay(fetchFn, where, { date, now }) {
    const q = new URLSearchParams({
      latitude: String(where.latitude), longitude: String(where.longitude), timezone: where.timezone, start_date: date, end_date: date,
      daily: "weather_code,temperature_2m_max,temperature_2m_min", hourly: "precipitation_probability,precipitation",
    });
    const data = await getJson(fetchFn, `https://api.open-meteo.com/v1/forecast?${q}`);
    const d = data.daily;
    const prob = data.hourly?.precipitation_probability;
    if (!d?.time?.length || !Array.isArray(prob)) throw new Error("予報の形が想定と違いました");
    const mm = data.hourly.precipitation ?? [];
    return {
      source: "Open-Meteo", weather: describeCode(d.weather_code[0]),
      tempMax: Math.round(d.temperature_2m_max[0]), tempMin: Math.round(d.temperature_2m_min[0]), tempRestOnly: false,
      hours: Array.from({ length: 24 }, (_, h) => ({ prob: prob[h] ?? 0, mm: mm[h] ?? 0 })),
    };
  },
};

// ---------- MET Norway(ノルウェー気象局) ----------
// 降水確率は出さない。利用規約で、連絡先つきの User-Agent が必須。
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

export const metNorway = {
  name: "MET Norway",
  async fetchDay(fetchFn, where, { date, now }) {
    const tz = where.timezone === "auto" ? "UTC" : where.timezone;
    const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${where.latitude.toFixed(4)}&lon=${where.longitude.toFixed(4)}`;
    const data = await getJson((u, o) => fetchFn(u, { ...o, headers: { "User-Agent": "desuwa-weather/1.0 (personal use)" } }), url);
    const series = data.properties?.timeseries;
    if (!Array.isArray(series) || !series.length) throw new Error("予報の形が想定と違いました");
    const nowAt = localParts(now, tz);
    const isToday = nowAt.date === date;
    const hours = Array.from({ length: 24 }, () => ({ prob: null, mm: 0 }));
    const temps = [];
    let worst = null;
    for (const e of series) {
      const at = localParts(new Date(e.time), tz);
      if (at.date !== date) continue;
      const t = e.data?.instant?.details?.air_temperature;
      if (typeof t === "number") temps.push(t);
      const next = e.data?.next_1_hours;
      hours[at.hour].mm = next?.details?.precipitation_amount ?? 0;
      const sym = next?.summary?.symbol_code ?? e.data?.next_6_hours?.summary?.symbol_code;
      if (sym && (!isToday || at.hour >= nowAt.hour) && (worst === null || metSeverity(sym) > metSeverity(worst))) worst = sym;
    }
    if (!temps.length || worst === null) throw new Error("この日の予報がありませんでした");
    // 今日は、過ぎた時間の気温を持っていない
    return { source: "MET Norway", weather: describeMetSymbol(worst), tempMax: Math.round(Math.max(...temps)), tempMin: Math.round(Math.min(...temps)), tempRestOnly: isToday, hours };
  },
};

// ---------- 気象庁(日本だけ) ----------
// 緯度経度 →(国土地理院の逆引き)市区町村コード →(気象庁の地域表)予報の地域 → 予報。
// 気象庁のこのデータは「使い方の保証」のある公式の窓口ではなく、形が予告なく変わることがある。形が違えば失敗として扱う。
const AREA_URL = "https://www.jma.go.jp/bosai/common/const/area.json";
const areaCache = new WeakMap(); // 地域表はめったに変わらないので、同じ通信の関数のあいだは使い回す
const getAreas = (fetchFn) => {
  if (!areaCache.has(fetchFn)) areaCache.set(fetchFn, getJson(fetchFn, AREA_URL).catch((e) => { areaCache.delete(fetchFn); throw e; }));
  return areaCache.get(fetchFn);
};

// 気象庁の天気コード(週間予報)を、先頭の数字だけで大まかに日本語にする。
const jmaRoughWeather = (code) => ({ 1: "晴れ", 2: "くもり", 3: "雨", 4: "雪" })[String(code)[0]] ?? null;
const clean = (s) => (typeof s === "string" ? s.replace(/　+/g, " ").trim() : null);
const toProb = (v) => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v));

export const jma = {
  name: "気象庁",
  async fetchDay(fetchFn, where, { date }) {
    const rev = await getJson(fetchFn, `https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?${new URLSearchParams({ lon: String(where.longitude), lat: String(where.latitude) })}`);
    const muni = rev?.results?.muniCd;
    if (!muni) throw new Error("市区町村を特定できませんでした");
    const areas = await getAreas(fetchFn);
    // 政令指定都市は、区のコードではなく市のコード(先頭3桁+00)で載っている
    const c20 = [`${muni}00`, `${String(muni).slice(0, 3)}0000`].find((c) => areas.class20s?.[c]);
    if (!c20) throw new Error("気象庁の地域表に市区町村がありません");
    let c10 = areas.class20s[c20].parent;
    while (c10 && !areas.class10s?.[c10]) c10 = areas.class15s?.[c10]?.parent;
    const office = areas.class10s?.[c10]?.parent;
    if (!c10 || !office) throw new Error("予報の地域を特定できませんでした");
    const area = `${areas.offices?.[office]?.name ?? ""}${areas.class10s[c10].name}`;

    const data = await getJson(fetchFn, `https://www.jma.go.jp/bosai/forecast/data/forecast/${office}.json`);
    if (!Array.isArray(data) || !data[0]?.timeSeries) throw new Error("予報の形が想定と違いました");
    const mine = (ts) => ts?.areas?.find((a) => a.area?.code === c10);
    const dateOf = (t) => String(t).slice(0, 10);

    let weather = null;
    const probs = Array(24).fill(null);
    let dailyPop = null;
    // 短期(今日〜明後日): 天気の文章と、6時間ごとの降水確率
    const [tsWeather, tsPops] = data[0].timeSeries;
    const w = mine(tsWeather);
    const wi = tsWeather?.timeDefines?.findIndex((t) => dateOf(t) === date) ?? -1;
    if (w && wi >= 0) weather = clean(w.weathers?.[wi]);
    const p = mine(tsPops);
    if (p) tsPops.timeDefines.forEach((t, i) => {
      if (dateOf(t) !== date) return;
      const from = Number(String(t).slice(11, 13));
      for (let h = from; h < Math.min(from + 6, 24); h++) probs[h] = toProb(p.pops?.[i]);
    });
    // 週間(先の日): 1日ぶんの降水確率と、大まかな天気
    if (probs.every((x) => x === null) && data[1]?.timeSeries?.[0]) {
      const ts = data[1].timeSeries[0];
      const a = mine(ts);
      const i = ts.timeDefines?.findIndex((t) => dateOf(t) === date) ?? -1;
      if (a && i >= 0) {
        dailyPop = toProb(a.pops?.[i]);
        weather ??= jmaRoughWeather(a.weatherCodes?.[i]);
      }
    }
    if (weather === null && probs.every((x) => x === null) && dailyPop === null) throw new Error("この日の予報が気象庁にありません");
    return { source: "気象庁", area, weather, probs, dailyPop };
  },
};
