import { test } from "node:test";
import assert from "node:assert/strict";
import { createSayPlayer } from "./sayPlayer.ts";
import type { Phase } from "./sayPlayer.ts";

const tick = () => new Promise<void>((r) => setImmediate(r));
const ticks = async (n = 5) => { for (let i = 0; i < n; i++) await tick(); };

// 偽の声: prepare は決めた結果を返し、play は、鳴り始め・鳴り終わりを、テストが手で進める
function rig(opts: { clips?: Record<string, boolean>; startOk?: boolean } = {}) {
  const log: string[] = [];
  const phases: Phase[] = [];
  const playing: { startedAt: (v: boolean) => void; endAt: () => void; text: string }[] = [];
  let drained = 0;
  const sleeps: { ms: number; done: () => void }[] = [];
  const voice = {
    prefetch: (t: string) => { log.push(`prefetch:${t}`); },
    prepare: async (t: string) => (opts.clips?.[t] === false ? null : { url: `u:${t}`, text: t }),
    play: (clip: { text: string }) => {
      let startedAt!: (v: boolean) => void, endAt!: () => void;
      const started = new Promise<boolean>((r) => { startedAt = r; });
      const ended = new Promise<void>((r) => { endAt = r; });
      playing.push({ startedAt, endAt, text: clip.text });
      log.push(`play:${clip.text}`);
      return { started, ended, stop: () => { endAt(); startedAt(false); } };
    },
    stop: () => { log.push("voice.stop"); },
  };
  const player = createSayPlayer({
    voice,
    show: (t) => log.push(`show:${t}`),
    onPhase: (p) => phases.push(p),
    onDrained: () => { drained++; },
    readMs: () => 100,
    sleep: (ms) => new Promise<void>((r) => sleeps.push({ ms, done: r })),
  });
  return { player, log, phases, playing, sleeps, drained: () => drained };
}

test("音が鳴り始めるまで、吹き出しは出ない。鳴り終わるまで、次へ進まない", async () => {
  const r = rig();
  r.player.enqueue([{ text: "あ", speak: true }, { text: "い", speak: true }]);
  await ticks();
  assert.ok(r.log.includes("play:あ"));
  assert.ok(!r.log.includes("show:あ"), "鳴り始める前に出してはいけない");
  r.playing[0]!.startedAt(true);
  await ticks();
  assert.ok(r.log.includes("show:あ"));
  assert.equal(r.player.phase(), "speaking");
  assert.ok(!r.log.includes("play:い"), "鳴り終わる前に次へ進んではいけない");
  r.playing[0]!.endAt();
  await ticks();
  assert.ok(r.log.includes("play:い"));
  assert.ok(!r.log.includes("show:い"));
  r.playing[1]!.startedAt(true);
  await ticks();
  assert.ok(r.log.includes("show:い"));
  r.playing[1]!.endAt();
  await ticks();
  assert.equal(r.player.phase(), "idle");
  assert.equal(r.drained(), 1);
});

test("音声ありの分は、鳴る前に先読みを始める", async () => {
  const r = rig();
  r.player.enqueue([{ text: "あ", speak: true }, { text: "い", speak: true }, { text: "つぶやき", speak: false }]);
  assert.deepEqual(r.log.filter((l) => l.startsWith("prefetch")), ["prefetch:あ", "prefetch:い"]);
});

test("音が用意できない(null)ときは、読む時間だけ出して次へ進む", async () => {
  const r = rig({ clips: { あ: false } });
  r.player.enqueue([{ text: "あ", speak: true }]);
  await ticks();
  assert.ok(r.log.includes("show:あ"));
  assert.equal(r.player.phase(), "reading");
  assert.equal(r.sleeps[0]!.ms, 100);
  r.sleeps[0]!.done();
  await ticks();
  assert.equal(r.drained(), 1);
});

test("鳴らせなかった(started が false)ときも、声なしで進む", async () => {
  const r = rig();
  r.player.enqueue([{ text: "あ", speak: true }]);
  await ticks();
  r.playing[0]!.startedAt(false);
  await ticks();
  assert.ok(r.log.includes("show:あ"));
  assert.equal(r.player.phase(), "reading");
});

test("音声なし(speak:false)は、鳴らさず、読む時間だけ出す", async () => {
  const r = rig();
  r.player.enqueue([{ text: "美味ですわ", speak: false }]);
  await ticks();
  assert.ok(!r.log.some((l) => l.startsWith("play:")));
  assert.ok(r.log.includes("show:美味ですわ"));
});

test("早送り: 鳴っている音を止めて、次へ進む", async () => {
  const r = rig();
  r.player.enqueue([{ text: "あ", speak: true }, { text: "い", speak: true }]);
  await ticks();
  r.playing[0]!.startedAt(true);
  await ticks();
  assert.equal(r.player.skip(), true);
  await ticks();
  assert.ok(r.log.includes("voice.stop"));
  assert.ok(r.log.includes("play:い"));
});

test("止めたあとは、何も出さない", async () => {
  const r = rig();
  r.player.enqueue([{ text: "あ", speak: true }, { text: "い", speak: true }]);
  await ticks();
  r.player.stop();
  r.playing[0]!.startedAt(true);
  await ticks();
  assert.ok(!r.log.includes("show:あ"));
  assert.equal(r.drained(), 0);
});
