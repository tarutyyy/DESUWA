"""髪のパーツを、1つずつ単独で描いて並べる(確認用)。上段: 塗り / 下段: 塗り+各図形の輪郭線。
使い方: .venv/bin/python scripts/parts_sheet.py 出力.png"""
import sys, copy, subprocess, tempfile, os, re
import xml.etree.ElementTree as ET
from PIL import Image, ImageDraw, ImageFont
NS='http://www.w3.org/2000/svg'; ET.register_namespace('',NS); q=lambda t:'{%s}%s'%(NS,t)
PARTS=['Ahoge','Bangs','BaseHair','LeftCoil01','LeftCoil02','LeftCoil03','RightCoil01','RightCoil02','RightCoil03']
JA={'Ahoge':'アホ毛','Bangs':'前髪の模様(影・分け目)','BaseHair':'頭の髪(土台)','LeftCoil01':'左ロール 1(根もと)','LeftCoil02':'左ロール 2','LeftCoil03':'左ロール 3(先)','RightCoil01':'右ロール 1(根もと)','RightCoil02':'右ロール 2','RightCoil03':'右ロール 3(先)'}
def single(root,name,outline):
    r=copy.deepcopy(root); par={c:p for p in r.iter() for c in p}
    el=[e for e in r.iter() if e.get('id')==name][0]
    chain=[]; e=el
    while e is not r: chain.append(e); e=par[e]
    for ch in list(el):                       # 入れ子の巻きは外す(このパーツだけにする)
        if ch.tag==q('g') and ch.get('id') and re.match(r'(Left|Right)Coil0\d',ch.get('id') or ''): el.remove(ch)
    new=ET.Element(q('svg'),{'viewBox':r.get('viewBox'),'width':'1024','height':'1024'})
    g=new
    for e in reversed(chain):                 # 親から順に、移動(translate)だけ引き継ぐ。形は自分だけ残す
        if e is el: g.append(el); break
        ng=ET.SubElement(g,q('g'),{'transform':e.get('transform','')}); g=ng
    if outline:
        for p in el.iter():
            if p.tag==q('path'): p.set('stroke','#e0245e'); p.set('stroke-width','1.2'); p.set('stroke-linejoin','round')
    return new
root=ET.parse('output/character.svg').getroot()
font=None
for f in ('/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc','/usr/share/fonts/OTF/NotoSansCJK-Regular.ttc'):
    if os.path.exists(f): font=ImageFont.truetype(f,22)
if font is None:
    import subprocess as sp
    out=sp.run(['fc-match','-f','%{file}','sans:lang=ja'],capture_output=True,text=True).stdout
    font=ImageFont.truetype(out,22) if out else ImageFont.load_default()
BG=(43,45,66); cells=[]
for name in PARTS:
    row=[]
    for outline in (False,True):
        t=tempfile.NamedTemporaryFile(suffix='.svg',delete=False); ET.ElementTree(single(root,name,outline)).write(t.name); t.close()
        subprocess.run(['rsvg-convert','-w','3072','-h','3072','-b','#2b2d42',t.name,'-o',t.name+'.png'],check=True)
        im=Image.open(t.name+'.png').convert('RGB'); os.unlink(t.name); os.unlink(t.name+'.png')
        row.append(im)
    # 塗りの絵で、表示範囲を決める(同じ範囲で切る)
    from PIL import ImageChops
    bb=ImageChops.difference(row[0],Image.new('RGB',row[0].size,BG)).getbbox() or (0,0,100,100)
    pad=30; box=(max(0,bb[0]-pad),max(0,bb[1]-pad),bb[2]+pad,bb[3]+pad)
    cells.append([r.crop(box) for r in row])
CW=560
def fit(im):
    s=min(CW/im.width,520/im.height); return im.resize((max(1,int(im.width*s)),max(1,int(im.height*s))),Image.LANCZOS)
cols=3; rows=(len(PARTS)+cols-1)//cols; H=2*(540)+40
sheet=Image.new('RGB',(cols*CW,rows*H),BG); d=ImageDraw.Draw(sheet)
for i,(name,(a,b)) in enumerate(zip(PARTS,cells)):
    cx=(i%cols)*CW; cy=(i//cols)*H
    d.text((cx+10,cy+6),f'{JA[name]}  [{name}]',fill=(255,255,255),font=font)
    for k,im in enumerate((a,b)):
        im=fit(im); sheet.paste(im,(cx+(CW-im.width)//2,cy+40+k*(540)))
sheet.save(sys.argv[1])
