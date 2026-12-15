import { useEffect, useMemo } from "react";
import { createVoice, fetchTts } from "./voice.ts";
import type { Voice } from "./voice.ts";

// ホーム画面の声(1画面に1つ)。コアの /tts で音にして、鳴らす。画面を閉じるときに、鳴っている音を止める。
// 吹き出しとの そろえ方は、useBubbleStack.ts / sayPlayer.ts。
export function useVoice(): Voice {
  const voice = useMemo(() => createVoice({ fetchAudio: fetchTts }), []);
  useEffect(() => () => voice.dispose(), [voice]);
  return voice;
}
