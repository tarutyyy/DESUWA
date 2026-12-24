// 吹き出しと音声を、1つずつそろえて進める再生役。React には依存しない(useBubbleStack.ts が使う)。
//
// 1個の吹き出しの進み方(音声ありのとき):
//   loading   音を用意する(先読み済みなら、すぐ)。この間、吹き出しは出さない
//   speaking  音が鳴り始めたら、吹き出しを出す。鳴り終わるまで、次へ進まない
//   → 鳴り終わったら、次の1個へ
// 音声なし(つぶやき・タップの一言・失敗の注記)や、音が用意できない・鳴らせないときは、読む時間(readMs)だけ出して次へ進む。
// 「いまの状態」(phase)を、画面へ知らせる: idle(何も無い)/ loading / speaking / reading(声なしで読んでいる)。
import type { Clip, Voice } from "./voice.ts";

export type Phase = "idle" | "loading" | "speaking" | "reading";
export type Job = { text: string; speak: boolean; link?: boolean }; // link = 押すとチャット画面へ移る(未読の知らせ)

export type PlayerDeps = {
  voice: Pick<Voice, "prefetch" | "prepare" | "play" | "stop">;
  show: (text: string, link: boolean) => void; // 吹き出しを1個出す(音が鳴り始めた瞬間に呼ばれる)
  onPhase: (phase: Phase) => void;
  onDrained: () => void; // 順番待ちが空になって、最後の吹き出しの読み(鳴り)も終わった
  readMs: (text: string) => number;
  sleep?: (ms: number) => Promise<void>;
};

export function createSayPlayer(deps: PlayerDeps) {
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const queue: Job[] = [];
  let running = false;
  let stopped = false;
  let phase: Phase = "idle";
  let skipNow: (() => void) | null = null; // 早送り: いまの待ちを、すぐ終わらせる

  const setPhase = (p: Phase) => { if (phase !== p) { phase = p; deps.onPhase(p); } };

  // いまの待ちを、早送りで終えられる形で待つ
  function wait<T>(p: Promise<T>): Promise<T | undefined> {
    return new Promise((resolve) => {
      skipNow = () => resolve(undefined);
      void p.then((v) => resolve(v), () => resolve(undefined));
    });
  }

  async function run() {
    if (running) return;
    running = true;
    try {
      while (queue.length > 0 && !stopped) {
        const job = queue.shift()!;
        let clip: Clip | null = null;
        if (job.speak) {
          setPhase("loading");
          clip = (await wait(deps.voice.prepare(job.text))) ?? null;
          if (stopped) return;
        }
        if (clip !== null) {
          const playing = deps.voice.play(clip);
          const ok = await wait(playing.started);
          if (stopped) return;
          if (ok === true) {
            deps.show(job.text, job.link === true);
            setPhase("speaking");
            await wait(playing.ended);
            playing.stop(); // 早送りのとき、鳴っている音を止める
            continue;
          }
          playing.stop(); // 鳴らせなかった(または早送り): 声なしの進み方へ
        }
        deps.show(job.text, job.link === true);
        setPhase("reading");
        await wait(sleep(deps.readMs(job.text)));
        if (stopped) return;
      }
    } finally {
      skipNow = null;
      running = false;
      if (!stopped) { setPhase("idle"); if (queue.length === 0) deps.onDrained(); else void run(); }
    }
  }

  return {
    // 順番待ちに足す。音声ありの分は、すぐ先読みを始める(前の音が鳴っている間に、次の音を作っておく)
    enqueue(jobs: Job[]) {
      if (stopped || jobs.length === 0) return;
      for (const j of jobs) { queue.push(j); if (j.speak) deps.voice.prefetch(j.text); }
      void run();
    },
    // 早送り: いまの吹き出し(音)を切り上げて、次へ進む。進める次があれば true
    skip(): boolean {
      if (queue.length === 0 && !running) return false;
      deps.voice.stop();
      skipNow?.();
      return queue.length > 0;
    },
    // 順番待ちの、未読の知らせを取り下げる(読み終えたとき)
    dropLinks() { for (let i = queue.length - 1; i >= 0; i--) if (queue[i]!.link) queue.splice(i, 1); },
    pending: () => queue.length,
    busy: () => running,
    phase: () => phase,
    stop() { stopped = true; queue.length = 0; deps.voice.stop(); skipNow?.(); },
  };
}
