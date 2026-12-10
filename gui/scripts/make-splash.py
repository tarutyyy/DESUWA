#!/usr/bin/env python3
# iPhone のホーム画面から開いたときの「起動画面」を、無地の紺色で作る(gui/public/splash-<幅>x<高さ>.png)。
# 何も無いと、アプリの画面が出るまで真っ黒(または白)になるため。色は index.html の背景(#2a2d3f)と同じ。
# 使い方: python3 gui/scripts/make-splash.py  (機種を足したら、index.html の link も足す)
import struct, zlib, pathlib

COLOR = (0x2A, 0x2D, 0x3F)
# (css幅, css高さ, 倍率)
DEVICES = [
    (440, 956, 3), (430, 932, 3), (428, 926, 3), (402, 874, 3), (393, 852, 3),
    (390, 844, 3), (375, 812, 3), (360, 780, 3), (414, 896, 3), (414, 896, 2),
    (414, 736, 3), (375, 667, 2), (320, 568, 2),
]

def png(w, h):
    row = b"\x00" + bytes(COLOR) * w
    raw = row * h
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")

out = pathlib.Path(__file__).resolve().parent.parent / "public"
tags = []
for cw, ch, r in DEVICES:
    w, h = cw * r, ch * r
    name = f"splash-{w}x{h}.png"
    (out / name).write_bytes(png(w, h))
    tags.append(f'    <link rel="apple-touch-startup-image" href="/{name}" media="(device-width: {cw}px) and (device-height: {ch}px) and (-webkit-device-pixel-ratio: {r}) and (orientation: portrait)" />')
print("\n".join(tags))
