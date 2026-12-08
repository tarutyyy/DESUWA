# Hermes を Docker で置けるか(調査記録 2026-12-08)

対象: Hermes Agent v0.23.6 / 運用先は共用のホームサーバー(Ubuntu Server)。結論は未決で、これは判断材料の記録。

言葉の説明(最小限):
- **箱(コンテナ)**: プログラムを、他から切り離した小部屋に入れて動かす仕組み。Docker はその道具。
- **イメージ**: 箱の「型」。公式が配っている出来合いのもの。
- **ボリューム**: 箱が消えても残る保存場所。Hermes の記憶・設定・鍵はここに入る。
- **compose**: 複数の箱(Hermes・コア)をまとめて起動する設定ファイル(`docker compose`)。
- **事実** = ソース・公式文書で確認した、または実際に試した。**推測** = 未確認。

## 1. 結論

- **Docker で置ける。公式のイメージと手順がある。** `nousresearch/hermes-agent:v0.23.6`。ThinkPad で実際に箱で起動し、API(`/v1/runs`)で返事が返り、`hooks.outbound` が別の箱(名前 `core`)へ署名つきで届くところまで確認した(下の「3. 試験」)。
- **手間は「systemd で入れる」より小さいくらい。** compose ファイルを書くだけ。常駐・自動復帰・ログも箱側が面倒を見る。ホストの systemd と linger を触らずに済む(共用機では利点)。
- **障害は致命的なものは無かった。** 注意点が4つ:
  1. 初回起動のとき API の鍵を渡し忘れると、箱が自動で別の鍵を作って保存し、以後はそれが優先される(試験で踏んだ)。
  2. 箱の中のゲートウェイは `0.0.0.0` で待ち受ける必要がある(箱の外=他の箱へ見せるため)。その代わり、外には公開しない(`ports:` を書かない)。
  3. `gateway.standalone: true` は公式が「いずれ廃止する一時措置」と明記している。箱なら標準プロファイルをそのまま使え、不要にできる。
  4. 箱の中のツール実行は「箱の中」でしか効かない。ホストのファイルは、取り決めた場所を渡さない限り見えない。
- 今回は**本物の LLM の鍵が使えなかった**ため、モデルは自作の偽サーバー(返事を返すだけ)に差し替えて試した。実モデルでの動作(特に OAuth ログイン)は未確認。

## 2. 調査項目ごとの事実と推測

### 2.1 公式イメージ・文書があるか

事実:
- ある。ローカルのソースに `Dockerfile`、`docker-compose.yml`、`docker/`(起動スクリプト)、`website/docs/user-guide/docker.md`(専用の文書)がある。
- イメージ名: `nousresearch/hermes-agent`(Docker Hub)。
- **版の固定**: 文書は「`X.Y.Z` 形式のタグ」と書くが、**実際のタグは `v0.23.6`**(`v` が付く。`0.23.6` は無い)。`latest` / `stable` は今は `v0.23.6` と同じ中身(確認時点)。ほかに `main`(開発版)、`canary.…`、`-desktop`(画面付き版)がある。**完全に固定するなら、タグではなくダイジェスト(中身の指紋)で指定**すると文書も勧めている。今回引いた `v0.23.6` の指紋は `sha256:0baca7f8fc79c3cac0b06d3537e8d2e98b5ee1283f2d7d73a763d42cabfa579b`(amd64)。
- サイズ: 展開後 約 4.6GB(圧縮 約 1.1GB)。初回の取得に約 1.5 分(ThinkPad)。ブラウザ(Chromium)・Node・ffmpeg・ripgrep・git・tmux などを同梱している。
- ベースは Debian 13。amd64 と arm64 の両方がある。
- **箱の中身は読み取り専用**(`/opt/hermes`)。書けるのは保存場所(`/opt/data`)だけ。更新はイメージを入れ替えて行う(`hermes update` は箱では拒否される)。

必要な環境変数(今回使ったもの):
| 変数 | 意味 |
|---|---|
| `API_SERVER_ENABLED=true` | API サーバーを有効にする |
| `API_SERVER_HOST=0.0.0.0` | 箱の外(他の箱)から届くようにする |
| `API_SERVER_KEY` | API の合言葉。**初回起動から必ず渡す**(2.2 参照) |
| `OJO_HOOK_SECRET`(名前は自由) | `hooks.outbound` の署名の秘密。config の `secret_env:` で名前を指す |
| `HERMES_UID` / `HERMES_GID` | 保存場所を「ホストの特定ユーザーの持ち物」にしたいとき(名前付きボリュームなら不要) |
| モデルの鍵(`OPENAI_API_KEY` など) | 環境変数で渡せる。`.env` より環境変数が優先、と文書にある(ただし下の API キーの例外あり) |

データの保存場所(すべて箱の `/opt/data`。ホストの `~/.hermes` に相当)— 事実(文書+実機の `ls`):
`config.yaml` / `.env`(鍵) / `SOUL.md` / `state.db`(会話) / `sessions/` / `memories/` / `skills/` / `cron/`(`executions.db` を含む) / `hooks/` / `logs/` / `home/`(ツールが使う HOME) / `profiles/<名前>/`(追加プロファイル) / `response_store.db` / `runs_idempotency.db`。
- 保存場所には**名前付きボリューム**を推奨(`state.db` は SQLite の WAL 方式で、一部の特殊なファイルシステムでは壊れるため。Linux の普通のディスク上なら問題ない、と文書にある)。
- ポート: API は **8642**(既定)。ダッシュボード 9119・Webアプリ 9120 は既定で使わない。イメージ自体は `EXPOSE` を持たない。
- 起動コマンド: `gateway run`(compose の `command: gateway run`)。入口は `/opt/hermes/docker/entrypoint-dispatch.sh`(s6-overlay という見張り役が PID 1)。
- 同梱の compose 例(リポジトリの `docker-compose.yml`)は **`network_mode: host` でホストの `~/.hermes` をそのまま渡す**書き方。**これは使わない方がよい**(ホストの既存プロファイル・鍵を箱に丸ごと渡し、共用機のポートも直接使う)。文書の別の例(`ports:` と名前付き/専用の保存場所)を土台にする。

推測: 版を固定して使えば、イメージの入れ替えで更新でき、保存場所の設定は自動で新しい版へ移行される(文書の記述。今回は更新までは試していない)。

### 2.2 箱の中でゲートウェイを前面実行する方法

事実:
- **`gateway run` が箱の標準の起動**。`systemd` の `gateway install` は箱では使わない(箱の中では s6 が見張る)。
- 箱では「`gateway run` の本体は s6 が見張る」形になる。ゲートウェイが落ちても s6 が約 1 秒の間隔で再起動する。`docker logs` にはゲートウェイの出力が流れる。
- **プロファイル**: 箱の `/opt/data` は、それ自体が「標準(default)プロファイル」。**専用の箱なら、お嬢様用に標準プロファイルをそのまま使えば `standalone` も不要**(試験の主経路。動いた)。
- 名前付きプロファイル+ `gateway.standalone: true` も試して動いた(下記)。ただし:
  - 箱の中で `hermes profile create` → `config.yaml` に `gateway: {standalone: true}` → プロファイルの `.env` に `API_SERVER_PORT=8643` など → `hermes -p <名前> gateway start`。
  - 標準の共有ゲートウェイが同じプロファイルを扱っている間は `start` が「まだ standalone になっていない」と拒否する。**最大 30 秒の再走査を待ってからやり直すと通った**。
  - 箱を再起動すると、プロファイルごとの専用ゲートウェイは自動で復帰した(`container-boot.log` に記録)。
  - API のポートは、プロファイルごとに別にする必要がある(標準 8642、追加分は 8643 など)。
  - **公式文書は `gateway.standalone` を「一時的な互換のための措置で、いずれ削除する。新しい構成の土台にしないこと」と明記**している。
- **API サーバーの待受アドレス**: 既定は `127.0.0.1`(=箱の中だけ)。他の箱から見せるには `API_SERVER_HOST=0.0.0.0` が要る(文書。試験でも `0.0.0.0` で、同じネットワークの別の箱から `http://hermes:8642` で届いた)。`API_SERVER_KEY` は必須(鍵が違うと 401)。起動ログに「0.0.0.0 でツールが無制限に動く」警告が出る(ホストへの公開さえしなければ問題ない種類のもの)。
- **鍵の落とし穴(実際に踏んだ)**: 初回起動時に `API_SERVER_KEY` を渡さないと、箱が**自動で鍵を作って保存場所の `.env` に書く**。後から環境変数で別の鍵を渡しても **`.env` が勝つ**(起動ログに警告が出る)。直し方は `.env` の `API_SERVER_KEY=` の行を消して再起動。→ **初回から鍵を渡す**、または `.env` 側を正とする運用にする。
- 文書は「鍵は8文字以上」と書くが、起動スクリプトは「16文字以上」を求める。`openssl rand -hex 32` で作れば問題ない。

推測: 箱の中の標準プロファイルを使うなら、`API_SERVER_PORT` の衝突の心配は無い(箱ごとに独立)。

### 2.3 hooks.outbound の宛先

事実(ソース `agent/outbound_webhooks.py` を読み、実機でも確認):
- 宛先は `http://` か `https://` で始まる文字列であれば通る。**許可リスト・localhost 限定・内部アドレス拒否などの制限は無い。**
- よって `http://core:9000/hook`(別の箱の名前)が使える。実機で、`core` の箱の受け口に届いた。
- 署名: `secret_env:`(環境変数の名前)または `secret:` を指定すると、`X-Hermes-Signature-256: sha256=<HMAC>` が付く。受け口で本文に対して計算し直して照合 → **一致した**(全件)。
- `http://` は「暗号化されない」警告が出るだけ(箱どうしの内部ネットワークなら実害は小さい)。
- 本文の `profile` は、標準プロファイルで `default`、名前付きでその名前(試験では `ojotest`)。
- 送りっぱなし:キューは 256 件、再試行 2 回、**リダイレクトは追わない**。受け口が落ちている間のイベントは失われる(これは既知の仕様で、箱でも同じ)。
- `User-Agent: Hermes-Agent-Outbound-Webhook`、`X-Hermes-Event`、`X-Hermes-Delivery` ヘッダが付く。

推測: 受け口の箱が先に立っていないと、Hermes 側の最初の送信は名前が引けず失敗して捨てられる可能性がある(未試験)。compose の `depends_on` でコアを先に立てると安全。

### 2.4 箱の中でツールを使うときの制約

事実(試験:偽のモデルに `terminal` ツールを呼ばせ、箱の中で実行):
- 実行するユーザーは `hermes`(root ではない)。
- 入っていた: `git`、`rg`(ripgrep)、`node`、`python3`、`tmux`、`ffmpeg`。`chromium` は PATH には無いが、`/opt/hermes/tools/…/chrome` に固定版が入っていて、箱の中で headless で動いた(`--no-sandbox` つき。Hermes の起動部もこの指定を使う)。
- 書き込み: 保存場所(`/opt/data`)には書けた。**`/opt/hermes`(プログラム本体)には書けない**(「Permission denied」)。
- **ホストのファイルは見えない。** ファイルの受け渡しは、ボリュームか、ホストのフォルダを `volumes:` で渡す(読み取り専用が望ましい)ことになる。ホストのファイルを触らないので、共用機では安全側。
- apt でパッケージを足すことはできない(実行ユーザーが root でない)。必要なら**派生イメージ**(公式イメージを元に `RUN apt-get install …` を足す Dockerfile)を作る。箱を作り直すと手で入れたものは消える。
- メモリ: 待機中で約 840MB(ゲートウェイ2つ)。文書の目安は、ブラウザを使うなら 2〜4GB。`deploy.resources.limits` で上限を付けられる(共用機向け)。
- 箱内に `docker` コマンドは入っているが、ホストの Docker は操作できない(ソケットを渡さない限り)。**渡さないこと**。

推測: ブラウザツールを実際に重いページで使うと、共有メモリ(`/dev/shm` 既定 64MB)が足りなくなる可能性があるが、Hermes が `--disable-dev-shm-usage` を付けるのでおそらく大丈夫(重い使用での確認は未実施)。

### 2.5 自動復帰・自動起動・ログ

事実:
- **ゲートウェイだけが落ちた場合**: 箱の中の s6 が再起動。`kill -9` で約 7 秒で `/health` が復帰(箱は動いたまま、再起動回数 0)。
- **箱を `docker restart`**: ゲートウェイ(標準も追加プロファイルも)が自動で復帰。約 10〜20 秒で API が応答。
- **`docker kill`(手動停止扱い)した箱は `restart: unless-stopped` でも立ち上がらない**(試験で確認)。これは Docker の標準仕様。本当の異常終了や、サーバーの再起動後は立ち上がる設計。
- 箱の保存場所を残したまま箱を消して作り直す(`docker rm` → `docker run`)と、会話の履歴が残っていた(同じ `session_id` で呼ぶと過去のやり取りが引き継がれた)。
- ログ: `docker logs -f <箱>`(その時の出力)。保存場所の `logs/gateways/<プロファイル>/current`(回転あり。箱を消しても残る)、`logs/agent.log`、`logs/errors.log`、`logs/container-boot.log`(起動時にどのプロファイルを復帰させたか)。
- 箱に**ヘルスチェックの定義は無い**(イメージに `HEALTHCHECK` が無い)。必要なら compose 側で `/health`(認証不要)を見る設定を足す。

推測(未確認):
- サーバー(Ubuntu)の再起動後の自動起動は、`docker` サービスが有効(`systemctl is-enabled docker`)で、compose に `restart: unless-stopped` があれば立ち上がるはず。今回は Docker のデーモン設定に触れないため試していない。
- ホストの `linger` は箱の運用には不要のはず(Docker デーモンが面倒を見る)。

### 2.6 試験で確認できなかったもの
(「3. 試験」と「5. 未確認」に回す。)

## 3. 試験の手順と結果(ThinkPad、Arch)

環境: Docker 29.10.1 / compose 5.8.1。使える(`docker` グループ所属、デーモンは稼働済み)。**既存の箱・イメージには触れていない。**

作ったもの(すべて `ojo-spike-` 接頭辞。終わって削除済み):
- ネットワーク `ojo-spike-net`、ボリューム `ojo-spike-data`(新規の空)。
- 箱 `ojo-spike-hermes`(公式イメージ `nousresearch/hermes-agent:v0.23.6`、`gateway run`、`restart: unless-stopped`)。
- 箱 `ojo-spike-core`(`python:3.11-slim`。scratchpad の自作スクリプト1本で、(a) `:9000/hook` の署名つき受け口、(b) `:9001` の偽の LLM サーバーを兼ねる)。**偽の LLM** は OpenAI 互換の形で、通常は固定の返事、「RUNTOOL」を含む入力のときだけ `terminal` ツールを呼ぶ。
- 実 API キー・ホストの `~/.hermes` の中身は**一切使っていない**(箱の設定・鍵はこの試験用に作った乱数)。既存プロファイル `mary` / `ojolab` は読んでも触ってもいない。

設定(ボリューム内 `config.yaml`、秘密の値は環境変数):
```yaml
model: {provider: custom, default: mock-model, base_url: http://core:9001/v1, api_key: none}
hooks:
  outbound:
    - {name: core, url: http://core:9000/hook,
       events: [on_session_start, on_session_end, pre_llm_call, pre_tool_call, post_tool_call],
       secret_env: OJO_HOOK_SECRET}
```

結果:
| 確認 | 結果 |
|---|---|
| 公式イメージの取得・起動 | 成功。起動から API 応答まで約 20 秒 |
| `GET /health` | 認証なしで `{"status":"ok","version":"0.23.6"}` |
| 鍵が違う `POST /v1/runs` | 401(`Invalid gateway API key`) |
| 正しい鍵で `POST /v1/runs` → `GET /v1/runs/{id}/events` | `message.delta`(逐次)→ `run.completed`。返事が返った |
| 他の箱(`core`)から `http://hermes:8642` へ | 届いた(ホストへ `ports:` を出さなくても可) |
| `hooks.outbound` → `http://core:9000/hook` | 届いた。`on_session_start` / `pre_llm_call` / `on_session_end`(`platform: api_server`)。**署名は全件一致** |
| ツール実行(`terminal`) | 箱の中で実行された。`pre_tool_call` / `post_tool_call` も届き、署名一致。`/v1/runs` の SSE にも `tool.started` / `tool.completed` |
| 標準プロファイル | そのまま動作(standalone 不要) |
| 名前付きプロファイル + `standalone: true` + ポート 8643 | 動作。hook の `profile` は新しい名前。再走査待ちが必要(最大30秒) |
| ゲートウェイのプロセスを `kill -9` | 約 7 秒で復帰 |
| `docker restart` | 標準・追加プロファイルとも自動復帰 |
| 箱を消して同じボリュームで再作成 | 会話履歴が引き継がれた |
| `docker kill` | `unless-stopped` でも再起動しない(手動停止扱い) |
| 待機時メモリ | 約 840MB(ゲートウェイ2つ) |

踏んだつまずき(2つ):
1. 1回目、`API_SERVER_KEY` を渡さずに起動し、箱が自動で鍵を作って `.env` に保存。2回目に正しい鍵を渡しても `.env` が勝って 401 になった(2.2)。
2. 偽サーバー側のスクリプトの書き間違い(試験側の問題。Hermes とは無関係)。

片付け(自分で作ったものだけ):
- 削除: 箱 `ojo-spike-hermes`・`ojo-spike-core`、ボリューム `ojo-spike-data`、ネットワーク `ojo-spike-net`、イメージ `nousresearch/hermes-agent:v0.23.6`(取得したもの。約 4.6GB が戻った)。
- 残したもの(元からあった): `python:3.11-slim` イメージ、他の箱・ボリューム・ネットワーク(触っていない)。
- scratchpad の試験用の鍵ファイル(乱数)は削除。スクリプトと記録(`hooks.jsonl` など)は scratchpad に残る(本文は含まない)。
- 確認: `ojo-spike` の名前の箱・ボリューム・ネットワークは 0 件。`mary` / `ojolab` は無変更。ホストの systemd・linger・Docker 設定は未変更。

## 4. 設計への影響(直すべき点)

`mvp-requirements.md` 「5. 前提と制約」:
- 「常駐プログラムは systemd のユーザーサービス+ linger」を、**「Docker compose(`restart: unless-stopped`)の2つの箱(Hermes・コア)」を第一候補に**書き換えを検討。linger の副作用(ログアウト後も動き続ける設定がホスト全体に入る)を避けられる。ただし決めるまでは両案併記が安全。
- 「Hermes のゲートウェイは 127.0.0.1 のまま」は、箱では**箱の中で `0.0.0.0`、ホストへは公開しない**に読み替える。外に見えるのはコアだけ、という方針は保てる(Hermes の箱に `ports:` を書かない)。
- 「Ubuntu Server では未確認」は、箱案なら Arch/Ubuntu の差が小さくなる(中身は同じイメージ)。ただし Ubuntu 上での確認は別途必要。
- 「頼める内容はプロファイルで有効なツールすべて」は、箱の中では**箱の中でだけ**効く。ホストのファイルを扱わせたい場合は、渡すフォルダを決める必要がある(安全側に働く)。

`engine-design.md` 「10. 通信」:
- コアから Hermes API への接続先は `http://hermes:8642`(箱の名前)。hook の受け口は `http://core:PORT/hook`。設計で「127.0.0.1 の hook 受け口」と書いていれば、**箱の名前に置き換える**。
- コアは箱の外へ出すとき、コア自身は(箱の中で)`0.0.0.0` で待ち受けつつ、ホストへの公開を `127.0.0.1:PORT:PORT`(ホスト側 127.0.0.1 のみ)にして、`tailscale serve` へ繋ぐ形が自然。(`tailscale serve` 自体は未確認。)
- 署名の秘密と API キーは、環境変数(compose の `environment:`、値は `.env` ファイルや Docker secrets)で渡す。初回から渡す(2.2)。

`implementation-plan.md`:
- 55行目「systemd のユーザーサービスと linger」は、箱案なら compose の `restart` と Docker サービスの自動起動の確認に差し替え。
- 116行目「専用ゲートウェイで動かすには `gateway.standalone: true`」は、**専用の箱なら標準プロファイルでよく、standalone は不要**と書き足す(公式も廃止予定と明記)。ホスト直置きの場合は従来どおり必要。
- 手順に追加: (1) 版をダイジェストで固定、(2) 名前付きボリューム、(3) 初回から `API_SERVER_KEY` を渡す、(4) コアを先に立てる(`depends_on`)、(5) バックアップはボリュームのコピー。
- 既存の `mary` / `ojolab` はホストの `~/.hermes` にあるので、**お嬢様の箱とは別の保存場所**にする(同じ保存場所を、ホストの Hermes と箱で同時に使うのは公式が禁止)。

## 5. 未確認として残ること

- **実モデルでの動作**。今回は偽サーバー。特に `openai-codex` などの OAuth ログインが箱の中で通るか(`docker exec -it … hermes login` の流れ)、その更新トークンがボリュームに保たれるか。API キー方式(環境変数)なら素直なはず。
- **Ubuntu Server の実機**での動作(OS 再起動後の自動起動、Docker サービスの有効化、arm64 機かどうか)。
- **コア側の箱を含めた compose 全体**での起動順・名前解決(今回は仮のコアで確認)。受け口が不在の間の Hermes の挙動(イベントは捨てられる、は既知)。
- **箱の異常終了そのもの**の自動復帰(`docker kill` は手動停止扱いで再起動しない。OOM などでの再起動は Docker の標準動作と考えるが、今回は再現していない)。
- **ブラウザツール**を重いページで使ったときのメモリ・共有メモリ。共用機での `deploy.resources.limits` の適切な値。
- **cron**(`cron/executions.db`)の箱内での動作。保存場所は同じなので動くはずだが、今回は試していない。
- **イメージの更新手順**(`docker compose pull` → 再作成での設定移行)。文書の記述のみ。
- **`:latest`/`stable` の動き方**。確認時点では `v0.23.6` と同一。ダイジェスト固定を推奨。
- ホストの Hermes(`~/.hermes` の `mary`/`ojolab`)と、箱のイメージ(版 v0.23.6)の**バージョンの揃え方**(将来の版ずれ)。
