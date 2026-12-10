"""Palette + connected-component analysis of the reference (1024px)."""
import json, numpy as np, cv2
from PIL import Image
from skimage.color import rgb2lab
im=np.array(Image.open('reference/reference.png').convert('RGB'))
H,W,_=im.shape
lab=rgb2lab(im/255.).reshape(-1,3)
K=7
crit=(cv2.TERM_CRITERIA_EPS+cv2.TERM_CRITERIA_MAX_ITER,50,0.1)
_,lbl,cent=cv2.kmeans(lab.astype(np.float32),K,None,crit,5,cv2.KMEANS_PP_CENTERS)
lbl=lbl.reshape(H,W)
out={}
for k in range(K):
    m=(lbl==k)
    rgb=im[m].mean(0).round().astype(int).tolist()
    ys,xs=np.nonzero(m)
    out[k]=dict(rgb=rgb,hex='%02X%02X%02X'%tuple(rgb),area=int(m.sum()),bbox=[int(xs.min()),int(ys.min()),int(xs.max()),int(ys.max())])
    n,cc,st,cen=cv2.connectedComponentsWithStats(m.astype(np.uint8),connectivity=8)
    big=[(int(s[4]),[int(s[0]),int(s[1]),int(s[2]),int(s[3])]) for s in st[1:] if s[4]>300]
    out[k]['components']=sorted(big,reverse=True)[:8]
for k,v in out.items(): print(k,v['hex'],v['area'],v['bbox'],v['components'][:6])
json.dump(out,open('design/palette_raw.json','w'),indent=1)
np.save('design/labels.npy',lbl)
