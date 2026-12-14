# お嬢様 Rive 再現 (character/)

参照: `reference/reference.png` (元: ~/Downloads/1210-1328-desuwa.png を 1024×1024 に縮小。SHA は `validation/reference_manifest.json`)。

## 実行
    python3 -m venv .venv && .venv/bin/pip install numpy scipy scikit-image opencv-python-headless pillow pytest
    .venv/bin/python scripts/analyze_reference.py   # 色クラスタ (design/palette_raw.json, labels.npy)
    .venv/bin/python scripts/make_masks.py          # 評価マスク固定 (reference/masks, validation/mask_manifest.json)
    .venv/bin/python scripts/generate_scene.py      # rive-project/scene.rml (透明背景)
    .venv/bin/python scripts/render.py output/preview.png   # Rive CLI で白背景ビルドを描画
    .venv/bin/python scripts/evaluate.py output/preview.png --out output/metrics.json  # 合格なら終了コード0
    .venv/bin/python scripts/optimize.py eyes|shadow|body   # SciPy による数値探索 (iterations/log.jsonl)
    .venv/bin/python -m pytest tests
    (cd rive-project && ~/.rive/bin/rive . --publish=local --output-dir=../output)   # character.riv

## 評価方法
`scripts/evaluate.py` の docstring を参照。SSIM は参照マスク内のみで平均、IoU は固定マスクとの比較(候補を動かさない)、色差は参照パレット7色の領域中央値の CIEDE2000 平均。
## 制約・正直な注意
- 髪(ドリル・前髪・アホ毛)は、参照の色領域から輪郭をたどった閉じた三次ベジェ(PointsPath)。手で設計した巻き構造ではなく、**参照に忠実なトレース**。巻きごとの Coil01/02/03 への分割はしていない(面ごとに Surface/InnerShadow/MidShade)。
- 頭の円と部位境界は固定マスク定義(`make_masks.py`)に依存。SideHair は BaseHair と一体。
- 閾値は変更していない。評価マスク・参照はハッシュで固定。
- 無料プランのため `.riv` に Rive の透かしが付く(docs/rive-test-guide.md 参照)。
- 公式 AGENTS.md は「RML をスクリプトで生成しない」と助言するが、本タスクの指示(反復ループ)に従い生成器を使用。Editor 側の編集は再生成で失われる。
- 反復履歴は `iterations/log.jsonl`(目の最適化)。

## 画面での使われ方
画面(`gui/`)は、Rive のファイルを読まない。`sh scripts/build.sh` が `scene.rml` から SVG の形を書き出し(`output/character.svg`、`gui/src/characterArt.ts`)、同じ採点を SVG にも当てる。
動き(呼吸・揺れ・跳ね・揺れ・まばたき・目の動き)は、`gui/src/pose.ts`(姿勢の層、設計は `docs/pose-layer.md`)が作る。
`output/character.riv` は、Rive のエディタで開くための形として残してある(画面では使わない。無料プランのため透かしが付く)。
下の「受け口」は、`.riv` の中の仕組みの記録。数値(揺れ幅、周期など)は pose.ts と同じ値にしてある。

## 動かすための受け口(ビューモデル)
`.riv` は、GUI の値を受け取る `Character` ビューモデルを持つ(状態機械 `State Machine 1`)。
- `shaking`(真偽): 偽=呼吸(ふわふわ浮く。影は体が上がると小さくなる)、真=小刻みな揺れ。`happy` が 0.5 を超えると、呼吸から1回だけ2度はねる(揺れている間ははねない)
- `eyeX`, `eyeY`: 目の位置のずれ(絵の座標)/ `eyeOpen`: 目の縦の開き(0〜1)
- `worryL`, `worryR`: 目の傾き(ラジアン、左右で逆向き)/ `happy`(喜びの弧の目の濃さ)と `eyeVis`(通常の目の濃さ。GUI が 1−happy を渡す)
絵を作り直すときは `sh scripts/build.sh`(作成・採点・テスト・GUI へのコピーまで。採点が通らないと止まる)。
ドリルは巻きごと(Coil01 > Coil02 > Coil03、入れ子)に分かれていて、根もと側が揺れると先がついてくる。区切りは模様を横切らない高さ(`COIL_Y`)。
GUI 側の変換は `gui/src/RiveCharacter.tsx`。`gui/public/character.riv` は `output/character.riv` のコピー(作り直したら、コピーし直す)。

## README の絵(docs/images/)
`ojousama.svg`(静止)、`ojousama.png`(2048px・背景透明)、`ojousama-idle.svg`(動く絵)は、`node character/scripts/export_animated_svg.mjs` が作る。
`gui/src/pose.ts` の姿勢エンジンを台本どおり動かし、各部品の動きを CSS の `@keyframes` にして 1 枚の SVG に入れる(背景は透明、拡大しても粗くならない、JavaScript なし)。画面が描く SVG の構造は `output/character-full.svg`(ブラウザで `svg.character` を書き出したもの。絵を変えたら取り直す)。
    node character/scripts/export_animated_svg.mjs docs/images/ojousama-idle.svg "56 56 906 906"
    node character/scripts/export_animated_svg.mjs docs/images/ojousama.svg "56 56 906 906" --static=0.5 && rsvg-convert -w 2048 docs/images/ojousama.svg -o docs/images/ojousama.png
