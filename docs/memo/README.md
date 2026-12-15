# docs/memo/ について

一時保管場所。**保留していること・次回以降に実装することの資料**を置く。
確定した仕様・設計は、ここではなく `docs/` 本体に書く。実装が済んだ・不要になったメモは、本体へ移すか削除する。

| ファイル | 内容 |
|---|---|
| hair-rework-lessons.md | 髪の作り直し(2026-12-10)の教訓と、次にやること |
| gaze-on-tap.md | タップした場所に目を向ける機能の方針(保留) |
| design-prompts.md | 画面デザインを Claude に作らせるためのプロンプト(使い捨て) |
| parts/hair-parts.png | 髪のパーツ一覧の確認用画像(`scripts/parts_sheet.py` で作り直せる) |
| idle-props-later.md | おやつ・窓の外の小物の絵(MVP から外して後回し) |
| post-mvp.md | MVP に含めないこと(web 検索・24時間試験・使用量確認・ログ閲覧の道具) |
| after-mvp-handover.md | MVP のあとの引き継ぎ項目(次の候補) |
| voice-tts.md | 返事の声(irodori-cpu)。実装済みだが、AVX-512 の無い環境では遅く、既定で無効。実測と再開の候補 |
