// The route line sits in the lanes that go your way (web/app.js laneCompute / laneOut, 2.18.0): one lane: its middle;
// several: the middle of them all. Runs the app's own code on made-up roads.
import fs from 'node:fs';
let bad = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };
const src = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return src.slice(i, j); };
const code = cut('function ferryLegs(', 'function ferryCurve(') + cut('const LR = {', 'const JOG_CACHE') + cut('function fitLanes(', '// lane arrows for the card');
const make = (S) => new Function('S', 'SET', 'LANE_W', 'performance', code + '; return { laneCompute, laneOut };')(S, {}, 4.5, { now: () => 0 });
const W = 4.5, seg = (x0, x1, y = 500) => [x0, y, (x0 + x1) / 2, y, x1, y];
// roads: { pts, left, right, off }; curves: [[x, y, ...]]; one 2 km tile. The route runs along y = 500 from x = 0 to 2000
function run({ roads, curves = [], ways, maneuvers = [], xs, lh = false, y = 500 }) {
  const tile = { data: { ox: 0, oy: 0, lh, detail: roads.map((r) => ({ off: 0, ...r })), curves: { list: curves } } };
  const S = { meta: { levels: [{ size: 2000 }] }, tiles: new Map([['0/0_0', tile]]) }, r = { n: xs.length, xs, ys: xs.map(() => y), draw: null, ways, maneuvers }, A = make(S), L = A.laneCompute(r, 0), D = A.laneOut(L, 1);
  const at = (x) => { let b = null; for (let i = 0; i < D.c.length; i += 2) if (!b || Math.abs(D.c[i] - x) < Math.abs(b[0] - x)) b = [D.c[i], D.c[i + 1]]; return b[1] - 500; };
  let gap = 0; for (let i = 2; i < D.c.length; i += 2) if (D.c[i] < 1700) gap = Math.max(gap, Math.hypot(D.c[i] - D.c[i - 2], D.c[i + 1] - D.c[i - 1]));
  return { at, gap };
}
const near = (a, b, t = 0.4) => Math.abs(a - b) < t, one = (n) => ({ left: 0, right: n });
{ const R = run({ roads: [{ pts: seg(0, 2000), ...one(1) }], ways: [], xs: [0, 1000, 2000] }); ok(near(R.at(500), 0), 'one lane: in its middle'); ok(R.gap <= 4.2, 'a point every 4 m or less, however far apart the route\'s own are'); }
{ const R = run({ roads: [{ pts: seg(0, 2000), left: 1, right: 1 }], ways: [], xs: [0, 1000, 2000] }); ok(near(R.at(500), 2.25), 'two-way road: your own side'); }
{ const R = run({ roads: [{ pts: seg(0, 2000), left: 1, right: 1 }], ways: [], xs: [0, 1000, 2000], lh: true }); ok(near(R.at(500), -2.25), 'in the UK: the left side'); }
{ // a two-way road with two leftover one-way lines on top of it, the one on the oncoming side going your way (2.18.3, Kavala):
  // coming off a small road on the left, the line stayed on that one, against the traffic
  const roads = [{ pts: seg(0, 980, 494), ...one(1) }, { pts: seg(1000, 2000), left: 2, right: 2, off: 2 }, { pts: seg(990, 2000, 492.5), ...one(2) }];
  const R = run({ roads, ways: [], xs: [0, 990, 1000, 2000] }); ok(near(R.at(1500), 5.5, 0.6), 'leftover lines on top of a road: your own side');
}
{ // a ferry crossing: no points filled in along it
  const R = run({ roads: [{ pts: seg(0, 600), left: 1, right: 1 }, { pts: seg(1400, 2000), left: 1, right: 1 }], ways: [], xs: [0, 600, 1400, 2000], maneuvers: [{ type: 'ferry', i: 1, x: 600, y: 500, land: { i: 2, x: 1400, y: 500 } }] });
  ok(R.gap > 700, 'a ferry crossing: nothing filled in along it');
}
{ // three lanes, a junction at 1000 to 1040, lanes straight through
  const roads = [{ pts: seg(0, 1000), ...one(3) }, { pts: seg(1040, 2000), ...one(3) }], curves = [-W, 0, W].map((o) => seg(1000, 1040, 500 + o)), xs = [0, 1000, 1040, 2000];
  let R = run({ roads, curves, ways: [[1, 'T>T|T>T|a']], xs }); ok(near(R.at(980), -2.25), 'two of three lanes go your way: between the two'); ok(near(R.at(1020), -2.25), 'and through the junction as well'); ok(near(R.at(200), 0), 'long before it: the middle of all three');
  R = run({ roads, curves, ways: [[1, 'T|T|a>a']], xs }); ok(near(R.at(980), W), 'only the right lane: in it');
  R = run({ roads, curves, ways: [[1, 'T>T|T>T|T>T']], xs }); ok(near(R.at(980), 0), 'all three: the middle one');
  R = run({ roads, curves, ways: [[1, 'A>A|T|T']], xs, maneuvers: [{ i: 1, x: 1000, y: 500, type: 'keep', mod: 'left', lanes: 'A>A|T|T' }] }); ok(near(R.at(980), -W), 'only the left lane: in it');
  let s = 0; for (let x = 420; x < 1400; x += 4) s = Math.max(s, Math.abs(R.at(x + 4) - R.at(x))); ok(s < 0.65, 'it moves over gently, never with a jump');
}
{ // two junctions close together: right lane for the first, left for the second
  const roads = [{ pts: seg(0, 1000), ...one(2) }, { pts: seg(1020, 1300), ...one(2) }, { pts: seg(1320, 2000), ...one(2) }], curves = [-2.25, 2.25].flatMap((o) => [seg(1000, 1020, 500 + o), seg(1300, 1320, 500 + o)]);
  const R = run({ roads, curves, ways: [[1, 'T|a>a'], [3, 'A>A|T']], xs: [0, 1000, 1020, 1300, 1320, 2000] }); ok(near(R.at(970), 2.25) && near(R.at(1290), -2.25), 'two junctions close together: each its own lane, in order');
}
{ // a driveway just before a light: both lanes go past the driveway, only the right one turns at the light (2.18.3)
  const roads = [{ pts: seg(0, 1000), ...one(2) }, { pts: seg(1020, 1090), ...one(2) }, { pts: seg(1110, 2000), ...one(2) }], curves = [-2.25, 2.25].flatMap((o) => [seg(1000, 1020, 500 + o), seg(1090, 1110, 500 + o)]);
  for (const first of ['T>T|T>T', 'B|T>T|T>T']) { const R = run({ roads, curves, ways: [[1, first], [3, 'T|a>a']], xs: [0, 1000, 1020, 1090, 1110, 2000] }); ok(near(R.at(960), 2.25), `both lanes work here, one at the next light: in that one already (${first})`); }
}
console.log(bad ? `${bad} FAILED` : 'all route-line tests passed'); if (bad) process.exitCode = 1;
