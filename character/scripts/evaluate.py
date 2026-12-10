"""Independent evaluator. usage: evaluate.py candidate.png [--out metrics.json]
Both images: 1024x1024 sRGB RGBA/RGB composited on white. Masks fixed in reference/masks.
- Candidate foreground mask: pixel differs from white (min channel < 247) AND not ground shadow
  region of its own (shadow = neutral gray: |R-G|,|G-B|<6 and 200<=lum<=240).
- IoU: candidate part mask = candidate fg pixels whose own colour class matches the part, evaluated
  against the FIXED reference mask (no candidate re-alignment).
- SSIM: skimage structural_similarity (win 7, channel_axis=2, data_range 255) full map, averaged
  over the fixed reference mask only.
- Palette: for each reference palette colour (k-means centroids) mean CIEDE2000 between the ref
  colour and the median candidate colour sampled over that colour's reference pixels.
"""
import sys, json, hashlib, numpy as np, cv2
from PIL import Image
from skimage.metrics import structural_similarity as ssim
from skimage.color import rgb2lab, deltaE_ciede2000
M='reference/masks/'
def load_rgb(p):
    im=Image.open(p).convert('RGBA'); bg=Image.new('RGBA',im.size,(255,255,255,255))
    bg.alpha_composite(im); return np.array(bg.convert('RGB'))
def mask(n): return cv2.imread(M+n+'.png',0)>0
def iou(a,b): u=(a|b).sum(); return float((a&b).sum()/u) if u else 1.0
def cand_masks(im):
    f=im.astype(int); mn=f.min(1) if False else f.min(2)
    nonwhite=mn<247
    neutral=(abs(f[...,0]-f[...,1])<6)&(abs(f[...,1]-f[...,2])<6)
    lum=f.mean(2)
    shadow=nonwhite&neutral&(lum>=200)&(lum<=240)
    fg=nonwhite&~shadow
    return fg,shadow
def centroid(m):
    ys,xs=np.nonzero(m); return (xs.mean(),ys.mean()) if len(xs) else (np.nan,np.nan)
def evaluate(cand_path,ref_path='reference/reference.png'):
    ref=load_rgb(ref_path); cand=load_rgb(cand_path)
    assert cand.shape==ref.shape==(1024,1024,3),cand.shape
    cfg,csh=cand_masks(cand)
    r={}
    r['character_silhouette_iou']=iou(cfg,mask('CharacterSilhouette'))
    r['ground_shadow_iou']=iou(csh,mask('GroundShadow'))
    eye=(f:=cand.astype(int)).max(2)<70
    for side,n in (('left','LeftEye'),('right','RightEye')):
        rm=mask(n); region=cv2.dilate(rm.astype(np.uint8),np.ones((41,41)))>0
        cm=eye&region
        r[f'{side}_eye_iou']=iou(cm,rm)
        cx,cy=centroid(cm); rx,ry=centroid(rm)
        r[f'{side}_eye_center_err']=float(np.hypot(cx-rx,cy-ry)) if cm.any() else 1e9
    r['eye_center_err_px']=max(r['left_eye_center_err'],r['right_eye_center_err'])
    r['ahoge_iou']=iou(cfg&mask('Ahoge'),mask('Ahoge'))  # candidate fg inside fixed ahoge region
    _,smap=ssim(ref,cand,win_size=7,channel_axis=2,data_range=255,full=True)
    smap=smap.mean(2)
    for k,n in (('foreground','Foreground'),('bangs','Bangs'),('left_drill','LeftDrill'),('right_drill','RightDrill')):
        r[f'{k}_ssim']=float(smap[mask(n)].mean())
    # palette
    pal=json.load(open('design/palette_raw.json')); lbl=np.load('design/labels.npy')
    ds=[]
    for k,v in pal.items():
        m=(lbl==int(k)); m=cv2.erode(m.astype(np.uint8),np.ones((5,5)))>0
        if not m.any(): continue
        rc=np.median(ref[m],0); cc=np.median(cand[m],0)
        ds.append(float(deltaE_ciede2000(rgb2lab(rc[None,None]/255.),rgb2lab(cc[None,None]/255.))[0,0]))
    r['palette_ciede2000']=float(np.mean(ds))
    r['palette_ciede2000_each']=ds
    return r
def verdict(r,t):
    res={}
    for k,v in t.items():
        if k=='eye_center_err_px_max': res['eye_center_err_px']=r['eye_center_err_px']<=v
        elif k=='palette_ciede2000_max': res['palette_ciede2000']=r['palette_ciede2000']<=v
        else: res[k]=r[k]>=v
    return res
if __name__=='__main__':
    p=sys.argv[1]; out=sys.argv[sys.argv.index('--out')+1] if '--out' in sys.argv else None
    t=json.load(open(sys.argv[sys.argv.index('--thresholds')+1] if '--thresholds' in sys.argv else 'validation/thresholds.json'))
    ref_hash=hashlib.sha256(open('reference/reference.png','rb').read()).hexdigest()
    man=json.load(open('validation/reference_manifest.json'))
    assert man['reference_sha256']==ref_hash,'REFERENCE MODIFIED'
    r=evaluate(p); v=verdict(r,t); r['pass']=v; r['all_pass']=all(v.values())
    s=json.dumps(r,indent=1,ensure_ascii=False); print(s)
    if out: open(out,'w').write(s)
    sys.exit(0 if r['all_pass'] else 1)
