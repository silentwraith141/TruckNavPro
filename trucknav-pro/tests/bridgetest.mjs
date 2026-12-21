// Bridges and overpasses (tools/bridges.mjs): a road over a junction's inside lanes (2.15, Mannheim), over another road,
// and the cases that must stay on the ground.
import { makeBridgeFinder } from '../tools/bridges.mjs';
let fail = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fail++; };
// a straight road from (-200, 0) to (200, 0) at height h
const nodes = (h, h2 = h) => new Map([['1', { x: -200, y: 0, z: h, rotation: 0 }], ['2', { x: 200, y: 0, z: h2, rotation: 0 }]]);
const roads = [{ startNodeUid: 1, endNodeUid: 2 }];
const line = [-200, 0, -100, 0, 0, 0, 100, 0, 200, 0];
// junction lanes running north-south through x = 0 (a junction with no road ends near the crossing)
const lanes = (z) => [-3, 0, 3].map((x) => { const pts = [], zs = []; for (let y = -60; y <= 60; y += 6) { pts.push(x, y); zs.push(z); } return { pts, z: zs }; });
const len = (p) => { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; };

let f = makeBridgeFinder({ roads, nodes: nodes(8), elevation: [], lanes: lanes(0) });
let r = f.runs(line);
ok(r.length === 1 && r[0].pts.some((v, i) => i % 2 === 0 && Math.abs(v) < 5) && len(r[0].pts) < 120, 'road 8 m above a junction\'s lanes: one short bridge piece over the junction');
ok(r.length === 1 && r[0].h === 8, 'the bridge piece knows its height');
f = makeBridgeFinder({ roads, nodes: nodes(0), elevation: [], lanes: lanes(0) });
ok(f.runs(line).length === 0, 'road at the same height as the junction: no bridge');
f = makeBridgeFinder({ roads, nodes: nodes(0), elevation: [], lanes: lanes(8) });
ok(f.runs(line).length === 0, 'road under the junction: the road is not drawn as a bridge');
f = makeBridgeFinder({ roads, nodes: nodes(3), elevation: [], lanes: lanes(0) });
ok(f.runs(line).length === 0, 'only 3 m higher (a slope): no bridge');
// lanes running alongside (parallel) 8 m lower: a cutting, not an overpass
const side = [{ pts: [-60, 4, 0, 4, 60, 4], z: [0, 0, 0] }];
f = makeBridgeFinder({ roads, nodes: nodes(8), elevation: [], lanes: side });
ok(f.runs(line).length === 0, 'lanes running alongside lower down: no bridge');
f = makeBridgeFinder({ roads, nodes: nodes(8), elevation: [] });
ok(f.runs(line).length === 0, 'no junction lanes given: same as before (no bridge)');
// the old road-over-road case still works
const n2 = new Map([...nodes(8), ['3', { x: 0, y: -200, z: 0, rotation: Math.PI / 2 }], ['4', { x: 0, y: 200, z: 0, rotation: Math.PI / 2 }]]);
f = makeBridgeFinder({ roads: [...roads, { startNodeUid: 3, endNodeUid: 4 }], nodes: n2, elevation: [] });
ok(f.runs(line).length === 1, 'road over another road: still a bridge');
ok(f.runs([0, -200, 0, 0, 0, 200]).length === 0, 'and the road underneath is not');
console.log(fail ? `${fail} FAILED` : 'all bridge checks passed');
process.exitCode = fail ? 1 : 0;
