# Hermes 観測スパイク結果(2026-12-07)

対象: Hermes Agent v0.23.6 / プロファイル `ojolab`(実験専用) / モデル openai-codex gpt-6-luna
方法: プラグイン `hooklog`(全 observer hook を `lab/hooklog.jsonl` に追記)を有効化し、4場面を実行。

## 結論

**プラグイン hook だけで、会話・ツール・委任・cron の全場面が観測できる。** 懸念だった「cron で hook が動くか」は、動く(`platform: cron`)。

## 場面別の結果

| 場面 | 取れた hook | 備考 |
|---|---|---|
| 通常会話 | `on_session_open/start`, `pre/post_llm_call`, `pre/post_api_request`, `on_stream_start/delta/end`, `on_session_end/finalize` | `on_stream_delta` で応答の逐次テキストが取れる(吹き出しの逐次表示に使える) |
| ツール実行 | 上記 + `pre_tool_call`, `post_tool_call` | `tool_name`, `args`, `result` が取れる |
| 委任 | 上記 + `subagent_start/stop` | 親の `delegate_task` の `pre_tool_call` の後に開始。サブエージェント内部のツールは別 `session_id` で記録される。`parent_session_id` で親と結べる |
| cron | `on_session_start`(`platform: cron`), `pre/post_tool_call`, `pre/post_llm_call`, `on_stream_*`, `on_session_end` | `on_session_open` / `on_session_finalize` は出ない。cron 判定は `platform == "cron"` |

## cron の保険経路も有効

- `cron/executions.db` の `executions` テーブルに `claimed → running → completed` と `claimed_at / started_at / finished_at / error / delivery_outcome` が残る。`hermes cron runs` でも確認できる。
- 結果本文は `cron/output/{job_id}/{時刻}.md` の `## Response` 節に入る。報告の本文取得に使える。
- 予定時刻から実際の開始まで約 1 分のずれがある(ゲートウェイの 60 秒 tick)。

## 設計に効く発見

1. **ゲートウェイは全プロファイル共通で 1 プロセス**(pid 同一)。プラグインはそのプロセス内で動く。hook の `session_id` / プロファイルで絞る必要がある(`ojolab` 以外のログは今回混ざらなかった)。
2. **hook のペイロードに会話履歴が含まれる**(`conversation_history`, `user_message`, `assistant_response`, `args`, `result`)。Observer は保存前に必要な項目だけへ落とす(正規化時に本文を捨てる)。
3. 1 プロセス内の hook なので、Observer へはプラグインから直接 `127.0.0.1` のローカルソケット/HTTP へ送る構成が最も単純。`hooks.outbound` は今回未検証。
4. 外部ログイン(Claude Code の OAuth)は、新規プロファイルに自動で見えてしまう。`auth.adopt_external_logins: false` で無効にした。

## cron 失敗時の結果(2026-12-07 追試)

失敗を2通り起こして確認した(どちらも `--repeat 1` の試験ジョブ。実行後に自動削除、スクリプトも削除済み)。

| 失敗の種類 | hook | `executions.db` | 出力ファイル |
|---|---|---|---|
| LLM 呼び出し失敗(存在しないモデル指定) | `on_session_start` → `pre_llm_call` → `pre_api_request` → **`api_request_error`** → `on_stream_end`(`error` 付き)。**`on_session_end` は出ない** | `status=failed`, `error` に原因文、`finished_at` あり | 見出しが `(FAILED)`、`## Error` 節に原因 |
| スクリプト失敗(`--no-agent`、exit 3) | **hook は一切出ない** | `status=failed`, `error` に終了コードと stderr | `**Status:** script failed` |

分かったこと:
- 失敗の確定には `on_session_end` を待てない。**`api_request_error` hook か `executions.db` の `failed` を使う。**
- `--no-agent` ジョブは LLM を通らないので hook では見えない。**`executions.db` が唯一の経路**になる(保険ではなく必須)。
- したがって cron の成否は `executions.db` を正とし、hook は「実行中の様子」の演出用と割り切るのが堅い。
- `delivery_outcome` は `--deliver local` では `suppressed`(失敗でも同じ)。通知有無の判定には使えない。
- `[CRON_FAILURE]` という文字列は見つからなかった。失敗の識別は `status` と `## Error` 節で行う。

## 調査1: `hooks.outbound` で Observer へ届ける(2026-12-07、実機確認済み)

`config.yaml` の `hooks.outbound` に `url` と `events` を書くだけで、hook を HTTP POST として外へ出せる。自前プラグインは不要。

| 項目 | 結果 |
|---|---|
| `http://127.0.0.1:…` 宛て | 届く(`http://` は警告が出るだけで拒否されない) |
| 署名 | `secret` を指定すると `X-Hermes-Signature-256`(HMAC-SHA256)が付く |
| 送り主の識別 | 本文に `profile` と `session_id` が入る。**共有ゲートウェイ問題は解消**(プロファイルで絞れる) |
| 本文の形 | `hook_event_name`, `profile`, `session_id`, `tool_name`, `tool_input`, `extra`(`platform`, `duration_ms`, `status`, `error_type`, `turn_id`, `result` など), `delivery_id`, `timestamp` |
| 順序・遅延 | 1 本のワーカーで順番に送られ、会話・ツールの各イベントが実時間でほぼ即時に届いた |
| 設定の反映 | ゲートウェイ再起動は不要。ただし**編集後の最初のセッションには効かず、2 回目から効く** |
| 失敗時の挙動 | 送信は非同期。キューは 256 件で、あふれると**捨てる**。再試行は 2 回まで。**Observer が落ちている間のイベントは失われる** |
| 量と中身 | 1 回の `post_tool_call` が約 21KB(`result` 全文を含む)。本文は Observer 側で必ず落とす |

結論: **正規化イベントの入口は `hooks.outbound` を採用できる。** `duration_ms` や `status` が最初から付くので、`tool.finished` の項目も自前計算が要らない。取りこぼしは避けられないので、再同期(`state.db` / `executions.db`)は別途必須。

## 調査2: お嬢様との会話の入口(2026-12-07、実機確認済み)

選択肢は 2 つあった。

| 案 | 内容 | 判断 |
|---|---|---|
| A. API サーバー | Hermes 組み込みの HTTP API(`/api/sessions/{id}/chat/stream` など)。GUI から会話を投げ、型付きの SSE で応答を受ける | **MVP はこれ** |
| B. 専用プラットフォームアダプタ | プラグインで `connect / disconnect / send / get_chat_info` を実装して新しい「会話の入口」を足す | 後回し。cron の結果を GUI へ直接押し込める利点はあるが、作る量が多い |

A の実機結果(専用の `ojolab` ゲートウェイで検証):
- セッション作成と、ストリーミング会話が動いた。イベントは `run.started` → `message.started` → `tool.started` / `tool.failed`(完了は `tool.completed`) → `assistant.delta` ×多数 → `assistant.completed` → `run.completed` → `done`。
- 全イベントに `run_id`, `session_id`, `seq`, `ts` が付く。`seq` があるので、途中から再接続して続きを取れる設計にしやすい。
- **同じ会話から、調査1の outbound hook も並行して届いた**(`platform: api_server`)。つまり GUI 用の会話ストリームと、Observer 用のイベントを別々に得られる。
- `run.completed` に会話履歴(`messages`)が丸ごと入る。GUI 側でも落とす。
- 認証は `API_SERVER_KEY`(Bearer)。`127.0.0.1` のみ待ち受け。
- ツールが失敗したのは、API セッションの作業ディレクトリが違い、相対パスが解決できなかったため。実用では `workdir` の指定が必要。

重要な制約:
- **共有ゲートウェイ(multiplex)では、副プロファイルは API サーバーを自分で持てない。** 既定プロファイルの API サーバーが `/p/<profile>/…` で中継する。
- 既存の既定プロファイルの設定を変えずに済ませるため、**お嬢様用プロファイルは `gateway.standalone: true` にし、自分専用のゲートウェイと専用ポートで動かす**案が素直。cron もそのプロファイル内で動く。副作用として、このプロファイルは共有ゲートウェイからは外れる。

推奨する構成(MVP):
1. お嬢様用の専用プロファイルを standalone ゲートウェイで常駐させる。
2. GUI → API サーバー(会話の入力と、吹き出し用の SSE)。
3. Observer ← `hooks.outbound`(全場面のイベント。cron は `executions.db` も併用)。
4. エンジンは Observer のイベントだけを見る。GUI の会話ストリームには依存しない。

## 調査3: 再接続・常駐・hook 量(2026-12-07、ソース確認+既存ログの集計。実機の切断試験は未実施)

**SSE の再開(ソース確認)**
- 会話ストリーム `POST /api/sessions/{id}/chat/stream` は POST 1 回きりで、再開用の入口は見当たらない。切れたら取り戻せない。
- **再開できるのは `GET /v1/runs/{run_id}/events`**。`Last-Event-ID` ヘッダか `?last_seq=N` を渡すと、保持しているイベントを `seq` の続きから再送する。
- 保持は 1 run あたり 1000 件まで。古くなりすぎると `replay.truncated`(`oldest_retained_seq` 付き)が先に届く。run 終了後の転送バッファは約 300 秒で破棄、状態は約 1 時間残る。
- 結論: **GUI は `/v1/runs` で開始し、`/events` を購読する形にすると、切断しても追いつける。** 会話履歴の穴埋めは `state.db` から。

**常駐化**
- `hermes gateway install --start-on-login --start-now` で systemd の user サービスにできる(`--system` は起動時から)。profile ごとに入れる想定。実際には入れていない(ユーザーの環境を変えるため)。

**取りこぼしの再同期の材料**
- profile 下に `state.db`(会話・メッセージ、FTS 付き)、`cron/executions.db`、`response_store.db`、`runs_idempotency.db` がある。Observer 再起動時は、最後に処理した時刻以降の `executions.db` と `state.db` を読み直して補う方針が取れる。設計は未着手。

**hook の量(既存の outbound ログ 約50件の集計)**
| イベント | 件数 | 合計サイズ |
|---|---|---|
| `on_stream_delta` | 26 | 約18KB(1件 約0.7KB) |
| `post_tool_call` | 4 | 約25KB(1件 約6KB、結果を含む) |
| `on_stream_end` | 7 | 約5KB |
| その他 | 計 13 | 約10KB |
- 1 件ごとは小さいが、`on_stream_delta` は応答の長さに比例して増える。長い多段タスクでの総量は、実際の長時間タスクでの計測が必要(未計測)。キュー 256 件に対しては、`on_stream_delta` を購読しない(吹き出しは API の SSE から取る)だけで大幅に減る。

## 調査4: 実機での再接続・常駐化・hook 総量(2026-12-07、実機確認済み)

**SSE の切断→再開**(`POST /v1/runs` で開始 → `GET /v1/runs/{id}/events`)
- 8件受け取って切断 → 5秒待って `Last-Event-ID: 7` で再接続 → 8番から最後(176番)まで**欠けも重複もなく連続**して届いた。
- run が終わった後でも、`Last-Event-ID: 0` で 1番から再送できた(保持期間内)。「この番号より後」を返す。
- イベント名は `/api/sessions/.../chat/stream` と異なる(`message.delta`、`tool.started` / `tool.completed` など)。GUI はどちらの名前に合わせるか決める必要がある。

**systemd 常駐化**
- `hermes -p ojolab gateway install --start-now --start-on-login` で `~/.config/systemd/user/hermes-gateway-ojolab.service` ができ、起動して API が応答した。
- プロセスを `kill -9` したところ、**約15秒以内に自動で再起動**した(`Restart=always`)。
- **副作用: `loginctl enable-linger` が実行された**(ログアウト後も動き続ける設定)。サービス自体は検証後に `gateway uninstall` で削除したが、linger は残している(元の状態が不明で、他のサービスに影響しうるため)。

**hook の総量**(複数ファイルを読んで要約する多段タスク1回、約11秒)
| イベント | 件数 | 合計 | 最大1件 |
|---|---|---|---|
| `on_stream_delta` | 170 | 約112KB | 0.7KB |
| `post_tool_call` | 3 | 約21KB | 14.6KB |
| その他 | 10 | 約8KB | — |
- 合計 183件・約141KB。うち**件数の93%が `on_stream_delta`**。キュー 256 件は、この規模の1回の run でほぼ埋まる。
- 取りこぼしの警告は出なかったが、**`on_stream_delta` を購読しない**設計が安全(吹き出しは `/v1/runs` の SSE から取る)。除くと 13件・約29KB。

## 調査の打ち切りと設計への引き継ぎ(2026-12-07)

事実を集める調査はここで打ち切り、以降は設計判断で本書を参照する。

**設計の前提として確定したこと**
1. 会話の入口は Hermes の API サーバー。GUI は `/v1/runs` で開始し `/events` を購読する(`Last-Event-ID` で再開可)。
2. お嬢様用プロファイルは `gateway.standalone: true` の専用ゲートウェイ。systemd の user サービスで常駐できる。
3. Observer の入口は `hooks.outbound`。ただし `on_stream_delta` は購読しない(件数の93%、吹き出しは API の SSE で足りる)。
4. cron の成否は `executions.db` が正。`--no-agent` ジョブは hook に出ない。
5. 通知は取りこぼす前提。再起動時は `state.db` と `executions.db` から補う。
6. イベントに本文は載せない(ID だけ)。

**設計で決めること(調査は不要、判断の話)**
- 再同期の「どこまで処理したか」の持ち方。
- hook の通知から残す項目の線引き。
- `/v1/runs` と `chat/stream` のどちらのイベント名に GUI を合わせるか。

**環境に残っているもの**
- `loginctl enable-linger` が有効のまま(自動起動の試験で Hermes が実行)。戻すなら `loginctl disable-linger`。
- `ojolab` プロファイル(コピーした API キーとテスト用 API キーを含む)。不要なら `hermes profile delete ojolab`。
- `lab/` の検証ログ。

## 未検証(次回以降)

- Observer 再起動時の再同期の実装方法。
- 本当に長時間(数分〜)のタスクでの hook 総量(今回は11秒)。
- 再接続の保持期間(約5分)を超えたときの GUI 側の復旧(`state.db` から履歴を読む)。

## 正規化イベント 第1版(案)

| イベント | 元になる hook | 主な項目 | エンジン側の使い道 |
|---|---|---|---|
| `session.started` | `on_session_start` | session_id, origin(`chat`/`cron`/`subagent`) | 仕事モードへ移行 |
| `session.ended` | `on_session_end` | session_id, ok, interrupted | 報告 or 待機へ |
| `task.thinking` | `pre_llm_call` | session_id | 考える仕草 |
| `speech.delta` | `on_stream_delta` | session_id, text | 吹き出しの逐次表示 |
| `speech.final` | `on_stream_end` | session_id, text | 発話の確定 |
| `tool.started` | `pre_tool_call` | session_id, tool(分類: read/search/write/shell/delegate/other) | ツール種別に応じた作業動作(本を調べる、書く等) |
| `tool.finished` | `post_tool_call` | session_id, tool, ok, duration_ms | 作業動作の終了 |
| `subagent.started` / `subagent.finished` | `subagent_start/stop` | parent_session_id | 「上位モデルに相談中」の演出 |
| `cron.run.started` / `finished` / `failed` | `executions.db`(正)。失敗の即時検知には `api_request_error` も補助に使える | job_id, status, finished_at, error の種別(本文は載せない) | 定期仕事の開始・完了・失敗 |
| `cron.report.ready` | 出力ファイル | job_id, 要約 | お嬢様が報告に来る |
| `agent.idle` | Observer が導出(一定時間イベントなし) | — | 待機動作の再開 |

原則: 本文・引数・結果はイベントに載せない(必要なら ID だけ持ち、別ストアに置く)。
