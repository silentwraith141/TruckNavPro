const nav = await import(process.argv[2] ? new URL(process.argv[2], `file://${process.cwd()}/`).href : '../server/nav.mjs');
const { buildRoute } = nav;
function Graph() {
  const xs = [], ys = [], adj = new Map(), lens = new Map();
  const node = (x, y) => (xs.push(x), ys.push(y), xs.length - 1);
  const edge = (s, t, L) => { if (!adj.has(s)) adj.set(s, []); adj.get(s).push(t); if (L) lens.set(s + '>' + t, L); };
  const done = () => { const N = xs.length, off = new Uint32Array(2 * N + 1), to = [], dist = [], dur = [];
    for (let s = 0; s < 2 * N; s++) { off[s] = to.length; for (const t of adj.get(s) || []) { to.push(t); const L = lens.get(s + '>' + t) || Math.hypot(xs[t >> 1] - xs[s >> 1], ys[t >> 1] - ys[s >> 1]); dist.push(L); dur.push(L / 12); } }
    off[2 * N] = to.length;
    return { x: Float32Array.from(xs), y: Float32Array.from(ys), off, to: Uint32Array.from(to), dist: Float32Array.from(dist), dur: Float32Array.from(dur), rb: new Map(), lanes: new Map(), rot: null }; };
  const arm = (cx, cy, b, len = 300, start = 10, step = 20) => { const ns = []; for (let r = start; r <= len; r += step) ns.push(node(cx + r * Math.sin(b * Math.PI / 180), cy - r * Math.cos(b * Math.PI / 180)));
    for (let k = 0; k + 1 < ns.length; k++) { edge(ns[k] * 2, ns[k + 1] * 2); edge(ns[k + 1] * 2 + 1, ns[k] * 2 + 1); } return ns; };
  const join = (arms) => { for (const a of arms) for (const b of arms) if (a !== b) edge(a[0] * 2 + 1, b[0] * 2); };
  return { node, edge, arm, join, done };
}
const router = (md) => ({ edgeBetween: (s, t) => { for (let e = md.off[s]; e < md.off[s + 1]; e++) if (md.to[e] === t) return e; return -1; } });
const fmt = (ms) => ms.filter((m) => m.type !== 'arrive').map((m) => `${m.type}${m.mod ? ' ' + m.mod : ''}${m.exitNo ? ' exit ' + m.exitNo : ''}${m.type === 'roundabout' ? (m.cw ? ' (clockwise)' : ' (anticlockwise)') : ''}`).join(', ') || '(nothing said)';
let bad = 0; const T = (name, got, want) => { const ok = typeof want === 'function' ? want(got) : got === want; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${got}`); };
// destination 20 m (and 8 m) after a right turn at a crossroads
for (const tail of [8, 20, 60]) {
  const G = Graph(), arms = {}; for (const b of [0, 90, 180, 270]) arms[b] = G.arm(0, 0, b, b === 90 ? 10 + tail : 300, 10, b === 90 ? 4 : 20); G.join(Object.values(arms));
  const md = G.done(), st = [...[...arms[180]].reverse().map((x) => x * 2 + 1), ...arms[90].map((x) => x * 2)];
  T(`Right turn, destination ${tail} m after it`, fmt(buildRoute(md, router(md), st, { label: 'x' }).maneuvers), 'turn right');
  const md2 = md, st2 = [...[...arms[180]].reverse().map((x) => x * 2 + 1), ...arms[270].filter((_, k) => k === 0).map((x) => x * 2)];
}
// left turn 15 m from the start of the route
{ const G = Graph(), arms = {}; for (const b of [0, 90, 180, 270]) arms[b] = G.arm(0, 0, b); G.join(Object.values(arms));
  const md = G.done(), st = [arms[180][1] * 2 + 1, arms[180][0] * 2 + 1, ...arms[270].map((x) => x * 2)];
  T('Left turn 30 m after the route starts', fmt(buildRoute(md, router(md), st, { label: 'x' }).maneuvers), 'turn left'); }
// a roundabout in one piece the map data doesn't know: from the entry, a straight edge to each exit, as long as the way round
for (const [cw, take, want] of [[false, 3, 'roundabout left exit 3 (anticlockwise)'], [false, 1, 'roundabout right exit 1 (anticlockwise)'], [false, 2, 'roundabout exit 2 (anticlockwise)'], [true, 3, 'roundabout right exit 3 (clockwise)']]) {
  const R = 30, G = Graph(), sgn = cw ? -1 : 1; // anticlockwise: from the south entry, exits east (1), north (2), west (3)
  const P = (a) => [R * Math.cos(a * Math.PI / 180), -R * Math.sin(a * Math.PI / 180)];
  const inArm = []; for (let r = 300; r >= 0; r -= 20) inArm.push(G.node(...[cw ? -6 : 6, R + r])); // coming up from the south
  for (let k = 0; k + 1 < inArm.length; k++) G.edge(inArm[k] * 2, inArm[k + 1] * 2);
  const entry = inArm[inArm.length - 1], exits = [];
  for (let q = 1; q <= 4; q++) { // exit q is q quarters round (4: back out where you came in)
    const ang = 270 + sgn * 90 * q, [ex, ey] = P(ang + sgn * -12), e0 = G.node(ex, ey), arm = [e0];
    const out = ang; for (let r = 20; r <= 200; r += 20) arm.push(G.node(ex + r * Math.cos(out * Math.PI / 180), ey - r * Math.sin(out * Math.PI / 180)));
    for (let k = 0; k + 1 < arm.length; k++) G.edge(arm[k] * 2, arm[k + 1] * 2);
    G.edge(entry * 2, e0 * 2, (Math.PI * 2 * R) * (q / 4 - 12 / 360 - 0.03)); exits.push(arm);
  }
  const md = G.done(), st = [...inArm.map((x) => x * 2), ...exits[take - 1].map((x) => x * 2)];
  const r = buildRoute(md, router(md), st, { label: 'x' });
  T(`One-piece roundabout (no map data), ${cw ? 'clockwise' : 'anticlockwise'}, exit ${take}`, fmt(r.maneuvers), want);
  // the drawn line: through the roundabout it should stay ~R from the middle, not cut across it
  const c = r.draw.c, si = st.indexOf(entry * 2), pts = []; for (let k = 0; k < r.draw.s.length; k++) if (r.draw.s[k] === si) pts.push(Math.hypot(c[2 * k], c[2 * k + 1]));
  const mn = Math.min(...pts); T('   ...line goes round the ring', `closest to the middle ${mn.toFixed(0)} m (ring ${R} m)`, () => mn > R * 0.6);
}
// destination side from a company position, with the road curving into the place over the last 25 m
{ const xsA = [], ysA = []; for (let k = 0; k <= 30; k++) { xsA.push(0); ysA.push(-k * 5); } for (let k = 1; k <= 5; k++) { xsA.push(k * 5); ysA.push(-150 - k * 2); }
  const cumD = [0]; for (let k = 1; k < xsA.length; k++) cumD.push(cumD[k - 1] + Math.hypot(xsA[k] - xsA[k - 1], ysA[k] - ysA[k - 1]));
  T('Destination side when the road already bends in at the end', nav.arrivalSide({ xs: xsA, ys: ysA, cumD, yard: null }, { x: 70, y: -160 }), 'right'); }
console.log(bad ? `${bad} failed` : 'all passed');

// an ordinary crossroads where each arm also has a U-turn inside the junction (25 m round, ending 7 m across)
for (const [to, want] of [[90, 'turn right'], [270, 'turn left'], [0, '(nothing said)']]) {
  const G = Graph(), arms = {}; for (const b of [0, 90, 180, 270]) arms[b] = G.arm(0, 0, b); G.join(Object.values(arms));
  for (const b of [0, 90, 180, 270]) { const a0 = arms[b][0], x = Math.cos(b * Math.PI / 180) * 7, y = Math.sin(b * Math.PI / 180) * 7; const u = G.node(Math.sin(b * Math.PI / 180) * 10 + x, -Math.cos(b * Math.PI / 180) * 10 + y); G.edge(a0 * 2 + 1, u * 2, 25); }
  const md = G.done(), st = [...[...arms[180]].reverse().map((x) => x * 2 + 1), ...arms[to].map((x) => x * 2)];
  T(`Crossroads with U-turns inside, ${want}`, fmt(buildRoute(md, router(md), st, { label: 'x' }).maneuvers), want);
}
console.log(bad ? `${bad} failed` : 'all passed');
