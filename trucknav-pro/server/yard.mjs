// Company yards (maps built with 2.12.5 or newer): paths along a yard's own driveways, from the trailer to the gate and
// from the gate to the drop-off, so the route goes around the buildings instead of straight through them.
// A company's yard is { p: [x, y, ...] points, e: [a, b, ...] links, x: [gate points] } (tools/build-mapdata.mjs).

// The yard's real outline (2.13.7): around its driveways, gates and delivery spots. (Before, a box around the whole
// company piece: square to the map, so a yard at an angle took in the street in front and the lots next door, and the
// yard "started" before you'd pulled in and "ended" after you'd left.) Inside = within the outline (plus 6 m) and close
// to a driveway (25 m) or a delivery spot (18 m, a trailer's length).
function hull(pts) { // convex hull, anticlockwise
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (P.length < 3) return P;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const q of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = P.length - 1; i >= 0; i--) { const q = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function shape(c) {
  if (c._ys !== undefined) return c._ys;
  const pts = [], spots = [];
  if (c.yard && c.yard.p) for (let k = 0; k + 1 < c.yard.p.length; k += 2) pts.push([c.yard.p[k], c.yard.p[k + 1]]);
  for (const sp of c.spots || []) if (Number.isFinite(sp[0]) && Number.isFinite(sp[1])) { pts.push([sp[0], sp[1]]); spots.push(sp); }
  if (pts.length < 3) return (c._ys = null);
  const h = hull(pts); if (h.length < 3) return (c._ys = null);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of h) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return (c._ys = { h, spots, box: [x0, y0, x1, y1] });
}
// how far outside the hull (x, y) is (0 inside)
function outsideHull(h, x, y) {
  let inside = true, d = Infinity;
  for (let i = 0; i < h.length; i++) {
    const [ax, ay] = h[i], [bx, by] = h[(i + 1) % h.length], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    if (dx * (y - ay) - dy * (x - ax) < 0) inside = false; // right of an anticlockwise edge: outside
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)); d = Math.min(d, Math.hypot(ax + u * dx - x, ay + u * dy - y));
  }
  return inside ? 0 : d;
}
// metres outside company c's yard (0 = in it)
export function yardOutside(c, x, y) {
  const sh = shape(c);
  if (!sh) { const b = c.box; return b ? Math.max(b[0] - x, x - b[2], b[1] - y, y - b[3], 0) : Infinity; } // no outline: the old box
  const dh = Math.max(0, outsideHull(sh.h, x, y) - 6);
  let dn = Infinity;
  if (!c.yard || !c.yard.p) { const b = c.box, o = Math.max(0, outsideHull(sh.h, x, y) - 15); return b ? Math.min(o, Math.max(b[0] - x, x - b[2], b[1] - y, y - b[3], 0)) : o; } // no driveways in the game's data (4 yards in 5, 2.18.3): round the delivery spots, with some room, or anywhere on the company's own piece
  if (c.yard && c.yard.p) { const o = onDriveway(graph(c), x, y); if (o) dn = o.d - 25; }
  for (const sp of sh.spots) dn = Math.min(dn, Math.hypot(sp[0] - x, sp[1] - y) - 18);
  return Math.max(dh, dn === Infinity ? 0 : Math.max(0, dn));
}
// the outline's bounding box (for zooming the map to the yard)
export const yardBox = (c) => { const sh = shape(c); return sh ? sh.box.slice() : c.box ? c.box.slice() : null; };
// the company yard (with driveways) that (x, y) is in (or within pad metres of), or null; the smallest one when yards overlap
export function yardAt(md, x, y, pad = 15) {
  let best = null, ba = Infinity;
  for (const c of md.places.companies) {
    const b = c.box; if (!c.yard || !b) continue;
    if (x < b[0] - pad - 30 || x > b[2] + pad + 30 || y < b[1] - pad - 30 || y > b[3] + pad + 30) continue;
    if (yardOutside(c, x, y) > pad) continue;
    const a = (b[2] - b[0]) * (b[3] - b[1]); if (a < ba) { ba = a; best = c; }
  }
  return best;
}
// the company lot (x, y) is in, driveways known or not (2.18.3): for "am I in a yard?". Only 1 company in 5 has driveways in
// the game's data; at the others the truck never counted as in a yard, so it was "off route" there and sent to a road
// across the water (Kavala)
export function lotAt(md, x, y, pad = 0) {
  let best = null, ba = Infinity;
  for (const c of md.places.companies) {
    const b = c.box; if (!b || !(c.yard || (c.spots && c.spots.length))) continue;
    if (x < b[0] - pad - 45 || x > b[2] + pad + 45 || y < b[1] - pad - 45 || y > b[3] + pad + 45) continue;
    if (yardOutside(c, x, y) > pad) continue;
    const a = (b[2] - b[0]) * (b[3] - b[1]); if (a < ba) { ba = a; best = c; }
  }
  return best;
}
// the yard side of company c's gate that's closest to its road connection (for "which way to turn as you leave")
export function gateInside(c, md) {
  if (!c.yard || !c.yard.x || !c.yard.x.length || c.node == null) return null;
  const p = c.yard.p, nx = md.x[c.node], ny = md.y[c.node]; let best = null;
  for (const k of c.yard.x) { const d = Math.hypot(p[2 * k] - nx, p[2 * k + 1] - ny); if (!best || d < best.d) best = { d, x: p[2 * k], y: p[2 * k + 1] }; }
  return best && best.d > 2 && best.d < 120 ? { x: best.x, y: best.y } : null;
}

function graph(c) {
  if (c._yg) return c._yg;
  const { p, e } = c.yard, n = p.length / 2, adj = Array.from({ length: n }, () => []);
  for (let k = 0; k + 1 < e.length; k += 2) { const a = e[k], b = e[k + 1]; if (a >= n || b >= n) continue; const d = Math.hypot(p[2 * a] - p[2 * b], p[2 * a + 1] - p[2 * b + 1]); adj[a].push([b, d]); adj[b].push([a, d]); }
  return (c._yg = { n, adj, p });
}
// the closest point on the driveways to (x, y): { d, qx, qy, a, b, u } (on the link a-b, u of the way from a to b)
function onDriveway(g, x, y) {
  const { p, adj } = g; let best = null;
  for (let a = 0; a < g.n; a++) for (const [b] of adj[a]) {
    if (b < a) continue;
    const dx = p[2 * b] - p[2 * a], dy = p[2 * b + 1] - p[2 * a + 1], L2 = dx * dx + dy * dy;
    const u = L2 ? Math.max(0, Math.min(1, ((x - p[2 * a]) * dx + (y - p[2 * a + 1]) * dy) / L2)) : 0;
    const qx = p[2 * a] + u * dx, qy = p[2 * a + 1] + u * dy, d = Math.hypot(x - qx, y - qy);
    if (!best || d < best.d) best = { d, qx, qy, a, b, u };
  }
  return best;
}
function dijkstra(g, from) {
  const dist = new Float64Array(g.n).fill(Infinity), prev = new Int32Array(g.n).fill(-1), done = new Uint8Array(g.n);
  for (const [i, d] of from) if (d < dist[i]) dist[i] = d;
  for (;;) {
    let u = -1; for (let i = 0; i < g.n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0) break; done[u] = 1;
    for (const [v, w] of g.adj[u]) if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
  }
  return { dist, prev };
}

// the yard's gate closest to (x, y), as a place on the driveways
function gate(c, g, x, y) {
  let best = null;
  for (const k of c.yard.x || []) { if (k >= g.n) continue; const d = Math.hypot(g.p[2 * k] - x, g.p[2 * k + 1] - y); if (!best || d < best.d) best = { d, qx: g.p[2 * k], qy: g.p[2 * k + 1], a: k, b: k, u: 0 }; }
  return best;
}
// Path from (ax, ay) to (bx, by) along company c's driveways: [[x, y], ...] from A to B, or null (no driveways there).
// gateA / gateB: that end is out on the road, so the path leaves (or enters) the yard by its gate.
export function yardPath(c, ax, ay, bx, by, { gateA = false, gateB = false } = {}) {
  if (!c || !c.yard) return null;
  const g = graph(c); if (g.n < 2) return null;
  const A = (gateA && gate(c, g, ax, ay)) || onDriveway(g, ax, ay), B = (gateB && gate(c, g, bx, by)) || onDriveway(g, bx, by); if (!A || !B) return null;
  const L = (i, j) => Math.hypot(g.p[2 * i] - g.p[2 * j], g.p[2 * i + 1] - g.p[2 * j + 1]);
  const out = [[ax, ay]];
  const push = (x, y) => { const l = out[out.length - 1]; if (Math.hypot(l[0] - x, l[1] - y) > 0.5) out.push([x, y]); };
  push(A.qx, A.qy);
  const same = (A.a === B.a && A.b === B.b);
  if (!same) {
    const la = A.a === A.b ? 0 : L(A.a, A.b), lb = B.a === B.b ? 0 : L(B.a, B.b);
    const { dist, prev } = dijkstra(g, [[A.a, A.u * la], [A.b, (1 - A.u) * la]]);
    const ea = dist[B.a] + B.u * lb, eb = dist[B.b] + (1 - B.u) * lb;
    if (!isFinite(ea) && !isFinite(eb)) return null; // driveways not linked up: leave it to the plain route
    const chain = []; for (let v = ea <= eb ? B.a : B.b; v >= 0; v = prev[v]) chain.push(v);
    for (const v of chain.reverse()) push(g.p[2 * v], g.p[2 * v + 1]);
  }
  push(B.qx, B.qy); push(bx, by);
  return out;
}
