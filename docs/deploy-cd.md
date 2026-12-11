# 自動デプロイ(main に push → ミニ PC を更新)

`.github/workflows/deploy.yml` が、main への push で動きます。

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
