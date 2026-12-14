import { useState } from "react";
import { clearRuns, runsText } from "./perfRun.ts";

// 開発用: 起動の計測の結果を見る・コピーする・ファイルにする(`/#perf`)。計測を入れる(?perf)と、画面の隅の「計測」から来られる。
const box: React.CSSProperties = { position: "fixed", inset: 0, zIndex: 10001, display: "flex", flexDirection: "column", background: "#1b1d2b", color: "#e8e8f0", padding: "calc(env(safe-area-inset-top, 0px) + 12px) 12px calc(env(safe-area-inset-bottom, 0px) + 12px)", font: "14px system-ui, sans-serif" };
const btn: React.CSSProperties = { flex: "1 1 auto", minHeight: 44, border: "1px solid rgba(255,255,255,.3)", borderRadius: 10, background: "rgba(255,255,255,.1)", color: "inherit", font: "600 14px system-ui, sans-serif" };

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 下の方法へ */ }
  try { // 古い方法(HTTP のページでは、上が使えない)
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch { return false; }
}

// ファイルにして渡す。共有の画面が使えれば、それで(Discord などへ)。無ければ、ダウンロード。
async function saveFile(text: string): Promise<string> {
  const name = `desuwa-perf-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}.txt`;
  const file = new File([text], name, { type: "text/plain" });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return "共有しました"; }
  } catch (e) { if ((e as Error).name === "AbortError") return "やめました"; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return "ファイルにしました(ダウンロード)";
}

export function PerfDebug() {
  const [text, setText] = useState(runsText);
  const [note, setNote] = useState("");
  const back = () => { window.location.hash = ""; };
  return (
    <div style={box}>
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <button type="button" style={btn} onClick={async () => setNote((await copyText(text)) ? "コピーしました" : "コピーできませんでした(下の文字を長押しで選んでください)")}>コピー</button>
        <button type="button" style={btn} onClick={async () => setNote(await saveFile(text))}>ファイルで渡す</button>
        <button type="button" style={btn} onClick={() => { clearRuns(); setText(runsText()); setNote("消しました"); }}>消す</button>
        <button type="button" style={btn} onClick={back}>戻る</button>
      </div>
      <div role="status" style={{ minHeight: 20, marginBottom: 6, color: "#9fd3ff" }}>{note}</div>
      <pre style={{ flex: 1, overflow: "auto", margin: 0, padding: 8, background: "rgba(0,0,0,.35)", borderRadius: 8, font: "11px/1.5 ui-monospace, monospace", whiteSpace: "pre-wrap", wordBreak: "break-all", userSelect: "text", WebkitUserSelect: "text" }}>{text}</pre>
    </div>
  );
}
