"""Fix evaluation masks from reference (run once, hashes recorded)."""
import json, hashlib, numpy as np, cv2, os
lbl=np.load('design/labels.npy'); pal=json.load(open('design/palette_raw.json'))
H,W=lbl.shape
c={int(k):v['hex'] for k,v in pal.items()}
WHITE,HL,EYE,HD,SKIN,HM,SH=0,1,2,3,4,5,6
fg=(lbl!=WHITE)&(lbl!=SH)
hair=np.isin(lbl,[HL,HD,HM])
HEAD=(509.0,560.0,290.0)  # circle fitted by hand-checked top-arc points (see README)
ex,ey,ea,eb,ang=HEAD[0],HEAD[1],2*HEAD[2],2*HEAD[2],0.0
yy,xx=np.mgrid[:H,:W]
def inell(cx,cy,a,b,ang_deg):
    t=np.deg2rad(ang_deg); dx=xx-cx; dy=yy-cy
    u=dx*np.cos(t)+dy*np.sin(t); v=-dx*np.sin(t)+dy*np.cos(t)
    return (u/(a/2))**2+(v/(b/2))**2<=1
head=inell(ex,ey,ea,eb,ang)
m={}
m['GroundShadow']=(lbl==SH)
m['LeftEye']=(lbl==EYE)&(xx<512); m['RightEye']=(lbl==EYE)&(xx>=512)
m['CharacterSilhouette']=fg
outside=hair&~head
ah=hair&~head&(yy<345)&(xx>430)&(xx<730)
m['Ahoge']=ah
m['LeftDrill']=outside&(xx<512)&~ah
m['RightDrill']=outside&(xx>=512)&~ah
m['Body']=(lbl==SKIN)
m['Bangs']=hair&head&~ah
m['Foreground']=fg
os.makedirs('reference/masks',exist_ok=True)
man={}
for k,v in m.items():
    v=v.astype(np.uint8)*255
    p=f'reference/masks/{k}.png'; cv2.imwrite(p,v)
    man[k]=dict(area=int((v>0).sum()),sha=hashlib.sha256(open(p,'rb').read()).hexdigest())
    print(k,man[k]['area'])
json.dump(dict(head_ellipse=[ex,ey,ea,eb,ang],masks=man),open('validation/mask_manifest.json','w'),indent=1)
vis=np.full((H,W,3),255,np.uint8)
cols=dict(Ahoge=(255,0,0),LeftDrill=(0,160,0),RightDrill=(0,0,255),Bangs=(255,0,255),Body=(0,200,200),LeftEye=(0,0,0),RightEye=(60,60,60))
for k,col in cols.items(): vis[m[k]]=col
cv2.imwrite('design/masks_vis.png',vis[:,:,::-1])
