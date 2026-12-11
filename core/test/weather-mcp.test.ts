// 天気の道具(deploy/hermes/weather-mcp)の試験。通信は偽物に差し替えるので、ネットも Docker も要らない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
// @ts-expect-error 型のない .mjs
import { fetchForecast, formatForecast, weatherReport, umbrellaAdvice, describeCode, describeMetSymbol, normalizePlace, getJson } from "../../deploy/hermes/weather-mcp/weather.mjs";
// @ts-expect-error 型のない .mjs
import { currentDateTime } from "../../deploy/hermes/weather-mcp/datetime.mjs";

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const NOW = new Date("2026-12-11T00:30:00Z"); // 日本の 2026-12-11(金) 9時半

// ---- 偽のデータ元 ----
// Open-Meteo: 12〜14時に雨(確率80%・2mm)
const omForecast = () => ({
  daily: { time: ["x"], weather_code: [63], temperature_2m_max: [13.4], temperature_2m_min: [5.2] },
  hourly: {
    precipitation_probability: Array.from({ length: 24 }, (_, h) => (h >= 12 && h < 15 ? 80 : 0)),
    precipitation: Array.from({ length: 24 }, (_, h) => (h >= 12 && h < 15 ? 2 : 0)),
  },
});
// 気象庁(埼玉県南部): 今日は「くもり 後 雨」で 6〜12時 10% / 12〜18時 60% / 18〜24時 20%。明日は晴れで 0〜6時 0% / 6〜12時 30%
const jmaForecast = () => [
  {
    timeSeries: [
      { timeDefines: ["2026-12-11T05:00:00+09:00", "2026-12-12T00:00:00+09:00", "2026-12-13T00:00:00+09:00"], areas: [{ area: { code: "110010" }, weathers: ["くもり　後　雨", "晴れ", "くもり"] }] },
      { timeDefines: ["2026-12-11T06:00:00+09:00", "2026-12-11T12:00:00+09:00", "2026-12-11T18:00:00+09:00", "2026-12-12T00:00:00+09:00", "2026-12-12T06:00:00+09:00"], areas: [{ area: { code: "110010" }, pops: ["10", "60", "20", "0", "30"] }] },
    ],
  },
  {
    timeSeries: [
      { timeDefines: ["2026-12-13T00:00:00+09:00", "2026-12-14T00:00:00+09:00", "2026-12-15T00:00:00+09:00"], areas: [{ area: { code: "110010" }, pops: ["", "40", "70"], weatherCodes: ["200", "100", "300"] }] },
    ],
  },
];
const areaJson = () => ({
  class20s: { "1123500": { name: "富士見市", parent: "110011" }, "2710000": { name: "大阪市", parent: "270011" } },
  class15s: { "110011": { parent: "110010" }, "270011": { parent: "270000" } },
  class10s: { "110010": { name: "南部", parent: "110000" }, "270000": { name: "大阪府", parent: "270000" } },
  offices: { "110000": { name: "埼玉県" }, "270000": { name: "大阪府" } },
});
const metSeries = (rainAtJst = -1) => ({
  properties: {
    timeseries: Array.from({ length: 48 }, (_, i) => {
      const utc = new Date(Date.UTC(2026, 11, 11, 0, 0) + i * 3600_000);
      const rainy = (utc.getUTCHours() + 9) % 24 === rainAtJst;
      return { time: utc.toISOString(), data: { instant: { details: { air_temperature: 8 + (i % 6) } }, next_1_hours: { summary: { symbol_code: rainy ? "rain" : "cloudy" }, details: { precipitation_amount: rainy ? 2 : 0 } } } };
    }),
  },
});

type Routes = Partial<Record<"gsi" | "omGeo" | "om" | "rev" | "area" | "jma" | "met", (url: string) => unknown>>;
// 呼ばれた URL を覚える偽の fetch。routes で、データ元ごとの返事(または失敗)を差し替える。
function fakeFetch(routes: Routes = {}) {
  const calls: string[] = [];
  const base: Required<Routes> = {
    gsi: () => json([{ geometry: { coordinates: [139.549, 35.857] }, properties: { title: "埼玉県富士見市" } }]),
    omGeo: () => json({}),
    om: () => json(omForecast()),
    rev: () => json({ results: { muniCd: "11235" } }),
    area: () => json(areaJson()),
    jma: () => json(jmaForecast()),
    met: () => json(metSeries(15)),
  };
  const fn = async (url: string) => {
    calls.push(url);
    const key = url.includes("msearch.gsi.go.jp") ? "gsi" : url.includes("geocoding-api.open-meteo") ? "omGeo" : url.includes("api.open-meteo.com") ? "om"
      : url.includes("mreversegeocoder") ? "rev" : url.endsWith("area.json") ? "area" : url.includes("forecast/data/forecast") ? "jma" : url.includes("api.met.no") ? "met" : null;
    if (!key) throw new Error(`知らない URL: ${url}`);
    return (routes[key] ?? base[key])(url);
  };
  return Object.assign(fn, { calls, count: (s: string) => calls.filter((u) => u.includes(s)).length });
}

// ---- 部品 ----
test("傘の目安: 確率と量で3段階。確率の無いデータ元は雨量で決める", () => {
  assert.match(umbrellaAdvice(60, 0), /必要/);
  assert.match(umbrellaAdvice(10, 2), /必要/);
  assert.match(umbrellaAdvice(40, 0), /折りたたみ/);
  assert.match(umbrellaAdvice(10, 0), /要りません/);
  assert.match(umbrellaAdvice(null, 1), /必要/);
  assert.match(umbrellaAdvice(null, 0.5), /折りたたみ/);
  assert.match(umbrellaAdvice(null, 0), /要りません/);
});

test("天気コードを日本語にする。知らないコードは「不明」", () => {
  assert.equal(describeCode(0), "快晴");
  assert.equal(describeCode(12345), "不明");
  assert.equal(describeMetSymbol("lightrainshowers_day"), "弱いにわか雨");
  assert.equal(describeMetSymbol("heavysnow"), "強い雪");
  assert.equal(describeMetSymbol("rainandthunder"), "雷雨");
  assert.equal(describeMetSymbol("partlycloudy_night"), "薄曇り");
});

test("地名の正規化: 全角・空白・「の天気」などの付け足しを取る", () => {
  assert.equal(normalizePlace("　埼玉県 富士見市の天気は？"), "埼玉県富士見市");
  assert.equal(normalizePlace("渋谷区周辺"), "渋谷区");
  assert.equal(normalizePlace("「大阪市」"), "大阪市");
  assert.equal(normalizePlace("New York"), "New York");
  assert.equal(normalizePlace("Ｏｓａｋａ"), "Osaka");
  assert.equal(normalizePlace("   "), "");
});

test("通信に失敗したら1回だけやり直す。2回続けて失敗したら失敗にする", async () => {
  let n = 0;
  assert.deepEqual(await getJson(async () => (++n === 1 ? json({}, 503) : json({ ok: 1 })), "u"), { ok: 1 });
  assert.equal(n, 2);
  n = 0;
  await assert.rejects(getJson(async () => { n++; return json({}, 500); }, "u"), /HTTP 500/);
  assert.equal(n, 2);
});

test("現在日時: 日本時間で、日付・曜日・時間帯・明日を返す", () => {
  assert.equal(currentDateTime(NOW), "現在: 2026-12-11(金) 09:30(日本時間、朝)\n今日: 2026-12-11\n明日: 2026-12-12(土)");
  assert.match(currentDateTime(new Date("2026-12-11T14:05:00Z")), /現在: 2026-12-11\(金\) 23:05\(日本時間、夜\)/);
  assert.match(currentDateTime(new Date("2026-12-31T15:00:00Z")), /現在: 2027-01-01\(金\) 00:00[\s\S]*明日: 2027-01-02\(土\)/); // 年またぎ
});

// ---- 場所 ----
test("場所を省略すると赤羽。地名の検索はしない", async () => {
  const f = fakeFetch();
  const w = await fetchForecast(f, undefined, { now: NOW });
  assert.equal(w.place, "東京都北区赤羽");
  assert.equal(f.count("msearch.gsi.go.jp"), 0);
  assert.equal(f.count("geocoding-api"), 0);
});

test("日本の住所は国土地理院で、日本語のまま引く(埼玉県富士見市)", async () => {
  const f = fakeFetch({ omGeo: () => { throw new Error("地名検索は使わないはず"); } });
  const w = await fetchForecast(f, "埼玉県 富士見市の天気は？", { now: NOW });
  assert.equal(w.place, "埼玉県富士見市");
  assert.match(f.calls.find((u) => u.includes("api.open-meteo.com"))!, /latitude=35\.857&longitude=139\.549/);
});

test("同じ名前が全国にある語(赤羽)や施設名(京セラドーム大阪)は国土地理院で決めず、Open-Meteo に任せる。「市」を付けた探し直しもする", async () => {
  const gsiMany = () => json([{ geometry: { coordinates: [1, 2] }, properties: { title: "北海道美瑛町赤羽" } }, { geometry: { coordinates: [3, 4] }, properties: { title: "福島県石川町赤羽" } }]);
  const w1 = await fetchForecast(fakeFetch({ gsi: gsiMany, omGeo: () => json({ results: [{ name: "赤羽", country_code: "JP", admin1: "東京都", admin2: "北区", latitude: 35.78, longitude: 139.72, timezone: "Asia/Tokyo" }] }) }), "赤羽", { now: NOW });
  assert.equal(w1.place, "東京都北区赤羽");
  const f = fakeFetch({
    gsi: () => json([{ geometry: { coordinates: [1, 2] }, properties: { title: "京セラドーム大阪" } }]),
    omGeo: (u) => json(u.includes("%E5%B8%82") ? { results: [{ name: "大阪市", country_code: "JP", admin1: "大阪府", latitude: 34.7, longitude: 135.5, timezone: "Asia/Tokyo" }] } : {}),
  });
  assert.equal((await fetchForecast(f, "大阪", { now: NOW })).place, "大阪府大阪市");
});

test("見つからない地名は、書き方のヒントつきで失敗にする", async () => {
  await assert.rejects(fetchForecast(fakeFetch({ gsi: () => json([]) }), "ほげほげ", { now: NOW }), /都道府県と市区町村をつけた日本語/);
});

// ---- 組み合わせ ----
test("今日: 気象庁と Open-Meteo の両方を取り、並べて出す。天気の文章は気象庁。過ぎた時間は除く", async () => {
  const w = await fetchForecast(fakeFetch(), "富士見市", { now: NOW });
  assert.equal(w.weather, "くもり 後 雨");
  assert.equal(w.weatherFrom, "気象庁");
  assert.equal(w.jma.area, "埼玉県南部");
  assert.equal(w.jma.rainProbMax, 60); // 9時以降: 9〜11時 10%、12〜17時 60%、18〜23時 20%
  assert.deepEqual(w.jma.bands, { morning: { prob: 10, mm: null }, noon: { prob: 60, mm: null }, night: { prob: 20, mm: null } });
  assert.equal(w.detail.source, "Open-Meteo");
  assert.equal(w.detail.rainProbMax, 80);
  assert.equal(w.detail.rainMm, 6);
  assert.equal(w.tempMax, 13);
  assert.equal(w.umbrella, "傘は必要です");
  assert.deepEqual(w.notes, []);
  const text = formatForecast(w);
  assert.match(text, /日付: 2026-12-11\(金\)・今日\(現在 9時台\)/);
  assert.match(text, /天気: くもり 後 雨\(気象庁・埼玉県南部の予報\)/);
  assert.match(text, /降水確率\(最大。これから今夜まで\): 気象庁 60% \/ Open-Meteo 80%/);
  assert.match(text, /昼\(12〜18時\): 気象庁 60% \/ Open-Meteo 80%・6mm/);
  assert.match(text, /データ元: 気象庁\(地域の予報\)・Open-Meteo/);
});

test("過ぎた時間帯は「過ぎました」。雨が過ぎていれば傘は要らない", async () => {
  const w = await fetchForecast(fakeFetch(), "富士見市", { now: new Date("2026-12-11T10:00:00Z") }); // 日本の19時
  assert.equal(w.jma.rainProbMax, 20);
  assert.equal(w.detail.rainProbMax, 0);
  assert.equal(w.umbrella, "傘は要りません"); // どちらも30%未満
});

test("明日: 日付を渡すと、その日の予報。データ元どうしの食い違いを知らせる", async () => {
  const w = await fetchForecast(fakeFetch(), "富士見市", { date: "2026-12-12", now: NOW });
  assert.equal(w.weather, "晴れ");
  assert.equal(w.jma.rainProbMax, 30);
  assert.equal(w.detail.rainProbMax, 80);
  assert.equal(w.disagree, true);
  assert.equal(w.umbrella, "傘は必要です"); // 高いほうに合わせる
  const text = formatForecast(w);
  assert.match(text, /日付: 2026-12-12\(土\)・明日\n/);
  assert.match(text, /注意: データ元どうしで降水確率に大きな食い違い/);
});

test("先の日(週間予報): 気象庁は1日ぶんの降水確率と大まかな天気", async () => {
  const w = await fetchForecast(fakeFetch(), "富士見市", { date: "2026-12-14", now: NOW });
  assert.equal(w.jma.rainProbMax, 40);
  assert.equal(w.weather, "晴れ");
  assert.match(formatForecast(w), /日付: 2026-12-14\(月\)・3日後/);
  const w2 = await fetchForecast(fakeFetch(), "富士見市", { date: "2026-12-13", now: NOW }); // 確率が空の日
  assert.equal(w2.jma.rainProbMax, null);
  assert.equal(w2.weather, "くもり");
});

test("気象庁の範囲(6日先)を超えたら、気象庁は呼ばず Open-Meteo だけで答える", async () => {
  const f = fakeFetch();
  const w = await fetchForecast(f, "富士見市", { date: "2026-12-20", now: NOW });
  assert.equal(w.jma, null);
  assert.equal(f.count("forecast/data/forecast"), 0);
  assert.equal(w.weather, "雨");
  assert.deepEqual(w.notes, []);
});

test("取れない日付は、作り話にせず失敗にする(過去・形が違う・先すぎる・ない日)", async () => {
  const f = fakeFetch();
  await assert.rejects(fetchForecast(f, "富士見市", { date: "2026-12-10", now: NOW }), /過去の日付.*今日は 2026-12-11/);
  await assert.rejects(fetchForecast(f, "富士見市", { date: "2026/12/12", now: NOW }), /YYYY-MM-DD/);
  await assert.rejects(fetchForecast(f, "富士見市", { date: "2026-02-30", now: NOW }), /YYYY-MM-DD/);
  await assert.rejects(fetchForecast(f, "富士見市", { date: "2027-01-05", now: NOW }), /先すぎて/);
});

test("外国は気象庁を呼ばない。その土地の日付で数える", async () => {
  const f = fakeFetch({ omGeo: () => json({ results: [{ name: "パリ", country_code: "FR", country: "フランス", latitude: 48.85, longitude: 2.35, timezone: "Europe/Paris" }] }) });
  const w = await fetchForecast(f, "Paris", { now: NOW });
  assert.equal(w.place, "パリ(フランス)");
  assert.equal(w.jma, null);
  assert.equal(f.count("mreversegeocoder") + f.count("forecast/data/forecast"), 0);
  assert.equal(w.nowHour, 1); // パリは日本より8時間遅い(冬)
});

test("政令指定都市の区は、市のコードで気象庁の地域を引く", async () => {
  const osaka = () => json(JSON.parse(JSON.stringify(jmaForecast()).replaceAll("110010", "270000")));
  const f = fakeFetch({ gsi: () => json([{ geometry: { coordinates: [135.5, 34.7] }, properties: { title: "大阪府大阪市" } }]), rev: () => json({ results: { muniCd: "27127" } }), jma: osaka });
  const w = await fetchForecast(f, "大阪府大阪市", { now: NOW });
  assert.match(w.jma.area, /大阪府/);
  assert.ok(f.calls.some((u) => u.endsWith("forecast/data/forecast/270000.json")));
});

// ---- 失敗の扱い ----
test("気象庁が落ちても、Open-Meteo だけで答え、備考に書く", async () => {
  const w = await fetchForecast(fakeFetch({ jma: () => json({}, 500) }), "富士見市", { now: NOW });
  assert.equal(w.jma, null);
  assert.equal(w.weather, "雨");
  assert.match(w.notes[0], /気象庁は取れませんでした/);
  assert.match(formatForecast(w), /備考: 気象庁は取れませんでした/);
});

test("Open-Meteo が落ちたら MET Norway を使う。確率の無いデータ元なので雨量で扱い、User-Agent を付ける", async () => {
  const agents: unknown[] = [];
  const f = fakeFetch({ om: () => json({}, 503) });
  const wrapped = Object.assign(async (u: string, o: any) => { if (u.includes("api.met.no")) agents.push(o?.headers?.["User-Agent"]); return f(u); }, f);
  const w = await fetchForecast(wrapped, "富士見市", { now: NOW });
  assert.equal(w.detail.source, "MET Norway");
  assert.equal(w.detail.rainProbMax, null);
  assert.equal(w.detail.rainMm, 2);
  assert.equal(w.tempRestOnly, true);
  assert.match(w.notes[0], /Open-Meteo は取れませんでした.*代わりに MET Norway/);
  assert.match(String(agents[0]), /^desuwa-weather\//);
  const text = formatForecast(w);
  assert.match(text, /これからの気温\(過ぎた時間は含まない\)/);
  assert.match(text, /雨量2mm/);
});

test("地点の予報が全部だめでも、気象庁だけで答える(気温は「取れませんでした」)", async () => {
  const w = await fetchForecast(fakeFetch({ om: () => json({}, 500), met: () => json({}, 500) }), "富士見市", { now: NOW });
  assert.equal(w.detail, null);
  assert.equal(w.tempMax, null);
  assert.equal(w.umbrella, "傘は必要です");
  assert.match(formatForecast(w), /気温: 取れませんでした/);
});

test("すべてのデータ元が失敗したら、理由をまとめて失敗にする", async () => {
  const f = fakeFetch({ om: () => json({}, 500), met: () => json({}, 500), jma: () => json({}, 500) });
  await assert.rejects(fetchForecast(f, "富士見市", { now: NOW }), /どのデータ元からも取れませんでした.*Open-Meteo.*MET Norway.*気象庁/);
});

test("入口(weatherReport)は place と date を受け取り、文章を返す", async () => {
  const text = await weatherReport(fakeFetch(), { place: "富士見市", date: "2026-12-12" }, { now: NOW });
  assert.match(text, /^場所: 埼玉県富士見市\n日付: 2026-12-12/);
});

// ---- 窓口(MCP サーバー) ----
test("MCP サーバー: 道具を2つ一覧し、現在日時を返し、知らない道具は断る(行ごとの JSON)", async () => {
  const file = fileURLToPath(new URL("../../deploy/hermes/weather-mcp/server.mjs", import.meta.url));
  const child = spawn("node", [file], { stdio: ["pipe", "pipe", "inherit"] });
  const lines: any[] = [];
  let buf = "";
  child.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  const send = (m: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  const reply = async (id: number) => { for (let i = 0; i < 200; i++) { const r = lines.find((l) => l.id === id); if (r) return r; await new Promise((r) => setTimeout(r, 10)); } throw new Error("返事なし"); };
  try {
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
    send({ method: "notifications/initialized" });
    send({ id: 2, method: "tools/list" });
    assert.equal((await reply(1)).result.protocolVersion, "2025-03-26");
    assert.deepEqual((await reply(2)).result.tools.map((t: any) => t.name), ["get_weather", "get_current_datetime"]);
    send({ id: 3, method: "tools/call", params: { name: "get_current_datetime" } });
    assert.match((await reply(3)).result.content[0].text, /^現在: \d{4}-\d{2}-\d{2}\(.\) \d{2}:\d{2}\(日本時間、.+\)\n今日: /);
    send({ id: 4, method: "tools/call", params: { name: "nope" } });
    assert.equal((await reply(4)).error.code, -32602);
    send({ id: 5, method: "tools/call", params: { name: "get_weather", arguments: { date: "1999-01-01" } } }); // 通信の前に、過去の日付として断る
    const past = await reply(5);
    assert.equal(past.result.isError, true);
    assert.match(past.result.content[0].text, /過去の日付/);
    assert.equal(lines.length, 5); // 通知(id なし)には返さない
  } finally { child.kill(); }
});

test("設定: 天気と日時の道具は「調べる」動作になる(組み込みの表では「作業」)", async () => {
  const { loadConfig } = await import("../src/engine/config.ts");
  const { makeClassifier } = await import("../src/engine/kinds.ts");
  const cfg = loadConfig(fileURLToPath(new URL("../config/engine.json", import.meta.url)));
  const c = makeClassifier(cfg.toolKinds);
  assert.equal(c.classify("mcp__weather__get_weather"), "research");
  assert.equal(c.classify("mcp__weather__get_current_datetime"), "research");
});
