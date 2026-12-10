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
def ext(m):
    k=S['overlap_px']; d=cv2.dilate(m.astype(np.uint8),np.ones((2*k+1,2*k+1)))>0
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
def node(name,children,pivot=(0,0)):
    return f'<Node x="{pivot[0]}" y="{pivot[1]}" name="{name}" id="{nid()}">'+'\n'.join(c for c in children if c)+'</Node>'
C=G['colors']
def hairpart(name,mask,pivot,node_pivot=(0,0)):
    e=ext(mask)
    base=shape('Surface',e,C['hair_base'],pivot)
    det=[]
    for cn,cc,col in (('InnerShadow',HD,C['hair_shadow']),('MidShade',HM,C['hair_mid'])):
        det.append(shape(cn,e&(lbl==cc),col,pivot))
    # details on top (first = top in Rive)
    return node(name,det+[base],node_pivot)
# --- build ---
b=G['body']; e=G['eye']; sh=G['shadow']
lpiv=(215,420); rpiv=(805,420)
left=node('LeftDrill',[hairpart('Coils',ld,lpiv)],lpiv)
right=node('RightDrill',[hairpart('Coils',rd,rpiv)],rpiv)
backhair=node('BackHair',[left,right])
body=f'<Shape x="{b["cx"]}" y="{b["cy"]}" name="Body" id="{nid()}"><Ellipse width="{2*b["rx"]}" height="{2*b["ry"]}" name="Path"/>{fill(C["body"])}</Shape>'
def eye(nm,cx): return f'<Shape x="{cx}" y="{e["cy"]}" name="{nm}" id="{nid()}"><Rectangle width="{e["width"]}" height="{e["height"]}" cornerRadiusTL="{e["corner_radius"]}" linkCornerRadius="true" name="Path"/>{fill(C["eye"])}</Shape>'
eyes=node('Eyes',[eye('LeftEye',e['left_cx']),eye('RightEye',e['right_cx'])])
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
shadow=f'<Shape x="{sh["cx"]}" y="{sh["cy"]}" name="GroundShadow" id="{nid()}"><Ellipse width="{2*sh["rx"]}" height="{2*sh["ry"]}" name="Path"/>{fill(C["ground_shadow"])}</Shape>'
floating=node('FloatingBody',[frontair,eyes,body,backhair])
character=node('Character',[floating,shadow])
OUT=sys.argv[sys.argv.index('--out')+1] if '--out' in sys.argv else 'rive-project'
BG='<Fill name="EvalBackground"><SolidColor colorValue="FFFFFFFF" name="Color"/></Fill>' if '--white-bg' in sys.argv else ''
rml=f'''<Rive version="1" kind="fragment">
<Artboard defaultStateMachineId="0:7" styleId="0:5" width="1024" height="1024" name="Character" id="0:2">
<LayoutComponentStyle name="Artboard Style" id="0:5"/>
{character}
{BG}
<StateMachine name="State Machine 1" id="0:7"><StateMachineLayer name="Layer 1" id="0:8"><AnyState x="200" y="-120"/><ExitState x="400" y="-120"/><EntryState/></StateMachineLayer></StateMachine>
</Artboard>
</Rive>
'''
open(OUT+'/scene.rml','w').write(rml)
print('scene.rml',len(rml),'bytes')
