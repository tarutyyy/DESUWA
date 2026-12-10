#!/bin/sh
# 絵を作り直して、採点し、GUI へ配る一式。1つでも失敗したら止まる(採点が通らない絵は配らない)。
# 使い方: character/ で  sh scripts/build.sh
set -eu
PY=.venv/bin/python
export PATH="$HOME/.rive/bin:$PATH"
$PY scripts/generate_scene.py
rive rive-project --verify
$PY scripts/render.py output/preview.png
$PY scripts/evaluate.py output/preview.png --out output/metrics.json > /dev/null
(cd rive-project && rive . --publish=local --output-dir=../output)
$PY -m pytest -q tests
# SVG 版: 書き出して、同じ採点を当てる(通らなければ止まる)
$PY scripts/export_svg.py output/character.svg --ts ../gui/src/characterArt.ts
rsvg-convert -w 1024 -h 1024 -b white output/character.svg -o output/preview_svg.png
$PY scripts/evaluate.py output/preview_svg.png --out output/metrics_svg.json > /dev/null
cp output/character.riv ../gui/public/character.riv
echo "OK: 採点を通過(Rive 版・SVG 版)。gui/public/character.riv と gui/src/characterArt.ts を更新した"
