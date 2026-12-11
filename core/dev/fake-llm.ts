// 開発専用の偽のモデル(OpenAI 互換の形)。いつも同じ返事を返す。
// 「RUNTOOL」を含む入力のときだけ、terminal ツールを1回呼ぶ(作業中の動きの試験用)。作業は、既定で3秒。
// 「RUNTOOL=12」のように書くと、その秒数(最大 60)かかる(作業中の割り込みの試験用)。
// 「RUNSLOW」を含む入力のときだけ、返事を4字ずつ0.5秒おきに返す(返事の途中で切れる場合の試験用)。約5秒かかる。
// 「RUNSLOW=25」のように書くと、およそその秒数(最大 120)かかる長さの返事になる。
// 「RUNWEATHER」を含む入力のときだけ、天気の道具(mcp__weather__get_today_weather)を1回呼ぶ(天気の道具の接続の試験用)。
// 「RUNFAIL」を含む入力のときだけ、存在しないファイルを read_file で読ませる(ツールの失敗の試験用)。
import { createServer } from "node:http";

const chunk = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;

createServer((req, res) => {
  if (req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ object: "list", data: [{ id: "mock-model", object: "model" }] }));
    return;
  }
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const r = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    const msgs: any[] = r.messages ?? [];
    const last = msgs.at(-1) ?? {};
    const lastUser = JSON.stringify([...msgs].reverse().find((m) => m.role === "user")?.content ?? "");
    let msg: any;
    let fin = "stop";
    let slow = false;
    const toolSeconds = Math.min(60, Number(/RUNTOOL=(\d+)/.exec(lastUser)?.[1] ?? 3));
    if (last.role === "tool") {
      msg = { role: "assistant", content: "作業が終わりましたわ。" };
    } else if (lastUser.includes("RUNFAIL")) {
      msg = { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "read_file", arguments: JSON.stringify({ path: "no-such-dir/no-such-file.txt" }) } }] };
      fin = "tool_calls";
    } else if (lastUser.includes("RUNWEATHER")) {
      msg = { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "mcp__weather__get_today_weather", arguments: "{}" } }] };
      fin = "tool_calls";
    } else if (lastUser.includes("RUNTOOL")) {
      msg = { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "terminal", arguments: JSON.stringify({ command: `sleep ${toolSeconds}; echo done` }) } }] };
      fin = "tool_calls";
    } else if (lastUser.includes("RUNSLOW")) {
      const secs = Math.min(Number(/RUNSLOW=(\d+)/.exec(lastUser)?.[1] ?? 0), 120);
      const base = "ゆっくりと、ひとことずつ、お話ししますわね。ちゃんと最後まで聞いてくださいまし。";
      msg = { role: "assistant", content: secs > 0 ? base.repeat(Math.ceil((secs * 8) / base.length)).slice(0, secs * 8) : base }; // 4字を0.5秒 = 毎秒8字
      slow = true;
    } else {
      msg = { role: "assistant", content: "ごきげんよう。モックの返事ですわ。" };
    }
    const base = { id: "x", object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: "mock-model" };
    if (!r.stream) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "x", object: "chat.completion", created: base.created, model: "mock-model", choices: [{ index: 0, message: msg, finish_reason: fin }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(chunk({ ...base, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] }));
    if (msg.tool_calls) {
      const tc = msg.tool_calls[0];
      res.write(chunk({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, ...tc }] }, finish_reason: null }] }));
    } else {
      (async () => {
        for (let i = 0; i < msg.content.length; i += 4) {
          res.write(chunk({ ...base, choices: [{ index: 0, delta: { content: msg.content.slice(i, i + 4) }, finish_reason: null }] }));
          if (slow) await new Promise((r) => setTimeout(r, 500));
        }
        finish();
      })();
      return;
    }
    finish();
    function finish() {
      res.write(chunk({ ...base, choices: [{ index: 0, delta: {}, finish_reason: fin }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }));
      res.end("data: [DONE]\n\n");
    }
  });
}).listen(9001, "0.0.0.0", () => console.log("fake-llm: listening on 9001"));
