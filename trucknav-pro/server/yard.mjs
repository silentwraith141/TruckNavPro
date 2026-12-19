// Company yards (maps built with 2.12.5 or newer): paths along a yard's own driveways, from the trailer to the gate and
// from the gate to the drop-off, so the route goes around the buildings instead of straight through them.
// A company's yard is { p: [x, y, ...] points, e: [a, b, ...] links, x: [gate points] } (tools/build-mapdata.mjs).

// the company yard (with driveways) that (x, y) is in, or null; the smallest one when yards overlap
export function yardAt(md, x, y, pad = 15) {
  let best = null, ba = Infinity;
  for (const c of md.places.companies) {
    const b = c.box; if (!c.yard || !b) continue;
    if (x < b[0] - pad || x > b[2] + pad || y < b[1] - pad || y > b[3] + pad) continue;
    const a = (b[2] - b[0]) * (b[3] - b[1]); if (a < ba) { ba = a; best = c; }
  }
  return best;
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
