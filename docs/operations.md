# 運用の手順

ミニ PC(Ubuntu Server)で動かす DESUWA の、日々の扱い方。最終更新: 2026-12-11。

## 見る

- 画面: `http://<ミニ PC の Tailscale 名>/`(Tailscale につながった自分の端末から)
- 元気かどうか: `curl http://<ミニ PC の Tailscale 名>/health` が `{"status":"ok"}` を返す

## 更新する

main に push すると、CI が試験(核・画面・Lean の検証)を通し、通ればミニ PC が自動で更新される。手で行うなら、ミニ PC で:

```bash
~/DESUWA/deploy/update.sh --check   # 何をするかだけ見る
~/DESUWA/deploy/update.sh           # 更新する
```

## 試験運用(staging)

本番に入れる前の機能を、ミニ PC から実際に配信して試す環境。`staging` ブランチに push(マージ)すると、試験のあと自動で更新される。画面は `http://<ミニ PC の Tailscale 名>:8081/`。置き場は `~/DESUWA-staging`、箱の名前は `desuwa-staging-core-1` など。手で更新するなら `~/DESUWA-staging/deploy/update.sh`。作り方・注意は [docs/deploy-cd.md](deploy-cd.md#試験運用staging)。

## ログを見る(ミニ PC へ ssh して)

```bash
docker logs desuwa-core-1 --since 10m 2>&1 | grep -E "^(state|hook|link):"   # 状態・通知・回線の調子
docker logs desuwa-hermes-1 --since 10m 2>&1 | tail -40                      # Hermes
docker exec desuwa-hermes-1 sh -c 'grep -i tool /opt/data/logs/agent.log | tail -30'   # Hermes が呼んだ道具
```

会話の本文は、核のログには出ない。`access:` の行は、道筋と端末名の先頭 60 文字だけ。

## 使用量を見る

```bash
~/DESUWA/deploy/usage.sh      # 契約の枠と、直近 1 日の会話の量
```

## 異常のときの動き(開発環境で確認済み: 2026-12-11)

| 起きたこと | 画面・状態 | 復帰 |
|---|---|---|
| Hermes が止まる | 話しかけると返事は失敗し、困り顔。約 10 秒で ×× の目 | Hermes が戻り、次の返事が成功すると戻る。何も話さなくても、5 分で戻る |
| 作業の途中で Hermes が落ちる | 返事の失敗と同時に、「作業」が終わる | 同上 |
| 核が止まる・再起動する | 約 1 秒後に「うとうとしていましたわ」 | 核が戻ると約 2 秒で自動で戻る |
| ミニ PC を再起動 | 画面は約 46 秒届かない | 人の操作なしで戻る(2026-12-10 確認) |

`link: 不調` の行が出たら、Hermes の `/health` が 2 回続けて失敗したか、返事が失敗している。

## 定期の仕事(cron)と記憶(2026-12-13 追加)

- **朝の一言**: 毎朝 7 時(日本時間)、お嬢様が天気と傘の話をする。登録は、ミニ PC の `~/DESUWA` で `./deploy/setup-cron.sh`(何度実行しても増えない)。今すぐ試すには `docker compose exec hermes hermes cron run <ジョブ名札>`(名札は `hermes cron list` で見る)。
- **届き方**: Hermes が `cron/output/` に結果のファイルを書き、コアが読み取り専用で見せてもらって、15 秒ごとに新しいファイルを拾い、お嬢様の発言として画面へ流す(`core/src/cron-relay.ts`)。コアは Hermes と同じ利用者(10000)で動く(ファイルが Hermes の利用者しか読めないため)。
- **取りこぼし**: コアが止まっている間に終わったジョブの言葉は、次の起動のときに受信箱へ入れる(時刻は、言葉ができたとき)。画面へは流さない(古い言葉を、いまの言葉のように言わないため)。受信箱をはじめて作った時刻より前のものと、保存の期限を過ぎたものは入れない。会話の返事の最中に終わったものは、返事が終わってから流す。
- **今の限界**: 朝の一言の間、お嬢様の状態(話している動き)は変わらない。言葉だけが出る。
- **記憶**: `deploy/hermes/SOUL.md` の「覚えること・思い出すこと」で、記憶の道具と過去会話の検索を使うよう指示している。効き具合を見て、文面を直す。覚えた内容は `docker compose exec hermes sh -c 'cat /opt/data/memories/*.md'` で読める。

## 受信箱(会話の保存。2026-12-24 追加)

- 旦那様の発言とお嬢様の言葉を、コアが `core-data` の中の `/data/inbox.db`(SQLite)に保存する。**30 日**を過ぎたものは、起動時と 1 日 1 回の確認で、未読でも消える。日数は `.env` の `INBOX_RETENTION_DAYS` で変えられる。
- 見る: `curl http://<ミニ PC の Tailscale 名>/inbox`(新しい 50 件と、未読の数)。
- 画面: 未読があれば、ホームでお嬢様が知らせ、チャットのボタンに数が出る。チャットは「ここから未読」から開き、画面に出たところまで既読になる。既読は、どの端末でも共通。
- 保存できないときは、会話は続き、コアのログに `inbox:` の行が出る(本文は出ない)。
- Hermes 自身が持つ過去の会話と cron の結果は、ここでは消えない。cron の結果は、ジョブごとに新しい 50 件まで残る。過去の会話は、既定では自動で消えない(どちらも v0.23.6 の既定値)。

## Achan(共有の Wiki と掲示板)

お嬢様は、Achan(`https://achan.tarutyyy.boo`)の Wiki と掲示板を読み書きできる。設定は `deploy/hermes/config.yaml` の `mcp_servers.achan`、使い方の決まりは `deploy/hermes/SOUL.md`。

1. 鍵を出す。Achan のリポジトリで `nix develop` に入り、`apps/hub` で `pnpm tokens issue desuwa agent --remote`。表示は一度きり。掲示板には `desuwa` の名前で出る。
2. 動かす機械の `.env` に `ACHAN_TOKEN=<鍵>` を書き、`docker compose up -d hermes`。
3. `docker compose exec hermes hermes mcp test achan` で、つながるか確かめる。

- 鍵が空なら、Achan の道具が出ないだけで、ほかは動く。
- 対話ログの道具(`log_*`)は渡していない。この画面には認証がなく、ほかの AI との会話の全文まで見えてしまうため。
- やめるときは、`.env` の値を空にして `docker compose up -d hermes`。そのあと `pnpm tokens revoke <id> --remote` で鍵を失効させる。

## 安全の前提

- 公開は Tailscale の中だけ(`tailscale serve`。`funnel` は使わない)。核はホストの 127.0.0.1 にだけ開く。Hermes の箱は、ホストへ公開しない。
- 画面と会話は、認証なし。Tailscale につながれる端末なら、読み書きできる。受信箱に残っている過去の会話も読める。この端末(ミニ PC)を、ほかの人と共有しない。
- `/chat` と `/events` は、`Content-Type: application/json` の送信だけ受ける(別サイトのページから勝手に送られるのを防ぐ)。
- `.env`(`API_SERVER_KEY`・`HOOK_SECRET`・`ACHAN_TOKEN`)は、権限 600。Git に入れない。
- Hermes は `terminal` の道具を持つ。会話の送り手は、旦那様だけの前提。web 検索を足すときは、検索結果の中の指示に従う危険に注意する。

## MVP のあとに回したこと

[docs/memo/post-mvp.md](memo/post-mvp.md) を見る(web 検索、24 時間の試験、使用量の確認、ログを見る道具)。
