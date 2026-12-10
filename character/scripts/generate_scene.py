"""geometry.json + reference-derived contours -> rive-project/scene.rml.
Hair parts are traced vector paths (closed cubic PointsPath), fitted from colour regions of the
reference; body/eyes/shadow are parametric primitives. No raster images are embedded.
NOTE: Rive's own AGENTS.md advises hand-editing RML; this generator is requested by the task
(iterable parametric loop). Re-run drops Editor-only ids (see README)."""
import json, sys, os, numpy as np, cv2
from xml.sax.saxutils import quoteattr
G=json.load(open('design/geometry.json')); S=G['trace']
import labelfix; lbl=labelfix.load(); H,W=lbl.shape
M=lambda n: cv2.imread(f'reference/masks/{n}.png',0)>0
HL,EYE,HD,SKIN,HM,SH=1,2,3,4,5,6
hair=np.isin(lbl,[HL,HD,HM])
yy,xx=np.mgrid[:H,:W]
head=(xx-509.0)**2+(yy-560.0)**2<=290.0**2
ah=M('Ahoge')
# アホ毛の根もとの、頭の縁に沿って伸びる細い尾(幅 8px 以下)は、頭の側へ渡す。付けたままだと、アホ毛が傾いたとき、頭の縁から飛び出して見える
_op=cv2.morphologyEx(ah.astype(np.uint8),cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9)))>0
ah=np.where(np.arange(H)[:,None]>=270,_op,ah)
ld=M('LeftDrill'); rd=M('RightDrill')
def ext(m,k=None):
    k=S['overlap_px'] if k is None else k; d=cv2.dilate(m.astype(np.uint8),np.ones((2*k+1,2*k+1)))>0
    return m|(d&hair)
parts={'Ahoge':ah,'LeftDrill':ld,'RightDrill':rd}
_ids=[0]
def nid():
    _ids[0]+=1; return f'0:{_ids[0]+100}'
def fill(hexc): return f'<Fill name="Fill"><SolidColor colorValue="FF{hexc}" name="Color"/></Fill>'
def contours(mask,detail=False):
    # 参照の色領域をなぞると、小さなトゲ・切れ込み・穴が出る。形を整えてから輪郭を取る:
    # 閉じる(細い切れ込みと穴を埋める)→ 開く(細いトゲを削る)→ ぼかして二値化(縁のうねりをならす)
    cp=S['detail_clean_px'] if detail else S['clean_px']; bl=S['detail_blur'] if detail else S['blur']
    k=cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*cp+1,)*2)
    u=mask.astype(np.uint8)
    u=cv2.morphologyEx(u,cv2.MORPH_CLOSE,k); u=cv2.morphologyEx(u,cv2.MORPH_OPEN,k)
    m=cv2.GaussianBlur(u*255,(0,0),bl)
    cs,_=cv2.findContours((m>127).astype(np.uint8),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
    out=[]
    for c in cs:
        if cv2.contourArea(c)<S['min_area']: continue
        a=cv2.approxPolyDP(c,S['epsilon'],True)[:,0,:].astype(float)
        if len(a)>=3: out.append(a)
    return out
def path_xml(pts,pivot,name='Path'):
    n=len(pts); t=S['tension']; v=[]
    # orientation (y down): signed area>0 => clockwise on screen
    area=0.5*np.sum(pts[:,0]*np.roll(pts[:,1],-1)-np.roll(pts[:,0],-1)*pts[:,1])
    if area<0: pts=pts[::-1]; n=len(pts)
    for i in range(n):
        p=pts[i]; pp=pts[i-1]; pn=pts[(i+1)%n]
        d=(pn-pp)*t/3.0*0+ (pn-pp)/6.0  # Catmull-Rom tangent/3
        outv=d; inv=-d
        # shorten handles at sharp corners
        a=np.linalg.norm(pn-p); b=np.linalg.norm(p-pp)
        cosang=np.dot(pn-p,pp-p)/(a*b+1e-9)
        if cosang>0.2: outv=inv=np.zeros(2)
        ro=float(np.arctan2(outv[1],outv[0])) if np.any(outv) else 0.0
        ri=float(np.arctan2(inv[1],inv[0])) if np.any(inv) else 0.0
        v.append(f'<CubicDetachedVertex x="{p[0]-pivot[0]:.2f}" y="{p[1]-pivot[1]:.2f}" inRotation="{ri:.4f}" inDistance="{np.linalg.norm(inv):.3f}" outRotation="{ro:.4f}" outDistance="{np.linalg.norm(outv):.3f}"/>')
    return f'<PointsPath isClosed="true" isClockwise="true" name="{name}">'+''.join(v)+'</PointsPath>'
def shape(name,mask,hexc,pivot,detail=False):
    if '--traced' not in sys.argv:
        # 既定: 輪郭を、円弧と直線だけで写す(scripts/geometric_hair.py)。--traced で、従来の自由曲線に戻る
        import geometric_hair as gh
        if detail:  # 影の模様: 1〜3px の細い隙間(参照の縁の陰影)は埋めて、1枚の形にする
            mask=cv2.morphologyEx(mask.astype(np.uint8),cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(5,5)))>0
        ps=gh.trace_paths(mask,pivot,TOL_DETAIL if detail else TOL,160 if detail else 60,largest_only=(name=='Surface' and pivot!=bpiv_hole),holes=(pivot==bpiv_hole))  # 影の模様の、小さな切れ端(揺れで、取り残されたトゲに見える)は作らない
        if not ps: return ''
        return f'<Shape x="0" y="0" name="{name}" id="{nid()}">{"".join(ps)}<Fill fillRule="evenOdd" name="Fill"><SolidColor colorValue="FF{hexc}" name="Color"/></Fill></Shape>'
    cs=contours(mask,detail)
    if not cs: return ''
    ps=''.join(path_xml(c,pivot,f'Path{i}') for i,c in enumerate(cs))
    return f'<Shape x="0" y="0" name="{name}" id="{nid()}">{ps}<Fill fillRule="evenOdd" name="Fill"><SolidColor colorValue="FF{hexc}" name="Color"/></Fill></Shape>'
TOL,TOL_DETAIL=0.5,0.45
def soft(m,sig,open_px=0):
    """形を、なめらかにする(細いトゲ・段・ぎざぎざを、ぼかして二値化でならす)"""
    u=m.astype(np.uint8)
    if open_px: u=cv2.morphologyEx(u,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(open_px,open_px)))
    return cv2.GaussianBlur(u.astype(np.float32),(0,0),sig)>=0.5
bpiv_hole=(509,330)   # 前髪(土台)の軸。この図形だけ、穴(巻きの影が透ける所)を持つ
IDS={}
def bind(prop,key): return f'<DataBindContext sourcePathIds="0:40-{VM[prop]}" propertyKey="{key}"/>'
# ViewModel 0:40 の項目(GUI の CharacterValues に対応。単位は絵の座標)
VM={'shaking':'0:44','eyeX':'0:45','eyeY':'0:46','eyeOpen':'0:47','worryL':'0:48','worryR':'0:49','happy':'0:50','eyeVis':'0:51'}
def node(name,children,pivot=(0,0),extra=''):
    i=nid(); IDS[name]=i
    return f'<Node x="{pivot[0]}" y="{pivot[1]}" name="{name}" id="{i}">'+'\n'.join(c for c in children if c)+extra+'</Node>'
C=G['colors']
# 別の図形と接する所に、細い隙間(下の明るい色が透ける)が出ないよう、同じ色の領域へ 3px だけ重ねる
def lap(m,cls): return (cv2.dilate(m.astype(np.uint8),np.ones((7,7)))>0)&(lbl==cls) if '--traced' not in sys.argv else m
def hairpart(name,mask,pivot,node_pivot=(0,0),kids=(),core=None):
    e=ext(mask)
    if name=='Ahoge':  # 縁(6px の重ね)が、頭の縁に沿って細い板になる所を削る
        e=cv2.morphologyEx(e.astype(np.uint8),cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9)))>0
    # 影の模様: 巻きは、継ぎ目の延長も、縁の重ねも含まない範囲(core)だけから取る(隣の頭の模様が、破片として混ざらない)
    ec=core if core is not None else e
    base=shape('Surface',e,C['hair_base'],pivot)
    det=[]
    for cn,cc,col in (('InnerShadow',HD,C['hair_shadow']),('MidShade',HM,C['hair_mid'])):
        dm=ec&(lbl==cc)
        det.append(shape(cn,dm if core is not None else lap(dm,cc)|dm,col,pivot,True))  # 巻きは、同じ色の別の模様へ延ばさない(細いトゲの元)
    # details on top (first = top in Rive)
    return node(name,list(kids)+det+[base],node_pivot)
# --- build ---
b=G['body']; e=G['eye']; sh=G['shadow']
lpiv=(215,420); rpiv=(805,420)
# ドリルを、巻きごとの3つに分ける(Coil01=根もと側 > Coil02 > Coil03=先)。入れ子にして、根もと側が揺れると先がついてくる。
# 各巻きの軸は、その区切りの行の中央(根もとの巻きは従来どおり根もと)
COIL_Y=(575,778) # 区切りは、模様(影)を横切らない高さにする(横切ると継ぎ目が見える)
def coils(side,m,root):
    cuts=(0,)+COIL_Y+(H,)
    # 巻きの継ぎ目: 上の巻きを、継ぎ目の下へ OV px だけ延ばして、下の巻き(手前)の裏に重ねる。
    # 揺れで下の巻きが傾いても、隙間が出ない(延ばした分は、下の巻きに隠れる)
    OV=24
    bands=[m&(yy>=cuts[i])&(yy<cuts[i+1]+(OV if i<2 else 0)) for i in range(3)]
    cores=[m&(yy>=cuts[i])&(yy<cuts[i+1]) for i in range(3)]
    pivs=[root]
    for y in COIL_Y:
        xs=np.nonzero(m[y])[0]; pivs.append((float(xs.mean()),float(y)))
    inner=None
    for i in (2,1,0):
        rel=(0,0) if i==0 else (pivs[i][0]-pivs[i-1][0],pivs[i][1]-pivs[i-1][1])
        inner=hairpart(f'{side}Coil0{i+1}',bands[i],pivs[i],rel,[inner] if inner else [],cores[i])
    return inner
left=node('LeftDrill',[coils('Left',ld,lpiv)],lpiv)
right=node('RightDrill',[coils('Right',rd,rpiv)],rpiv)
backhair=node('BackHair',[left,right])
LAYERED='--traced' not in sys.argv and '--cut' not in sys.argv
AHOGE_BOX=(xx>=410)&(xx<=710)&(yy>=90)&(yy<=345)   # アホ毛と、その根もとの影の範囲
if LAYERED:
    # ---- 重ねる方式 ----  各パーツは、隠れる部分も含めた完全な形で、奥から手前へ重ねる。
    # 当てはめた楕円は design/layers.json(scripts/fit_layers.py)。動いても、下のパーツが必ず後ろにあるので、隙間が出ない
    import geometric_hair as gh, fit_layers as FL
    LY=json.load(open('design/layers.json'))
    def mk(name,paths,hexc): return f'<Shape x="0" y="0" name="{name}" id="{nid()}">{"".join(paths)}<Fill fillRule="nonZero" name="Fill"><SolidColor colorValue="FF{hexc}" name="Color"/></Fill></Shape>'
    def side_nodes(side):
        sg=1 if side=='L' else -1
        mx=(lambda x:x+0.5) if side=='L' else (lambda x:1023.5-x)
        P=LY[side]; nm='Left' if side=='L' else 'Right'
        E=lambda k:(mx(P[k][0]),P[k][1]+0.5,P[k][2],P[k][3],P[k][4]*sg)
        root=(215,420) if side=='L' else (805,420)
        def attach(k):  # 巻きの軸: 前の巻きと重なる、頭に近い側
            cx,cy,rx,ry,th=E(k); return (cx+sg*0.5*rx,cy-0.5*ry)
        pv=[root,attach('L2'),attach('L3')]
        M=FL.semantic_masks(side) if '--pixel' not in sys.argv else FL.layer_masks(side)    # 各レイヤーの形: 見える所は見本どおり、隠れる所は楕円で延ばす
        import roll_curves as RC
        def lay(name,k,col,pivot):
            if '--no-curves' not in sys.argv and '--pixel' not in sys.argv and k in RC.A: return mk(name,[RC.path(k,side,pivot)],col)    # 手で置いた点をつないだ曲線
            return mk(name,gh.trace_paths(M[k],pivot,TOL),col)
        CH,CS=C['hair_base'],C['hair_shadow']
        rel=lambda i:(pv[i][0]-pv[i-1][0],pv[i][1]-pv[i-1][1])
        c3=node(f'{nm}Coil03',[lay('InnerShadow','D3',CS,pv[2]),lay('Surface','L3',CH,pv[2]),lay('Tip','TIP',CH,pv[2])],rel(2))
        c2=node(f'{nm}Coil02',[c3,lay('InnerShadow','D2',CS,pv[1]),lay('Surface','L2',CH,pv[1])],rel(1))
        c1=node(f'{nm}Coil01',[c2,lay('InnerShadow','D1',CS,pv[0]),lay('Surface','L1',CH,pv[0])],(0,0))
        return node(f'{nm}Drill',[c1],root)
    left=side_nodes('L'); right=side_nodes('R')
    backhair=node('BackHair',[left,right])
body=f'<Shape x="{b["cx"]}" y="{b["cy"]}" name="Body" id="{nid()}"><Ellipse width="{2*b["rx"]}" height="{2*b["ry"]}" name="Path"/>{fill(C["body"])}</Shape>'
def eye(nm,cx,wk): return f'<Shape x="{cx}" y="{e["cy"]}" name="{nm}" id="{nid()}"><Rectangle width="{e["width"]}" height="{e["height"]}" cornerRadiusTL="{e["corner_radius"]}" linkCornerRadius="true" name="Path"/>{fill(C["eye"])}{bind("eyeOpen",17)}{bind(wk,15)}{bind("eyeVis",18)}</Shape>'
def arc(nm,cx):
    # 喜びの目: 上に膨らむ弧(太い丸端の線)。happy で現れ、通常の目は消える
    v=('<CubicDetachedVertex x="-34" y="12" inRotation="0" inDistance="0" outRotation="-0.9" outDistance="16"/>'
       '<CubicDetachedVertex x="0" y="-14" inRotation="3.1416" inDistance="20" outRotation="0" outDistance="20"/>'
       '<CubicDetachedVertex x="34" y="12" inRotation="-2.2416" inDistance="16" outRotation="0" outDistance="0"/>')
    return f'<Shape x="{cx}" y="{e["cy"]}" opacity="0" name="{nm}" id="{nid()}"><PointsPath isClosed="false" name="Path">{v}</PointsPath><Stroke thickness="20" cap="round" join="round" name="Stroke"><SolidColor colorValue="FF{C["eye"]}" name="Color"/></Stroke>{bind("happy",18)}</Shape>'
eyes=node('Eyes',[eye('LeftEye',e['left_cx'],'worryL'),eye('RightEye',e['right_cx'],'worryR'),arc('LeftEyeHappy',e['left_cx']),arc('RightEyeHappy',e['right_cx'])],extra=bind('eyeX',13)+bind('eyeY',14))
hp=(((xx-509.0)**2+(yy-560.0)**2)<=293.0**2)&hair&(~ah if '--traced' in sys.argv or '--cut' in sys.argv else True)
# アホ毛の根もとの縁に、1〜3px の小さなこぶ(切り離した尾の名残)が出るので、頭の上の縁だけ、細い出っ張りを削る
_ho=cv2.morphologyEx(hp.astype(np.uint8),cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(11,11)))>0
hp=np.where(np.arange(H)[:,None]<330,_ho,hp) if ('--traced' in sys.argv or '--cut' in sys.argv) else hp
if '--traced' not in sys.argv and '--cut' not in sys.argv:
    # アホ毛の後ろの、頭の上の縁: 見本の縁は滑らかな円弧。アホ毛の根もとの画素から縁を取ると、段になるので、
    # アホ毛の両側(x 340〜420 と 660〜740)の、実際の縁へ円を当てはめて、その円の内側を、根もとの周りの頭にする
    _hairc=np.isin(lbl,[HL,HD,HM])
    _pts=[]
    for _x in list(range(315,425))+list(range(685,712)):
        _ys=np.nonzero(_hairc[:400,_x])[0]
        if len(_ys): _pts.append((_x,_ys.min()))
    _P=np.array(_pts,float); _A=np.c_[2*_P[:,0],2*_P[:,1],np.ones(len(_P))]; _b=(_P**2).sum(1)
    for _ in range(3):   # はずれ値(巻きの上端、アホ毛の影響)を除いて、当てはめ直す
        _cx,_cy,_c=np.linalg.lstsq(_A,_b,rcond=None)[0]; _r=np.sqrt(_c+_cx**2+_cy**2)
        _e=np.abs(np.hypot(_P[:,0]-_cx,_P[:,1]-_cy)-_r); _k=_e<=max(1.0,np.percentile(_e,80))
        _P,_A,_b=_P[_k],_A[_k],_b[_k]
    _dome=((xx-_cx)**2+(yy-_cy)**2<=_r**2)
    _zone=(xx>=330)&(xx<=700)&(yy<345)
    hp=np.where(_zone,_dome&((yy>=250)),hp)
    print('dome circle',round(_cx,1),round(_cy,1),round(_r,1),'resid',round(float(np.abs(np.hypot(_P[:,0]-_cx,_P[:,1]-_cy)-_r).max()),2),'n',len(_P))
hp_ext=ext(hp)&~np.isin(lbl,[SKIN,EYE])
if LAYERED:
    # 巻きの濃い影のうち、頭の円の中にはみ出す部分は、前髪に穴を開けて、巻きの影の帯が描く(前髪の固定の図形にしない)。
    # 穴の縁を、頭の円の外の薄い髪で少し広げて、前髪(土台)が巻きの上へ重なる縁にも、隙間が出ないようにする
    import fit_layers as FL
    _n,_cc=cv2.connectedComponents((lbl==HD).astype(np.uint8),connectivity=8)
    DK=np.zeros((H,H),bool); TIPF=np.zeros((H,H),bool); MODANY=np.zeros((H,H),bool)
    for _m,_sd in ((ld,'L'),(rd,'R')):
        _mod=FL.model_full(_sd); MODANY|=_mod>0
        _h=np.unique(_cc[_m&(lbl==HD)]); _h=_h[_h>0]
        DK|=np.isin(_cc,_h)&head&(cv2.dilate((_mod==3).astype(np.uint8),np.ones((9,9)))>0)            # 影の帯が描く範囲(巻きの濃い影と、つながっていて、頭の円の中)
        TIPF|=np.isin(lbl,[HL,HM])&(_mod==3)           # 帯の上に、手前から重なる前髪の先(明るい房)。前髪の図形に含める
    # 頭の円の外の薄い髪のうち、巻きの形が覆っていない所だけを、前髪(土台)で埋める(巻きとの継ぎ目の欠け防止)
    ring=(((xx-509.0)**2+(yy-560.0)**2)<=312.0**2)&(lbl==HL)&hair&~MODANY
    ring=cv2.morphologyEx(ring.astype(np.uint8),cv2.MORPH_OPEN,np.ones((3,3),np.uint8))>0
    # 巻きの見える部分は見本どおりに作るので、巻きとの継ぎ目を埋める輪(ring)は、もう要らない(要ると、継ぎ目に小さな段が出る)
    hp_ext=(hp_ext|TIPF)&~DK
    if '--oldbase' not in sys.argv:
        # 頭の髪の土台 = 頭の円の内側の髪だけ(円の外の髪は、ロール側のパーツ)。穴(巻きの影が透ける窓)は、円の外なので、要らない
        hp_ext=_dome&np.isin(lbl,[HL,HM,HD])&~DK
    else:
        hp_ext=np.where(_zone,hp_ext&_dome,hp_ext)   # 頭の上の縁は、円弧そのもの(アホ毛の根もとの画素が、縁に出っ張りを作らない)
    hp_ext=soft(hp_ext,1.8)

bpiv=(509,330)
bang_det=[]
NOAH=~AHOGE_BOX if LAYERED else np.ones((H,H),bool)
for side,sm in (('Left',xx<=510),('Right',xx>=508)):
    bang_det.append(shape(f'{side}Bang_Shade',lap(hp_ext&sm&(lbl==HM)&NOAH,HM)|(hp_ext&sm&(lbl==HM)&NOAH),C['hair_mid'],bpiv,True))
    bang_det.append(shape(f'{side}Bang_Shadow',lap(hp_ext&sm&(lbl==HD),HD)|(hp_ext&sm&(lbl==HD)),C['hair_shadow'],bpiv,True))
bangs=node('Bangs',bang_det,bpiv)
basehair=node('BaseHair',[shape('Surface',hp_ext,C['hair_base'],bpiv)],bpiv)
apiv=(505,328)  # 根もと(頭に刺さる所)。ここを軸に揺らすと、根もとが動かず、先だけが振れる
ahoge=hairpart('Ahoge',ah,apiv,apiv)
if LAYERED:
    # アホ毛は、3つの意味のパーツ: 面(明るい三日月)・影(内側の三日月)・根もとの落ち影(頭に落ちる細い影)。
    # 形は、見本の見える部分から取り、細いトゲ・段を、なめらかにならす。頭の中の根は、同じ色なので見えない
    _out=((xx-_cx)**2+(yy-_cy)**2)>_r**2
    _vis=np.isin(lbl,[HL,HM,HD])&AHOGE_BOX&_out
    _mm=(lbl==HM)&AHOGE_BOX
    _n,_c2,_st,_=cv2.connectedComponentsWithStats(_mm.astype(np.uint8),connectivity=8)
    _big=1+int(np.argmax(_st[1:,cv2.CC_STAT_AREA]))
    shade_raw=_c2==_big                                       # 内側の三日月(いちばん大きい中間色の塊)
    cast_raw=np.zeros((H,H),bool)
    for _k in range(1,_n):
        if _k!=_big and _st[_k,cv2.CC_STAT_AREA]>=150 and _st[_k,cv2.CC_STAT_TOP]+_st[_k,cv2.CC_STAT_HEIGHT]<345: cast_raw|=_c2==_k
    stem=np.zeros((H,H),np.uint8); cv2.fillPoly(stem,[np.array([(432,262),(508,262),(509,338),(482,326),(446,302)],np.int32)],1)
    surf=soft(_vis|shade_raw|(stem>0),2.0,5)
    shade=soft(shade_raw,1.6,5)&cv2.dilate(surf.astype(np.uint8),np.ones((3,3)))>0
    cast=soft(cast_raw,1.2,3)
    ahoge=node('Ahoge',[shape('CastShade',cast,C['hair_mid'],apiv,True),shape('MidShade',shade,C['hair_mid'],apiv,True),shape('Surface',surf,C['hair_base'],apiv)],apiv)
frontair=node('FrontHair',[ahoge,bangs,basehair])
shadow=f'<Shape x="{sh["cx"]}" y="{sh["cy"]}" name="GroundShadow" id="{IDS.setdefault("GroundShadow",nid())}"><Ellipse width="{2*sh["rx"]}" height="{2*sh["ry"]}" name="Path"/>{fill(C["ground_shadow"])}</Shape>'
floating=node('FloatingBody',[frontair,eyes,body,backhair])
character=node('Character',[floating,shadow])
FB=IDS['FloatingBody']
OUT=sys.argv[sys.argv.index('--out')+1] if '--out' in sys.argv else 'rive-project'
BG='<Fill name="EvalBackground"><SolidColor colorValue="FFFFFFFF" name="Color"/></Fill>' if '--white-bg' in sys.argv else ''
def cond(v): return f'<TransitionViewModelCondition opValue="equal"><TransitionPropertyViewModelComparator><BindablePropertyBoolean><DataBindContext sourcePathIds="0:40-{VM["shaking"]}" propertyKey="634"/></BindablePropertyBoolean></TransitionPropertyViewModelComparator><TransitionValueBooleanComparator value="{v}"/></TransitionViewModelCondition>'
def sway(aid,oid,name,amp,frames):
    # 静止の姿勢(0)から始まって、+amp、-amp、0 と戻る1周(採点の1コマ目が静止の絵と同じになる)
    ks=''.join(f'<KeyFrameDouble value="{v}" frame="{round(frames*t)}" interpolationType="linear"/>' for t,v in ((0,0),(.25,amp),(.75,-amp),(1,0)))
    return f'<LinearAnimation fps="60" duration="{frames}" loopValue="loop" name="{name}" id="{aid}"><KeyedObject objectId="{oid}"><KeyedProperty propertyKey="15">{ks}</KeyedProperty></KeyedObject></LinearAnimation>'
def swaylayer(lid,sid,aid,name):
    return f'<StateMachineLayer name="{name}" id="{lid}"><AnyState x="200" y="-120"/><ExitState x="400" y="-120"/><EntryState><StateTransition stateToId="{sid}"/></EntryState><AnimationState x="160" y="0" animationId="{aid}" id="{sid}"/></StateMachineLayer>'
# 揺れ(回転、ラジアン)。軸は各部品のノードの原点=根もと。左右でずらして、同じ周期で揃わないようにする
# 揺れ(回転、ラジアン): (名前, 動かす部品, 振れ幅, 1周のコマ数)。周期を部品ごとにずらして、揃わないようにする。先ほど大きく振れる
_sw=[('LeftCoil01',0.02,260),('LeftCoil02',0.03,230),('LeftCoil03',0.04,205),('RightCoil01',0.02,310),('RightCoil02',0.03,275),('RightCoil03',0.04,245),('Ahoge',0.09,200)]
SWAYS=[(f'0:{400+3*i}',f'0:{401+3*i}',f'0:{402+3*i}','Sway'+n,n,a,f) for i,(n,a,f) in enumerate(_sw)]
SWAYL=''.join(swaylayer(l,st,an,n) for l,st,an,n,o,a,f in SWAYS)
SWAYA=''.join(sway(an,IDS[o],n,a,f) for l,st,an,n,o,a,f in SWAYS)
def kf(frames_vals):
    return ''.join(f'<KeyFrameDouble value="{v}" frame="{f}" interpolationType="linear"/>' for f,v in frames_vals)
def keyed(oid,props):
    return f'<KeyedObject objectId="{oid}">'+''.join(f'<KeyedProperty propertyKey="{k}">{kf(fv)}</KeyedProperty>' for k,fv in props)+'</KeyedObject>'
SH=IDS['GroundShadow']
def shadow_scale(pairs): # 体が上がると影が小さくなる
    return keyed(SH,[(16,pairs),(17,pairs)])
def anim(aid,name,dur,loop,*objs):
    return f'<LinearAnimation fps="60" duration="{dur}" loopValue="{loop}" name="{name}" id="{aid}">{"".join(objs)}</LinearAnimation>'
def numcond(op,v): return f'<TransitionViewModelCondition opValue="{op}"><TransitionPropertyViewModelComparator><BindablePropertyNumber><DataBindContext sourcePathIds="0:40-{VM["happy"]}" propertyKey="636"/></BindablePropertyNumber></TransitionPropertyViewModelComparator><TransitionValueNumberComparator value="{v}"/></TransitionViewModelCondition>'
ANIMS=(anim('0:30','breath',150,'pingPong',keyed(FB,[(13,[(0,0)]),(14,[(0,0),(150,-10)])]),shadow_scale([(0,1),(150,0.94)]))
 +anim('0:31','shake',8,'pingPong',keyed(FB,[(13,[(0,-5),(8,5)]),(14,[(0,-5)])]),shadow_scale([(0,1)]))
 # 喜びの跳ね: 2回はねて(高さ36→22)、静止の位置に戻る。1回きりで、そのあとは呼吸に戻る
 +anim('0:32','joyBounce',60,'oneShot',keyed(FB,[(13,[(0,0)]),(14,[(0,0),(14,-36),(28,0),(40,-22),(52,0),(60,0)])]),shadow_scale([(0,1),(14,0.8),(28,1),(40,0.88),(52,1)])))
def tr(to,*conds,dur=150,exit=False):
    ex=' enableExitTime="true" exitTimeIsPercetange="true" exitTime="100"' if exit else ''
    return f'<StateTransition stateToId="{to}" duration="{dur}"{ex}>{"".join(conds)}</StateTransition>'
SM=f'''<StateMachine name="State Machine 1" id="0:7">
<StateMachineLayer name="Body" id="0:8"><AnyState x="200" y="-120"/><ExitState x="400" y="-120"/>
<EntryState><StateTransition stateToId="0:60"/></EntryState>
<AnimationState x="160" y="0" animationId="0:30" id="0:60">{tr('0:61',cond('true'))}{tr('0:62',numcond('greaterThan',0.5))}</AnimationState>
<AnimationState x="400" y="0" animationId="0:31" id="0:61">{tr('0:60',cond('false'))}</AnimationState>
<AnimationState x="160" y="200" animationId="0:32" id="0:62">{tr('0:63',exit=True)}</AnimationState>
<AnimationState x="400" y="200" animationId="0:30" id="0:63">{tr('0:61',cond('true'))}{tr('0:60',numcond('lessThanOrEqual',0.5))}</AnimationState>
</StateMachineLayer>{SWAYL}</StateMachine>
{SWAYA}{ANIMS}
'''
VMX=f'''<ViewModel defaultInstanceId="0:41" name="Character" id="0:40">
<ViewModelPropertyBoolean name="shaking" id="0:44"/><ViewModelPropertyNumber name="eyeX" id="0:45"/><ViewModelPropertyNumber name="eyeY" id="0:46"/><ViewModelPropertyNumber name="eyeOpen" id="0:47"/><ViewModelPropertyNumber name="worryL" id="0:48"/><ViewModelPropertyNumber name="worryR" id="0:49"/><ViewModelPropertyNumber name="happy" id="0:50"/><ViewModelPropertyNumber name="eyeVis" id="0:51"/>
<ViewModelInstance exports="true" name="Default" id="0:41"><ViewModelInstanceBoolean propertyValue="false" viewModelPropertyId="0:44"/><ViewModelInstanceNumber propertyValue="0" viewModelPropertyId="0:45"/><ViewModelInstanceNumber propertyValue="0" viewModelPropertyId="0:46"/><ViewModelInstanceNumber propertyValue="1" viewModelPropertyId="0:47"/><ViewModelInstanceNumber propertyValue="0" viewModelPropertyId="0:48"/><ViewModelInstanceNumber propertyValue="0" viewModelPropertyId="0:49"/><ViewModelInstanceNumber propertyValue="0" viewModelPropertyId="0:50"/><ViewModelInstanceNumber propertyValue="1" viewModelPropertyId="0:51"/></ViewModelInstance></ViewModel>'''
rml=f'''<Rive version="1" kind="fragment">
<Artboard defaultStateMachineId="0:7" viewModelId="0:40" viewModelInstanceId="0:41" styleId="0:5" width="1024" height="1024" name="Character" id="0:2">
<LayoutComponentStyle name="Artboard Style" id="0:5"/>
{character}
{BG}
{SM}</Artboard>
{VMX}
</Rive>
'''
open(OUT+'/scene.rml','w').write(rml)
print('scene.rml',len(rml),'bytes')
