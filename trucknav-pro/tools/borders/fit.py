# Moves the real-world state and country lines to where the game has them. Each of the game's road points knows its state
# (or country), and where a road goes from one into the other it knows both. The outlines are one net of points: at every
# crossing the line is put on the crossing, in between the shift runs evenly from one to the next (a straight line stays
# straight between two crossings), and where a road is still on the wrong side the line is moved past it.
# Step 2 of 3: python3 fit.py <ats|ets2>, run in the work dir of prep.mjs (needs numpy, scipy, shapely, opencv)
import json,sys,numpy as np,shapely,scipy.sparse as sp,scipy.sparse.linalg as sl
from scipy.spatial import cKDTree
from collections import defaultdict
game=sys.argv[1]; d=json.load(open(game+'.json')); STEP=100; MARGIN=40
A3={'AL':'ALB','A':'AUT','B':'BEL','BIH':'BIH','BG':'BGR','HR':'HRV','CZ':'CZE','DK':'DNK','EST':'EST','FI':'FIN','F':'FRA','D':'DEU','GR':'GRC','H':'HUN','IS':'ISL','I':'ITA','RKS':'KOS','LV':'LVA','LT':'LTU','L':'LUX','NMK':'MKD','MNE':'MNE','NL':'NLD','N':'NOR','PL':'POL','P':'PRT','RO':'ROU','RU':'RUS','SRB':'SRB','SK':'SVK','SLO':'SVN','E':'ESP','S':'SWE','CH':'CHE','TR':'TUR','GB':'GBR'} if game=='ets2' else {}
f=lambda c:A3.get(c,c)
nodes=[(x,y,f(c)) for x,y,c in d['nodes'] if c]; cross=[(x,y,f(a),f(b)) for x,y,a,b in d['cross'] if a and b]
bb=np.array([n[:2] for n in nodes],float); FAR={'ats':((-135000,-150000),(125000,145000)),'ets2':((-115000,-125000),(200000,125000))}[game]; lo=np.minimum(bb.min(0)-12000,FAR[0]); hi=np.maximum(bb.max(0)+12000,FAR[1])  # the whole map, also where the game has no roads yet
vid={}; V=[]
def v(x,y):
    k=(round(x,1),round(y,1)); i=vid.get(k)
    if i is None: i=vid[k]=len(V); V.append(k)
    return i
polys=[]; side=defaultdict(set); split={}
for c,rs in d['polys']:
    r0=np.array(rs[0]); 
    if (r0.max(0)<lo).any() or (r0.min(0)>hi).any(): continue
    rr=[]
    for r in rs:
        ids=[]
        n=len(r)-1
        for i in range(n):
            a,b=v(*r[i]),v(*r[i+1])
            if a==b: continue
            k=(min(a,b),max(a,b))
            if k not in split:
                p,q=np.array(V[k[0]]),np.array(V[k[1]]); m=max(1,int(np.hypot(*(q-p))//STEP)); split[k]=[k[0]]+[v(*(p+(q-p)*t/m)) for t in range(1,m)]+[k[1]]
            s=split[k]; s=s if s[0]==a else s[::-1]
            for g,h in zip(s,s[1:]): side[(min(g,h),max(g,h))].add(c)
            ids+=s[:-1]
        rr.append(ids)
    polys.append((c,rr))
P0=np.array(V,float); n=len(V); E=np.array([k for k in side if k[0]!=k[1]]); L=np.hypot(*(P0[E[:,0]]-P0[E[:,1]]).T)+0.05
print(game,'net',n,len(E),'shared edges km',sum(l for (k,l) in zip(E,L) if len(side[tuple(k)])>1)/1000)
W=sp.coo_matrix((np.r_[1/L,1/L],(np.r_[E[:,0],E[:,1]],np.r_[E[:,1],E[:,0]])),shape=(n,n)).tocsr(); Lap=(sp.diags(np.asarray(W.sum(1)).ravel())-W+sp.identity(n)*1e-9).tocsc()
pairV=defaultdict(set)
for k in map(tuple,E):
    s=sorted(side[k])
    for i in range(len(s)):
        for j in range(i+1,len(s)): pairV[(s[i],s[j])].update(k)
pairV={k:np.array(sorted(x)) for k,x in pairV.items()}
stV=defaultdict(set)
for k in map(tuple,E):
    for c in side[k]: stV[c].update(k)
stV={k:np.array(sorted(x)) for k,x in stV.items()}
def solve(ctrl):
    c=np.array(sorted(ctrl)); u=np.zeros((n,2)); val=np.array([ctrl[i] for i in c]); fr=np.setdiff1d(np.arange(n),c); lu=sl.splu(Lap[fr][:,fr]); rhs=-(Lap[fr][:,c]@val); u[c]=val; u[fr]=np.column_stack([lu.solve(rhs[:,0]),lu.solve(rhs[:,1])]); return u
xy=np.array([q[:2] for q in nodes],float); st=np.array([q[2] for q in nodes])
def wrong(P):
    g=defaultdict(list)
    for c,rr in polys: g[c].append(shapely.make_valid(shapely.Polygon(P[rr[0]],[P[r] for r in rr[1:] if len(r)>3])))
    g={c:shapely.union_all(q) for c,q in g.items()}; ptsS=shapely.points(xy); inn={}; w=[]
    tree_c=list(g); T=shapely.STRtree([g[c] for c in tree_c]); a,b=T.query(ptsS,'within'); own=np.full(len(xy),'',dtype=object)
    for i,j in zip(a,b):
        if tree_c[j]==st[i]: own[i]=st[i]
        elif own[i]=='' : own[i]=tree_c[j]
    return own,g
own,_=wrong(P0); bad0=(own!=st)&(own!=''); print('before: in the wrong state',bad0.sum(),'of',len(xy))
ctrl={}; hard=set(); miss=[]
# crossings: those close together (both carriageways) go as one
cr=defaultdict(list)
for x,y,a,b in cross: cr[tuple(sorted((a,b)))].append((x,y))
for pr,ps in cr.items():
    if pr not in pairV: miss.append((pr,ps[:2])); continue
    ps=np.array(ps); used=np.zeros(len(ps),bool); T=cKDTree(P0[pairV[pr]])
    for i in range(len(ps)):
        if used[i]: continue
        m=(np.hypot(*(ps-ps[i]).T)<150)&~used; used|=m; p=ps[m].mean(0); dist,j=T.query(p); j=pairV[pr][j]
        if dist>8000: miss.append((pr,p.tolist(),int(dist))); continue
        while j in ctrl:   # two crossings, one nearest point: the next free one along
            t=[q for q in W[j].indices if q not in ctrl]; 
            if not t: break
            j=t[0]
        ctrl[j]=p-P0[j]; hard.add(j)
print('crossings used',len(ctrl),'not used',miss)
# crossings that would fold the line (too steep against a neighbour) are left out here; the areas below still get them right
def okc(i,j):
    d0=np.hypot(*(P0[i]-P0[j])); return np.hypot(*(ctrl[i]-ctrl[j]))<=0.7*d0
ks=list(ctrl); T=cKDTree(P0[ks]); drop=True
while drop:
    ks=list(ctrl); T=cKDTree(P0[ks]); cnt={i:0 for i in ks}
    for q,i in enumerate(ks):
        for r in T.query_ball_point(P0[i],6000):
            if r!=q and not okc(i,ks[r]): cnt[i]+=1
    m=max(ks,key=lambda i:cnt[i]); drop=cnt[m]>0
    if drop: del ctrl[m]
print('kept for the shape',len(ctrl))
P=P0+solve(ctrl); own,g=wrong(P); print('after the crossings: wrong',((own!=st)&(own!='')).sum())
# areas, on a grid
import cv2
from scipy.ndimage import distance_transform_edt,gaussian_filter,label as comps
CELL=50; lo2=lo; hi2=hi; Wd,Hd=((hi2-lo2)/CELL).astype(int)+1; labs=sorted(g); li={c:i+1 for i,c in enumerate(labs)}
G=np.zeros((Hd,Wd),np.uint8); print('grid',Wd,Hd,len(labs)); px=lambda p:np.round((np.asarray(p)-lo2)/CELL*16-0*8).astype(np.int32)
for c in labs:
    for q in (g[c].geoms if hasattr(g[c],'geoms') else [g[c]]):
        if q.geom_type!='Polygon': continue
        M=[px(q.exterior.coords)]+[px(r.coords) for r in q.interiors]; b0=M[0].min(0)//16; b1=M[0].max(0)//16
        if (b1<0).any() or b0[0]>Wd or b0[1]>Hd: continue
        if q.interiors: t=np.zeros_like(G); cv2.fillPoly(t,M,1,shift=4); G[t>0]=li[c]
        else: cv2.fillPoly(G,M,li[c],shift=4)
ij=np.floor((xy-lo2)/CELL+0.5).astype(int); nl=np.array([li.get(c,0) for c in st]); okn=nl>0
at=lambda G:G[ij[:,1],ij[:,0]]
sea=G==0; G00=G.copy()
NG=np.zeros_like(G); NG[ij[okn,1],ij[okn,0]]=nl[okn]; near,(ny,nx)=distance_transform_edt(NG==0,return_indices=True); nearL=NG[ny,nx]
R0=float(sys.argv[2]) if len(sys.argv)>2 else 400
for it in range(6):
    w=(at(G)!=nl)&(at(G)>0)&okn; print('pass',it,'wrong on the grid',w.sum())
    if not w.any(): break
    B=np.ones_like(G); B[ij[w,1],ij[w,0]]=0; dm=distance_transform_edt(B).astype(np.float32)*CELL; G=np.where((dm<R0)&~sea,nearL,G)
    # loose specks go to what's around them
    for k in range(1,len(labs)+1):
        c,m=comps(G==k)
        if m<2: continue
        a=np.bincount(c.ravel()); a[0]=0
        for q in np.where((a>0)&(a<400))[0]:
            mm=c==q; ys,xs=np.where(mm); y0,y1,x0,x1=max(0,ys.min()-2),ys.max()+3,max(0,xs.min()-2),xs.max()+3; sub=mm[y0:y1,x0:x1]; ring=cv2.dilate(sub.astype(np.uint8),np.ones((3,3)))>0; v=G[y0:y1,x0:x1][ring&~sub]; v=v[v>0]
            if len(v): G[y0:y1,x0:x1][sub]=np.bincount(v).argmax()
np.savez_compressed(game+'.grid.npz',G0=G00,G=G,lo=lo2,cell=CELL,labs=np.array(labs))
