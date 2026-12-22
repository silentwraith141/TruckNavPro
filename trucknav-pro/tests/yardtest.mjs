const { yardOutside, yardAt, lotAt, gateInside } = await import('../server/yard.mjs');
const { buildRoute } = await import('../server/nav.mjs');
// a yard 120 x 70 m, turned 40°: a driveway loop, 4 delivery spots along it, a gate on the street side
const A = 40 * Math.PI / 180, R = ([u, v]) => [u * Math.cos(A) - v * Math.sin(A), u * Math.sin(A) + v * Math.cos(A)];
const drv = [[0, 0], [100, 0], [100, 50], [0, 50]].map(R), gate = R([50, -15]);
const p = [...drv.flat(), ...gate], e = [0, 1, 1, 2, 2, 3, 3, 0, 4, 0];
const spots = [[20, 15], [40, 15], [60, 15], [80, 15]].map((q) => [...R(q), 0, 'unload']);
// the old box: the whole piece, incl. its road connection out on the street (25 m out from the gate)
const street = R([50, -40]), all = [...drv, gate, street, ...spots.map((s) => [s[0], s[1]])];
const box = [Math.min(...all.map((q) => q[0])), Math.min(...all.map((q) => q[1])), Math.max(...all.map((q) => q[0])), Math.max(...all.map((q) => q[1]))];
const c = { n: 'Test yard', yard: { p, e, x: [4] }, spots, box, node: 0 };
const oldOut = (x, y) => Math.max(box[0] - x, x - box[2], box[1] - y, y - box[3], 0);
let bad = 0;
const T = (name, [u, v], wantIn, world) => { const [x, y] = world ? [u, v] : R([u, v]), d = yardOutside(c, x, y), inn = d === 0, was = oldOut(x, y) === 0; if (inn !== wantIn) bad++;
  console.log(`${inn === wantIn ? 'ok  ' : 'FAIL'} ${name}: ${inn ? 'in the yard' : `outside (${d.toFixed(0)} m)`}   [old box: ${was ? 'in the yard' : 'outside'}]`); };
T('At a delivery spot', [40, 15], true);
T('On the driveway at the back', [60, 50], true);
T('Just inside the gate', [50, -12], true);
T('On the street in front of the gate', [50, -40], false);
T('Across the street', [50, -60], false);
T('Empty corner of the old box (next door)', [box[0] + 3, box[1] + 3], false, true);
T('Other empty corner of the old box', [box[2] - 3, box[3] - 3], false, true);
T('Beside the yard, 40 m from its side', [140, 25], false);
{ // a company without driveways in the game's data, as 4 in 5 are (2.18.3): Icaria in Kavala, spots only
  const k = { n: 'Icaria', box: [57427, 52913, 57537, 53035], spots: [[57450.5, 52985.1], [57476.5, 52987.9], [57465.2, 52932.9], [57534.5, 53000.6], [57452.6, 52940], [57514.6, 52965.3]] }, md = { places: { companies: [k] } };
  const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };
  ok(lotAt(md, 57474.8, 53006.6) === k && lotAt(md, 57479, 53026) === k, 'no driveways known: backing up to the trailer is in the yard');
  ok(!lotAt(md, 57400, 52859), 'no driveways known: the road outside is not');
  ok(!yardAt(md, 57474.8, 53006.6), 'no driveways known: no path along them either');
}
// the turn out of the gate onto the road: a road running past the gate (east-west in the yard's frame)
for (const [dir, want] of [[1, 'right'], [-1, 'left']]) {
  const xs = [], ys = [], adj = new Map(), node = (x, y) => (xs.push(x), ys.push(y), xs.length - 1), edge = (s, t) => { if (!adj.has(s)) adj.set(s, []); adj.get(s).push(t); };
  const g = node(0, 0), east = [], west = []; for (let k = 1; k <= 15; k++) { east.push(node(k * 20, 0)); west.push(node(-k * 20, 0)); }
  let pe = g, pw = g; for (const nd of east) { edge(pe * 2, nd * 2); edge(nd * 2 + 1, pe * 2 + 1); pe = nd; } for (const nd of west) { edge(pw * 2 + 1, nd * 2 + 1); edge(nd * 2, pw * 2); pw = nd; }
  const N = xs.length, off = new Uint32Array(2 * N + 1), to = [], dist = [], dur = [];
  for (let s = 0; s < 2 * N; s++) { off[s] = to.length; for (const t of adj.get(s) || []) { to.push(t); const L = Math.hypot(xs[t >> 1] - xs[s >> 1], ys[t >> 1] - ys[s >> 1]); dist.push(L); dur.push(L / 12); } }
  off[2 * N] = to.length;
  const md = { x: Float32Array.from(xs), y: Float32Array.from(ys), off, to: Uint32Array.from(to), dist: Float32Array.from(dist), dur: Float32Array.from(dur), rb: new Map(), lanes: new Map(), rot: null };
  const router = { edgeBetween: (s, t) => { for (let k = md.off[s]; k < md.off[s + 1]; k++) if (md.to[k] === t) return k; return -1; } };
  // the yard is to the south (y > 0 is south): you come out heading north; east is to your right
  const st = dir > 0 ? [g * 2, ...east.map((n) => n * 2)] : [g * 2 + 1, ...west.map((n) => n * 2 + 1)];
  const r = buildRoute(md, router, st, { label: 'x', startFrom: { x: 0, y: 25 } });
  const m = r.maneuvers.filter((q) => q.type !== 'arrive').map((q) => `${q.type} ${q.mod}`).join(', ') || '(nothing)';
  const ok = m === `turn ${want}`; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} Pulling out of the gate, route goes ${want}: ${m}`);
}
console.log(bad ? `${bad} failed` : 'all passed');
