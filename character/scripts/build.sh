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
cp output/character.riv ../gui/public/character.riv
echo "OK: 採点を通過。gui/public/character.riv を更新した"
