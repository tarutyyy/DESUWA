# 返事の声(音声読み上げ)— 保留(2026-12-15)

ホーム画面の吹き出しを声にする機能。**実装は済んでいるが、動かせる環境が無いので、既定では無効にして見送る**。

## 実装の状態
- 声の元: [irodori-cpu](https://github.com/nyosegawa/irodori-cpu)(Irodori-TTS v5 を CPU だけで動かす単体バイナリ。x86-64・AVX-512 向け)。`irodori-tts-v5-mf`・int8・1.5 倍速・種 3。
- 画面: `gui/src/voice.ts`(音の用意と再生)・`sayPlayer.ts`(吹き出しと音声を、鳴り始め・鳴り終わりでそろえる)・`useBubbleStack.ts`(`phase` を公開)・`useVoice.ts`。
- コア: `POST /tts`(`core/src/tts.ts`。文字を整えて中継。キャッシュ・同時 1 つ)。声の箱: `core/src/tts-server.ts` / `tts-worker.ts`、`core/Dockerfile` の `tts` 段。
- 根拠資料(URL・出典の一覧)は、ホームの表示と読み上げから外す(`gui/src/sources.ts`)。これは声と独立で、残す。
- `compose.yaml` の `tts` は `profiles: ["voice"]`。使うときだけ `.env` に `COMPOSE_PROFILES=voice` と `TTS_URL=http://tts:8088`。`TTS_URL` が空なら `/tts` は 404 で、画面は声なしで従来どおり進む。

## なぜ見送るか(実測)
- 開発機(AVX-512 あり): 音声約 5 秒を約 1 秒で合成。メモリ約 1.6GiB。
- ミニ PC(M720q。AVX-512 なし → `kernels: plain`): 音声 5.6 秒に約 60 秒(f32 で RTFx 0.07、int8 で 0.09)。精度を替えても速くならない。吹き出しごとの合成は間に合わない。

## 再開するときの候補
1. **VOICEVOX ENGINE**(無料。`voicevox/voicevox_engine:cpu-latest`。クレジット表記が要る)。ミニ PC で速さを測る(未測定)。アニメ調の元気な声が多い。
2. **Google Cloud Text-to-Speech の無料枠**(Chirp 3 HD / Neural2 が月 100 万文字。要カード登録。返事の文章が外へ出る)。
3. **Cloud Run / Modal に irodori-cpu を載せる**。先に、実行環境の CPU に AVX-512(F/BW/VL、できれば VNNI)があるか、`/proc/cpuinfo` で確かめる。起動の遅さは、発言の送信時に「起こす」要求で和らげる。公開 URL には合言葉が要る。
4. Oracle Always Free は不可(ARM。irodori-cpu は x86 専用)。

どの声の元でも、画面側の `sayPlayer` の流れは使い回せる。差し替えるのは、`core/src/tts.ts` と声の箱だけ。
