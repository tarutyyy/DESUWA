"""rive-project/scene.rml -> SVG(静止の全体)と、GUI が読む部品の木(gui/src/characterArt.ts)。
RML は XML なので、生成の途中のデータには頼らず、できあがった scene.rml を読む。
曲線の変換: 各頂点の out/in の角度と長さ -> SVG の三次ベジェの制御点。"""
import math, sys, json, xml.etree.ElementTree as ET
SRC='rive-project/scene.rml'
def f(v): return float(v) if v is not None else 0.0
def num(x):
    s=f'{x:.2f}'.rstrip('0').rstrip('.'); return s if s not in('-0','') else '0'
def path_d(pp):
    vs=[(f(v.get('x')),f(v.get('y')),f(v.get('inRotation')),f(v.get('inDistance')),f(v.get('outRotation')),f(v.get('outDistance'))) for v in pp]
    closed=pp.get('isClosed','true')!='false'
    out=f'M{num(vs[0][0])} {num(vs[0][1])}'
    n=len(vs); segs=n if closed else n-1
    for i in range(segs):
        a=vs[i]; b=vs[(i+1)%n]
        c1=(a[0]+a[5]*math.cos(a[4]), a[1]+a[5]*math.sin(a[4]))
        c2=(b[0]+b[3]*math.cos(b[2]), b[1]+b[3]*math.sin(b[2]))
        out+=f'C{num(c1[0])} {num(c1[1])} {num(c2[0])} {num(c2[1])} {num(b[0])} {num(b[1])}'
    return out+('Z' if closed else '')
def color(sc):
    h=sc.get('colorValue'); return '#'+h[2:], int(h[:2],16)/255
def shape(el):
    """Shape -> {t:'shape', name, x, y, opacity, geom:{...}, fill?, stroke?}"""
    d={'t':'shape','name':el.get('name'),'x':f(el.get('x')),'y':f(el.get('y'))}
    if el.get('opacity') is not None: d['opacity']=f(el.get('opacity'))
    ds=[]
    for ch in el:
        if ch.tag=='PointsPath': ds.append(path_d(ch))
        elif ch.tag=='Ellipse':
            w,h=f(ch.get('width')),f(ch.get('height')); d['ellipse']=[w/2,h/2]
        elif ch.tag=='Rectangle':
            d['rect']=[f(ch.get('width')),f(ch.get('height')),f(ch.get('cornerRadiusTL'))]
        elif ch.tag=='Fill':
            c,a=color(ch.find('SolidColor')); d['fill']=c
            if a<1: d['fillOpacity']=round(a,3)
            if ch.get('fillRule')=='evenOdd': d['evenodd']=True
        elif ch.tag=='Stroke':
            c,_=color(ch.find('SolidColor')); d['stroke']=c; d['strokeWidth']=f(ch.get('thickness'))
            d['cap']=ch.get('cap','butt'); d['join']=ch.get('join','miter')
    if ds: d['d']=''.join(ds)
    return d
def node(el):
    kids=[]
    for ch in el:
        if ch.tag=='Node': kids.append(node(ch))
        elif ch.tag=='Shape' and (ch.get('name') or ''): 
            if ch.get('name') in ('EvalBackground',): continue
            kids.append(shape(ch))
    return {'t':'node','name':el.get('name'),'x':f(el.get('x')),'y':f(el.get('y')),'children':kids}
def to_svg(n,top=False):
    # Rive は「先に書いたものが手前」。SVG は後に書いたものが手前なので、順番を逆にする
    if n['t']=='node':
        inner=''.join(to_svg(c) for c in reversed(n['children']))
        return f'<g id="{n["name"]}" transform="translate({num(n["x"])} {num(n["y"])})">{inner}</g>'
    a=f' transform="translate({num(n["x"])} {num(n["y"])})"'
    op=f' opacity="{n["opacity"]}"' if 'opacity' in n else ''
    fill=f' fill="{n["fill"]}"' if 'fill' in n else ' fill="none"'
    if n.get('fillOpacity'): fill+=f' fill-opacity="{n["fillOpacity"]}"'
    if n.get('evenodd'): fill+=' fill-rule="evenodd"'
    st=f' stroke="{n["stroke"]}" stroke-width="{num(n["strokeWidth"])}" stroke-linecap="{n["cap"]}" stroke-linejoin="{n["join"]}"' if 'stroke' in n else ''
    nm=f' id="{n["name"]}"'
    if 'd' in n: return f'<path{nm}{a}{op}{fill}{st} d="{n["d"]}"/>'
    if 'ellipse' in n: return f'<ellipse{nm}{a}{op}{fill}{st} rx="{num(n["ellipse"][0])}" ry="{num(n["ellipse"][1])}"/>'
    w,h,r=n['rect']; return f'<rect{nm}{a}{op}{fill}{st} x="{num(-w/2)}" y="{num(-h/2)}" width="{num(w)}" height="{num(h)}" rx="{num(r)}"/>'
def main():
    root=ET.parse(SRC).getroot(); ab=root.find('Artboard')
    tree=[node(n) for n in ab if n.tag=='Node'][0]
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">{to_svg(tree)}</svg>'
    out=sys.argv[1] if len(sys.argv)>1 else 'output/character.svg'
    open(out,'w').write(svg)
    if '--ts' in sys.argv:
        p=sys.argv[sys.argv.index('--ts')+1]
        open(p,'w').write('// 自動生成: character/scripts/export_svg.py(手で直さない)。絵の形の木。children は Rive と同じ「先が手前」の順。\n'
          'export type ArtNode = { t: "node"; name: string; x: number; y: number; children: ArtItem[] };\n'
          'export type ArtShape = { t: "shape"; name: string; x: number; y: number; opacity?: number; d?: string; ellipse?: [number, number]; rect?: [number, number, number]; fill?: string; fillOpacity?: number; evenodd?: boolean; stroke?: string; strokeWidth?: number; cap?: string; join?: string };\n'
          'export type ArtItem = ArtNode | ArtShape;\n'
          'export const ART: ArtNode = '+json.dumps(tree,ensure_ascii=False,separators=(',',':'))+';\n')
    print('svg',len(svg),'bytes')
main()
