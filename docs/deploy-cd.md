# 自動デプロイ(main に push → 本番、staging に push → 試験運用)

`.github/workflows/deploy.yml` が、main と staging への push で動きます。
staging の置き場の作り方は、[末尾の「試験運用(staging)」](#試験運用staging)。以下は、main(本番)の説明です。

1. `test`(GitHub の機械): コア・画面の試験と型の検査
   `verify`(同じく GitHub の機械): Lean の証明(`verify/`)と、実装との照らし合わせの試験(`core/test/conformance.test.ts`)
2. `deploy`(GitHub の機械): Tailscale につなぎ、ミニ PC へ ssh して `deploy/update.sh` を実行
   (変わった部分だけ作り直し、元気になるまで待つ)

試験(`test` と `verify` の両方)が落ちると、ミニ PC は更新されません。手動で動かすなら Actions タブの deploy →「Run workflow」。

## 安全のしくみ(リポジトリは公開)
- workflow が使う外部の部品(`actions/checkout` など)は、版の名前ではなく、**コミットの ID で固定**している(部品の側が改ざんされても、deploy の秘密が盗まれないように)。版を上げるときは、新しい版のコミット ID を調べて書き換える(`gh api repos/<部品>/git/ref/tags/<版>`。注釈つきのタグは、指す先のコミットを見る)。
- self-hosted runner は使わない。他人が PR で workflow を書き換えても、ミニ PC のコマンドは動かない。
- fork の PR には、Secrets(下の鍵など)が渡されない。つまり、他人の PR からミニ PC へは入れない。
- ssh の鍵は、ミニ PC 側で `update.sh` しか実行できないように制限する。鍵が漏れても、できるのは「main の最新を取り込む」ことだけ。
- Tailscale の端末は、実行のあいだだけの使い捨て。ACL で、ミニ PC の ssh(22)にしか届かないようにする。

## 最初に1回だけ必要な設定

### 1. 更新専用の ssh 鍵を作る(手元で)
```bash
ssh-keygen -t ed25519 -N '' -C gh-actions-deploy -f ./deploy_key
```
できた 2 つのファイルは、設定が終わったら**両方消す**(Git に入れない)。

### 2. ミニ PC で、鍵を「update.sh だけ」に制限して登録
ミニ PC の `~/.ssh/authorized_keys` に 1 行足す(`deploy_key.pub` の中身を、`ssh-ed25519 ...` の部分に入れる)。
パスはミニ PC の置き場に合わせる。
```
command="/home/serveradmin/DESUWA/deploy/update.sh",restrict ssh-ed25519 AAAA... gh-actions-deploy
```
確認(手元から。ミニ PC に着くことと、update.sh が動くこと):
```bash
ssh -i ./deploy_key serveradmin@<ミニ PC の Tailscale 名> 
```

### 3. Tailscale の設定(https://login.tailscale.com/admin)
- Access controls(ACL)に、タグの持ち主と、届く範囲を足す。
  ```json
  "tagOwners": { "tag:ci": ["autogroup:admin"] },
  "acls": [
    { "action": "accept", "src": ["tag:ci"], "dst": ["<ミニ PC の Tailscale 名か IP>:22"] }
  ]
  ```
  (すでに `acls` がある場合は、その中に 1 行足す)
- Settings → OAuth clients → 新規。権限は **Auth Keys: Write**、タグは `tag:ci`。
  出てくる Client ID と Secret を、次の手順で使う。

### 4. GitHub に登録
Settings → Secrets and variables → Actions

Secrets:
| 名前 | 値 |
|---|---|
| `TS_OAUTH_CLIENT_ID` | Tailscale の OAuth Client ID |
| `TS_OAUTH_SECRET` | Tailscale の OAuth Secret |
| `DEPLOY_SSH_KEY` | `deploy_key`(秘密鍵)の中身、全部 |

Variables:
| 名前 | 値 |
|---|---|
| `DEPLOY_HOST` | ミニ PC の Tailscale 名(または 100.x.y.z) |
| `DEPLOY_USER` | ミニ PC のユーザー名(例 `serveradmin`) |
| `DEPLOY_KNOWN_HOSTS` | ミニ PC の ssh の身元。手元で `ssh-keyscan -t ed25519 <DEPLOY_HOST>` の出力(1 行) |

### 5. 試す
Actions タブ → deploy →「Run workflow」。`test` と `deploy` が緑になり、ミニ PC で `docker compose ps` が元気なら完了。

## 失敗したとき
- `update.sh` が、やり直す・戻すコマンドを表示する(Actions のログに出る)。
- `Host key verification failed`: `DEPLOY_KNOWN_HOSTS` が違う。手順 4 をやり直す。
- `Permission denied (publickey)`: `authorized_keys` の行か、`DEPLOY_SSH_KEY` の貼り間違い(最終行の改行まで含めて貼る)。
- Tailscale でつながらない: ACL の `tag:ci` → ミニ PC:22 の許可を確認。
- 「作業ツリーに変更あり」で止まる: ミニ PC の `~/DESUWA` に未コミットの変更がある。自動更新の間は、手で触らない。

## 試験運用(staging)
同じミニ PC で、本番と**別の箱・別の記憶・別のポート**を動かす。新しい機能を、本番に入れる前に、実際の配信で試すための環境。

流れ: 機能のブランチ → `staging` へ PR(マージ)→ 自動で試験運用が更新 → 画面で確かめる → よければ `staging` から `main` へ PR。

| | 本番 | 試験運用 |
|---|---|---|
| ブランチ | `main` | `staging` |
| ミニ PC の置き場 | `~/DESUWA` | `~/DESUWA-staging` |
| compose の名前 | `desuwa` | `desuwa-staging`(`.env` の `COMPOSE_PROJECT_NAME`) |
| ホストのポート | 8080 | 8081(`.env` の `CORE_HOST_PORT`) |
| 画面 | `http://<ミニ PC の Tailscale 名>/` | `http://<ミニ PC の Tailscale 名>:8081/` |
| ssh の鍵 | `DEPLOY_SSH_KEY` | `DEPLOY_SSH_KEY_STAGING` |
| 秘密(`.env`) | 本番用 | **別の値**を作る |

`update.sh` は、置き場のブランチと同じ名前(main か staging)を追う。それ以外のブランチでは止まる。

### 最初に1回だけ必要な設定
1. **ブランチを作る**(手元で。main と同じ位置から)
   ```bash
   git push origin origin/main:refs/heads/staging
   ```
   GitHub の Settings → Branches で、`staging` を保護してもよい(任意。force push の禁止など)。
2. **ミニ PC に置き場を作る**
   ```bash
   git clone -b staging git@github.com:tarutyyy/DESUWA.git ~/DESUWA-staging
   cd ~/DESUWA-staging
   cp .env.example .env && chmod 600 .env
   ```
   `.env` に、次を書く(秘密は `openssl rand -hex 32` で、本番とは別に作る)。
   ```
   API_SERVER_KEY=...
   HOOK_SECRET=...
   COMPOSE_PROJECT_NAME=desuwa-staging
   CORE_HOST_PORT=8081
   ```
   初回の起動: `docker compose up -d --build`。元気になったら `./deploy/setup-cron.sh`(朝の一言を試験運用でも試したいとき)。
3. **Tailscale で出す**(`funnel` は使わない)
   ```bash
   sudo tailscale serve --bg --http=8081 http://127.0.0.1:8081
   ```
   画面が出ない・書き方が通らないときは `tailscale serve --help` で、いまの版の書き方を確かめる。
   さらに、ミニ PC の `ufw` を使っているなら、8081 を許可する(本番の 80 と同じ書き方)。
   ```bash
   sudo ufw allow in on tailscale0 to any port 8081 proto tcp
   ```
   **Tailscale の ACL でも、8081 を許可する**(これを忘れると、箱も `tailscale serve` も正常なのに、画面の側が時間切れになる)。管理画面の Access controls で、自分の端末(本番の 80 を許可している `grants` の項)の `ip` に足す。
   ```json
   "ip": ["tcp:80", "tcp:8081"]
   ```
   `tests` にも、自分の端末は `:8081` を `accept`、`tag:ci` は `:8081` を `deny` に足すと、保存のたびに確かめられる。CI 用の `tag:ci` は ssh(22)だけでよい(変更なし)。
   確認: 自分の端末から `curl -m 5 http://<ミニ PC の Tailscale 名>:8081/health` が `{"status":"ok"}` を返す。
4. **更新専用の鍵をもう1本作る**(本番とは別の鍵。手順は上の 1・2 と同じ。置き場が違うだけ)
   ```
   command="/home/serveradmin/DESUWA-staging/deploy/update.sh",restrict ssh-ed25519 AAAA... gh-actions-deploy-staging
   ```
   GitHub の Secrets に `DEPLOY_SSH_KEY_STAGING`(秘密鍵の全文)を足す。Variables や Tailscale の Secrets は、本番と同じものを使う。
5. **試す**: Actions → deploy → ブランチに `staging` を選んで「Run workflow」。`test`・`verify`・`deploy-staging` が緑になり、`curl http://<ミニ PC の Tailscale 名>:8081/health` が `{"status":"ok"}` なら完了。

### 気をつけること
- 本番と試験運用は、**同じ Hermes の契約(LLM の枠)を使う**。試験運用で長く会話すると、本番の使用量にも響く。
- 試験運用の記憶・会話は、本番とは別。本番へは引き継がれない(消してよい: `cd ~/DESUWA-staging && docker compose down -v`)。
- 本番と試験運用が同時に動くぶん、メモリを使う(Hermes は待機で約 350MB、コアは約 40MB)。足りなければ、使わないときに `docker compose stop`。
- `staging` が `main` より進んでいる間に、`main` へ直接入れた変更は、`staging` へ取り込む(`git merge origin/main`)。取り込まないと、`staging` から `main` への PR が競合する。
