"""髪を、円・半円・台形・三角形だけで組み立てる(参照画像をなぞらない)。
座標は絵(1024四方)の絶対値で書き、各部品の軸(pivot)からの相対に直して、Rive の PointsPath にする。
generate_scene.py から呼ばれる。形を変えるときは、ここの数字だけを直す。"""
import math
K=0.5523  # 円を三次ベジェ4つで近似する定数
def _v(x,y,pivot,i=(0,0),o=(0,0)):
    # i / o = 前後の制御点の、頂点からのずれ(dx,dy)
    def pol(d): return (math.atan2(d[1],d[0]) if (d[0] or d[1]) else 0.0, math.hypot(*d))
    ri,di=pol(i); ro,do=pol(o)
    return f'<CubicDetachedVertex x="{x-pivot[0]:.2f}" y="{y-pivot[1]:.2f}" inRotation="{ri:.4f}" inDistance="{di:.3f}" outRotation="{ro:.4f}" outDistance="{do:.3f}"/>'
def _path(vs,name='Path'): return f'<PointsPath isClosed="true" isClockwise="true" name="{name}">{"".join(vs)}</PointsPath>'
def poly(pts,pivot):  # 多角形(台形・三角形)。角は丸めない
    return _path([_v(x,y,pivot) for x,y in pts])
def ellipse(cx,cy,rx,ry,pivot,deg=0.0):  # 楕円(円は rx=ry)。deg だけ傾ける
    a=math.radians(deg); c,s=math.cos(a),math.sin(a)
    R=lambda dx,dy:(dx*c-dy*s,dx*s+dy*c)
    out=[]
    # 右・下・左・上の4点。(位置, 進行方向, 制御点の長さ)
    for (px,py),(tx,ty),L in (((rx,0),(0,1),K*ry),((0,ry),(-1,0),K*rx),((-rx,0),(0,-1),K*ry),((0,-ry),(1,0),K*rx)):
        x,y=R(px,py); hx,hy=R(tx*L,ty*L)
        out.append(_v(cx+x,cy+y,pivot,(-hx,-hy),(hx,hy)))
    return _path(out)
def sector(cx,cy,r,quad,pivot):
    """円の4分の1(扇形)。quad: 'bl' 左下 / 'br' 右下"""
    sx=-1 if quad=='bl' else 1
    # 中心 → 横の端 → 円弧 → 真下 → 中心
    return _path([_v(cx,cy,pivot),
                  _v(cx+sx*r,cy,pivot,(0,0),(0,K*r)),
                  _v(cx,cy+r,pivot,(sx*K*r,0),(0,0))])
def dome(cx,cy,r,pivot):
    """半円(上半分。底は平ら)"""
    return _path([_v(cx-r,cy,pivot,(0,0),(0,-K*r)),
                  _v(cx,cy-r,pivot,(-K*r,0),(K*r,0)),
                  _v(cx+r,cy,pivot,(0,-K*r),(0,0))])
def shape(name,paths,hexc,pivot=None):
    return f'<Shape x="0" y="0" name="{name}">{"".join(paths)}<Fill fillRule="nonZero" name="Fill"><SolidColor colorValue="FF{hexc}" name="Color"/></Fill></Shape>'

def bowl(cx,cy,r,pivot):
    """半円(下半分。上は平ら)"""
    return _path([_v(cx+r,cy,pivot,(0,0),(0,K*r)),
                  _v(cx,cy+r,pivot,(K*r,0),(-K*r,0)),
                  _v(cx-r,cy,pivot,(0,K*r),(0,0))])

# ---- 円弧でつなぐ図形(三日月・流れる前髪)。点は3つ(始め・途中・終わり)で円弧が決まる ----
def _circle3(p,m,q):
    ax,ay=p; bx,by=m; cx,cy=q
    d=2*(ax*(by-cy)+bx*(cy-ay)+cx*(ay-by))
    ux=((ax*ax+ay*ay)*(by-cy)+(bx*bx+by*by)*(cy-ay)+(cx*cx+cy*cy)*(ay-by))/d
    uy=((ax*ax+ay*ay)*(cx-bx)+(bx*bx+by*by)*(ax-cx)+(cx*cx+cy*cy)*(bx-ax))/d
    return ux,uy,math.hypot(ax-ux,ay-uy)
def run(start,segs,pivot):
    """start=(x,y)。segs=[('L',(x,y)) | ('A',(途中),(終点))]。最後は始点に戻して閉じる"""
    vs=[{'p':start,'i':(0,0),'o':(0,0)}]
    for sg in segs:
        cur=vs[-1]['p']
        if sg[0]=='L': vs.append({'p':sg[1],'i':(0,0),'o':(0,0)}); continue
        if sg[0]=='C':
            c1,c2,q=sg[1],sg[2],sg[3]
            vs[-1]['o']=(c1[0]-cur[0],c1[1]-cur[1]); vs.append({'p':q,'i':(c2[0]-q[0],c2[1]-q[1]),'o':(0,0)}); continue
        m,q=sg[1],sg[2]
        ux,uy,r=_circle3(cur,m,q)
        a0=math.atan2(cur[1]-uy,cur[0]-ux); am=math.atan2(m[1]-uy,m[0]-ux); a1=math.atan2(q[1]-uy,q[0]-ux)
        norm=lambda a:(a-a0)%(2*math.pi)
        sw=norm(a1) if norm(am)<norm(a1) else norm(a1)-2*math.pi   # 途中の点を通る向きの掃引角
        n=max(1,math.ceil(abs(sw)/(math.pi/2))); da=sw/n
        h=4/3*math.tan(da/4)*r
        for k in range(n):
            ang0=a0+da*k; ang1=a0+da*(k+1)
            t0=(-math.sin(ang0)*h,math.cos(ang0)*h); t1=(-math.sin(ang1)*h,math.cos(ang1)*h)
            vs[-1]['o']=t0
            end=(ux+r*math.cos(ang1),uy+r*math.sin(ang1)) if k<n-1 else q
            vs.append({'p':end,'i':(-t1[0],-t1[1]),'o':(0,0)})
    if math.hypot(vs[-1]['p'][0]-start[0],vs[-1]['p'][1]-start[1])<1e-6:
        vs[0]['i']=vs[-1]['i']; vs.pop()
    return _path([_v(v['p'][0],v['p'][1],pivot,v['i'],v['o']) for v in vs])
def crescent(p,m_out,q,m_in,pivot):
    """三日月: 始め→終わりを、外側の弧(途中 m_out)で行き、内側の弧(途中 m_in)で戻る"""
    return run(p,[('A',m_out,q),('A',m_in,p)],pivot)

# ---- 輪郭を、円弧と直線だけで写し取る ----
import numpy as np, cv2
def _smooth_closed(P,sigma):
    n=len(P); k=int(sigma*3)+1; x=np.arange(-k,k+1); w=np.exp(-x*x/(2*sigma*sigma)); w/=w.sum()
    ext=np.concatenate([P[-k:],P,P[:k]]); out=np.empty_like(P)
    for d in range(2): out[:,d]=np.convolve(ext[:,d],w,'valid')
    return out
def _dev_arc(S,i,j):
    """S[i..j] を、始め・中間・終わりの3点を通る円と比べた、最大のずれ(ピクセル)と中間の番号"""
    m=(i+j)//2; p,mid,q=S[i],S[m],S[j]
    d=2*(p[0]*(mid[1]-q[1])+mid[0]*(q[1]-p[1])+q[0]*(p[1]-mid[1]))
    seg=S[i:j+1]
    if abs(d)<1e-9: return None,m
    ux=((p@p)*(mid[1]-q[1])+(mid@mid)*(q[1]-p[1])+(q@q)*(p[1]-mid[1]))/d
    uy=((p@p)*(q[0]-mid[0])+(mid@mid)*(p[0]-q[0])+(q@q)*(mid[0]-p[0]))/d
    r=np.hypot(p[0]-ux,p[1]-uy)
    return float(np.abs(np.hypot(seg[:,0]-ux,seg[:,1]-uy)-r).max()),m
def _dev_line(S,i,j):
    p,q=S[i],S[j]; v=q-p; L=np.hypot(*v)
    if L<1e-9: return 0.0
    seg=S[i:j+1]-p
    return float(np.abs(seg[:,0]*v[1]-seg[:,1]*v[0]).max()/L)
def fit_arcs(S,tol):
    """点列 S(折れ線)を、円弧・直線の列に直す。返り値: [('L',q) | ('A',mid,q)]"""
    out=[]; i=0; n=len(S)
    while i<n-1:
        def ok(j):
            if j-i<2: return True
            if _dev_line(S,i,j)<=tol: return True
            dv,_=_dev_arc(S,i,j)
            return dv is not None and dv<=tol
        lo=i+1; step=2
        while lo+step<n and ok(lo+step): lo+=step; step*=2
        hi=min(n-1,lo+step)
        while hi-lo>1:   # lo=合格, hi=不合格 or 端
            mid=(lo+hi)//2
            if ok(mid): lo=mid
            else: hi=mid
        j=lo if (hi>=n or not ok(hi)) else hi
        if j<=i: j=i+1
        if j-i>=2 and _dev_line(S,i,j)<=tol: out.append(('L',tuple(S[j])))
        elif j-i>=2: out.append(('A',tuple(S[(i+j)//2]),tuple(S[j])))
        else: out.append(('L',tuple(S[j])))
        i=j
    return out
def trace_contours(mask,tol=0.9,min_area=60,corner_deg=50,smooth=1.6,ref=10,holes=False,curve='bezier'):
    """二値マスクの外側の輪郭を、円弧と直線で写す。返り値: [(始点, [セグメント])]"""
    m=cv2.GaussianBlur(mask.astype(np.float32),(0,0),0.9)
    big=cv2.resize(m,None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC)
    cs,_=cv2.findContours((big>0.5).astype(np.uint8),cv2.RETR_CCOMP if holes else cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
    res=[]
    for c in cs:
        if cv2.contourArea(c)/4<min_area: continue
        P=(c[:,0,:].astype(float)+0.5)/2
        n=len(P)
        if n<12: continue
        Q=_smooth_closed(P,smooth*2)      # 2倍の座標なので、点の数で測る
        # 角: 前後 ref 点への向きが、corner_deg 以上折れる所(局所の最大)
        a=Q-np.roll(Q,ref,0); b=np.roll(Q,-ref,0)-Q
        ang=np.degrees(np.abs(np.arctan2(a[:,0]*b[:,1]-a[:,1]*b[:,0],(a*b).sum(1))))
        cand=[i for i in range(n) if ang[i]>=corner_deg and ang[i]==ang[np.arange(i-ref,i+ref+1)%n].max()]
        # 角の近くは、平滑化で丸まるので、元の点 P に戻す(角の位置だけ Q から借りる)
        if not cand: cand=[int(np.argmin(Q[:,0]))]
        cand=sorted(set(cand)); segs=[]; start=tuple(P[cand[0]])
        for k in range(len(cand)):
            i0=cand[k]; i1=cand[(k+1)%len(cand)]
            idx=np.arange(i0,i1+1) if i1>i0 else np.concatenate([np.arange(i0,n),np.arange(0,i1+1)])
            # 区間の中身は平滑化した点、両端は角の位置(元の点)に置く
            S=Q[idx].copy(); S[0]=P[i0]; S[-1]=P[i1]
            if curve=='arc': segs+=fit_arcs(S,tol)
            else:
                # 角でない所(1点しか角が無い=滑らかな閉曲線)は、始まりと終わりの向きを揃える
                sm=None
                if len(cand)==1:
                    t=Q[(i0+4)%n]-Q[(i0-4)%n]; t=t/(np.hypot(*t)+1e-12); sm=(t,-t)
                segs+=fit_beziers(S,tol,sm)
        res.append((start,segs))
    return res
def trace_paths(mask,pivot,tol=0.9,min_area=60,largest_only=False,holes=False,curve='bezier'):
    cs=trace_contours(mask,tol,min_area,holes=holes,curve=curve)
    if largest_only and len(cs)>1:   # 本体から離れた破片は捨てる(土台の図形に、関係のない切れ端が混ざらない)
        a=lambda c:cv2.contourArea(np.array([c[0]]+[t[-1] for t in c[1]],dtype=np.float32))  # 終点の並びの面積
        cs=[max(cs,key=a)]
    return [run(st,sg,pivot) for st,sg in cs]

# ---- 滑らかな曲線(三次ベジェ)で写し取る。円弧の継ぎ接ぎより滑らかで、見本の形に忠実 ----
def _bez(b,t):
    t=np.asarray(t)[:,None]; m=1-t
    return m**3*b[0]+3*m*m*t*b[1]+3*m*t*t*b[2]+t**3*b[3]
def _gen(P,u,t1,t2):
    p0,p3=P[0],P[-1]; A1=(3*(1-u)**2*u)[:,None]*t1; A2=(3*(1-u)*u*u)[:,None]*t2
    C=np.array([[ (A1*A1).sum(),(A1*A2).sum()],[(A1*A2).sum(),(A2*A2).sum()]])
    tmp=P-(((1-u)**3+3*(1-u)**2*u)[:,None]*p0+((3*(1-u)*u*u+u**3))[:,None]*p3)
    X=np.array([(A1*tmp).sum(),(A2*tmp).sum()]); det=C[0,0]*C[1,1]-C[0,1]*C[1,0]
    seg=np.hypot(*(p3-p0))
    if abs(det)>1e-12:
        a1=(X[0]*C[1,1]-X[1]*C[0,1])/det; a2=(C[0,0]*X[1]-C[1,0]*X[0])/det
    else: a1=a2=0
    if a1<1e-6*seg or a2<1e-6*seg: a1=a2=seg/3
    return np.array([p0,p0+t1*a1,p3+t2*a2,p3])
def _err(P,b,u):
    d=np.hypot(*(_bez(b,u)-P).T); i=int(np.argmax(d)); return float(d[i]),i
def _reparam(P,b,u):
    t=u.copy()
    for k,(p,uu) in enumerate(zip(P,u)):
        q=_bez(b,[uu])[0]
        d1=3*((1-uu)**2*(b[1]-b[0])+2*(1-uu)*uu*(b[2]-b[1])+uu*uu*(b[3]-b[2]))
        d2=6*((1-uu)*(b[2]-2*b[1]+b[0])+uu*(b[3]-2*b[2]+b[1]))
        den=(d1@d1)+((q-p)@d2)
        if abs(den)>1e-12: t[k]=min(1,max(0,uu-((q-p)@d1)/den))
    return t
def _fit(P,t1,t2,err,out,depth=0):
    n=len(P)
    if n<=2: out.append(('L',tuple(P[-1]))); return
    if np.hypot(*(P[0]-P[-1]))>1e-6 and _dev_line(P,0,n-1)<=err*0.5: out.append(('L',tuple(P[-1]))); return
    d=np.concatenate([[0],np.cumsum(np.hypot(*np.diff(P,axis=0).T))]); u=d/d[-1] if d[-1]>0 else np.linspace(0,1,n)
    b=_gen(P,u,t1,t2); e,i=_err(P,b,u)
    if e<=err: out.append(('C',tuple(b[1]),tuple(b[2]),tuple(b[3]))); return
    if e<err*6:
        for _ in range(12):
            u=_reparam(P,b,u); b=_gen(P,u,t1,t2); e,i=_err(P,b,u)
            if e<=err: out.append(('C',tuple(b[1]),tuple(b[2]),tuple(b[3]))); return
    i=min(max(i,2),n-3)
    if depth>24 or n<8: out.append(('C',tuple(b[1]),tuple(b[2]),tuple(b[3]))); return
    tc=P[i-2]-P[i+2]; tc/= (np.hypot(*tc)+1e-12)
    _fit(P[:i+1],t1,tc,err,out,depth+1); _fit(P[i:],-tc,t2,err,out,depth+1)
def fit_beziers(S,tol,smooth_end=None):
    """折れ線 S を、滑らかな三次ベジェの列にする。smooth_end=(始点の向き, 終点の向き) を渡すと、両端の向きを固定(つなぎ目をなめらかにする)"""
    k=min(6,len(S)-1)
    t1=S[k]-S[0]; t1=t1/(np.hypot(*t1)+1e-12); t2=S[-1-k]-S[-1]; t2=t2/(np.hypot(*t2)+1e-12)
    if smooth_end is not None: t1,t2=smooth_end
    out=[]
    if np.hypot(*(S[0]-S[-1]))<1e-6 and len(S)>16:   # 閉じた滑らかな輪郭: 真ん中で二つに分けて、つなぎ目の向きを揃える
        m=len(S)//2; tc=S[m-3]-S[m+3]; tc=tc/(np.hypot(*tc)+1e-12)
        _fit(S[:m+1],t1,tc,tol,out); _fit(S[m:],-tc,t2,tol,out)
    else: _fit(S,t1,t2,tol,out)
    return out
