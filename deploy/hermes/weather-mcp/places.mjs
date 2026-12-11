// 場所を決める。地名の正規化 → 国土地理院 → Open-Meteo の地名検索、の順に試す。
import { getJson } from "./util.mjs";

// 初期の場所(場所の指定がないときに使う)
export const DEFAULT_PLACE = { name: "東京都北区赤羽", latitude: 35.78188, longitude: 139.72087, timezone: "Asia/Tokyo" };

// 地名のゆれをそろえる。全角・半角、余分な空白、「〜の天気」「〜周辺」などの付け足しを取る。
export function normalizePlace(input) {
  let s = String(input ?? "").normalize("NFKC").replace(/[「」『』"'“”]/g, "");
  s = s.replace(/(?<=[^\x00-\x7F])\s+(?=[^\x00-\x7F])/g, "").replace(/\s+/g, " ").trim(); // 日本語どうしの間の空白は消す
  for (let i = 0; i < 2; i++) {
    s = s.replace(/(の|は|を)?(天気|予報|天候)(は|を|って)?[?？]?$/, "").replace(/(の)?(周辺|付近|あたり|辺り|近く|方面|の方)$/, "").replace(/[?？!！。、,.\s]+$/, "");
  }
  return s.trim();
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
  const word = normalizePlace(place);
  if (!word) return DEFAULT_PLACE;
  // 「大阪」のように市の字が無いと見つからないことがあるので、「市」を付けた探し直しもする。
  const found = (await searchGsi(fetchFn, word)) ?? (await searchOpenMeteo(fetchFn, word)) ?? (await searchOpenMeteo(fetchFn, `${word}市`));
  if (!found) throw new Error(`「${place}」という場所が見つかりませんでした。都道府県と市区町村をつけた日本語(例: 埼玉県富士見市)か、英字名で試してください`);
  return found;
}
