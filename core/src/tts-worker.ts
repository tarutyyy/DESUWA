// irodori-cpu の worker(標準入出力の JSON Lines)を、「文字 → wav」の呼び出しにする。
// 合成は順に1つずつ。worker が落ちたら、次の呼び出しで起こし直す。モデルの読み込みは、最初の呼び出し(または start)で1回だけ。
import { spawn as nodeSpawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

// 16bit・モノラルの PCM に、wav の頭(44バイト)をつける。
export function wavFromPcm(pcm: Buffer, sampleRate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // モノラル
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export type WorkerDeps = {
  command: string; // 例: "irodori-cpu"
  args: string[]; // 例: ["worker", "irodori-tts-v5-mf", "--precision", "int8"]
  spawn?: (cmd: string, args: string[]) => ChildProcessWithoutNullStreams;
  log?: (m: string) => void;
};

type Job = { id: string; chunks: Buffer[]; resolve: (wav: Buffer) => void; reject: (e: Error) => void };

export function createWorker(deps: WorkerDeps) {
  const log = deps.log ?? (() => {});
  const spawn = deps.spawn ?? ((c, a) => nodeSpawn(c, a, { stdio: ["pipe", "pipe", "pipe"] }) as ChildProcessWithoutNullStreams);
  let proc: ChildProcessWithoutNullStreams | null = null;
  let ready: Promise<number> | null = null; // 解決すると、サンプルレート
  let job: Job | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let nextId = 1;

  function boot(): Promise<number> {
    if (ready) return ready;
    const p = spawn(deps.command, deps.args);
    proc = p;
    p.stderr.on("data", (d: Buffer) => log(`tts-worker: ${d.toString().trimEnd()}`));
    ready = new Promise<number>((resolve, reject) => {
      let rate = 0;
      const lines = createInterface({ input: p.stdout });
      lines.on("line", (line) => {
        let m: Record<string, any>;
        try { m = JSON.parse(line); } catch { return; }
        if (m.type === "ready") { rate = Number(m.model?.sample_rate ?? 48000); resolve(rate); return; }
        if (m.type === "fatal") { reject(new Error(`worker fatal: ${m.error?.message ?? "?"}`)); return; }
        if (!job || m.id !== job.id) return;
        if (m.type === "chunk") job.chunks.push(Buffer.from(String(m.pcm), "base64"));
        else if (m.type === "end") { const j = job; job = null; j.resolve(wavFromPcm(Buffer.concat(j.chunks), rate)); }
        else if (m.type === "error") { const j = job; job = null; j.reject(new Error(`worker error: ${m.error?.code}: ${m.error?.message}`)); }
      });
      const gone = (why: string) => {
        if (proc === p) { proc = null; ready = null; }
        reject(new Error(why));
        if (job) { const j = job; job = null; j.reject(new Error(why)); }
      };
      p.on("exit", (code) => gone(`worker が終了しました (code=${code})`));
      p.on("error", (e) => gone(`worker を起動できません: ${e.message}`));
    });
    ready.catch(() => {}); // 起動に失敗したときの未処理を避ける(呼び出し側が受け取る)
    return ready;
  }

  return {
    start: () => boot(),
    isReady: () => proc !== null && ready !== null,
    stop: () => { proc?.kill(); },
    synthesize(text: string, opts: { instructions?: string; seed?: number } = {}): Promise<Buffer> {
      const run = async () => {
        await boot();
        const id = String(nextId++);
        return new Promise<Buffer>((resolve, reject) => {
          job = { id, chunks: [], resolve, reject };
          const req: Record<string, unknown> = { type: "synthesize", id, text, voice: "none" };
          if (opts.instructions) req.instructions = opts.instructions;
          if (opts.seed !== undefined) req.seed = opts.seed; // 同じ種なら同じ声になる(聞き比べ用。省略すると毎回ちがう)
          proc!.stdin.write(`${JSON.stringify(req)}\n`);
        });
      };
      const p = chain.then(run, run);
      chain = p.catch(() => {});
      return p;
    },
  };
}
