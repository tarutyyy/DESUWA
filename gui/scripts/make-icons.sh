#!/usr/bin/env bash
# お嬢様の絵(character/output/character.svg)から、サイトのアイコンと README の絵を作る。
# 要るもの: rsvg-convert, ImageMagick(magick)。絵を描き直したら、これを実行して、できたファイルをコミットする。
#   gui/public/favicon.svg, favicon-32.png   ブラウザのタブ用(背景なし)
#   gui/public/apple-touch-icon.png (180), icon-512.png   ホーム画面用(紺色の背景つき。manifest.webmanifest と同じ色)
#   docs/images/ojousama.png   README 用(背景なし)
set -euo pipefail
cd "$(dirname "$0")/../.."
SRC=character/output/character.svg
BG='#2a2d3f'
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# 床の影(GroundShadow)を除き、髪と顔がちょうど入る正方形に切り出す
python3 - "$SRC" "$TMP/face.svg" <<'PY'
import re, sys
s = open(sys.argv[1], encoding="utf-8").read()
s = re.sub(r'<ellipse id="GroundShadow"[^>]*/>', "", s, count=1)
s = re.sub(r'viewBox="[^"]*" width="1024" height="1024"', 'viewBox="70 30 880 880" width="880" height="880"', s, count=1)
open(sys.argv[2], "w", encoding="utf-8").write(s)
PY

cp "$TMP/face.svg" gui/public/favicon.svg
rsvg-convert -w 32 -h 32 "$TMP/face.svg" -o gui/public/favicon-32.png

icon() { # <一辺> <出力>  背景の上に、一辺の 76% の大きさで置く
  local size=$1 out=$2 inner=$(( $1 * 76 / 100 ))
  rsvg-convert -w "$inner" -h "$inner" "$TMP/face.svg" -o "$TMP/inner.png"
  magick -size "${size}x${size}" "xc:$BG" "$TMP/inner.png" -gravity center -composite "$out"
}
icon 180 gui/public/apple-touch-icon.png
icon 512 gui/public/icon-512.png

mkdir -p docs/images
rsvg-convert -w 640 -h 640 "$TMP/face.svg" -o docs/images/ojousama.png
echo "できました"
