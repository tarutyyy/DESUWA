import { test } from "node:test";
import assert from "node:assert/strict";
import { createVoice } from "./voice.ts";

// 偽の鳴らす要素: play() で "playing" を出し、end() で "ended" を出す
function fakeAudio() {
  const et = new EventTarget();
  const a: any = {
    src: "", paused: true, plays: 0,
    addEventListener: (t: string, f: any) => et.addEventListener(t, f),
    removeEventListener: (t: string, f: any) => et.removeEventListener(t, f),
    play() { a.plays++; a.paused = false; queueMicrotask(() => et.dispatchEvent(new Event("playing"))); return Promise.resolve(); },
    pause() { a.paused = true; },
    end: () => et.dispatchEvent(new Event("ended")),
  };
  return a;
}
const blob = () => new Blob(["x"]);
const make = (over: Record<string, unknown> = {}) => {
  const audio = fakeAudio();
  const revoked: string[] = [];
  let fetches = 0;
  const voice = createVoice({
    fetchAudio: async () => { fetches++; return blob(); },
    createAudio: () => audio,
    makeUrl: () => "blob:x",
    revokeUrl: (u) => revoked.push(u),
    ...over,
  });
  return { voice, audio, revoked, fetches: () => fetches };
};

test("同じ文字の合成は1回だけ", async () => {
  const t = make();
  const [a, b] = await Promise.all([t.voice.prepare("あ"), t.voice.prepare("あ")]);
  assert.equal(a, b);
  assert.equal(t.fetches(), 1);
});

test("合成できない・時間切れは null(声なしで進める)", async () => {
  assert.equal(await make({ fetchAudio: async () => null }).voice.prepare("あ"), null);
  assert.equal(await make({ fetchAudio: async () => { throw new Error("x"); } }).voice.prepare("あ"), null);
  const slow = make({ prepareTimeoutMs: 20, fetchAudio: (_t: string, s: AbortSignal) => new Promise((r) => s.addEventListener("abort", () => r(null))) });
  assert.equal(await slow.voice.prepare("あ"), null);
});

test("鳴り始め(started)と鳴り終わり(ended)を別々に知らせる", async () => {
  const t = make();
  const clip = (await t.voice.prepare("あ"))!;
  const p = t.voice.play(clip);
  assert.equal(await p.started, true);
  let ended = false;
  void p.ended.then(() => { ended = true; });
  await Promise.resolve();
  assert.equal(ended, false, "鳴り終わる前に ended が解決してはいけない");
  t.audio.end();
  await p.ended;
  assert.deepEqual(t.revoked, ["blob:x"]);
});

test("止めると ended が解決する。鳴り始めない音は、時間で諦める", async () => {
  const t = make();
  const p = t.voice.play((await t.voice.prepare("あ"))!);
  await p.started;
  t.voice.stop();
  await p.ended;
  const quiet = make({ startTimeoutMs: 20 });
  quiet.audio.play = () => Promise.resolve(); // 鳴り始めない
  const q = quiet.voice.play((await quiet.voice.prepare("い"))!);
  assert.equal(await q.started, false);
  await q.ended;
});
