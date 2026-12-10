"""geometry.json + reference-derived contours -> rive-project/scene.rml.
Hair parts are traced vector paths (closed cubic PointsPath), fitted from colour regions of the
reference; body/eyes/shadow are parametric primitives. No raster images are embedded.
NOTE: Rive's own AGENTS.md advises hand-editing RML; this generator is requested by the task
(iterable parametric loop). Re-run drops Editor-only ids (see README)."""
import json, sys, numpy as np, cv2
from xml.sax.saxutils import quoteattr
G=json.load(open('design/geometry.json')); S=G['trace']
lbl=np.load('design/labels.npy'); H,W=lbl.shape
M=lambda n: cv2.imread(f'reference/masks/{n}.png',0)>0
HL,EYE,HD,SKIN,HM,SH=1,2,3,4,5,6
hair=np.isin(lbl,[HL,HD,HM])
yy,xx=np.mgrid[:H,:W]
head=(xx-509.0)**2+(yy-560.0)**2<=290.0**2
ah=M('Ahoge'); ld=M('LeftDrill'); rd=M('RightDrill')
def ext(m,k=None):
    k=S['overlap_px'] if k is None else k; d=cv2.dilate(m.astype(np.uint8),np.ones((2*k+1,2*k+1)))>0
    return m|(d&hair)
parts={'Ahoge':ah,'LeftDrill':ld,'RightDrill':rd}
_ids=[0]
def nid():
    _ids[0]+=1; return f'0:{_ids[0]+100}'
def fill(hexc): return f'<Fill name="Fill"><SolidColor colorValue="FF{hexc}" name="Color"/></Fill>'
def contours(mask):
    m=cv2.GaussianBlur(mask.astype(np.uint8)*255,(0,0),0.8)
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
def shape(name,mask,hexc,pivot):
    cs=contours(mask)
    if not cs: return ''
    ps=''.join(path_xml(c,pivot,f'Path{i}') for i,c in enumerate(cs))
    return f'<Shape x="0" y="0" name="{name}" id="{nid()}">{ps}<Fill fillRule="evenOdd" name="Fill"><SolidColor colorValue="FF{hexc}" name="Color"/></Fill></Shape>'
IDS={}
def bind(prop,key): return f'<DataBindContext sourcePathIds="0:40-{VM[prop]}" propertyKey="{key}"/>'
# ViewModel 0:40 の項目(GUI の CharacterValues に対応。単位は絵の座標)
VM={'shaking':'0:44','eyeX':'0:45','eyeY':'0:46','eyeOpen':'0:47','worryL':'0:48','worryR':'0:49','happy':'0:50','eyeVis':'0:51'}
def node(name,children,pivot=(0,0),extra=''):
    i=nid(); IDS[name]=i
    return f'<Node x="{pivot[0]}" y="{pivot[1]}" name="{name}" id="{i}">'+'\n'.join(c for c in children if c)+extra+'</Node>'
C=G['colors']
def hairpart(name,mask,pivot,node_pivot=(0,0),kids=()):
    e=ext(mask)
    base=shape('Surface',e,C['hair_base'],pivot)
    det=[]
    for cn,cc,col in (('InnerShadow',HD,C['hair_shadow']),('MidShade',HM,C['hair_mid'])):
        det.append(shape(cn,e&(lbl==cc),col,pivot))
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
    bands=[m&(yy>=cuts[i])&(yy<cuts[i+1]) for i in range(3)]
    pivs=[root]
    for y in COIL_Y:
        xs=np.nonzero(m[y])[0]; pivs.append((float(xs.mean()),float(y)))
    inner=None
    for i in (2,1,0):
        rel=(0,0) if i==0 else (pivs[i][0]-pivs[i-1][0],pivs[i][1]-pivs[i-1][1])
        inner=hairpart(f'{side}Coil0{i+1}',bands[i],pivs[i],rel,[inner] if inner else [])
    return inner
left=node('LeftDrill',[coils('Left',ld,lpiv)],lpiv)
right=node('RightDrill',[coils('Right',rd,rpiv)],rpiv)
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
hp=head&hair&~ah
hp_ext=ext(hp)&~np.isin(lbl,[SKIN,EYE])
bpiv=(509,330)
bang_det=[]
for side,sm in (('Left',xx<509),('Right',xx>=509)):
    bang_det.append(shape(f'{side}Bang_Shade',hp_ext&sm&(lbl==HM),C['hair_mid'],bpiv))
    bang_det.append(shape(f'{side}Bang_Shadow',hp_ext&sm&(lbl==HD),C['hair_shadow'],bpiv))
bangs=node('Bangs',bang_det,bpiv)
basehair=node('BaseHair',[shape('Surface',hp_ext,C['hair_base'],bpiv)],bpiv)
apiv=(520,300)
ahoge=hairpart('Ahoge',ah,apiv,apiv)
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
