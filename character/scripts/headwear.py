"""カチューシャとリボンを、新しい見本(reference/original_v2.png)から取り出し、
既存の絵(character.svg / characterArt.ts)に重ねる部品として gui/src/headwearArt.ts へ書き出す。
髪や体は作り直さない。新旧の見本は、目の位置(中心と間隔)で位置と大きさを合わせる。
使い方: character/ で  .venv/bin/python scripts/headwear.py
"""
import json, numpy as np, cv2
from PIL import Image
im = np.array(Image.open('reference/original_v2.png').convert('RGB')).astype(int)
H, W, _ = im.shape
# 新しい見本(1254) → 参照・絵の座標(1024)。目の中心(新 627.45,778.05 → 絵 510.22,576.07)と、目の間隔(新 261.9 → 絵 183.6)で合わせる
E_NEW = (627.45, 778.05); E_ART = (510.22, 576.07); K = 183.6 / 261.9
def T(x, y): return ((x - E_NEW[0]) * K + E_ART[0], (y - E_NEW[1]) * K + E_ART[1])

# --- 輪郭取り: 4倍に拡大 → 色の近さで分類 → ぼかして 0.5 で切る(サブピクセル)→ 角だけ残して、なめらかなベジェ曲線にする ---
from skimage.measure import find_contours
from skimage.color import rgb2lab
UP = 4
_names = ['dark', 'light', 'pearl', 'skin', 'hair1', 'hair2', 'hair3', 'bg', 'eye']
PAL = {  # 見本に出てくる色(これとの近さで、どの面かを決める)
    'dark': (131, 14, 44), 'light': (177, 24, 60), 'pearl': (253, 248, 238), 'skin': (251, 236, 230),
    'hair1': (252, 219, 144), 'hair2': (234, 190, 102), 'hair3': (207, 164, 80), 'bg': (255, 255, 255), 'eye': (37, 37, 35)}
_labs = rgb2lab(np.array([PAL[n] for n in _names], np.float32)[None, :, :] / 255.)[0].astype(np.float32)
# メモリを食うので、リボンとカチューシャのある帯(新しい見本の y 250〜650)だけを 4 倍にして分類する
Y0, Y1 = 250, 650
_src = Image.open('reference/original_v2.png').convert('RGB').crop((0, Y0, W, Y1)).resize((W * UP, (Y1 - Y0) * UP), Image.BICUBIC)
_crop = np.array(_src)
_cls = np.full((H * UP, W * UP), _names.index('bg'), np.uint8)
for r0 in range(0, _crop.shape[0], 200):
    lab = rgb2lab(_crop[r0:r0 + 200] / 255.).astype(np.float32)
    d = ((lab[:, :, None, :] - _labs[None, None]) ** 2).sum(-1)
    _cls[Y0 * UP + r0: Y0 * UP + r0 + lab.shape[0]] = np.argmin(d, axis=2)
def cls(*names): return np.isin(_cls, [_names.index(n) for n in names])
def inzone(c, r):  # 4倍の座標で、円の内側
    m = np.zeros((H * UP, W * UP), bool)
    cv2.circle(m.view(np.uint8), (int(round(c[0] * UP)), int(round(c[1] * UP))), int(round(r * UP)), 1, -1)
    return m

def contours(mask, sigma=2.0):
    m = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), sigma)
    out = []
    for c in find_contours(np.pad(m, 1), 0.5):
        c = c[:, ::-1] - 1  # (x, y)、4倍の座標
        if len(c) < 20 or cv2.contourArea(c.astype(np.float32)) < 200: continue
        out.append(c / UP)  # 新しい見本の座標へ
    return out

def bezier(c, eps=0.7, corner_deg=38):
    """閉じた点列 → 角は角のまま、他はなめらかにつなぐ三次ベジェ(Catmull-Rom)。"""
    pts = cv2.approxPolyDP(c.astype(np.float32).reshape(-1, 1, 2), eps, True)[:, 0, :].astype(float)
    if np.allclose(pts[0], pts[-1]): pts = pts[:-1]
    n = len(pts)
    if n < 3: return None
    corner = []
    for i in range(n):
        u = pts[i] - pts[i - 1]; v = pts[(i + 1) % n] - pts[i]
        ang = np.degrees(np.arccos(np.clip(np.dot(u, v) / (np.linalg.norm(u) * np.linalg.norm(v) + 1e-9), -1, 1)))
        corner.append(ang > corner_deg)
    segs = []
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        pa, nb = pts[i - 1], pts[(i + 2) % n]
        c1 = a + ((b - a) / 3 if corner[i] else (b - pa) / 6)
        c2 = b - ((b - a) / 3 if corner[(i + 1) % n] else (nb - a) / 6)
        segs.append((c1, c2, b))
    return pts[0], segs

def path(cs, origin):
    d = ''
    f = lambda p: '%.1f %.1f' % ((T(*p)[0] - origin[0]), (T(*p)[1] - origin[1]))
    for c in cs:
        r = bezier(c)
        if r is None: continue
        p0, segs = r
        d += 'M' + f(p0) + ''.join('C' + f(c1) + ' ' + f(c2) + ' ' + f(b) for c1, c2, b in segs) + 'Z'
    return d

DARK = cls('dark'); LIGHT = cls('light')
PEARLC = [(300, 487), (950, 487)]
yy, xx = np.mgrid[:H, :W]
def dist(c): return np.hypot(xx - c[0], yy - c[1])

def shape(name, d, fill, evenodd=False):
    s = {"t": "shape", "name": name, "x": 0.0, "y": 0.0, "d": d, "fill": fill}
    if evenodd: s["evenodd"] = True
    return s

nodes = {}
f1 = lambda p: '%.1f %.1f' % T(*p)

# --- カチューシャ: 帯の円弧。ahoge に隠れる中央も含め、円弧(極座標)で一続きに作る。両端は玉の位置まで ---
band = DARK & ~inzone(PEARLC[0], 110) & ~inzone(PEARLC[1], 110)
n, lab, st, _ = cv2.connectedComponentsWithStats(band.astype(np.uint8))
keep = np.zeros_like(band)
for i in range(1, n):
    if st[i, 4] > 3000 * UP * UP: keep |= lab == i
ys, xs = np.nonzero(keep); xs = xs / UP; ys = ys / UP
A = np.c_[2 * xs, 2 * ys, np.ones(len(xs))]; b = xs ** 2 + ys ** 2  # 中心線に円を当てる(最小二乗)
cx, cy, c0 = np.linalg.lstsq(A, b, rcond=None)[0]; R0 = np.sqrt(c0 + cx ** 2 + cy ** 2)
th = np.arctan2(ys - cy, xs - cx); r = np.hypot(xs - cx, ys - cy)
print('band circle', round(cx, 1), round(cy, 1), round(R0, 1), 'theta', round(np.degrees(th.min())), round(np.degrees(th.max())))
bins = np.linspace(th.min(), th.max(), 40); idx = np.digitize(th, bins)
T0, RI, RO = [], [], []
for i in range(1, len(bins)):
    s = idx == i
    if s.sum() > 20: T0.append(th[s].mean()); RI.append(np.percentile(r[s], 2)); RO.append(np.percentile(r[s], 98))
cin = np.polyfit(T0, RI, 2); cout = np.polyfit(T0, RO, 2)  # 2次(ゆるい曲がりだけ)。縁のがたつきを拾わない
tl = np.arctan2(PEARLC[0][1] - cy, PEARLC[0][0] - cx); tr = np.arctan2(PEARLC[1][1] - cy, PEARLC[1][0] - cx)
ths = np.linspace(tl, tr, 160)
ri = np.polyval(cin, ths) - 4; ro = np.polyval(cout, ths)  # 内側を少し広げる: 髪の縁の下にもぐらせ、髪との間に背景の細い線が出ないようにする
outer = [(cx + ro[i] * np.cos(ths[i]), cy + ro[i] * np.sin(ths[i])) for i in range(len(ths))]
inner = [(cx + ri[i] * np.cos(ths[i]), cy + ri[i] * np.sin(ths[i])) for i in range(len(ths))][::-1]
ring = np.array(outer + inner)
r_ = bezier(ring, eps=0.05, corner_deg=60)
d = 'M' + f1(r_[0]) + ''.join('C' + f1(c1) + ' ' + f1(c2) + ' ' + f1(b) for c1, c2, b in r_[1]) + 'Z'
nodes['Headband'] = {"t": "node", "name": "Headband", "x": 0.0, "y": 0.0, "children": [shape('Band', d, '#830E2C')]}
# 帯の通り道(リボンの土台から、帯の部分を除く。帯は上の円弧で描くので、継ぎ目が出ない)
corridor = np.zeros((H * UP, W * UP), np.uint8)
cv2.fillPoly(corridor, [np.round(ring * UP).astype(np.int32)], 1)
corridor = cv2.dilate(corridor, np.ones((17, 17), np.uint8)).astype(bool)

# --- リボン ---
for side, pc in zip(['Left', 'Right'], PEARLC):
    zone = inzone(pc, 135)
    # 玉: 中心の近くの、赤でない丸。位置と半径は、面積から求める
    pm = inzone(pc, 34) & ~(DARK | LIGHT)
    ys, xs = np.nonzero(pm); pcx, pcy = xs.mean() / UP, ys.mean() / UP; pr = np.sqrt(pm.sum() / np.pi) / UP
    org = T(pcx, pcy)
    rr = pr * K
    base = ((DARK | LIGHT) & zone & ~(corridor & ~inzone((pcx, pcy), pr + 10))) | inzone((pcx, pcy), pr + 2)  # 玉の下も、土台で埋める
    base = cv2.morphologyEx(base.astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))).astype(bool)  # 色の境目の細いすき間を埋める
    kids = [
        shape('Pearl', f'M{-rr:.1f} 0A{rr:.1f} {rr:.1f} 0 1 0 {rr:.1f} 0A{rr:.1f} {rr:.1f} 0 1 0 {-rr:.1f} 0Z', '#FDF8EE'),
        shape('Light', path(contours(LIGHT & zone), org), '#B1183C', True),
        shape('Base', path(contours(base), org), '#830E2C', True),
    ]
    nodes['Ribbon' + side] = {"t": "node", "name": 'Ribbon' + side, "x": round(org[0], 1), "y": round(org[1], 1), "children": kids}
    print(side, 'pearl', round(pcx, 1), round(pcy, 1), 'r', round(pr, 1), '->', [round(float(v), 1) for v in org])

ts = '// 自動生成: character/scripts/headwear.py(手で直さない)。カチューシャとリボン。座標は絵(1024四方)。\n'
ts += 'import type { ArtNode } from "./characterArt.ts";\n'
ts += 'export const HEADWEAR = ' + json.dumps(nodes, ensure_ascii=False, separators=(',', ':')) + ' as unknown as Record<"Headband" | "RibbonLeft" | "RibbonRight", ArtNode>;\n'
open('../gui/src/headwearArt.ts', 'w').write(ts)
print('wrote', len(ts), 'bytes')
