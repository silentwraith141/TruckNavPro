// Which of the game's hidden roads to draw as scenery (2.15.0). Used by build-mapdata; kept here so it can be tested.
// The game hides some roads from its own map: ones you can't drive (behind barriers, at the map's edge) that are still
// there to look at. A junction's lanes that lead onto one would start from nothing, so the hidden roads that join a real
// junction are drawn, up to `max` metres out from it. But not every hidden road: towns are full of hidden streets
// (Jefferson City: 34 of them) that would show roads the game doesn't. Only a chain of hidden roads that
//  - belongs to a highway junction (it is a highway itself, or touches a junction that a highway runs into), and
//  - doesn't just stop somewhere: every loose end is at a junction, or carries on (cut off by the distance limit)
// is kept (Mannheim: the southbound highway above the cloverleaf, and the ramp on the right).
const CLASS = { motorway: 0, expressway: 1, freeway: 0, divided: 1, local: 2 }; // ETS2's names, and ATS's (2.16.0: they were missing, so no ATS highway had its hidden ramps)
// road class from a road look's lanes (null: rail, tram or anything else that isn't a road)
export function lookKind(l) {
  const all = [...(l.lanesLeft || []), ...(l.lanesRight || [])]; if (!all.length) return null;
  let c = null;
  for (const n of all) { const m = /^traffic_lane\.road\.(\w+)$/.exec(n); const k = m ? CLASS[m[1]] : undefined; if (k === undefined) return null; c = c === null ? k : Math.min(c, k); }
  return c;
}
// roads: [{ startNodeUid, endNodeUid, hidden, look, length }], nodes: Map uid -> node, looks: Map token -> look,
// prefabs: [{ nodeUids }]. Returns the indices of the hidden roads to draw.
export function pickScenery({ roads, nodes, looks, prefabs, max = 600 }) {
  const S = String, kindOf = (r) => (r.look && looks.has(r.look) ? lookKind(looks.get(r.look)) : null);
  const byNode = new Map(), add = (u, i) => { let a = byNode.get(u); if (!a) byNode.set(u, (a = [])); a.push(i); };
  const visible = new Set(), highway = new Set();
  roads.forEach((r, i) => {
    const a = S(r.startNodeUid), b = S(r.endNodeUid);
    if (r.hidden) { if (kindOf(r) !== null) { add(a, i); add(b, i); } return; }
    visible.add(a); visible.add(b);
    const k = kindOf(r); if (k !== null && k <= 1) { highway.add(a); highway.add(b); }
  });
  if (!byNode.size) return new Set();
  const junctionsAt = new Map(); // node -> the visible junction pieces on it
  const seen = new Map(), queue = [];
  for (const p of prefabs) { // hidden junction pieces too: they're still there in the game, and a road can run on through one
    const us = (p.nodeUids || []).map(S);
    for (const u of us) { let a = junctionsAt.get(u); if (!a) junctionsAt.set(u, (a = [])); a.push(us); }
    if (!us.some((u) => visible.has(u))) continue; // a junction nobody drives to isn't a start
    for (const u of us) if (byNode.has(u) && !seen.has(u)) { queue.push([u, 0]); seen.set(u, 0); }
  }
  const used = new Set();
  while (queue.length) { // out from each junction along the hidden roads, nearest first
    queue.sort((a, b) => b[1] - a[1]); const [u, dist] = queue.pop();
    for (const i of byNode.get(u) || []) {
      if (used.has(i)) continue; const r = roads[i], L = r.length || 0; if (dist + L > max && dist > 0) continue;
      used.add(i); const o = S(r.startNodeUid) === u ? S(r.endNodeUid) : S(r.startNodeUid);
      if (!seen.has(o) || seen.get(o) > dist + L) { seen.set(o, dist + L); queue.push([o, dist + L]); }
    }
  }
  // chains of the picked roads
  const par = new Map(), find = (x) => { while (par.has(x) && par.get(x) !== x) x = par.get(x); return x; };
  const deg = new Map();
  for (const i of used) {
    const a = S(roads[i].startNodeUid), b = S(roads[i].endNodeUid);
    if (!par.has(a)) par.set(a, a); if (!par.has(b)) par.set(b, b);
    par.set(find(a), find(b)); deg.set(a, (deg.get(a) || 0) + 1); deg.set(b, (deg.get(b) || 0) + 1);
  }
  // a loose end is bad only where the road really stops: not at a junction, and no more scenery road carries on from it
  // (an end cut off by the distance limit carries on; an end at a node that isn't in the data is the data's edge)
  const bad = new Set(), good = new Set();
  for (const [u, d] of deg) if (d === 1 && !junctionsAt.has(u) && (byNode.get(u) || []).length <= 1 && nodes.has(u)) bad.add(find(u));
  for (const i of used) {
    const r = roads[i], a = S(r.startNodeUid), root = find(a), k = kindOf(r);
    if (k !== null && k <= 1) good.add(root);
    for (const u of [a, S(r.endNodeUid)]) for (const us of junctionsAt.get(u) || []) if (us.some((v) => highway.has(v))) good.add(root);
  }
  const out = new Set();
  for (const i of used) { const root = find(S(roads[i].startNodeUid)); if (!bad.has(root) && good.has(root)) out.add(i); }
  return out;
}
