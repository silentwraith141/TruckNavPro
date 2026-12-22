// Step 1 of 3 for the state lines: the game's road points with their state, and the Natural Earth outlines, in game coordinates.
// node prep.mjs <ats|ets2> <parsed dir of the unpacker> <dir with Natural Earth .geojson files> <work dir>, then fit.py, then trace.py
import fs from 'node:fs'; import { toGame } from '../projection.mjs';
const game=process.argv[2], [, , , PARSED, NE, WORK]=process.argv, P=`${PARSED}/${game==='ats'?'usa':'europe'}`;
const C=JSON.parse(fs.readFileSync(P+'-countries.json')), code=new Map(C.map(c=>[c.id,c.code||c.token]));
const N=JSON.parse(fs.readFileSync(P+'-nodes.json')), out=[], cross=[];
for(const n of N){const a=n.forwardCountryId,b=n.backwardCountryId; if(!a&&!b)continue; const A=code.get(a),B=code.get(b); if(a&&b&&a!==b)cross.push([+n.x.toFixed(1),+n.y.toFixed(1),A,B]); else out.push([Math.round(n.x),Math.round(n.y),A||B]);}
const cities=JSON.parse(fs.readFileSync(P+'-cities.json')).map(c=>[c.name,c.x,c.y,(C.find(q=>q.token===c.countryToken)||{}).code]);
const lists=f=>JSON.parse(fs.readFileSync(`${NE}/${f}.geojson`)).features;
const box=game==='ats'?[-170,-55,12,62]:[-45,65,25,78], inb=(p)=>p[0]>=box[0]&&p[0]<=box[1]&&p[1]>=box[2]&&p[1]<=box[3];
const rings=g=>g?(g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[]):[], lines=g=>g?(g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[]):[];
const pr=l=>l.map(p=>toGame(game,p[0],p[1]).map(v=>+v.toFixed(1)));
const polys=[],bl=[];
if(game==='ats'){for(const f of lists('ne_10m_admin_1_states_provinces')){const q=f.properties;if(!/^(USA|CAN|MEX)$/.test(q.adm0_a3))continue;for(const p of rings(f.geometry))if(p[0].some(inb))polys.push([q.adm0_a3==='USA'?q.postal:q.adm0_a3+'-'+q.postal,p.map(pr)]);}
 for(const f of lists('ne_10m_admin_1_states_provinces_lines')){const q=f.properties;if(q.FEATURECLA!=='Admin-1 boundary'||!/^(USA|CAN|MEX)$/.test(q.ADM0_A3||''))continue;for(const l of lines(f.geometry))if(l.some(inb))bl.push([0,pr(l)]);}}
else for(const f of lists('ne_10m_admin_0_countries')){const q=f.properties;for(const p of rings(f.geometry))if(p[0].some(inb))polys.push([q.ADM0_A3,p.map(pr)]);}
for(const f of lists('ne_10m_admin_0_boundary_lines_land'))for(const l of lines(f.geometry))if(l.some(inb))bl.push([1,pr(l),f.properties.ADM0_A3_L,f.properties.ADM0_A3_R]);
fs.writeFileSync(`${WORK}/${game}.json`,JSON.stringify({nodes:out,cross,cities,polys,lines:bl,codes:C.map(c=>[c.code,c.name])}));
console.log(game,out.length,cross.length,cities.length,polys.length,bl.length,JSON.stringify(C.map(c=>c.code)));
