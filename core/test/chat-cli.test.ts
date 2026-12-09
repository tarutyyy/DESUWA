// chat 道具(dev/chat.ts)の試験(3-11)。表示の部品の単体と、道具を実際に起動して、コア+偽の Hermes につなぐ試験。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { DEFAULT_CONFIG } from "../src/engine/config.ts";
import { checkBeforeSend, createReplyView, describeSend, describeState, parseCliArgs } from "../dev/chat-view.ts";
import { startFakeHermes } from "./fake-hermes.ts";

// ================= 表示の部品 =================
function viewWith(prefix = "") {
  const out: string[] = [];
  const view = createReplyView({ write: (s) => out.push(s) }, { prefix });
  return { view, text: () => out.join("") };
}

test("返事の表示: 言葉を足していき、終わると改行して「final」を返す。言葉が無いまま終わったら、何も出さない", () => {
  const a = viewWith("お嬢様> ");
  assert.equal(a.view.onEvent({ type: "speech.delta", text: "ごきげん" }), null);
  assert.equal(a.view.onEvent({ type: "speech.delta", text: "よう" }), null);
  assert.equal(a.view.onEvent({ type: "speech.final" }), "final");
  assert.equal(a.text(), "お嬢様> ごきげんよう\n");
  const b = viewWith("お嬢様> ");
  assert.equal(b.view.onEvent({ type: "speech.final" }), "final");
  assert.equal(b.text(), "");
});

test("返事の表示: 失敗は「failed」。途中までの言葉は残して改行する。次の返事は、また最初から", () => {
  const a = viewWith("> ");
  a.view.onEvent({ type: "speech.delta", text: "途中" });
  assert.equal(a.view.onEvent({ type: "speech.failed" }), "failed");
  a.view.onEvent({ type: "speech.delta", text: "次" });
  a.view.onEvent({ type: "speech.final" });
  assert.equal(a.text(), "> 途中\n> 次\n");
});

test("返事の表示: スナップショットは、表示済みの分を飛ばして続きだけ出す(二重にならない)", () => {
  const a = viewWith();
  a.view.onEvent({ type: "speech.delta", text: "ごきげん" });
  a.view.onEvent({ type: "speech.snapshot", text: "ごきげんよう、お" });
  a.view.onEvent({ type: "speech.delta", text: "嬢様" });
  a.view.onEvent({ type: "speech.final" });
  assert.equal(a.text(), "ごきげんよう、お嬢様\n");
});

test("返事の表示: 何も出していないところへのスナップショットは、全文を出す。食い違うときだけ、書き直す", () => {
  const a = viewWith("> ");
  a.view.onEvent({ type: "speech.snapshot", text: "ここまで" });
  a.view.onEvent({ type: "speech.final" });
  assert.equal(a.text(), "> ここまで\n");
  const b = viewWith("> ");
  b.view.onEvent({ type: "speech.delta", text: "あいう" });
  b.view.onEvent({ type: "speech.snapshot", text: "かきく" }); // 食い違う
  b.view.onEvent({ type: "speech.final" });
  assert.match(b.text(), /書き直します\)\n> かきく\n$/);
});

test("返事の表示: つながった直後の idle は、何も出さず、返事の終わりとも見なさない", () => {
  const a = viewWith("> ");
  assert.equal(a.view.onEvent({ type: "speech.idle" }), null);
  a.view.onEvent({ type: "speech.delta", text: "あ" });
  assert.equal(a.view.onEvent({ type: "speech.idle" }), null);
  a.view.onEvent({ type: "speech.final" });
  assert.equal(a.text(), "> あ\n");
});

test("返事の表示: user.said(受け付けた発言)は、何も出さず、返事の終わりとも見なさない", () => {
  const a = viewWith("> ");
  assert.equal(a.view.onEvent({ type: "user.said", text: "こんにちは", from: null }), null);
  a.view.onEvent({ type: "speech.delta", text: "あ" });
  assert.equal(a.view.onEvent({ type: "user.said", text: "もう一つ", from: "x" }), null);
  a.view.onEvent({ type: "speech.final" });
  assert.equal(a.text(), "> あ\n");
});

test("発言の送信結果と、送る前の確認の説明", () => {
  assert.equal(describeSend(202, 10), null);
  assert.match(describeSend(413, 65536)!, /65,536 字/);
  assert.match(describeSend(400, 10)!, /空/);
  assert.match(describeSend(500, 10)!, /内部/);
  assert.equal(checkBeforeSend("こんにちは", 10), null);
  assert.match(checkBeforeSend("  \n", 10)!, /空/);
  assert.match(checkBeforeSend("😀😀😀", 2)!, /長すぎ/); // 絵文字は1字
  assert.equal(checkBeforeSend("😀😀", 2), null);
});

test("状態の説明と、引数の読み取り", () => {
  assert.equal(describeState({ mode: "talk", activity: "speaking", expression: "trouble" }), "お話 / 話している / 困り");
  assert.equal(describeState({}), "? / ? / ?");
  assert.deepEqual(parseCliArgs([]), { text: null, quiet: false, verbose: false, timeoutSec: 120, help: false });
  assert.deepEqual(parseCliArgs(["こんにちは", "お嬢様", "-v", "--timeout", "5"]), { text: "こんにちは お嬢様", quiet: false, verbose: true, timeoutSec: 5, help: false });
  assert.ok("error" in parseCliArgs(["--timeout", "0"]));
  assert.ok("error" in parseCliArgs(["--nanika"]));
});

// ================= 道具を実際に起動する =================
async function core(over: Partial<Parameters<typeof createApp>[0]> = {}) {
  const f = await startFakeHermes();
  const app = createApp({
    hookSecret: "s", engineConfig: DEFAULT_CONFIG,
    hermes: { baseUrl: f.url, apiKey: f.apiKey, sleep: async () => {} },
    ...over,
  });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  return { f, app, url, close: async () => { await app.stop(); await f.close(); } };
}

function runChat(url: string, argv: string[], opts: { stdin?: string } = {}) {
  const child = spawn(process.execPath, ["dev/chat.ts", ...argv], { env: { ...process.env, CORE_URL: url }, stdio: ["pipe", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d: Buffer) => { stdout += d.toString(); });
  child.stderr.on("data", (d: Buffer) => { stderr += d.toString(); });
  if (opts.stdin !== undefined) child.stdin.end(opts.stdin);
  const done = new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
  return { done, out: () => stdout, err: () => stderr, kill: () => child.kill() };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (cond: () => boolean) => { for (let i = 0; !cond() && i < 400; i++) await wait(10); assert.ok(cond(), "条件が満たされませんでした"); };

test("【道具】1回だけモード: 返事が標準出力に出て、終了の番号は 0。標準エラーには何も出ない", async () => {
  const c = await core();
  try {
    c.f.onRun((run) => { setTimeout(() => { run.delta("ごきげん"); run.delta("よう"); run.complete(); }, 50); });
    const r = await runChat(c.url, ["こんにちは"]).done;
    assert.equal(r.code, 0);
    assert.equal(r.stdout, "ごきげんよう\n");
    assert.equal(r.stderr, "");
    assert.equal(c.f.runs[0]!.input, "こんにちは");
  } finally { await c.close(); }
});

test("【道具】返事が失敗したら、途中までを出して、終了の番号は 1。標準エラーに知らせが出る", async () => {
  const c = await core();
  try {
    c.f.onRun((run) => { setTimeout(() => { run.delta("途中"); run.fail(); }, 50); });
    const r = await runChat(c.url, ["こんにちは"]).done;
    assert.equal(r.code, 1);
    assert.equal(r.stdout, "途中\n");
    assert.match(r.stderr, /返事が届きませんでした/);
  } finally { await c.close(); }
});

test("【道具】時間内に返事が終わらなければ、終了の番号は 3", async () => {
  const c = await core();
  try {
    const r = await runChat(c.url, ["こんにちは", "--timeout", "0.4"]).done;
    assert.equal(r.code, 3);
    assert.match(r.stderr, /時間内/);
  } finally { await c.close(); }
});

test("【道具】送れないときは、終了の番号は 2。長すぎる(上限はコアから読む)・空・コアに届かない", async () => {
  const c = await core({ maxChatChars: 5 });
  try {
    const long = await runChat(c.url, ["ながすぎるはつげん"]).done;
    assert.equal(long.code, 2);
    assert.ok(long.stderr.includes("長すぎます") && long.stderr.includes("上限は 5 字"), long.stderr);
    assert.ok(!long.stderr.includes("つながりました")); // 1回だけモードで、会話モードの案内が出ない
    const empty = await runChat(c.url, ["   "]).done;
    assert.equal(empty.code, 2);
    assert.match(empty.stderr, /空/);
    assert.equal(c.f.runs.length, 0); // どちらも、Hermes へは届いていない
  } finally { await c.close(); }
  const down = await runChat("http://127.0.0.1:1", ["こんにちは"]).done;
  assert.equal(down.code, 2);
  assert.match(down.stderr, /届きません/);
});

test("【道具】--verbose で、状態の変化が標準エラーに出る(返事の標準出力は変わらない)", async () => {
  const c = await core();
  try {
    c.f.onRun((run) => { setTimeout(() => { run.delta("ごきげんよう"); run.complete(); }, 50); });
    const r = await runChat(c.url, ["こんにちは", "-v"]).done;
    assert.equal(r.code, 0);
    assert.equal(r.stdout, "ごきげんよう\n");
    assert.match(r.stderr, /状態: /);
  } finally { await c.close(); }
});

test("【道具】返事の途中でつながりが切れても、つなぎ直して、続きだけを出す(二重にならない)", async () => {
  const c = await core();
  try {
    const p = runChat(c.url, ["こんにちは"]);
    const run = await c.f.nextRun(1);
    await until(() => run.subscribers === 1);
    run.delta("ごきげん");
    await until(() => p.out().includes("ごきげん"));
    c.app.server.closeAllConnections(); // 道具のつながりを、コア側から切る
    await until(() => c.app.chatStream.count() === 0);
    await until(() => c.app.chatStream.count() === 1); // 道具が、つなぎ直した(最初にスナップショットが届く)
    run.delta("よう"); run.complete();
    const r = await p.done;
    assert.equal(r.code, 0);
    assert.equal(r.stdout, "ごきげんよう\n");
  } finally { await c.close(); }
});

test("【道具】会話モード(入力をつないだとき): 発言を順に送り、返事に「お嬢様> 」が付き、/quit で終わる", async () => {
  const c = await core();
  try {
    c.f.onRun((run) => { setTimeout(() => { run.delta(`「${run.input}」ですわね`); run.complete(); }, 30); });
    const r = await runChat(c.url, ["--quiet"], { stdin: "こんにちは\n\nおはなし\n/quit\n" }).done;
    assert.equal(r.code, 0);
    assert.equal(r.stdout, "お嬢様> 「こんにちは」ですわね\nお嬢様> 「おはなし」ですわね\n");
    assert.deepEqual(c.f.runs.map((x) => x.input), ["こんにちは", "おはなし"]); // 空行は送らない
    assert.equal(c.f.runs[0]!.sessionId, c.f.runs[1]!.sessionId);
  } finally { await c.close(); }
});

test("【道具】会話モード: 入力が終わっても(Ctrl-D)、返事が終わるまで待ってから終わる。失敗や長すぎる発言でも続けられる", async () => {
  const c = await core({ maxChatChars: 8 });
  try {
    c.f.onRun((run) => { setTimeout(() => { if (run.input === "しっぱい") run.fail(); else { run.delta("はい"); run.complete(); } }, 30); });
    const r = await runChat(c.url, [], { stdin: "しっぱい\nながすぎるはつげんですよ\nこんにちは\n" }).done;
    assert.equal(r.code, 0);
    assert.equal(r.stdout, "お嬢様> はい\n");
    assert.match(r.stderr, /返事が届きませんでした/);
    assert.match(r.stderr, /長すぎます/);
    assert.match(r.stderr, /状態: /); // 会話モードは、状態も出す(--quiet で消せる)
    assert.deepEqual(c.f.runs.map((x) => x.input), ["しっぱい", "こんにちは"]);
  } finally { await c.close(); }
});
