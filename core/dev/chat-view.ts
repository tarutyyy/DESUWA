// 開発用の chat 道具の部品。端末にも画面にも依存しない(出力先は外から渡す)ので、そのまま試験できる。
// フェーズ4の GUI が /chat/stream を読む流れの下書きにもなる: 言葉を足す・スナップショットで置き換える・終わる/失敗する。
import { countChars } from "../src/chat-handler.ts";
import type { ChatEvent } from "../src/chat-stream.ts";

export type ReplyEnd = "final" | "failed";
type Out = { write(text: string): void };

// 返事の表示。言葉を足していき、スナップショット(途中でつながり直したとき)が来たら、表示済みの分を数えて続きだけ出す。
// 表示済みの内容と食い違うときだけ、書き直す(端末では、前の文字は消せないので、改行して全文を出し直す)。
export function createReplyView(out: Out, opts: { prefix?: string } = {}) {
  const prefix = opts.prefix ?? "";
  let printed = "";
  let started = false;
  const begin = () => { if (!started) { started = true; out.write(prefix); } };
  const reset = () => { printed = ""; started = false; };
  return {
    // 戻り値: 返事が終わったら "final"、失敗したら "failed"、まだ続くなら null。
    onEvent(e: ChatEvent): ReplyEnd | null {
      if (e.type === "speech.delta") {
        begin();
        out.write(e.text);
        printed += e.text;
        return null;
      }
      if (e.type === "speech.idle" || e.type === "user.said") return null; // idle=つながった直後の「いまは話していない」、user.said=受け付けた発言。道具では、どちらも何もしない
      if (e.type === "speech.snapshot") {
        if (started && e.text.startsWith(printed)) {
          out.write(e.text.slice(printed.length)); // 続きだけ
        } else {
          if (started) out.write("\n(つなぎ直したため、返事を最初から書き直します)\n");
          started = false;
          begin();
          out.write(e.text);
        }
        printed = e.text;
        return null;
      }
      if (printed !== "") out.write("\n");
      reset();
      return e.type === "speech.final" ? "final" : "failed";
    },
  };
}

// 発言を送った結果(HTTP の状態)を、平易な説明にする。null は成功。
export function describeSend(status: number, maxChars: number): string | null {
  if (status === 202) return null;
  if (status === 400) return "発言が空か、形が正しくありません。";
  if (status === 413) return `発言が長すぎます(上限は ${maxChars.toLocaleString("ja-JP")} 字)。`;
  if (status === 405) return "コアが /chat を受け付けませんでした(メソッドが違います)。";
  if (status >= 500) return `コアの内部で失敗しました(${status})。コアのログを見てください。`;
  return `発言を送れませんでした(${status})。`;
}

// 送る前の確認。コアの検査と同じ規則(空白だけは空、字数は Unicode の1文字ずつ)。上限は、コアから読んだ値を使う。
export function checkBeforeSend(text: string, maxChars: number): string | null {
  if (text.trim() === "") return "発言が空です。";
  if (countChars(text) > maxChars) return describeSend(413, maxChars);
  return null;
}

const MODE: Record<string, string> = { idle: "待機", listen: "傾聴", talk: "お話", work: "作業" };
const ACTIVITY: Record<string, string> = {
  tea: "お茶", read: "読書", snack: "おやつ", window: "窓", listening: "聞いている", speaking: "話している",
  research: "調べもの", write: "書きもの", task: "作業",
};
const EXPRESSION: Record<string, string> = { neutral: "通常", joy: "喜び", trouble: "困り" };
export function describeState(s: { mode?: unknown; activity?: unknown; expression?: unknown }): string {
  const f = (m: Record<string, string>, v: unknown) => (typeof v === "string" ? (m[v] ?? v) : "?");
  return `${f(MODE, s.mode)} / ${f(ACTIVITY, s.activity)} / ${f(EXPRESSION, s.expression)}`;
}

export type CliArgs = { text: string | null; quiet: boolean; verbose: boolean; timeoutSec: number; help: boolean };
// 引数の読み取り。発言(引数の文字)があれば「1回だけモード」。
export function parseCliArgs(argv: string[]): CliArgs | { error: string } {
  const out: CliArgs = { text: null, quiet: false, verbose: false, timeoutSec: 120, help: false };
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--quiet" || a === "-q") out.quiet = true;
    else if (a === "--verbose" || a === "-v") out.verbose = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else if (a === "--timeout") {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n) || n <= 0) return { error: "--timeout には、0 より大きい秒数を指定してください。" };
      out.timeoutSec = n;
    } else if (a.startsWith("--")) return { error: `知らない指定です: ${a}` };
    else words.push(a);
  }
  if (words.length > 0) out.text = words.join(" ");
  return out;
}

export const USAGE = `使い方:
  node dev/chat.ts                 会話モード(入力して Enter で送る。終了は Ctrl-D か /quit)
  node dev/chat.ts "こんにちは"      1回だけモード(返事を標準出力に出して終わる)
指定:
  --quiet, -q      状態の変化を出さない(会話モード)
  --verbose, -v    状態の変化も出す(1回だけモード。標準エラーへ)
  --timeout 秒     1回だけモードで、返事を待つ最長(既定 120 秒)
環境変数: CORE_URL  コアの宛先(既定 http://127.0.0.1:8080)
終了の番号(1回だけモード): 0=返事が届いた 1=返事が失敗した 2=送れなかった 3=時間内に終わらなかった`;
