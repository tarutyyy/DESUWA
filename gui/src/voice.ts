// 声の部品。吹き出し1個ぶんの文字を、コアの /tts で音にして(prepare)、鳴らす(play)。画面の部品(React)には依存しない。
// - prepare は、同じ文字なら1回だけ合成する(先読みしておける)。時間内に届かない・失敗したときは null(声なしで進む)。
// - play は、「鳴り始めた」(started)と「鳴り終わった」(ended)を、別々に知らせる。吹き出しは、これに合わせて出す(sayPlayer.ts)。
// - 鳴らす要素は1つを使い回す。スマホは、利用者の操作の中で一度鳴らさないと、あとから鳴らせない(unlock)。
export type Clip = { url: string; text: string };
export type Playing = { started: Promise<boolean>; ended: Promise<void>; stop: () => void };
export type Voice = {
  unlock: () => void;
  prefetch: (text: string) => void;
  prepare: (text: string) => Promise<Clip | null>;
  play: (clip: Clip) => Playing;
  stop: () => void; // いま鳴っている音を止める(ended が解決する)
  dispose: () => void;
};

// 無音の wav(0 サンプル)。鳴らす要素に「鳴らしてよい」の許しをもらうために、操作の中で一瞬鳴らす。
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

export type VoiceDeps = {
  fetchAudio: (text: string, signal: AbortSignal) => Promise<Blob | null>; // 合成できなければ null
  createAudio?: () => HTMLAudioElement;
  makeUrl?: (b: Blob) => string;
  revokeUrl?: (u: string) => void;
  prepareTimeoutMs?: number; // 合成を待つ上限。超えたら、声なしで進む
  startTimeoutMs?: number; // 鳴らし始めを待つ上限
};

export function createVoice(deps: VoiceDeps): Voice {
  const makeAudio = deps.createAudio ?? (() => new Audio());
  const makeUrl = deps.makeUrl ?? ((b) => URL.createObjectURL(b));
  const revoke = deps.revokeUrl ?? ((u) => URL.revokeObjectURL(u));
  const prepareTimeout = deps.prepareTimeoutMs ?? 10_000;
  const startTimeout = deps.startTimeoutMs ?? 3_000;
  let audio: HTMLAudioElement | null = null;
  const pending = new Map<string, { promise: Promise<Clip | null>; abort: AbortController }>();
  let current: { stop: () => void } | null = null;
  const el = () => (audio ??= makeAudio());

  function prepare(text: string): Promise<Clip | null> {
    const hit = pending.get(text);
    if (hit) return hit.promise;
    const abort = new AbortController();
    const synth = (async (): Promise<Clip | null> => {
      try {
        const blob = await deps.fetchAudio(text, abort.signal);
        if (blob === null || abort.signal.aborted) return null;
        return { url: makeUrl(blob), text };
      } catch {
        return null;
      }
    })();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<null>((r) => { timer = setTimeout(() => { abort.abort(); r(null); }, prepareTimeout); });
    const promise = Promise.race([synth, limit]).then((c) => {
      clearTimeout(timer);
      // 時間切れのあとに届いた音は捨てる(あとから鳴らさない)
      void synth.then((late) => { if (late !== null && late !== c) revoke(late.url); });
      return c;
    });
    pending.set(text, { promise, abort });
    return promise;
  }

  return {
    unlock() {
      const a = el();
      a.src = SILENCE;
      void a.play().catch(() => {});
    },
    prefetch(text) { void prepare(text); },
    prepare,
    play(clip) {
      current?.stop();
      const a = el();
      let startedOk!: (v: boolean) => void;
      let endedOk!: () => void;
      const started = new Promise<boolean>((r) => { startedOk = r; });
      const ended = new Promise<void>((r) => { endedOk = r; });
      let over = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        a.removeEventListener("playing", onPlaying);
        a.removeEventListener("ended", onEnded);
        a.removeEventListener("error", onError);
        clearTimeout(timer);
      };
      const finish = (ok: boolean) => {
        if (over) return;
        over = true;
        cleanup();
        startedOk(ok); // 鳴り始める前に終わったときは、false(解決済みなら無視される)
        revoke(clip.url);
        pending.delete(clip.text); // 使い終わった分は覚えない(止めた URL を、あとで使わないため)
        if (current === handle) current = null;
        endedOk();
      };
      const onPlaying = () => startedOk(true);
      const onEnded = () => finish(true);
      const onError = () => finish(false);
      const stop = () => { a.pause(); finish(false); };
      const handle = { stop };
      current = handle;
      a.addEventListener("playing", onPlaying);
      a.addEventListener("ended", onEnded);
      a.addEventListener("error", onError);
      timer = setTimeout(() => { if (!over) { a.pause(); finish(false); } }, startTimeout); // 鳴り始めない(自動再生が許されない等)
      a.src = clip.url;
      a.play().catch(() => finish(false));
      // 鳴り始めたら、開始の待ち時間の見張りは外す(長い音を、時間切れにしない)
      void started.then((ok) => { if (ok) clearTimeout(timer); });
      return { started, ended, stop };
    },
    stop() { current?.stop(); },
    dispose() {
      current?.stop(); // 作り直さず使い続けられる(開発時の二重実行でも壊れない)
      for (const v of pending.values()) v.abort.abort();
      pending.clear();
    },
  };
}

// コアの /tts へ文字を送って、wav を受け取る。使えない・失敗したら null。
export async function fetchTts(text: string, signal: AbortSignal): Promise<Blob | null> {
  try {
    const res = await fetch("/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }), signal });
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}
