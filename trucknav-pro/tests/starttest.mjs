// Where a route starts (2.13.8): on a long straight road the next road point can be hundreds of metres ahead. A route
// (ours, or the game's after a U-turn) that started there left the truck "off route" at once, so it was planned again
// and again, and the game's route (with your pins and stops) was dropped. It now includes the piece you're on.
import { Router } from '../server/router.mjs';
import { buildRoute, trackProgress, offRoute } from '../server/nav.mjs';
import { buildGameRoute } from '../server/gameroute.mjs';

let fails = 0; const check = (ok, text) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) fails++; };
// a two-way road along x with road points at the given x positions (y = 0), then a right turn at the end
function road(points) {
  const xs = [], ys = [], adj = new Map(); const node = (x, y) => (xs.push(x), ys.push(y), xs.length - 1);
  const edge = (s, t) => { if (!adj.has(s)) adj.set(s, []); adj.get(s).push(t); };
  const ns = points.map((x) => node(x, 0)); const last = ns[ns.length - 1];
  const side = []; for (let y = 20; y <= 600; y += 20) side.push(node(points[points.length - 1], y));
  const chain = (a) => { for (let k = 0; k + 1 < a.length; k++) { edge(a[k] * 2, a[k + 1] * 2); edge(a[k + 1] * 2 + 1, a[k] * 2 + 1); } };
  chain(ns); chain([last, ...side]);
  const N = xs.length, off = new Uint32Array(2 * N + 1), to = [], dist = [], dur = [];
  for (let s = 0; s < 2 * N; s++) { off[s] = to.length; for (const t of adj.get(s) || []) { to.push(t); const L = Math.hypot(xs[t >> 1] - xs[s >> 1], ys[t >> 1] - ys[s >> 1]); dist.push(L); dur.push(L / 20); } }
  off[2 * N] = to.length;
  const md = { N, x: Float32Array.from(xs), y: Float32Array.from(ys), off, to: Uint32Array.from(to), dist: Float32Array.from(dist), dur: Float32Array.from(dur), flags: new Uint8Array(to.length), rb: new Map(), lanes: new Map(), rot: null };
  md.near = (x, y, r) => { const out = []; for (let i = 0; i < N; i++) { const d = Math.hypot(md.x[i] - x, md.y[i] - y); if (d <= r) out.push([i, d]); } return out.sort((a, b) => a[1] - b[1]); };
  md.nearest = (x, y) => { const n = md.near(x, y, 1e9); return n.length ? n[0][0] : -1; };
  return { md, end: side[side.length - 1] };
}
const truck = { x: 210, y: 1, hx: 1, hy: 0 }; // between road points at 0 and 600, driving towards 600

console.log('1. Our own route from the middle of a 600 m road piece');
{ const { md, end } = road([0, 600, 1200]), router = new Router(md);
  const piece = router.pieceUnder(truck.x, truck.y, truck.hx, truck.hy);
  const found = router.search(router.startStates(truck.x, truck.y, truck.hx, truck.hy), new Set([end]));
  for (const [label, states] of [['before', found.states], ['now', router.withPiece(found.states, piece)]]) {
    const r = buildRoute(md, router, states, { label: 'x' }); const p = trackProgress(r, truck.x, truck.y);
    console.log(`  ${label}: ${p.offset.toFixed(0)} m off the route at the start${offRoute(p, 1, 0, 15) ? ' → "off route", planned again' : ''}`);
    if (label === 'now') check(p.offset < 5 && !offRoute(p, 1, 0, 15), 'on the route from the first metre');
  } }

console.log('2. The game\'s route after a U-turn: its first point is the next road point, 390 m ahead');
{ const { md, end } = road([0, 600, 1200]), router = new Router(md);
  const items = [600, 1200].map((x) => ({ x, y: 0 })).concat([200, 400, 600].map((y) => ({ x: 1200, y })));
  const old = buildGameRoute(md, router, items, () => ({ label: 'Pin' })), now = buildGameRoute(md, router, items, () => ({ label: 'Pin' }), truck);
  for (const [label, res] of [['before', old], ['now', now]]) { const p = trackProgress(res.route, truck.x, truck.y); console.log(`  ${label}: ${p.offset.toFixed(0)} m off the game's route`); if (label === 'now') check(p.offset < 5, 'on the game\'s route, so its pins and stops are kept'); } }

console.log('3. Road points close together (a normal road): nothing changes');
{ const pts = []; for (let x = 0; x <= 1200; x += 30) pts.push(x); const { md, end } = road(pts), router = new Router(md);
  const found = router.search(router.startStates(truck.x, truck.y, truck.hx, truck.hy), new Set([end]));
  const r0 = buildRoute(md, router, found.states, { label: 'x' }), r = buildRoute(md, router, router.withPiece(found.states, router.pieceUnder(truck.x, truck.y, truck.hx, truck.hy)), { label: 'x' });
  const say = (rt) => rt.maneuvers.map((m) => m.type + (m.mod ? ' ' + m.mod : '')).join(', ');
  check(trackProgress(r, truck.x, truck.y).offset < 5 && say(r) === say(r0), `on the route, same directions as before (${say(r)})`); }

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exitCode = fails ? 1 : 0;
