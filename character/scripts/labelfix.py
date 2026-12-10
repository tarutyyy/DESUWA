"""見本の色分け(design/labels.npy)の、境目の細い筋の誤認識を直す。
濃い影と明るい面の境目の、にじんだ 1px の筋が、「背景(0)」と誤認識されることがある。
画像の外とつながっていない、小さな「背景」の塊は、筋とみなして、いちばん近い色で埋める。"""
import numpy as np, cv2
from scipy import ndimage as ndi
def load(path='design/labels.npy',max_area=250):
    lbl=np.load(path).copy()
    z=(lbl==0).astype(np.uint8)
    n,cc,st,_=cv2.connectedComponentsWithStats(z,connectivity=4)
    H,W=lbl.shape; fill=np.zeros_like(z,bool)
    for i in range(1,n):
        x,y,w,h,a=st[i]
        touches=x==0 or y==0 or x+w==W or y+h==H
        if not touches and a<=max_area: fill|=(cc==i)
    if fill.any():
        idx=ndi.distance_transform_edt(~(lbl!=0)|fill,return_distances=False,return_indices=True)
        # 埋める画素へ、いちばん近い「背景でない」画素の色を入れる
        src=ndi.distance_transform_edt(lbl==0,return_distances=False,return_indices=True)
        lbl[fill]=lbl[src[0][fill],src[1][fill]]
    return lbl
