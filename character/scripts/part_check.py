"""パーツ単体の検査。output/character.svg の各パーツ(各図形)を1つずつ見て、おかしな形を数える。
 - 切れ端: 面積が小さすぎる塊(揺れると、ゴミに見える)
 - 分離: 1つの図形が、離れた複数の塊でできている(意味が1つのパーツなら、塊は1つのはず。例外は許可リスト)
使い方: .venv/bin/python scripts/part_check.py   (問題があれば終了コード 1)"""
import sys, copy, subprocess, tempfile, os, re
import xml.etree.ElementTree as ET
import numpy as np, cv2
NS='http://www.w3.org/2000/svg'; ET.register_namespace('',NS); q=lambda t:'{%s}%s'%(NS,t)
MIN_AREA=250          # 1024 四方での面積(px)。これより小さい塊は切れ端
SPLIT_OK={'Bangs','BaseHair'}   # 前髪の模様と土台は、意味上いくつかの塊(左右の房など)でできる
root=ET.parse('output/character.svg').getroot()
shapes=[(e.get('id') or e.get('class') or e.tag, e) for e in root.iter() if e.tag==q('g')]
bad=0
def render(el):
    new=ET.Element(q('svg'),{'viewBox':root.get('viewBox'),'width':'1024','height':'1024'})
    r=copy.deepcopy(root); par={c:p for p in r.iter() for c in p}
    e0=[e for e in r.iter() if e.get('id')==el][0]
    chain=[];e=e0
    while e is not r: chain.append(e); e=par[e]
    for ch in list(e0):
        if ch.tag==q('g') and re.match(r'(Left|Right)Coil0\d',ch.get('id') or ''): e0.remove(ch)
    g=new
    for e in reversed(chain):
        if e is e0: g.append(e0); break
        g=ET.SubElement(g,q('g'),{'transform':e.get('transform','')})
    t=tempfile.NamedTemporaryFile(suffix='.svg',delete=False); ET.ElementTree(new).write(t.name); t.close()
    subprocess.run(['rsvg-convert','-w','1024','-h','1024','-b','#000000',t.name,'-o',t.name+'.png'],check=True)
    im=cv2.imread(t.name+'.png',0); os.unlink(t.name); os.unlink(t.name+'.png'); return im>20
names=['Ahoge','Bangs','BaseHair']+[f'{s}Coil0{i}' for s in ('Left','Right') for i in (1,2,3)]
for n in names:
    m=render(n); k,cc,st,_=cv2.connectedComponentsWithStats(m.astype(np.uint8),connectivity=8)
    areas=sorted([int(st[i,cv2.CC_STAT_AREA]) for i in range(1,k)],reverse=True)
    tiny=[a for a in areas if a<MIN_AREA]; big=[a for a in areas if a>=MIN_AREA]
    msg=f'{n:12s} 塊 {len(big)} 切れ端 {len(tiny)} 面積 {areas[:4]}'
    ok=not tiny and (len(big)==1 or n in SPLIT_OK)
    if not ok: bad+=1
    print(('OK  ' if ok else 'NG  ')+msg)
sys.exit(1 if bad else 0)
