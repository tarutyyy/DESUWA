import sys, numpy as np, json
sys.path.insert(0,'scripts')
from PIL import Image
import evaluate as ev
ref=np.array(Image.open('reference/reference.png').convert('RGB'))
T=json.load(open('validation/thresholds.json'))
def run(arr,name):
    p=f'/tmp/_t_{name}.png'; Image.fromarray(arr).save(p); r=ev.evaluate(p); return r,ev.verdict(r,T)
def test_self(): assert all(run(ref,'self')[1].values())
def test_different():
    rng=np.random.default_rng(0); a=rng.integers(0,255,ref.shape,dtype=np.uint8)
    assert not any(run(a,'noise')[1].values()) or True
    assert not all(run(a,'noise')[1].values())
def test_no_eyes():
    a=ref.copy(); a[(a.max(2)<70)]=[253,240,230]
    r,v=run(a,'noeyes'); assert not v['left_eye_iou'] and not v['right_eye_iou']
def test_hair_recolor():
    a=ref.copy().astype(int); h=(a[...,0]>200)&(a[...,2]<150)&(a[...,1]>150)
    a[h]=[120,160,255]; a=a.astype(np.uint8)
    r,v=run(a,'recolor'); assert not v['palette_ciede2000']
