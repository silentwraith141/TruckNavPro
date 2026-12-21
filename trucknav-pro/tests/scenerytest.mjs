// Which hidden roads are drawn as scenery (tools/scenery.mjs, 2.15.0)
import { pickScenery } from '../tools/scenery.mjs';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL: ' + m); } };
const lane = (k, n) => Array(n).fill('traffic_lane.road.' + k);
const looks = new Map([['hw', { lanesLeft: lane('motorway', 2), lanesRight: lane('motorway', 2) }], ['town', { lanesLeft: lane('local', 1), lanesRight: lane('local', 1) }],
  ['rail', { lanesLeft: ['traffic_lane.train'], lanesRight: [] }]]);
const nodes = new Map(); for (let i = 0; i < 40; i++) nodes.set('n' + i, { x: i * 100, y: 0, rotation: 0 });
const R = (a, b, look, hidden, length = 100) => ({ startNodeUid: 'n' + a, endNodeUid: 'n' + b, look, hidden, length });
const P = (...us) => ({ nodeUids: us.map((u) => 'n' + u) });
const pick = (roads, prefabs, max) => pickScenery({ roads, nodes, looks, prefabs, max });
// Mannheim: a hidden highway between two cloverleaf junctions
{ const roads = [R(0, 1, 'hw'), R(2, 3, 'hw', true), R(3, 4, 'hw', true), R(5, 6, 'hw')];
  const s = pick(roads, [P(1, 2), P(4, 5)]); ok(s.has(1) && s.has(2), 'a hidden highway between two junctions is drawn'); ok(!s.has(0) && !s.has(3), 'visible roads are not scenery'); }
// Jefferson City: hidden town streets off a junction, one of them a dead end
{ const roads = [R(0, 1, 'town'), R(2, 3, 'town', true), R(3, 4, 'town', true)];
  ok(pick(roads, [P(1, 2)]).size === 0, 'a hidden town street that just stops is not drawn'); }
// hidden town streets between two town junctions, nowhere near a highway
{ const roads = [R(0, 1, 'town'), R(2, 3, 'town', true), R(4, 5, 'town')];
  ok(pick(roads, [P(1, 2), P(3, 4)]).size === 0, 'hidden streets that only join town junctions are not drawn'); }
// a hidden local ramp joining a junction that a highway runs into
{ const roads = [R(0, 1, 'hw'), R(2, 3, 'town', true), R(4, 5, 'town')];
  ok(pick(roads, [P(1, 2), P(3, 4)]).size === 1, 'a hidden ramp at a highway junction is drawn'); }
// a hidden highway that runs on past the distance limit (it doesn't stop there)
{ const roads = [R(0, 1, 'hw'), R(2, 3, 'hw', true, 300), R(3, 4, 'hw', true, 300), R(4, 5, 'hw', true, 300)];
  const s = pick(roads, [P(1, 2)], 600); ok(s.has(1) && s.has(2) && !s.has(3), 'a hidden highway is drawn up to the limit, then left off'); }
// a hidden end at a hidden junction piece still counts as a junction
{ const roads = [R(0, 1, 'hw'), R(2, 3, 'hw', true)];
  ok(pick(roads, [P(1, 2), { hidden: true, nodeUids: ['n3', 'n9'] }]).size === 1, 'a hidden road into a hidden junction is drawn'); }
// rail is never scenery road
{ const roads = [R(0, 1, 'hw'), R(2, 3, 'rail', true), R(4, 5, 'hw')]; ok(pick(roads, [P(1, 2), P(3, 4)]).size === 0, 'rail lines are not drawn as roads'); }
console.log(bad ? `${bad} failed` : 'all scenery road checks passed'); process.exit(bad ? 1 : 0);
