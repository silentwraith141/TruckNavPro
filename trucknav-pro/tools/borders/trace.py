# Step 3 of 3: python3 trace.py <ats|ets2> 1.5 in the work dir. The lines between the areas: pulled tight where a road pushed them
# off course, with their natural shape put back wherever no road is in the way
import json,sys,numpy as np,shapely,cv2
from shapely.ops import linemerge
import contourpy
game=sys.argv[1]; SG=float(sys.argv[2]); z=np.load(game+'.grid.npz'); G=z['G']; lo=z['lo']; CELL=int(z['cell']); labs=[str(q) for q in z['labs']]
d=json.load(open(game+'.json')); H,Wd=G.shape
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree
G0=z['G0']; e=np.zeros(G.shape,bool); e[:,:-1]|=G0[:,:-1]!=G0[:,1:]; e[:-1]|=G0[:-1]!=G0[1:]; far=distance_transform_edt(~e)*CELL
nd=np.array([n[:2] for n in d['nodes'] if n[2]],float); KT=cKDTree(nd)
def tight(L):
    # as short as it can be with every road point still on its own side; only where the line had to leave its natural course
    L=np.array(shapely.LineString(L).segmentize(400).coords); n=len(L); q=np.clip(np.round((L-lo)/CELL).astype(int),0,[Wd-1,H-1]); act=far[q[:,1],q[:,0]]>75
    cum=np.r_[0,np.cumsum(np.hypot(*np.diff(L,axis=0).T))]; a2=act.copy()
    for i in np.where(act)[0]: a2|=np.abs(cum-cum[i])<2500
    res=[]; i=0
    while i<n:
        if not a2[i]: res.append(L[i]); i+=1; continue
        j=i
        while j+1<n and a2[j+1]: j+=1
        R=L[i:j+1]; m=len(R); c=[1e18]*m; c[0]=0; prev=[0]*m
        for u in range(m-1):
            for w in range(u+1,m):
                ch=np.hypot(*(R[w]-R[u]))
                if cum[i+w]-cum[i+u]>14000: break
                cost=c[u]+ch+60
                if cost>=c[w]: continue
                if w>u+1:
                    seg=shapely.LineString([R[u],R[w]]); mid=(R[u:w+1].max(0)+R[u:w+1].min(0))/2; rad=np.hypot(*(R[u:w+1].max(0)-R[u:w+1].min(0)))/2+50; k=KT.query_ball_point(mid,rad)
                    if k:
                        pt=shapely.points(nd[k]); 
                        if (shapely.distance(seg,pt)<25).any(): continue
                        pg=shapely.make_valid(shapely.Polygon(R[u:w+1])) if w>u+1 else None
                        if shapely.intersects(pg,pt).any(): continue
                c[w]=cost; prev[w]=u
        p=[m-1]
        while p[-1]: p.append(prev[p[-1]])
        res+=[R[v] for v in p[::-1]]; i=j+1
    return np.array(res)
cty=lambda c:c.split('-')[0] if '-' in c else ('USA' if game=='ats' else c)
from shapely.ops import substring
def contours(G):
    pairs={}
    for A,B in ((G[:,:-1],G[:,1:]),(G[:-1],G[1:])):
        m=(A!=B)&(A>0)&(B>0); ys,xs=np.where(m)
        for a,b,y,x in zip(A[m],B[m],ys,xs):
            k=(int(min(a,b)),int(max(a,b))); q=pairs.setdefault(k,[1e9,1e9,0,0]); q[0]=min(q[0],y);q[1]=min(q[1],x);q[2]=max(q[2],y);q[3]=max(q[3],x)
    pad=int(SG*5)+4; res={}
    for (a,b),(y0,x0,y1,x1) in pairs.items():
        y0=max(0,y0-pad);x0=max(0,x0-pad);y1=min(H,y1+pad);x1=min(Wd,x1+pad); g=G[y0:y1,x0:x1]; S={}
        for k in np.unique(g): S[int(k)]=cv2.GaussianBlur((g==k).astype(np.float32),(0,0),SG)
        D=S[a]-S[b]; oth=np.max([v for k,v in S.items() if k not in(a,b)],axis=0) if len(S)>2 else np.zeros_like(D)
        D=np.ma.array(D,mask=(S[a]+S[b])<0.02)
        for l in contourpy.contour_generator(z=D).lines(0):
            yy=np.clip(np.round(l[:,1]).astype(int),0,D.shape[0]-1); xx=np.clip(np.round(l[:,0]).astype(int),0,D.shape[1]-1); ok=S[a][yy,xx]>=oth[yy,xx]-0.03; run=[]
            for p,q in list(zip(l,ok))+[(None,False)]:
                if q: run.append(p)
                else:
                    if len(run)>8: res.setdefault((a,b),[]).append((np.array(run)+[x0,y0])*CELL+lo)
                    run=[]
    return res
new=contours(G); prior={k:[shapely.LineString(r).simplify(12) for r in v] for k,v in contours(G0).items()}
def clear(chord,L):
    c=np.vstack([chord,L]); mid=(c.max(0)+c.min(0))/2; k=KT.query_ball_point(mid,np.hypot(*(c.max(0)-c.min(0)))/2+50)
    if not k: return True
    pt=shapely.points(nd[k])
    if (shapely.distance(shapely.LineString(L),pt)<25).any() : return False
    return not shapely.intersects(shapely.make_valid(shapely.Polygon(np.vstack([L,chord[::-1]]))),pt).any()
def natural(T,pr):
    if pr not in prior: return T
    o=[T[0]]
    for a,b in zip(T,T[1:]):
        ch=np.hypot(*(b-a)); ins=None
        if ch>600:
            best=min(prior[pr],key=lambda l:l.distance(shapely.Point(a))+l.distance(shapely.Point(b))); u,w=best.project(shapely.Point(a)),best.project(shapely.Point(b))
            if 0.35*ch<abs(w-u)<3*ch+500:
                q=np.array(substring(best,u,w).coords); 
                if len(q)>2:
                    s=np.r_[0,np.cumsum(np.hypot(*np.diff(q,axis=0).T))]; f=(s/s[-1])[:,None]; q2=q+(a-q[0])*(1-f)+(b-q[-1])*f; base=a+(b-a)*f
                    for al in (1,.7,.45,.25,.12):
                        c=base+(q2-base)*al
                        if clear(np.array([a,b]),c): ins=c[1:-1]; break
        if ins is not None: o+=list(ins)
        o.append(b)
    return np.array(o)
out=[]
for (a,b),rs in new.items():
    for r in rs:
        tt=tight(shapely.LineString(r).simplify(12).coords); ls=shapely.LineString(natural(tt,(a,b))).simplify(12)
        if not ls.is_simple: ls=shapely.LineString(tt); print('kept plain',labs[a-1],labs[b-1],ls.is_simple)
        if ls.length>1500: out.append([1 if cty(labs[a-1])!=cty(labs[b-1]) else 0,[[round(u),round(v)] for u,v in ls.coords],labs[a-1],labs[b-1]])
old=[[l[0],l[1]] for l in d['lines']]
LS=[shapely.LineString(x[1]) for x in out]
json.dump({'new':out,'old':old},open(game+'.lines.json','w')); print('crossing each other:',sum(1 for i,p in enumerate(LS) for q in LS[:i] if p.crosses(q)),'crossing itself:',[(x[2],x[3]) for p,x in zip(LS,out) if not p.is_simple]); print(len(out),'lines',sum(len(l[1]) for l in out),'points')
# what the app's map layer is made from: copy it to tools/borders/<game>.json, then node tools/build-nature.mjs --borders
enc=[]
for k,l,a,b in out:
    e=[]; px=py=0
    for x,y in l: e+=[x-px,y-py]; px,py=x,y
    enc.append([k,a,b,e])
json.dump({'about':"state / province lines (0) and country borders (1), game coordinates [x, y, then steps]: Natural Earth outlines moved to where the game's roads cross them (tools/borders/fit.py)",'lines':enc},open(game+'.borders.json','w'),separators=(',',':'))
