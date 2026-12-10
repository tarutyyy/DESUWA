"""揺れの最大のときの絵を描いて、パーツの継ぎ目の崩れを確かめる(目で見る用)。
使い方: .venv/bin/python scripts/sway_check.py 出力.png [倍率]
左右のロール・アホ毛を、pose.ts の最大の振れ幅で、互い違いの向きに傾けた絵を、静止の絵と並べる。"""
import re, sys, math, subprocess
AMP={'LeftCoil01':.02,'LeftCoil02':.03,'LeftCoil03':.04,'RightCoil01':.02,'RightCoil02':.03,'RightCoil03':.04,'Ahoge':.09}
svg=open('output/character.svg').read()
def tilt(s,sign):
    for n,a in AMP.items():
        s=re.sub(r'(<g id="%s" transform="translate\(([-\d.]+) ([-\d.]+)\))"'%n,lambda m:m.group(1)+f' rotate({math.degrees(a*sign):.3f})"',s)
    return s
out=sys.argv[1]; sc=float(sys.argv[2]) if len(sys.argv)>2 else 1
import tempfile, os
from PIL import Image
frames=[]
for sign in (0,1,-1):
    f=tempfile.NamedTemporaryFile(suffix='.svg',delete=False); f.write((tilt(svg,sign) if sign else svg).encode()); f.close()
    png=f.name+'.png'; subprocess.run(['rsvg-convert','-w',str(int(1024*sc)),'-h',str(int(1024*sc)),'-b','white',f.name,'-o',png],check=True)
    frames.append(Image.open(png).convert('RGB')); os.unlink(f.name); os.unlink(png)
W=frames[0].size[0]; sheet=Image.new('RGB',(W*3,W),'white')
for i,im in enumerate(frames): sheet.paste(im,(i*W,0))
sheet.save(out)
