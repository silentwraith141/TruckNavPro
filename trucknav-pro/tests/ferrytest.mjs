// Ferries (2.13.9): a route over the water says "Take the ferry", draws the crossing straight, makes no turns out of the
// line over the water, and picks up again at the far port; the game's route is followed all the way across.
import { buildRoute, trackProgress, crossingsAhead } from '../server/nav.mjs';
import { MapData, portsFrom } from '../server/mapdata.mjs';
import { buildGameRoute } from '../server/gameroute.mjs';
let fails = 0;
const check = (ok, text) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) fails++; };

// map: a road east to port A (x 0..1000), a ferry 6 km north-east to port B (5000, -4000) where the road out first runs
// back a little then turns north. Every road is two-way; at port B the landing node can be left either way.
const xs = [], ys = [], adj = new Map(), ferry = new Set();
const node = (x, y) => (xs.push(x), ys.push(y), xs.length - 1);
const edge = (s, t, f = false) => { if (!adj.has(s)) adj.set(s, []); adj.get(s).push(t); if (f) ferry.add(`${s}>${t}`); };
const road = (pts) => { const ns = pts.map(([x, y]) => node(x, y)); for (let k = 0; k + 1 < ns.length; k++) { edge(ns[k] * 2, ns[k + 1] * 2); edge(ns[k + 1] * 2 + 1, ns[k] * 2 + 1); } return ns; };
const a = road([[0, 0], [250, 0], [500, 0], [750, 0], [1000, 0]]);
const b = road([[5000, -4000], [4960, -4030], [4920, -4100], [4920, -4300], [4920, -4600], [4920, -5000]]);
edge(a[4] * 2, b[0] * 2, true); edge(b[0] * 2 + 1, a[4] * 2 + 1, true);
edge(b[0] * 2, b[1] * 2 + 1); // the landing ramp also joins the road the other way (as at real ports)
const city = { n: 'Portville', x: 5300, y: -4200 };
const N = xs.length, off = new Uint32Array(2 * N + 1), to = [], dist = [], dur = [], flags = [];
for (let s = 0; s < 2 * N; s++) { off[s] = to.length; for (const t of adj.get(s) || []) { to.push(t); const f = ferry.has(`${s}>${t}`); const L = Math.hypot(xs[t >> 1] - xs[s >> 1], ys[t >> 1] - ys[s >> 1]); dist.push(f ? 12000 : L); dur.push(f ? 900 : L / 12); flags.push(f ? 1 : 0); } }
off[2 * N] = to.length;
const md = { x: Float32Array.from(xs), y: Float32Array.from(ys), off, to: Uint32Array.from(to), dist: Float32Array.from(dist), dur: Float32Array.from(dur), flags: Uint8Array.from(flags), rb: new Map(), lanes: new Map(), rot: null, places: { cities: [city] },
  near(x, y, r) { const o = []; for (let i = 0; i < N; i++) { const d = Math.hypot(xs[i] - x, ys[i] - y); if (d <= r) o.push([i, d]); } return o.sort((p, q) => p[1] - q[1]); } };
const router = {
  startStates(x, y, hx, hy) { const [i] = md.near(x, y, 400)[0] || []; if (i == null) return []; const out = [];
    for (let s = i * 2; s <= i * 2 + 1; s++) for (let e = md.off[s]; e < md.off[s + 1]; e++) { const j = md.to[e] >> 1; if ((xs[j] - xs[i]) * hx + (ys[j] - ys[i]) * hy > 0) out.push([s, 0]); }
    return out; },
  pieceUnder: () => null, withPiece: (st) => st,
  edgeBetween: (s, t) => { for (let e = md.off[s]; e < md.off[s + 1]; e++) if (md.to[e] === t) return e; return -1; },
  search(starts, targets) { // breadth-first, enough for this little map
    const prev = new Map(starts.map(([s]) => [s, -1])), q = starts.map(([s]) => s);
    while (q.length) { const s = q.shift(); if (targets.has(s >> 1)) { const st = [s]; let p = prev.get(s); while (p >= 0) { st.unshift(p); p = prev.get(p); } return { states: st }; }
      for (let e = md.off[s]; e < md.off[s + 1]; e++) if (!prev.has(md.to[e])) { prev.set(md.to[e], s); q.push(md.to[e]); } }
    return null; } };

console.log('1. Our own route over the ferry');
const states = [...a.map((i) => i * 2), ...b.map((i) => i * 2)];
const R = buildRoute(md, router, states, { label: 'x' });
const ms = R.maneuvers.map((m) => m.type + (m.mod ? ' ' + m.mod : ''));
console.log('  ', ms.join(', '));
const fm = R.maneuvers.find((m) => m.type === 'ferry');
check(fm && fm.x === 1000 && fm.to === 'Portville', '"Take the ferry to Portville" at port A');
check(!ms.includes('uturn left') && !ms.includes('uturn right'), 'no U-turn where the road leaves port B');
const seg = R.draw.s.map((s, q) => [s, q]).filter(([s]) => s === 4);
check(seg.length === 1, 'the crossing is drawn as one straight line');
check(R.totalD > 12000 + 1000 && R.totalT > 900, 'distance and time include the crossing');
trackProgress(R, 900, 2); const p = trackProgress(R, 1000, 0);
check(p.next.type === 'ferry', 'waiting at port A: next is the ferry');
const q = trackProgress(R, 5002, -3998);
check(q.offset < 5 && q.along >= 12995 && q.next.type !== 'ferry', 'after the crossing (the game moves the truck): on the route at port B, ferry behind');

console.log('2. The game\'s route over the ferry');
const items = [...a, ...b].map((i, k, all) => ({ x: xs[i], y: ys[i], d: (all.length - k) * 100, uid: String(k) }));
const G = buildGameRoute(md, router, items, () => ({ label: 'Portville' }));
check(!G.error && !G.rough, 'built from the map, not the rough line');
check(G.route && Math.abs(G.route.xs[G.route.xs.length - 1] - 4920) < 1 && G.route.ys[G.route.ys.length - 1] === -5000, 'goes all the way to the end on the far side');
const nodes = G.route ? G.route.nodes : [];
check(new Set(nodes).size === nodes.length, 'never passes the same point twice (no turning back at the landing)');
check(G.route && G.route.maneuvers.some((m) => m.type === 'ferry'), 'says to take the ferry');

console.log('3. TruckNav Pro started after the crossing: the game\'s route still begins back at port A');
const H = buildGameRoute(md, router, items, () => ({ label: 'Portville' }), { x: 4921, y: -4250, hx: 0, hy: -1 });
check(!H.error && H.route && H.route.ys[0] <= -4100 && !H.route.maneuvers.some((m) => m.type === 'ferry' || m.type === 'uturn'), 'starts where you are, going on (not back to port A and over the water again)');
console.log('4. What a crossing costs and how long it takes (2.20.0)');
md.ports = portsFrom([{ name: 'A', x: 1040, y: 60, train: false, connections: [{ name: 'Far', x: 90000, y: 0, price: 9, time: 9 }, { name: 'B', x: 5030, y: -4060, price: 1521, time: 690 }] }, { name: 'Closed', x: 1000, y: 0, connections: [] }]);
md.crossing = MapData.prototype.crossing; md.portNear = MapData.prototype.portNear;
const C = buildRoute(md, router, states, { label: 'x' }), cm = C.maneuvers.find((m) => m.type === 'ferry');
check(cm.price === 1521 && cm.gmin === 690, 'the right crossing out of several: 1521, 690 minutes');
check(Math.abs(R.totalT - C.totalT - 885) < 1 && Math.abs(C.totalD - R.totalD) < 0.01, 'no driving time for the crossing, same distance');
trackProgress(C, 900, 2); let cp = trackProgress(C, 940, 0), sea = crossingsAhead(C, cp);
check(sea.length === 1 && sea[0].min === 690 && sea[0].t > 0 && sea[0].t < 10 && sea[0].sea === 12000 && Math.abs(sea[0].dist - 60) < 10, 'before the port: one crossing ahead, seconds away');
cp = trackProgress(C, 5002, -3998); check(crossingsAhead(C, cp).length === 0 && cp.remainT < 120, 'after it: none, only the road that is left');
check(md.portNear(1000, 0).n === 'A' && !md.portNear(20000, 0), 'the port icon finds its port');
const old = MapData.prototype.crossing.call({ ports: [] }, 1000, 0, 5000, -4000); check(old === null, 'no ferry list: no detail, no error');
console.log(fails ? `${fails} FAILED` : 'all passed');
