// Every kind of junction: does the route builder make a turn instruction where you must choose?
// Roads are modelled like the map: each node has two states (0 = driving away from the junction, 1 = towards it),
// and a junction joins the end node of every arm to every other arm (no U-turn back into the same arm).
const { buildRoute } = await import(process.argv[2] ? new URL(process.argv[2], `file://${process.cwd()}/`).href : '../server/nav.mjs');
function Graph() {
  const xs = [], ys = [], adj = new Map();
  const node = (x, y) => (xs.push(x), ys.push(y), xs.length - 1);
  const edge = (s, t) => { if (!adj.has(s)) adj.set(s, []); adj.get(s).push(t); };
  const done = () => { const N = xs.length, off = new Uint32Array(2 * N + 1), to = [], dist = [], dur = [];
    for (let s = 0; s < 2 * N; s++) { off[s] = to.length; for (const t of adj.get(s) || []) { to.push(t); const L = Math.hypot(xs[t >> 1] - xs[s >> 1], ys[t >> 1] - ys[s >> 1]); dist.push(L); dur.push(L / 12); } }
    off[2 * N] = to.length;
    return { x: Float32Array.from(xs), y: Float32Array.from(ys), off, to: Uint32Array.from(to), dist: Float32Array.from(dist), dur: Float32Array.from(dur), rb: new Map(), lanes: new Map(), rot: null }; };
  // a two-way road from point (cx,cy) out along bearing b: nodes every 20 m; returns its nodes, nearest first
  const arm = (cx, cy, b, len = 300, start = 10) => { const ns = []; for (let r = start; r <= len; r += 20) ns.push(node(cx + r * Math.sin(b * Math.PI / 180), cy - r * Math.cos(b * Math.PI / 180)));
    for (let k = 0; k + 1 < ns.length; k++) { edge(ns[k] * 2, ns[k + 1] * 2); edge(ns[k + 1] * 2 + 1, ns[k] * 2 + 1); } return ns; };
  // a junction: from each arm's end (driving in) to every other arm's end (driving out)
  const join = (arms) => { for (const a of arms) for (const b of arms) if (a !== b) edge(a[0] * 2 + 1, b[0] * 2); };
  return { node, edge, arm, join, done };
}
const router = (md) => ({ edgeBetween: (s, t) => { for (let e = md.off[s]; e < md.off[s + 1]; e++) if (md.to[e] === t) return e; return -1; } });
const inOut = (inArm, outArm) => [...[...inArm].reverse().map((x) => x * 2 + 1), ...outArm.map((x) => x * 2)];
function junction(bearings, from, to) {
  const G = Graph(), arms = {}; for (const b of bearings) arms[b] = G.arm(0, 0, b); G.join(Object.values(arms));
  const md = G.done(); return buildRoute(md, router(md), inOut(arms[from], arms[to]), { label: 'x' }).maneuvers.filter((m) => m.type !== 'arrive');
}
const fmt = (ms) => ms.map((m) => `${m.type}${m.mod ? ' ' + m.mod : ''}`).join(', ') || '(nothing said)';
let miss = 0;
const T = (name, ms, ok) => { const s = fmt(ms); const pass = typeof ok === 'string' ? s === ok : ok(s); if (!pass) miss++; console.log(`${pass ? 'ok  ' : 'MISS'} ${name}: ${s}`); };
const one = (re) => (s) => s.split(', ').length === 1 && re.test(s);
T('Crossroads, turn right', junction([0, 90, 180, 270], 180, 90), 'turn right');
T('Crossroads, turn left', junction([0, 90, 180, 270], 180, 270), 'turn left');
T('Crossroads, straight on', junction([0, 90, 180, 270], 180, 0), '(nothing said)');
T('T-junction, turn right', junction([90, 180, 270], 180, 90), 'turn right');
T('T-junction, turn left', junction([90, 180, 270], 180, 270), 'turn left');
T('Main road bends right 60°, side road straight on (stay on main road)', junction([0, 60, 180], 180, 60), (s) => s === '(nothing said)' || one(/right/)(s));
T('Main road straight, side road off at 60° right (take it)', junction([0, 60, 180], 180, 60), one(/right/));
T('Slight right (40°) with a straight road too', junction([0, 40, 180], 180, 40), one(/right/));
T('Slight left (35°) with a straight road too', junction([0, 325, 180], 180, 325), one(/left/));
T('Sharp right (135°)', junction([0, 135, 180], 180, 135), one(/right/));
T('Sharp left (140°)', junction([0, 220, 180], 180, 220), one(/left/));
T('Y fork, right branch (±25°)', junction([335, 25, 180], 180, 25), one(/right/));
T('Y fork, left branch (±25°)', junction([335, 25, 180], 180, 335), one(/left/));
T('Y fork, right branch (±15°)', junction([345, 15, 180], 180, 15), one(/right/));
T('5-way, second road on the right (100°)', junction([0, 50, 100, 180, 270], 180, 100), one(/right/));
T('5-way, first road on the right (50°)', junction([0, 50, 100, 180, 270], 180, 50), one(/right/));
T('Road straight on, side road leaves at 15° (stay straight)', junction([0, 15, 180], 180, 0), '(nothing said)');
T('Road straight on, side road leaves at 12° left (stay straight)', junction([0, 348, 180], 180, 0), '(nothing said)');
// a motorway (fast) where an exit ramp (slow) leaves at 10° and you stay on
{ const G = Graph(), arms = { 0: G.arm(0, 0, 0), 10: G.arm(0, 0, 10), 180: G.arm(0, 0, 180) }; G.join(Object.values(arms)); const md = G.done();
  for (let e = 0; e < md.dur.length; e++) md.dur[e] = md.dist[e] / 30; // 30 m/s everywhere...
  for (const nd of arms[10]) for (const st of [nd * 2, nd * 2 + 1]) for (let e = md.off[st]; e < md.off[st + 1]; e++) md.dur[e] = md.dist[e] / 15; // ...but the ramp
  for (let e = md.off[arms[180][0] * 2 + 1]; e < md.off[arms[180][0] * 2 + 2]; e++) if ((md.to[e] >> 1) === arms[10][0]) md.dur[e] = md.dist[e] / 15;
  T('Motorway: stay on past an exit ramp at 10°', buildRoute(md, router(md), inOut(arms[180], arms[0]), { label: 'x' }).maneuvers.filter((m) => m.type !== 'arrive'), '(nothing said)'); }
// two junctions close together: right at the first, left at the second (a jog across a main road)
for (const gap of [35, 60, 120]) {
  const G = Graph();
  const inA = G.arm(0, 0, 180), w0 = G.arm(0, 0, 270), n0 = G.arm(0, 0, 0, 200);          // junction 1 at (0,0)
  const link = []; for (let x = 10; x <= gap - 10; x += 5) link.push(G.node(x, 0));         // the main road between them
  for (let k = 0; k + 1 < link.length; k++) { G.edge(link[k] * 2, link[k + 1] * 2); G.edge(link[k + 1] * 2 + 1, link[k] * 2 + 1); }
  const outB = G.arm(gap, 0, 0), e1 = G.arm(gap, 0, 90), s1 = G.arm(gap, 0, 180, 200);       // junction 2 at (gap,0)
  // junction 1: arms in, west, north, and the link (driving away = east); junction 2: link end (driving towards = from the west)
  const L0 = link[0], L1 = link[link.length - 1];
  for (const [a, aIn] of [[inA[0], 1], [w0[0], 1], [n0[0], 1]]) { for (const b of [inA[0], w0[0], n0[0]]) if (b !== a) G.edge(a * 2 + 1, b * 2); G.edge(a * 2 + 1, L0 * 2); }
  for (const b of [inA[0], w0[0], n0[0]]) G.edge(L0 * 2 + 1, b * 2);
  for (const a of [outB[0], e1[0], s1[0]]) { for (const b of [outB[0], e1[0], s1[0]]) if (b !== a) G.edge(a * 2 + 1, b * 2); G.edge(a * 2 + 1, L1 * 2 + 1); }
  for (const b of [outB[0], e1[0], s1[0]]) G.edge(L1 * 2, b * 2);
  const md = G.done(), st = [...[...inA].reverse().map((x) => x * 2 + 1), ...link.map((x) => x * 2), ...outB.map((x) => x * 2)];
  T(`Jog: right, then left ${gap} m later`, buildRoute(md, router(md), st, { label: 'x' }).maneuvers.filter((m) => m.type !== 'arrive'), (s) => s === 'turn right, turn left');
}
// Left or right from where the roads lie (2.13.9), not from which way ours bends: onto a freeway that bends 2° left while
// the other way out goes off more to the left, the freeway is on the right. (Before: "Take the ramp on the left".)
for (const [name, ourB, altB, want] of [['Onto the freeway bending slightly left, other road further left', 358, 330, 'ramp right'], ['Onto the freeway bending slightly right, other road further right', 2, 30, 'ramp left']]) {
  const G = Graph(), inA = G.arm(0, 0, 180), ours = G.arm(0, 0, ourB, 600), alt = G.arm(0, 0, altB);
  G.join([inA, ours, alt]);
  const md = G.done(), fast = new Set(ours);
  for (let s = 0; s < md.off.length - 1; s++) for (let e = md.off[s]; e < md.off[s + 1]; e++) if (fast.has(md.to[e] >> 1) && fast.has(s >> 1)) md.dur[e] = md.dist[e] / 30;
  T(name, buildRoute(md, router(md), inOut(inA, ours), { label: 'x' }).maneuvers.filter((m) => m.type !== 'arrive'), want);
}
console.log(miss ? `${miss} junction(s) without the right instruction` : 'all junctions get the right instruction');
