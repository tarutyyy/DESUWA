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
