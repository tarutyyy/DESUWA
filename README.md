# DESUWA

<p align="center"><img src="docs/images/ojousama.png" width="260" alt="お嬢様(OJOUSAMA)のイラスト"></p>

[![deploy](https://github.com/tarutyyy/DESUWA/actions/workflows/deploy.yml/badge.svg)](https://github.com/tarutyyy/DESUWA/actions/workflows/deploy.yml)

> **MVP(最小版)ができた段階の README です。** 見た目の整えなど、これからの作業で、書いてあることは変わります(最終更新: 2026-12-11)。

AI エージェントの「頭脳」に、**屋敷で暮らす「お嬢様」の姿**を与えるアプリですわ。

放っておいてもお嬢様はお茶を飲んだり本を読んだりして過ごし、旦那様が話しかければ耳を傾け、調べものを頼めば本当に調べているような動作をしますのよ。
お嬢様の動きが、AI の実際の動きと連動していることが、このアプリの核心ですわ。

- プロジェクト名は **DESUWA**、アプリの中のキャラクターは **OJOUSAMA(お嬢様)** ですわ。
- 現状は **MVP の仕上げの段階**ですわ。キャラクターは **SVG の絵**で、体の動きと表情をコードで動かしています(Rive は使いません: [docs/pose-layer.md](docs/pose-layer.md))。見た目の整えは、これからですの。

<p align="center"><img src="docs/images/ojousama-idle.svg" width="420" alt="お茶、読書、うたたね、喜び、困り、虫めがねで調べる、と順に動くお嬢様"><br><sub>わたくしはこんな風に振舞えますの</sub></p>

## できること(現時点)

| 場面 | 起こること |
|---|---|
| 放っておく | お茶・読書・お菓子・窓の外、の動作が切り替わりながら続く(AI は使わない) |
| 話しかける | 入力中はお嬢様が聞く姿勢になり、送信すると返事が少しずつ表示される |
| 調べものを頼む | AI がツールを使っている間、「調べる」「書く」「作業」の状態になる(天気の道具もある: `deploy/weather-mcp/`) |
| 失敗 | 作業が失敗すると「困り」の表情になる。Hermes やモデルの調子が悪いときは、×× の目になる |
| 会話の終わり | 「バイバイ、またあとでね」、または約 60 秒の無操作で待機中に戻る |
| 常時運用 | ミニ PC で自動起動・自動復帰。Tailscale 経由で、家でも外出先でもブラウザから見られる |

## 仕組み

```
Hermes Agent(頭脳) ──通知──▶ コア ──状態──▶ GUI(ブラウザ)
        ▲                   │ ▲
        └────── 会話 ────────┘ └── 入力中・送信
```

| 部品 | 役割 |
|---|---|
| **Hermes Agent** | 会話とツールの実行をする AI エージェント(v0.23.6、公式 Docker イメージ) |
| **コア**(`core/`) | Hermes の通知を受け取り、会話を中継し、画面へ状態を配る。TypeScript、Node 24 |
| **エンジン**(`core/src/engine/`) | 「出来事と時間」から「お嬢様の状態」を決める部分。**AI を使わない**ので、軽くて、テストしやすい |
| **GUI**(`gui/`) | ブラウザで見る画面。React + TypeScript + Vite。コアが配信する。絵は SVG(`character/` から書き出す) |

お嬢様の状態は、次の 3 つで表しますわ。

- **モード**: 待機 / お話 / 傾聴 / 作業
- **動作**: モードの中の具体的なしていること(お茶を飲む、調べる、など)
- **表情**: 通常 / 喜び / 困り(動作とは独立)

設計の詳細は [docs/engine-design.md](docs/engine-design.md) をご覧くださいまし。

## 必要なもの

開発も実行も **Docker で行いますわ**(Node などを手元に入れる必要はありません)。

- Docker と Docker Compose
- Git
- Hermes が使う LLM の API キー(本番)。開発中は偽のモデルで動かせます

## 動かしてみる(開発)

```bash
git clone https://github.com/tarutyyy/DESUWA.git
cd DESUWA
cp .env.example .env
```

`.env` の `API_SERVER_KEY` と `HOOK_SECRET` に、それぞれ次で作った値を入れますのよ(`.env` は Git に入りません)。

```bash
openssl rand -hex 32
```

開発用の設定を自動で読むよう、`.env` に次の行を足しますわ。

```
COMPOSE_FILE=compose.yaml:compose.dev.yaml
```

起動しましょう。

```bash
docker compose up --build
```

開発構成では、偽のモデル、Hermes、コア、画面(Vite)が立ち上がりますわ。

### 試験

```bash
cd core && pnpm test                             # コア・エンジン
cd gui && pnpm test                              # 画面
```

画面の確認用ページ(開発中は `/#stage`。状態と絵を手で動かして見られる)や、文字だけで会話できる確認用の道具(`core/dev/chat.ts`)や、受け入れの場面を通しで確かめる `pnpm run e2e` もありますわ。

## 本番(ミニ PC)

Ubuntu Server のミニ PC で、Docker compose により常駐させますわ(`restart: unless-stopped`)。

- 外へ見せるのは **コアだけ**(ホストの 127.0.0.1 に公開し、`tailscale serve` で Tailscale 側へ出します)。Hermes の箱はホストへ公開しません。
- アクセスは自分の Tailscale ネットワークの端末だけですわ。インターネットには公開しません。
- 更新は、ミニ PC で 1 コマンドですわ。変わった部分だけ作り直し、元気になるのを待ちます。

```bash
./deploy/update.sh --check    # 何をするかだけ見る
./deploy/update.sh            # 更新する
```

- 運用の手順(更新・ログ・異常時の動き・安全の確認): [docs/operations.md](docs/operations.md)
- 使用量の確認: `deploy/usage.sh`
- お嬢様の人格設定: [deploy/hermes/SOUL.md](deploy/hermes/SOUL.md)

## リポジトリの構成

```
core/      コア(通信)とエンジン(状態を決める部分)、試験
gui/       ブラウザの画面(絵は SVG。姿勢の層で動かす)
character/ お嬢様の絵の元(部品・書き出しの道具・採点)
verify/    Lean 4 による、待機中の動作の切り替えの検証(CI で毎回確かめる)
deploy/    本番用の Hermes 設定、人格設定、天気の道具、更新・計測の道具
docs/      要求・設計・計画・調査の記録(docs/memo/ は、保留・次回以降の資料)
compose.yaml / compose.dev.yaml   本番と開発の構成
```

## 開発の進み具合

| フェーズ | 内容 | 状態 |
|---|---|---|
| 0 | 土台(Hermes とコアが compose で起動) | 完了 |
| 1 | エンジン(AI を使わない状態の決定) | 完了 |
| 2 | コアの骨格(通知の受信、状態の配信) | 完了 |
| 3 | 会話の中継 | 完了 |
| 4 | GUI | 完了 |
| 5 | ミニ PC への配置、実モデルでの通し確認 | 完了(MVP に含めないこと: [docs/memo/post-mvp.md](docs/memo/post-mvp.md)) |
| 6 | 絵とアニメーション | 進行中(SVG の絵と姿勢の層は動いている。小物はお茶・読書まで。おやつ・窓の外は後回し: [docs/memo/idle-props-later.md](docs/memo/idle-props-later.md)) |
| 7 | 仕上げ | これから |

詳しくは [docs/phases.md](docs/phases.md) をご覧くださいまし。

## 開発の流れ

main に push すると、GitHub Actions が試験(コア・画面・Lean の検証)を通し、通ればミニ PC が自動で更新されますわ([docs/deploy-cd.md](docs/deploy-cd.md))。`staging` ブランチに push すると、同じ試験のあと、ミニ PC の試験運用の環境(別の箱・別のポート)だけが更新されます。PR でも試験は動きますが、ミニ PC は main と staging のときだけ更新されます。

## 今は対象外のこと

web 検索、24 時間の連続運転の試験、使用量の確認、定期実行(cron)の報告、メールや TODO などの個別機能、複数キャラクター、音声入出力、3D などは、いまは作りませんわ。ただし、後から足せる入口は設計に残してありますの([docs/mvp-requirements.md](docs/mvp-requirements.md) の 3 章・5.5 章)。

## ドキュメント

| ファイル | 内容 |
|---|---|
| [docs/mvp-requirements.md](docs/mvp-requirements.md) | 最小版の要求と、受け入れの場面 |
| [docs/scope-v1.md](docs/scope-v1.md) | 第 1 版の範囲 |
| [docs/engine-design.md](docs/engine-design.md) | エンジンの設計 |
| [docs/implementation-plan.md](docs/implementation-plan.md) | 実装の計画 |
| [docs/phases.md](docs/phases.md) | フェーズごとの作業と結果 |
| [docs/spike-hermes-observation.md](docs/spike-hermes-observation.md) | Hermes の動きの調査 |
| [docs/spike-hermes-docker.md](docs/spike-hermes-docker.md) | Docker 運用の調査 |
| [docs/design-direction.md](docs/design-direction.md) | 見た目の方向性(Rive の記述は古い) |
| [docs/operations.md](docs/operations.md) | 運用の手順 |

## ライセンス

[GPL v3](LICENSE)
