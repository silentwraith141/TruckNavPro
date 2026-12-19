// Roundabouts (2.12.11): a junction piece whose lane curves run in a loop. For every way in -> out it gives the lane
// curves to follow around the ring and which exit that is, counted the way you drive round (1st, 2nd, ...).
// Works on a piece description (navCurves with nextLines, nodes with inputLanes / outputLanes), in its own coordinates.

// curves that are part of a loop (strongly connected, 3 or more curves)
export function ringCurves(curves) {
  const n = curves.length, idx = new Int32Array(n).fill(-1), low = new Int32Array(n), on = new Uint8Array(n), st = [], ring = new Set();
  let c = 0;
  const visit = (v) => {
    idx[v] = low[v] = c++; st.push(v); on[v] = 1;
    for (const w of (curves[v] && curves[v].nextLines) || []) {
      if (w == null || w < 0 || w >= n) continue;
      if (idx[w] < 0) { visit(w); low[v] = Math.min(low[v], low[w]); } else if (on[w]) low[v] = Math.min(low[v], idx[w]);
    }
    if (low[v] === idx[v]) { const comp = []; let w; do { w = st.pop(); on[w] = 0; comp.push(w); } while (w !== v); if (comp.length >= 3) comp.forEach((x) => ring.add(x)); }
  };
  for (let v = 0; v < n; v++) if (idx[v] < 0 && curves[v]) visit(v);
  return ring;
}

// [{ k, j, exitNo, chain: [curve indices] }] for each entry node k and exit node j of a roundabout piece; [] for anything else
export function roundaboutWays(d) {
  const curves = (d && d.navCurves) || [], nodes = (d && d.nodes) || [];
  if (curves.length < 4 || nodes.length < 3) return [];
  const ring = ringCurves(curves);
  if (ring.size < 3) return [];
  // the ring's middle and which way you drive round it (+1: the angle grows as you go, with y growing south)
  let cx = 0, cy = 0, cn = 0;
  for (const r of ring) { const cv = curves[r]; if (!cv.start || !cv.end) continue; cx += cv.start.x + cv.end.x; cy += cv.start.y + cv.end.y; cn += 2; }
  if (!cn) return [];
  cx /= cn; cy /= cn;
  let turn = 0;
  for (const r of ring) { const cv = curves[r]; if (!cv.start || !cv.end) continue; turn += (cv.start.x - cx) * (cv.end.y - cv.start.y) - (cv.start.y - cy) * (cv.end.x - cv.start.x); }
  const dir = turn >= 0 ? 1 : -1;
  const endOf = new Map(); nodes.forEach((nd, k) => (nd.outputLanes || []).forEach((c) => endOf.set(c, k)));
  const exits = nodes.map((nd, k) => ((nd.outputLanes || []).length ? k : -1)).filter((k) => k >= 0);
  const ang = (k) => Math.atan2(nodes[k].y - cy, nodes[k].x - cx);
  const around = (k, j) => { let a = (ang(j) - ang(k)) * dir; while (a <= 0.05) a += 2 * Math.PI; while (a > 2 * Math.PI + 0.05) a -= 2 * Math.PI; return a; };
  const len = (c) => { const cv = curves[c]; return cv && cv.start && cv.end ? Math.hypot(cv.end.x - cv.start.x, cv.end.y - cv.start.y) + 0.1 : 1e9; };
  const out = [];
  nodes.forEach((nd, k) => {
    const ins = nd.inputLanes || []; if (!ins.length) return;
    // shortest way along the curves from any lane coming in at k to every node (Dijkstra over curves)
    const dist = new Map(), prev = new Map(), q = [];
    for (const c of ins) if (curves[c]) { dist.set(c, len(c)); prev.set(c, -1); q.push(c); }
    const best = new Map(); // exit node -> last curve
    while (q.length) {
      let bi = 0; for (let i = 1; i < q.length; i++) if (dist.get(q[i]) < dist.get(q[bi])) bi = i;
      const c = q.splice(bi, 1)[0], dc = dist.get(c);
      if (endOf.has(c)) { const j = endOf.get(c); if (!best.has(j) || dist.get(best.get(j)) > dc) best.set(j, c); }
      for (const w of curves[c].nextLines || []) {
        if (!curves[w]) continue;
        const nd2 = dc + len(w);
        if (!dist.has(w) || nd2 < dist.get(w) - 1e-6) { if (!dist.has(w)) q.push(w); dist.set(w, nd2); prev.set(w, c); }
      }
    }
    const order = exits.filter((j) => j !== k).sort((a, b) => around(k, a) - around(k, b));
    for (const [j, last] of best) {
      if (j === k) continue;
      const chain = []; for (let c = last; c >= 0; c = prev.get(c)) chain.unshift(c);
      if (!chain.some((c) => ring.has(c))) continue; // a slip lane past the ring: no exit to count
      out.push({ k, j, exitNo: order.indexOf(j) + 1, chain });
    }
  });
  return out;
}
