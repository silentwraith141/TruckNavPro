// Synthetic road networks: roundabouts built from road pieces, and look-alikes that must not count.
const { buildRoute } = await import(process.argv[2] ? new URL(process.argv[2], `file://${process.cwd()}/`).href : '../server/nav.mjs');
function Graph() {
  const xs = [], ys = [], adj = new Map();
  const node = (x, y) => (xs.push(x), ys.push(y), xs.length - 1);
  const one = (a, b, d = 0, d2 = 0) => { const s = a * 2 + d; if (!adj.has(s)) adj.set(s, []); adj.get(s).push(b * 2 + d2); };
  const two = (a, b) => { one(a, b, 0, 0); one(b, a, 1, 1); };
  const done = () => { const N = xs.length, off = new Uint32Array(2 * N + 1), to = [], dist = [], dur = [];
    for (let s = 0; s < 2 * N; s++) { off[s] = to.length; for (const t of adj.get(s) || []) { to.push(t); const L = Math.hypot(xs[t >> 1] - xs[s >> 1], ys[t >> 1] - ys[s >> 1]); dist.push(L); dur.push(L / 12); } }
    off[2 * N] = to.length;
    return { x: Float32Array.from(xs), y: Float32Array.from(ys), off, to: Uint32Array.from(to), dist: Float32Array.from(dist), dur: Float32Array.from(dur), rb: new Map(), lanes: new Map(), rot: null }; };
  return { node, one, two, done };
}
const router = (md) => ({ edgeBetween: (s, t) => { for (let e = md.off[s]; e < md.off[s + 1]; e++) if (md.to[e] === t) return e; return -1; } });
const P = (r, a) => [r * Math.cos(a * Math.PI / 180), -r * Math.sin(a * Math.PI / 180)]; // angle anticlockwise from east, as seen on the map (y = south)
// a roundabout of radius R built from road pieces (one node every 10°), 4 arms; cw = clockwise (UK)
function roundabout(R, cw) {
  const G = Graph(), ring = [];
  for (let k = 0; k < 36; k++) ring.push(G.node(...P(R, k * 10)));
  for (let k = 0; k < 36; k++) cw ? G.one(ring[(k + 1) % 36], ring[k]) : G.one(ring[k], ring[(k + 1) % 36]);
  const arms = {};
  for (const A of [0, 90, 180, 270]) {
    const ex = cw ? (A + 10) / 10 % 36 : (A + 350) / 10 % 36, en = cw ? (A + 350) / 10 % 36 : (A + 10) / 10 % 36; // leave before you'd join, going round
    const outN = [1, 2, 3].map((q) => G.node(...P(R + q * 50, A + (cw ? 6 : -6))));
    const inN = [3, 2, 1].map((q) => G.node(...P(R + q * 50, A + (cw ? -6 : 6))));
    G.one(ring[ex], outN[0]); G.one(outN[0], outN[1]); G.one(outN[1], outN[2]);
    G.one(inN[0], inN[1]); G.one(inN[1], inN[2]); G.one(inN[2], ring[en]);
    arms[A] = { ex, en, outN, inN };
  }
  return { G, ring, arms };
}
function routeThrough(R, cw, from, to) {
  const { G, ring, arms } = roundabout(R, cw), md = G.done();
  const st = [...arms[from].inN.map((n) => n * 2)];
  let k = arms[from].en; st.push(ring[k] * 2);
  while (k !== arms[to].ex) { k = cw ? (k + 35) % 36 : (k + 1) % 36; st.push(ring[k] * 2); }
  st.push(...arms[to].outN.map((n) => n * 2));
  return buildRoute(md, router(md), st, { label: 'x' }).maneuvers.filter((m) => m.type !== 'arrive');
}
const show = (name, ms, want) => { const s = ms.map((m) => `${m.type}${m.mod ? ' ' + m.mod : ''}${m.exitNo ? ' exit ' + m.exitNo : ''}`).join(', ') || '(none)'; console.log(`${s === want ? 'ok  ' : 'FAIL'} ${name}: ${s}${s === want ? '' : `   (wanted: ${want})`}`); };
show('Big roundabout (R 80 m), anticlockwise, 1st exit (turn right)', routeThrough(80, false, 270, 0), 'roundabout right exit 1');
show('Big roundabout, anticlockwise, 2nd exit (straight on)', routeThrough(80, false, 270, 90), 'roundabout exit 2');
show('Big roundabout, anticlockwise, 3rd exit (turn left)', routeThrough(80, false, 270, 180), 'roundabout left exit 3');
show('Small one (R 25 m), anticlockwise, 2nd exit', routeThrough(25, false, 270, 90), 'roundabout exit 2');
show('Very big one (R 200 m), anticlockwise, 3rd exit', routeThrough(200, false, 270, 180), 'roundabout left exit 3');
show('UK roundabout (clockwise), 1st exit (turn left)', routeThrough(80, true, 270, 180), 'roundabout left exit 1');
show('UK roundabout (clockwise), 3rd exit (turn right)', routeThrough(80, true, 270, 0), 'roundabout right exit 3');
// look-alikes: a two-way city block with rounded corners, and a one-way block (straight sides)
function block(oneWay) {
  const G = Graph(), pts = [];
  const side = 150, rc = 20;
  const corner = (cx, cy, a0) => { for (let a = a0; a <= a0 + 90; a += 15) pts.push(G.node(cx + rc * Math.cos(a * Math.PI / 180), cy - rc * Math.sin(a * Math.PI / 180))); };
  corner(side, 0, 270); corner(side, -side, 0); corner(0, -side, 90); corner(0, 0, 180); // anticlockwise round the block
  for (let k = 0; k < pts.length; k++) oneWay ? G.one(pts[k], pts[(k + 1) % pts.length]) : G.two(pts[k], pts[(k + 1) % pts.length]);
  // a road in and a road out
  const a = G.node(-100 + 0, 20), b = G.node(-60, 20); G.one(a, b); G.one(b, pts[pts.length - 3]);
  const c = G.node(side + 60, -side + 20), d = G.node(side + 100, -side + 20); G.one(pts[13], c); G.one(c, d);
  const md = G.done(); const st = [a * 2, b * 2]; for (let k = pts.length - 3; ; k = (k + 1) % pts.length) { st.push(pts[k] * 2); if (k === 13) break; } st.push(c * 2, d * 2);
  return buildRoute(md, router(md), st, { label: 'x' }).maneuvers.filter((m) => m.type !== 'arrive' && m.type === 'roundabout');
}
show('Two-way city block with rounded corners: no roundabout', block(false), '(none)');
show('One-way city block: no roundabout', block(true), '(none)');
