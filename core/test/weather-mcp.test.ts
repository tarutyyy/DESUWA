// 天気の道具(deploy/hermes/weather-mcp)の試験。通信は偽物に差し替えるので、ネットも Docker も要らない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
// @ts-expect-error 型のない .mjs
import { todayWeather, fetchToday, formatToday, umbrellaAdvice, describeCode, describeMetSymbol, normalizePlace, getJson } from "../../deploy/hermes/weather-mcp/weather.mjs";

const forecast = (over: Record<string, unknown> = {}) => ({
  current: { time: "2026-12-11T09:00" },
  daily: {
    time: ["2026-12-11"], weather_code: [63], temperature_2m_max: [13.4], temperature_2m_min: [5.2],
    precipitation_probability_max: [90], precipitation_sum: [6],
  },
  hourly: {
    precipitation_probability: Array.from({ length: 24 }, (_, h) => (h >= 12 && h < 15 ? 80 : 0)),
    precipitation: Array.from({ length: 24 }, (_, h) => (h >= 12 && h < 15 ? 2 : 0)),
  },
  ...over,
});
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

test("傘の目安: 確率と量で3段階", () => {
  assert.match(umbrellaAdvice(60, 0), /必要/);
  assert.match(umbrellaAdvice(10, 2), /必要/);
  assert.match(umbrellaAdvice(40, 0), /折りたたみ/);
  assert.match(umbrellaAdvice(10, 0), /要りません/);
});

test("天気コードを日本語にする。知らないコードは「不明」", () => {
  assert.equal(describeCode(0), "快晴");
  assert.equal(describeCode(12345), "不明");
});

test("場所を省略すると赤羽の予報で、傘が必要と伝える", async () => {
  const urls: string[] = [];
  const text = await todayWeather(async (u: string) => { urls.push(u); return json(forecast()); });
  assert.equal(urls.length, 1); // 地名検索はしない
  assert.match(urls[0]!, /latitude=35\.78188/);
  assert.match(text, /東京都北区赤羽/);
  assert.match(text, /雨/);
  assert.match(text, /最高 13℃ \/ 最低 5℃/);
  assert.match(text, /昼\(12〜18時\) 80%/);
  assert.match(text, /データ元: Open-Meteo\n?/);
  assert.match(text, /傘は必要です/);
});

test("層を分ける: 取得はデータを返し、文章はそのデータだけから作る", async () => {
  const w = await fetchToday(async () => json(forecast()));
  assert.deepEqual(w, {
    place: "東京都北区赤羽", date: "2026-12-11", nowHour: 9, weather: "雨", tempMax: 13, tempMin: 5, tempRestOnly: false,
    rainProbMax: 80, rainMm: 6, bands: { morning: { prob: 0, mm: 0 }, noon: { prob: 80, mm: 6 }, night: { prob: 0, mm: 0 } },
    umbrella: "傘は必要です", source: "Open-Meteo", fellBack: false,
  });
  assert.match(formatToday({ ...w, bands: { ...w.bands, morning: null } }), /朝\(6〜12時\) \(過ぎました\)/);
});

test("過ぎた時間の雨は、傘の判断に入れない", async () => {
  const f = forecast({ current: { time: "2026-12-11T18:00" } });
  const text = await todayWeather(async () => json(f));
  assert.match(text, /朝\(6〜12時\) \(過ぎました\)/);
  assert.match(text, /傘は要りません/);
});

test("地名を指定すると、その場所を検索して使う。「市」を付けて探し直しもする", async () => {
  const urls: string[] = [];
  const text = await todayWeather(async (u: string) => {
    urls.push(u);
    if (u.includes("geocoding") && !u.includes("%E5%B8%82")) return json({});
    if (u.includes("geocoding")) return json({ results: [{ name: "大阪市", country_code: "JP", admin1: "大阪府", latitude: 34.7, longitude: 135.5, timezone: "Asia/Tokyo" }] });
    return json(forecast());
  }, "大阪");
  assert.match(text, /場所: 大阪府大阪市/);
  assert.match(urls.at(-1)!, /latitude=34\.7/);
});

test("見つからない地名は、作り話にせず失敗にする", async () => {
  await assert.rejects(todayWeather(async () => json({}), "どこでもない場所"), /見つかりませんでした/);
});

test("通信に失敗したら1回だけやり直す。2回続けて失敗したら失敗にする", async () => {
  let n = 0;
  const flaky = async () => (++n === 1 ? json({}, 503) : json({ ok: 1 }));
  assert.deepEqual(await getJson(flaky, "u"), { ok: 1 });
  assert.equal(n, 2);
  n = 0;
  await assert.rejects(getJson(async () => { n++; return json({}, 500); }, "u"), /HTTP 500/);
  assert.equal(n, 2);
});

test("MCP サーバー: 道具を一覧し、失敗は isError で正直に返す(行ごとの JSON)", async () => {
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
    assert.equal((await reply(2)).result.tools[0].name, "get_today_weather");
    send({ id: 3, method: "tools/call", params: { name: "nope" } });
    assert.equal((await reply(3)).error.code, -32602);
    assert.equal(lines.length, 3); // 通知(id なし)には返さない
  } finally { child.kill(); }
});

test("設定: 天気の道具は「調べる」動作になる(組み込みの表では「作業」)", async () => {
  const { loadConfig } = await import("../src/engine/config.ts");
  const { makeClassifier } = await import("../src/engine/kinds.ts");
  const cfg = loadConfig(fileURLToPath(new URL("../config/engine.json", import.meta.url)));
  assert.equal(makeClassifier(cfg.toolKinds).classify("mcp__weather__get_today_weather"), "research");
});

const gsi = (titles: string[]) => titles.map((title, i) => ({ geometry: { coordinates: [139.5 + i, 35.8 + i] }, properties: { title } }));

test("日本の住所は国土地理院で、日本語のまま引く(埼玉県富士見市)", async () => {
  const urls: string[] = [];
  const text = await todayWeather(async (u: string) => {
    urls.push(u);
    if (u.includes("msearch.gsi.go.jp")) return json(gsi(["埼玉県富士見市", "富士見市役所"]));
    if (u.includes("geocoding")) throw new Error("地名検索は使わないはず");
    return json(forecast());
  }, "富士見市");
  assert.match(text, /場所: 埼玉県富士見市\n/);
  assert.match(urls.at(-1)!, /latitude=35\.8&longitude=139\.5/);
});

test("同じ名前が全国にある語(赤羽など)は国土地理院では決めず、Open-Meteo に任せる", async () => {
  const text = await todayWeather(async (u: string) => {
    if (u.includes("msearch.gsi.go.jp")) return json(gsi(["北海道美瑛町赤羽", "福島県石川町赤羽"]));
    if (u.includes("geocoding")) return json({ results: [{ name: "赤羽", country_code: "JP", admin1: "東京都", admin2: "北区", latitude: 35.78, longitude: 139.72, timezone: "Asia/Tokyo" }] });
    return json(forecast());
  }, "赤羽");
  assert.match(text, /場所: 東京都北区赤羽\n/);
});

test("どちらでも見つからない地名は、失敗のメッセージで書き方のヒントを返す", async () => {
  await assert.rejects(todayWeather(async (u: string) => (u.includes("msearch") ? json([]) : json({})), "ほげ"), /都道府県と市区町村をつけた日本語/);
});

test("施設名(京セラドーム大阪)は国土地理院で採らず、外国の都市は「地名(国名)」にする", async () => {
  const text = await todayWeather(async (u: string) => {
    if (u.includes("msearch.gsi.go.jp")) return json(gsi(["京セラドーム大阪"]));
    if (u.includes("geocoding")) return json({ results: [{ name: "パリ", country_code: "FR", country: "フランス", admin1: "イル・ド・フランス", latitude: 48.85, longitude: 2.35, timezone: "Europe/Paris" }] });
    return json(forecast());
  }, "大阪");
  assert.match(text, /場所: パリ\(フランス\)\n/);
});

test("地名の正規化: 全角・空白・「の天気」などの付け足しを取る", () => {
  assert.equal(normalizePlace("　埼玉県 富士見市の天気は？"), "埼玉県富士見市");
  assert.equal(normalizePlace("渋谷区周辺"), "渋谷区");
  assert.equal(normalizePlace("「大阪市」"), "大阪市");
  assert.equal(normalizePlace("New York"), "New York");
  assert.equal(normalizePlace("Ｏｓａｋａ"), "Osaka");
  assert.equal(normalizePlace("   "), "");
});

// MET Norway の偽の予報。UTC の時刻で、日本(+9時間)の 2026-12-11 の 9時台から先を作る。
const met = (rainAtJst = -1) => ({
  properties: {
    timeseries: Array.from({ length: 24 }, (_, i) => {
      const utc = new Date(Date.UTC(2026, 11, 11, 0, 0) + i * 3600_000); // JST 9時〜翌8時
      const jstHour = (utc.getUTCHours() + 9) % 24;
      const rainy = jstHour === rainAtJst;
      return {
        time: utc.toISOString(),
        data: { instant: { details: { air_temperature: 8 + (i % 6) } }, next_1_hours: { summary: { symbol_code: rainy ? "rain" : "cloudy" }, details: { precipitation_amount: rainy ? 2 : 0 } } },
      };
    }),
  },
});
const NOW = new Date("2026-12-11T00:30:00Z"); // 日本の 9時半

test("第1のデータ元(Open-Meteo)が落ちたら、MET Norway を使う。降水確率は無いので、雨量で傘を決める", async () => {
  const agents: unknown[] = [];
  const w = await fetchToday(async (u: string, o: any) => {
    if (u.includes("open-meteo")) return json({}, 503);
    agents.push(o?.headers?.["User-Agent"]);
    return json(met(15));
  }, undefined, { now: NOW });
  assert.equal(w.source, "MET Norway");
  assert.equal(w.fellBack, true);
  assert.equal(w.rainProbMax, null);
  assert.equal(w.rainMm, 2);
  assert.equal(w.umbrella, "傘は必要です");
  assert.equal(w.weather, "雨");
  assert.equal(w.bands.noon.prob, null);
  assert.match(String(agents[0]), /^desuwa-weather\//); // 規約どおり、User-Agent を付ける
  const text = formatToday(w);
  assert.match(text, /データ元: MET Norway\(第1のデータ元が使えなかったため/);
  assert.match(text, /雨量 2mm/);
  assert.match(text, /これからの気温\(過ぎた時間は含まない\)/);
});

test("雨が降らない日は、MET Norway でも傘は要りません", async () => {
  const w = await fetchToday(async (u: string) => (u.includes("open-meteo") ? json({}, 500) : json(met())), undefined, { now: NOW });
  assert.equal(w.umbrella, "傘は要りません");
  assert.equal(w.weather, "曇り");
});

test("すべてのデータ元が失敗したら、理由をまとめて失敗にする", async () => {
  await assert.rejects(fetchToday(async () => json({}, 500), undefined, { now: NOW }), /どのデータ元からも取れませんでした.*Open-Meteo.*MET Norway/);
});

test("MET Norway の記号を日本語にする", () => {
  assert.equal(describeMetSymbol("lightrainshowers_day"), "弱いにわか雨");
  assert.equal(describeMetSymbol("heavysnow"), "強い雪");
  assert.equal(describeMetSymbol("rainandthunder"), "雷雨");
  assert.equal(describeMetSymbol("partlycloudy_night"), "薄曇り");
});
