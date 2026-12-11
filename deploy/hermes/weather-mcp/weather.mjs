// 天気の予報を、気象庁と Open-Meteo(落ちたら MET Norway)を組み合わせて作る。
// 層1(fetchForecast): 取って、決まった形のデータにする。層2(formatForecast): お嬢様が読む文章にする。
// 外へ出る通信は fetch だけを引数で受けるので、試験では偽物に差し替えられる。
import { daysBetween, isYmd, localParts, maxOrNull, round1, weekdayOf } from "./util.mjs";
import { resolvePlace } from "./places.mjs";
import { jma, metNorway, openMeteo } from "./sources.mjs";

export { getJson } from "./util.mjs";
export { normalizePlace, DEFAULT_PLACE, resolvePlace } from "./places.mjs";
export { describeCode, describeMetSymbol } from "./sources.mjs";

const JMA_MAX_DAYS = 6; // 気象庁は、今日から6日先まで
const DETAIL_MAX_DAYS = 15; // Open-Meteo は15日先まで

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

const BANDS = { morning: [6, 12], noon: [12, 18], night: [18, 24] };
const errText = (e) => (e instanceof Error ? e.message : String(e));

// 層1: 場所と日付の予報を取る。
//   気象庁(日本・6日先まで)と、地点の予報(Open-Meteo。だめなら MET Norway)を同時に取り、両方を持った形で返す。
//   片方だけ取れたときは、その旨を notes に書いて、取れたほうで答える。両方だめなら失敗にする。
export async function fetchForecast(fetchFn, place, { date, now = new Date(), detailSources = [openMeteo, metNorway], jmaSource = jma } = {}) {
  const where = await resolvePlace(fetchFn, place);
  const tz = where.timezone === "auto" ? "UTC" : where.timezone;
  const nowAt = localParts(now, tz);
  const target = date ?? nowAt.date;
  if (!isYmd(target)) throw new Error(`日付は YYYY-MM-DD の形で指定してください: ${target}`);
  const ahead = daysBetween(nowAt.date, target);
  if (ahead < 0) throw new Error(`過去の日付(${target})の予報は取れません。今日は ${nowAt.date} です`);
  if (ahead > DETAIL_MAX_DAYS) throw new Error(`${target} は先すぎて、予報が取れません(今日から${DETAIL_MAX_DAYS}日先まで)。今日は ${nowAt.date} です`);
  const ctx = { date: target, now };
  const notes = [];

  const jmaTask = where.timezone === "Asia/Tokyo" && ahead <= JMA_MAX_DAYS
    ? jmaSource.fetchDay(fetchFn, where, ctx).then((v) => v, (e) => { notes.push(`気象庁は取れませんでした(${errText(e)})`); return null; })
    : Promise.resolve(null);
  const detailTask = (async () => {
    const errors = [];
    for (const s of detailSources) {
      try {
        const v = await s.fetchDay(fetchFn, where, ctx);
        if (errors.length) notes.push(`${errors.join(" / ")}。代わりに ${v.source} を使いました`);
        return v;
      } catch (e) {
        errors.push(`${s.name} は取れませんでした(${errText(e)})`);
      }
    }
    notes.push(errors.join(" / "));
    return null;
  })();
  const [j, d] = await Promise.all([jmaTask, detailTask]);
  if (!j && !d) throw new Error(`どのデータ元からも取れませんでした(${notes.join(" / ")})`);

  const nowHour = target === nowAt.date ? nowAt.hour : 0; // 今日は、過ぎた時間の雨を除く
  return summarize({ where, target, ahead, nowHour, j, d, notes });
}

function summarize({ where, target, ahead, nowHour, j, d, notes }) {
  const bandOf = (values, mmOf, from, to) => {
    if (to <= nowHour) return null; // 過ぎた時間帯
    const idx = Array.from({ length: to - Math.max(from, nowHour) }, (_, i) => Math.max(from, nowHour) + i);
    return { prob: maxOrNull(idx.map((h) => values[h])), mm: mmOf ? round1(idx.reduce((a, h) => a + mmOf(h), 0)) : null };
  };
  const restRange = Array.from({ length: 24 - nowHour }, (_, i) => nowHour + i);

  const jmaOut = j && (() => {
    const slot = maxOrNull(restRange.map((h) => j.probs[h]));
    return {
      area: j.area, weather: j.weather,
      rainProbMax: slot ?? (nowHour === 0 ? j.dailyPop : null), // 先の日は、1日ぶんの確率
      bands: Object.fromEntries(Object.entries(BANDS).map(([k, [f, t]]) => [k, bandOf(j.probs, null, f, t)])),
    };
  })();
  const detailOut = d && (() => {
    const probs = d.hours.map((h) => h.prob);
    return {
      source: d.source,
      rainProbMax: maxOrNull(restRange.map((h) => probs[h])),
      rainMm: round1(restRange.reduce((a, h) => a + d.hours[h].mm, 0)),
      bands: Object.fromEntries(Object.entries(BANDS).map(([k, [f, t]]) => [k, bandOf(probs, (h) => d.hours[h].mm, f, t)])),
    };
  })();

  const probs = [jmaOut?.rainProbMax ?? null, detailOut?.rainProbMax ?? null];
  const maxProb = maxOrNull(probs); // 傘は、どちらかが雨と言えば用意する
  const mm = detailOut?.rainMm ?? 0;
  const both = probs[0] !== null && probs[1] !== null;
  return {
    place: where.name, date: target, weekday: weekdayOf(target), daysAhead: ahead, nowHour,
    weather: jmaOut?.weather ?? d?.weather ?? "不明", weatherFrom: jmaOut?.weather ? "気象庁" : d?.source ?? null,
    tempMax: d?.tempMax ?? null, tempMin: d?.tempMin ?? null, tempRestOnly: d?.tempRestOnly === true,
    jma: jmaOut, detail: detailOut,
    umbrella: umbrellaAdvice(maxProb, mm),
    disagree: both && Math.abs(probs[0] - probs[1]) >= 30,
    notes,
  };
}

const REL = ["今日", "明日", "明後日"];

// 層2: データを、お嬢様が読む文章にする。
export function formatForecast(w) {
  const pct = (v) => (v === null || v === undefined ? "—" : `${v}%`);
  const band = (b) => (b === null ? "(過ぎました)" : null);
  const bandLine = (label, key) => {
    const parts = [];
    const jb = w.jma?.bands[key];
    const db = w.detail?.bands[key];
    if (w.jma) parts.push(`気象庁 ${jb === null ? band(jb) : pct(jb.prob)}`);
    if (w.detail) parts.push(`${w.detail.source} ${db === null ? band(db) : db.prob === null ? `雨量${db.mm}mm` : `${pct(db.prob)}・${db.mm}mm`}`);
    return `  ${label}: ${parts.join(" / ")}`;
  };
  const rel = REL[w.daysAhead] ?? `${w.daysAhead}日後`;
  const lines = [
    `場所: ${w.place}`,
    `日付: ${w.date}(${w.weekday})・${rel}${w.daysAhead === 0 ? `(現在 ${w.nowHour}時台)` : ""}`,
    `天気: ${w.weather}${w.weatherFrom ? `(${w.weatherFrom}${w.jma?.area && w.weatherFrom === "気象庁" ? `・${w.jma.area}の予報` : ""})` : ""}`,
    w.tempMax === null ? "気温: 取れませんでした" : `${w.tempRestOnly ? "これからの気温(過ぎた時間は含まない)" : "気温"}: 最高 ${w.tempMax}℃ / 最低 ${w.tempMin}℃`,
    `降水確率(最大${w.daysAhead === 0 ? "。これから今夜まで" : ""}): ${[w.jma && `気象庁 ${pct(w.jma.rainProbMax)}`, w.detail && `${w.detail.source} ${pct(w.detail.rainProbMax)}`].filter(Boolean).join(" / ")}`,
  ];
  if (w.detail) lines.push(`降水量の合計(${w.detail.source}): ${w.detail.rainMm}mm`);
  lines.push("時間帯ごとの雨:", bandLine("朝(6〜12時)", "morning"), bandLine("昼(12〜18時)", "noon"), bandLine("夜(18〜24時)", "night"));
  lines.push(`傘の目安: ${w.umbrella}`);
  if (w.disagree) lines.push("注意: データ元どうしで降水確率に大きな食い違いがあります(傘の目安は、高いほうに合わせています)");
  lines.push(`データ元: ${[w.jma && "気象庁(地域の予報)", w.detail?.source].filter(Boolean).join("・")}`);
  for (const n of w.notes) lines.push(`備考: ${n}`);
  return lines.join("\n");
}

// 窓口(server.mjs)が使う入口。取得して文章にする。
export const weatherReport = async (fetchFn, args = {}, opts) => formatForecast(await fetchForecast(fetchFn, args.place, { date: args.date, ...opts }));
