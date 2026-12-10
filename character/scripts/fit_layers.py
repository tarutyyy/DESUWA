"""重ねる方式の髪(完全な形を奥から手前へ重ねる)を、見本の見えている部分に合わせて当てはめる。
縦ロール(左右)の、各巻きの「明るい面」と「濃い影の帯」を、隠れた部分も含めた完全な楕円として求め、
先端のうずまきを、楕円 + 三角のかぎで求める。結果は design/layers.json。
使い方: .venv/bin/python scripts/fit_layers.py  (数分かかる)"""
import json, sys, numpy as np, cv2
from scipy.optimize import minimize
import labelfix; lbl=labelfix.load()           # 0 背景 / 1 髪 / 2 目 / 3 濃い影 / 4 肌 / 5 中間 / 6 地面の影
H=lbl.shape[0]; yy,xx=np.mgrid[:H,:H]
head=(xx-505.1)**2+(yy-529.6)**2<=266.0**2   # 頭の髪(土台)の円。この中は、手前の髪が隠すので、巻きの採点には使わない
SS=2                                          # 描画の細かさ(2倍で描いて縮める)
X0,X1,Y0,Y1=40,340,300,880                    # 左の巻きの範囲
def target(side):
    T=lbl.copy()
    if side=='R': T=T[:,::-1]                  # 右は鏡に映して、左として当てはめる(軸は x=509.5)
    T=np.where(np.isin(T,[1,5]),1,T)           # 中間色は明るい面に含める
    return T[Y0:Y1,X0:X1]
DR=lambda n:cv2.imread(f'reference/masks/{n}.png',0)>0
def dark_in_drill(side):
    """頭の円の内側にある、巻きの濃い影の画素。前髪に穴を開けて、影の帯が透けて見える所(帯が描く)"""
    m=DR('LeftDrill') if side=='L' else DR('RightDrill')
    n,cc=cv2.connectedComponents((lbl==3).astype(np.uint8),connectivity=8)
    hit=np.unique(cc[m&(lbl==3)]); hit=hit[hit>0]
    d=np.isin(cc,hit)&head          # 巻きの影とつながっている影のうち、頭の円の中の部分
    return d if side=='L' else d[:,::-1]
def valid(side):
    h=head if side=='L' else head[:,::-1]
    v=(~h)&np.isin(lbl if side=='L' else lbl[:,::-1],[0,1,3,5])
    v=v|dark_in_drill(side)
    return v[Y0:Y1,X0:X1]
def paint(shapes):
    """shapes=[(色, 種類, 値)] を奥から手前へ重ねて、ラベルの絵にする"""
    W,Hh=(X1-X0)*SS,(Y1-Y0)*SS; im=np.zeros((Hh,W),np.uint8)
    for col,kind,v in shapes:
        if kind=='e':
            cx,cy,rx,ry,th=v
            cv2.ellipse(im,(int(round((cx-X0)*SS*16)),int(round((cy-Y0)*SS*16))),(int(max(1,rx*SS*16)),int(max(1,ry*SS*16))),th,0,360,col,-1,cv2.LINE_8,4)
        else:
            pts=np.array([[(x-X0)*SS*16,(y-Y0)*SS*16] for x,y in np.array(v).reshape(-1,2)],np.int32)
            cv2.fillPoly(im,[pts],col,cv2.LINE_8,4)
    return im[::SS,::SS]
# 種(1024 座標)。見本の絵から読み取った、おおよその楕円と、先端のかぎ
SEED=dict(
  L1=[181,445,96,94,0],  D1=[176,510,96,49,-10],
  L2=[192,608,86,75,0],  D2=[181,645,82,37,-14],
  L3=[203,706,80,59,0],  D3=[220,747,51,29,-25],
  TIP=[215,790,38,38,0], HOOK=[190,805, 210,830, 178,835])
ORDER=[('L1',1,'e'),('D1',3,'e'),('L2',1,'e'),('D2',3,'e'),('TIP',1,'e'),('L3',1,'e'),('D3',3,'e'),('HOOK',1,'p')]
def build(P): return [(c,k,P[n]) for n,c,k in ORDER]
def fit(side):
    T=target(side); V=valid(side); DKm=dark_in_drill(side)[Y0:Y1,X0:X1]
    P={k:list(map(float,v)) for k,v in SEED.items()}
    if side=='R': pass                          # 鏡に映した絵で、左として当てはめるので、種は同じ
    names=[n for n,_,_ in ORDER]
    def loss(): 
        m=paint(build(P)); e=(m!=T); return float((e&V).sum()+4*(e&DKm).sum())   # 前髪の穴から見える影の画素は、重く見る
    best=loss(); print(side,'start',best,flush=True)
    for rnd in range(6):
        for n in names:
            x0=np.array(P[n],float)
            sc=np.array([4,4,4,4,6] if len(x0)==5 else [4]*6,float)   # 動かす幅の目安
            def f(z):
                P[n]=list(x0+z*sc); return loss()
            r=minimize(f,np.zeros(len(x0)),method='Powell',options=dict(xtol=1e-2,ftol=1e-4,maxiter=4))
            P[n]=list(x0+r.x*sc); l=f(r.x)
            if l>best+1e-6: P[n]=list(x0); l=best   # 悪くなったら戻す
            best=min(best,l)
        print(side,'round',rnd,best,flush=True)
    return P,best,T,V
def main():
    out={}
    for side in ('L','R'):
        P,b,T,V=fit(side); out[side]=P
        m=paint(build(P)); err=((m!=T)&V)
        print(side,'mismatch px',int(err.sum()),'of',int(V.sum()))
        # 確認用: 見本(左)/ 当てはめ(中)/ 違い(右)
        pal=np.array([[255,255,255],[253,221,135],[0,0,0],[212,164,70],[250,235,225],[239,192,94],[200,200,200]],np.uint8)
        a=pal[T]; bb=pal[m]; c=np.where(err[...,None],np.array([230,30,90],np.uint8),pal[T]//2+127)
        cv2.imwrite(f'/tmp/fit_{side}.png',cv2.cvtColor(np.hstack([a,bb,c.astype(np.uint8)]),cv2.COLOR_RGB2BGR))
    json.dump(out,open('design/layers.json','w'),indent=1)
    # 先端のうずまき: 他の面(明るい面・影の帯)で説明のつかない、残りの明るい画素から、本体の1つの塊を取る。
    # 右は鏡に映した座標で求めたので、元の向きに戻して保存する(design/tip_L.npy, tip_R.npy は 1024 四方のマスク)
    for side in ('L','R'):
        T=target(side); V=valid(side); P=out[side]
        body=paint([(c,k,P[n]) for n,c,k in ORDER if n not in ('TIP','HOOK')])
        resid=((T==1)&(body==0)&V).astype(np.uint8)
        resid[:300]=0                                   # 先端は、下の方だけ(上は、前髪の端などが混ざる)
        n,cc,st,_=cv2.connectedComponentsWithStats(resid)
        big=1+int(np.argmax(st[1:,cv2.CC_STAT_AREA])); tip=(cc==big)
        full=np.zeros((H,H),bool); full[Y0:Y1,X0:X1]=tip
        if side=='R': full=full[:,::-1]
        np.save(f'design/tip_{side}.npy',full); print(side,'tip px',int(tip.sum()))

def model_full(side):
    """当てはめた形を、1024 四方・元の向きのラベル絵にする(巻きの範囲の外は 0)"""
    P=json.load(open('design/layers.json'))[side]
    m=paint(build({k:list(v) for k,v in P.items()}))
    full=np.zeros((H,H),np.uint8); full[Y0:Y1,X0:X1]=m
    return full if side=='L' else full[:,::-1]
def layer_masks(side):
    """各レイヤーの形(1024 四方・元の向きのマスク)。
    見える部分は、見本の絵そのもの(見本の各画素を、いちばん近い楕円のレイヤーへ割り振る)。
    隠れる部分(手前のレイヤーや、前髪の下)は、当てはめた楕円で延ばす。"""
    P=json.load(open('design/layers.json'))[side]
    T=target(side); V=valid(side)
    X,Y=np.meshgrid(np.arange(X0,X1),np.arange(Y0,Y1))
    def dist(n):
        cx,cy,rx,ry,th=P[n]; a=np.radians(th); dx=X-cx; dy=Y-cy
        return ((dx*np.cos(a)+dy*np.sin(a))/rx)**2+((-dx*np.sin(a)+dy*np.cos(a))/ry)**2
    tipfull=np.load(f'design/tip_{side}.npy'); tipfull=tipfull if side=='L' else tipfull[:,::-1]
    tip=tipfull[Y0:Y1,X0:X1]
    LS=['L1','L2','L3']; DS=['D1','D2','D3']
    dl=np.stack([dist(n) for n in LS]); dd=np.stack([dist(n) for n in DS])
    own=np.full(T.shape,-1,np.int8)   # 0..2 = L1..L3, 3..5 = D1..D3, 6 = TIP
    light=(T==1)&V; dark=(T==3)&V
    # まず、当てはめた形の重なり(奥→手前)で、その画素が属するレイヤーを決める。色が合っていれば、それを採用
    ids=paint([(i+1,k,P[n]) for i,(n,c,k) in enumerate(ORDER)])
    nm2own={'L1':0,'L2':1,'L3':2,'D1':3,'D2':4,'D3':5,'TIP':6,'HOOK':6}
    id2own=np.full(len(ORDER)+1,-1,np.int8)
    for i,(n,c,k) in enumerate(ORDER): id2own[i+1]=nm2own[n]
    mo=id2own[ids]; mcls=np.where(mo>=3,3,np.where(mo>=0,1,0)); mcls[mo==6]=1
    ok_l=light&(mcls==1)&(mo!=6); ok_d=dark&(mcls==3)
    own[ok_l]=mo[ok_l]; own[ok_d]=mo[ok_d]
    # 色が合わない画素は、いちばん近い(色の合う)楕円のレイヤーへ
    bl=light&~ok_l; bd=dark&~ok_d
    own[bl]=np.argmin(dl,0)[bl]; own[bd]=3+np.argmin(dd,0)[bd]
    own[tip&V&(T==1)]=6
    ID={'L1':0,'L2':1,'L3':2,'D1':3,'D2':4,'D3':5,'TIP':6}
    order=['L1','D1','L2','D2','TIP','L3','D3']             # 奥 → 手前
    headroi=((head if side=='L' else head[:,::-1])[Y0:Y1,X0:X1])&(T!=0)   # 頭の円の中でも、見本が背景の所へは延ばさない(縁に、余分な出っ張りが出る)
    vis={n:(own==ID[n]) for n in order}
    # 色の境目の割り振りで出る、幅 1〜2px の細いトゲを削る(境目の、小さな「歯」の元)
    k3=cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(3,3))
    vis={n:cv2.morphologyEx(m.astype(np.uint8),cv2.MORPH_OPEN,k3)>0 for n,m in vis.items()}
    # 削って空いた画素(境目の 1px の筋など)は、いちばん近いレイヤーに入れ直す(背景色の切れ込みにしない)
    from scipy import ndimage as ndi
    ownmap=np.full(T.shape,-1,np.int8)
    for n,m in vis.items(): ownmap[m]=ID[n]
    gap=((T==1)|(T==3))&V&(ownmap<0)
    if gap.any():
        ii=ndi.distance_transform_edt(ownmap<0,return_distances=False,return_indices=True)
        ownmap[gap]=ownmap[ii[0][gap],ii[1][gap]]
        pass
    # レイヤー同士の境目の、小さな段・トゲ(割り振りのばらつき)を、多数決でならす
    mm=cv2.medianBlur((ownmap+1).astype(np.uint8),5)
    upd=(ownmap>=0)&(mm>0)&(mm!=ownmap+1)
    ownmap[upd]=mm[upd]-1
    vis={n:(ownmap==ID[n]) for n in vis}
    out={}
    for k,n in enumerate(order):
        front=np.zeros(T.shape,bool)
        for m in order[k+1:]: front|=vis[m]
        if n=='TIP': ext=(cv2.dilate(vis[n].astype(np.uint8),np.ones((25,25)))>0)&(front|(dist('L3')<=1))
        elif n.startswith('D'):  # 影の帯の隠れる部分は、控えめに(傾いたとき、輪郭の外へ濃い色がはみ出さない)
            ext=(dist(n)<=1.15)&~(cv2.dilate((T==0).astype(np.uint8),np.ones((15,15)))>0)
        else: ext=dist(n)<=1.45     # 隠れる部分は、楕円より少し広めに延ばす(手前が傾いたとき、後ろに隙間が出ない)
        if n.startswith('L') or n=='TIP':    # 明るい面が、濃い影の縁から、背景側へはみ出さない(影の縁に、薄い色の細い線が出る)
            ext&=~((cv2.dilate((T==0).astype(np.uint8),np.ones((5,5)))>0)&(vis['D1']|vis['D2']|vis['D3']))
        m=vis[n]|(ext&(front|headroi))
        full=np.zeros((H,H),bool); full[Y0:Y1,X0:X1]=m
        out[n]=full if side=='L' else full[:,::-1]
    return out
def radial_smooth(M,c,E,harm=8,last=False):
    """塊を、中心からの半径 r(θ) で表し、低い周波数(harm 次まで)だけ残す。楕円に近い、なめらかな1つの塊になる(こぶ・とげが出ない)"""
    cx,cy=c; cx+=0.5; cy+=0.5; N=360
    th=np.linspace(0,2*np.pi,N,endpoint=False); rs=np.arange(0,400,0.5)
    X=np.clip((cx+np.outer(np.cos(th),rs)).round().astype(int),0,H-1); Y=np.clip((cy+np.outer(np.sin(th),rs)).round().astype(int),0,H-1)
    hit=M[Y,X]; rad=np.zeros(N)
    for i in range(N):
        if last:
            k=np.nonzero(hit[i])[0]; rad[i]=rs[k[-1]] if len(k) else 0; continue
        k=np.nonzero(~hit[i])[0]; rad[i]=rs[k[0]-1] if len(k) and k[0]>0 else (rs[-1] if not len(k) else 0)
    F=np.fft.rfft(rad); F[harm+1:]=0; r=np.fft.irfft(F,N)
    pts=np.stack([cx+r*np.cos(th),cy+r*np.sin(th)],1)
    im=np.zeros((H*4,H*4),np.uint8); cv2.fillPoly(im,[np.round(pts*4*16).astype(np.int32)],1,cv2.LINE_8,4)
    return cv2.resize(im.astype(np.float32),(H,H),interpolation=cv2.INTER_AREA)>=0.5
def semantic_masks(side):
    """意味の通った、完全なパーツ: 明るい面 L1〜L3、濃い影の帯 D1〜D3、先端 TIP(楕円+かぎ)。
    当てはめた楕円(または多角形)そのまま。他のパーツで切り取らない(隠れる所も含む完全な形)。
    1024 四方・元の向き。見本の画素へは合わせない(見た目の辻褄あわせをしない)。"""
    P=json.load(open('design/layers.json'))[side]; K=4
    out={}
    def one(kind,v):
        im=np.zeros((H*K,H*K),np.uint8)
        if kind=='e':
            cx,cy,rx,ry,th=v
            cv2.ellipse(im,(int(round((cx+0.5)*K*16)),int(round((cy+0.5)*K*16))),(int(rx*K*16),int(ry*K*16)),th,0,360,1,-1,cv2.LINE_8,4)
        else:
            pts=np.array([[(x+0.5)*K*16,(y+0.5)*K*16] for x,y in np.array(v).reshape(-1,2)],np.int32)
            cv2.fillPoly(im,[pts],1,cv2.LINE_8,4)
        return im
    for n in ('L1','L2','L3','D1','D2','D3'): out[n]=one('e',P[n])
    out['TIP']=(one('e',P['TIP'])|one('p',P['HOOK']))
    # 楕円からの、小さな補正: 見本の見える部分で、楕円が届かない所(楕円から 9px 以内)だけを足し、全体をなめらかにならす。
    # 各パーツは、楕円を土台にした1つの塊のまま(別の役割の画素を混ぜない)
    PIX=layer_masks(side)
    for n in out:
        E=cv2.resize(out[n].astype(np.float32),(H,H),interpolation=cv2.INTER_AREA)>=0.5
        if side=='R': E=E[:,::-1]
        near=cv2.dilate(E.astype(np.uint8),cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(19,19)))>0
        add=PIX[n]&near&~E if n in PIX else np.zeros_like(E)
        M0=E|add
        if n.startswith('D'):
            m=radial_smooth(M0,P[n][:2] if side=='L' else (1023-P[n][0],P[n][1]),E,harm=7,last=True)   # 影の帯: 低い周波数だけ(波打たない)
        elif n=='TIP':
            m=cv2.GaussianBlur(M0.astype(np.float32),(0,0),2.0)>=0.5
        else:
            m=radial_smooth(M0,P[n][:2] if side=='L' else (1023-P[n][0],P[n][1]),E)
        out[n]=(m if side=='L' else m[:,::-1]).astype(np.uint8)
        out[n]=np.kron(out[n],np.ones((K,K),np.uint8))
    for n in out:
        m=cv2.resize(out[n].astype(np.float32),(H,H),interpolation=cv2.INTER_AREA)>=0.5
        if side=='R': m=m[:,::-1]
        out[n]=m
    return out
if __name__=='__main__': main()
