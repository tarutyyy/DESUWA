// 開発用: コアの /state/stream につなぎ、状態が変わるたびに1行出す。
// 使い方(core/ で): pnpm run watch [-- --raw]      宛先: 環境変数 CORE_URL(初期値 http://localhost:8080)
import { createSseParser } from "../src/sse-parse.ts";

const MODE: Record<string, string> = { idle: "待機", listen: "傾聴", talk: "お話", work: "作業" };
const ACTIVITY: Record<string, string> = {
  tea: "お茶", read: "読書", snack: "おやつ", window: "窓", listening: "聞いている", speaking: "話している",
  research: "調べもの", write: "書きもの", task: "作業",
};
const EXPRESSION: Record<string, string> = { neutral: "通常", joy: "喜び", trouble: "困り" };

const url = process.env.CORE_URL ?? "http://localhost:8080";
const raw = process.argv.includes("--raw");
const stamp = () => new Date().toTimeString().slice(0, 8);
const say = (m: string) => console.log(`${stamp()}  ${m}`);

function show(data: string) {
  if (raw) return say(data);
  try {
    const s = JSON.parse(data);
    say(`${MODE[s.mode] ?? s.mode} / ${ACTIVITY[s.activity] ?? s.activity} / ${EXPRESSION[s.expression] ?? s.expression}`);
  } catch {
    say(`読めない状態: ${data}`);
  }
}

let wait = 1000;
for (;;) {
  try {
    const res = await fetch(`${url}/state/stream`);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    say("つながりました");
    wait = 1000;
    const parser = createSseParser();
    const decoder = new TextDecoder();
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      for (const ev of parser.push(decoder.decode(chunk, { stream: true }))) if (ev.event === "state") show(ev.data);
    }
    say("切れました。つなぎ直します");
  } catch (e) {
    say(`つなげません(${(e as Error).message})。${wait / 1000}秒後に、つなぎ直します`);
    await new Promise((r) => setTimeout(r, wait));
    wait = Math.min(wait * 2, 10_000);
  }
}
