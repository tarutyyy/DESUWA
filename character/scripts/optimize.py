"""Numeric search over geometry.json parameters (Nelder-Mead, bounded by clipping).
usage: optimize.py GROUP   (GROUP: eyes|shadow|body)  — logs every render to iterations/log.jsonl"""
import json, sys, copy, time, numpy as np
from scipy.optimize import minimize
sys.path.insert(0,'scripts')
import render, evaluate as ev
T=json.load(open('validation/thresholds.json'))
GROUPS={
 'eyes':(['eye.left_cx','eye.right_cx','eye.cy','eye.width','eye.height','eye.corner_radius'],['left_eye_iou','right_eye_iou']),
 'shadow':(['shadow.cx','shadow.cy','shadow.rx','shadow.ry'],['ground_shadow_iou']),
 'body':(['body.cx','body.cy','body.rx','body.ry'],['character_silhouette_iou','foreground_ssim']),
}
def get(g,k): a,b=k.split('.'); return g[a][b]
def put(g,k,v): a,b=k.split('.'); g[a][b]=float(v)
def budget_used():
    try: return sum(1 for _ in open('iterations/log.jsonl'))
    except FileNotFoundError: return 0
def main(group,maxit=80):
    keys,mets=GROUPS[group]; g0=json.load(open('design/geometry.json')); x0=np.array([get(g0,k) for k in keys])
    best=[1e9,None]
    def f(x):
        if budget_used()>=300: raise SystemExit('BUDGET_EXCEEDED')
        g=copy.deepcopy(g0)
        for k,v in zip(keys,x): put(g,k,v)
        if g['eye']['corner_radius']>min(g['eye']['width'],g['eye']['height'])/2: return 1e3
        json.dump(g,open('design/geometry.json','w'),indent=1)
        render.render('/tmp/opt.png'); r=ev.evaluate('/tmp/opt.png')
        loss=sum(1-r[m] for m in mets)
        open('iterations/log.jsonl','a').write(json.dumps(dict(t=time.time(),group=group,x=list(map(float,x)),loss=loss,**{m:r[m] for m in mets}))+'\n')
        if loss<best[0]: best[:]=[loss,list(x)]
        return loss
    minimize(f,x0,method='Nelder-Mead',options=dict(maxfev=maxit,xatol=0.05,fatol=1e-5,initial_simplex=x0+np.vstack([np.zeros(len(x0)),np.diag(np.maximum(np.abs(x0)*0.02,1.0))])))
    g=copy.deepcopy(g0)
    for k,v in zip(keys,best[1]): put(g,k,v)
    json.dump(g,open('design/geometry.json','w'),indent=1); print(group,'best loss',best[0],dict(zip(keys,best[1])))
if __name__=='__main__': main(sys.argv[1],int(sys.argv[2]) if len(sys.argv)>2 else 80)
