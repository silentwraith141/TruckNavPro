// Turns the route planned by the game's own GPS (shared by the RigNav GPS plugin,
// rignav_gps.dll) into a RigNav route with turn-by-turn maneuvers.
import { buildRoute } from './nav.mjs';

const ITEM = 24; // uid u64, x f32, y f32, z f32, distToEnd f32

// Raw plugin bytes -> [{uid, x, y, d}] ordered from the truck to the destination.
export function decodeItems(b64, n) {
  const buf = Buffer.from(b64, 'base64');
  const count = Math.min(n, Math.floor(buf.length / ITEM));
  const items = [];
  for (let i = 0; i < count; i++) {
    const o = i * ITEM;
    const x = buf.readFloatLE(o + 8), y = buf.readFloatLE(o + 16), d = buf.readFloatLE(o + 20);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(d)) continue;
    items.push({ uid: buf.readBigUInt64LE(o).toString(16), x, y, d });
  }
  // The game lists its route in order. Which end is the start: the distances to the end mostly go down from the start.
  // 2.13.8: keep the game's order instead of sorting by that distance. With a stop added in game (fuel, rest, repair)
  // the distance can count to the stop for the first part, and sorting then shuffled the two parts together.
  let down = 0, up = 0;
  for (let i = 1; i < items.length; i++) { if (items[i].d < items[i - 1].d) down++; else if (items[i].d > items[i - 1].d) up++; }
  if (up > down) items.reverse();
  return items;
}

// Build a drivable route that follows the game's nodes on the road graph.
// Returns { route, matched, total } or { error }.
// truck (2.13.8, optional) = { x, y, hx, hy }: the game's route starts at the next road point ahead of you, which on a
// long road can be a few hundred metres away (after a U-turn, say). The route then starts from where you are, so you're
// on it from the first metre instead of "off route" and replanned without the game's pins and stops.
export function buildGameRoute(md, router, items, labelFor, truck = null) {
  if (items.length < 2) return { error: 'Game route is empty' };
  // The game keeps its route from where it was planned (2.13.9): after a ferry, or when TruckNav Pro starts in the middle
  // of a trip, the first points can be far behind you. Start from the part of the game's route you're on, going your way,
  // instead of driving back to its first point.
  if (truck && Number.isFinite(truck.x) && (truck.x || truck.y)) {
    let best = -1, bd = 60;
    for (let k = 0; k < items.length - 1; k++) {
      const a = items[k], c = items[k + 1], dx = c.x - a.x, dy = c.y - a.y, L = Math.hypot(dx, dy);
      if (L < 0.5 || L > 3000) continue; // no ferry crossings
      const t = Math.max(0, Math.min(1, ((truck.x - a.x) * dx + (truck.y - a.y) * dy) / (L * L))), d = Math.hypot(a.x + dx * t - truck.x, a.y + dy * t - truck.y);
      const way = Math.hypot(truck.hx || 0, truck.hy || 0) > 0.5 ? (dx * truck.hx + dy * truck.hy) / L : 1;
      if (way < 0.3 && d > 6) continue; // the other way along the same road (the route coming back past you)
      if (d < bd) { bd = d; best = k + 1; } // its next point, ahead of you (the start of the route joins you to it)
    }
    if (best > 0 && best < items.length - 1) items = items.slice(best);
  }
  // 1. game nodes -> TruckNav Pro graph nodes (same map data, so positions agree to within a metre)
  const seq = [];
  let matched = 0;
  for (const it of items) {
    const near = md.near(it.x, it.y, 4);
    if (!near.length) continue;
    matched++;
    const i = near[0][0];
    if (seq[seq.length - 1] !== i) seq.push(i);
  }
  const total = items.length;
  if (matched < Math.max(2, total * 0.5)) {
    return { error: `Game route does not match the map data (${matched}/${total} points). Rebuild the map after a game update, or the plugin does not support this game version yet.`, matched, total };
  }

  // off the road (a lot, a pier): the road nearest to you that points your way can lead back to a point you've already
  // passed, and that was drawn behind the truck (2.18.3). Join the game's route where it runs closest instead
  let joined = !!(truck && truck.lot);
  if (truck && !joined && seq.length > 3 && !router.roadUnder(truck.x, truck.y, 0, 0, 14)) {
    let bk = -1, bd = 150;
    for (let k = 0; k < Math.min(10, seq.length - 2); k++) {
      const ax = md.x[seq[k]], ay = md.y[seq[k]], dx = md.x[seq[k + 1]] - ax, dy = md.y[seq[k + 1]] - ay, L2 = dx * dx + dy * dy || 1; if (L2 > 9e6) break;
      const t = Math.max(0, Math.min(1, ((truck.x - ax) * dx + (truck.y - ay) * dy) / L2)), d = Math.hypot(ax + dx * t - truck.x, ay + dy * t - truck.y);
      if (d < bd) { bd = d; bk = k; }
    }
    if (bk >= 0) seq.splice(0, bk);
    joined = true; // further off too (2.20.0): the game's own first point, not a way there of ours by the road you happen to face
  }
  // 2. stitch consecutive nodes together with short local searches
  const states = [];
  const onward = (s, node) => { if (node == null) return true; for (let e = md.off[s]; e < md.off[s + 1]; e++) if (md.to[e] >> 1 === node) return true; return false; };
  let starts = [[seq[0] * 2, 0], [seq[0] * 2 + 1, 0]].filter(([s]) => md.off[s] !== md.off[s + 1]);
  let fails = 0;
  if (truck && !joined && Math.hypot(md.x[seq[0]] - truck.x, md.y[seq[0]] - truck.y) > 25) {
    const from = router.startStates(truck.x, truck.y, truck.hx, truck.hy), piece = router.pieceUnder(truck.x, truck.y, truck.hx, truck.hy);
    const lead = from.length ? router.search(from, new Set([seq[0]]), { maxPops: 20000, heapCap: 4096 }) : null;
    if (lead && lead.states.length) { const st = router.withPiece(lead.states, piece); if (st.length > 1) { states.push(...st); starts = [[st[st.length - 1], 0]]; } }
  }
  for (let k = 1; k < seq.length; k++) {
    if (!starts.length) break;
    // the next game point is one piece of road away (2.13.9): take it. A ferry crossing is one long piece, and a search
    // would look through every road near the port first and give up before reaching the far side
    let direct = null;
    for (const [s] of starts) for (let e = md.off[s]; e < md.off[s + 1]; e++) {
      const t = md.to[e]; if (t >> 1 !== seq[k]) continue;
      if (!direct || (!onward(direct[1], seq[k + 1]) && onward(t, seq[k + 1]))) direct = [s, t];
    }
    if (direct) { if (!states.length) states.push(direct[0]); states.push(direct[1]); starts = [[direct[1], 0]]; continue; }
    const found = router.search(starts, new Set([seq[k]]), { maxPops: 3000, heapCap: 512 });
    if (!found) { fails++; continue; } // skip this node and try the next one from the same place
    const st = found.states;
    // a road point can be reached going either way along it (both directions of a two-way piece lead there): arrive in the
    // direction that carries on to the game's next point, or the route goes on past it and turns back (2.13.9)
    if (st.length >= 2 && k + 1 < seq.length && !onward(st[st.length - 1], seq[k + 1])) {
      const pv = st[st.length - 2];
      for (let e = md.off[pv]; e < md.off[pv + 1]; e++) { const t = md.to[e]; if (t >> 1 === seq[k] && onward(t, seq[k + 1])) { st[st.length - 1] = t; break; } }
    }
    if (!states.length) states.push(...st); else states.push(...st.slice(1));
    starts = [[st[st.length - 1], 0]];
  }
  const dest = labelFor(items[items.length - 1]);
  if (states.length < 2 || fails > seq.length * 0.3) {
    return { route: withLeg(geometryRoute(items, dest)), matched, total, rough: true };
  }
  const route = withLeg(buildRoute(md, router, states, dest));
  return { route, matched, total };
}

// TruckNav Pro routes carry legs (one per stop); the game's route is a single leg.
function withLeg(route) {
  const n = route.xs.length - 1, d = route.dest;
  const [short, ...rest] = d.label.split(', ');
  route.legs = [{ end: n, label: d.label, short, sub: rest.join(', ') || 'In-game destination', target: { kind: 'point', x: route.xs[n], y: route.ys[n], label: d.label },
    d: route.cumD[n], t: route.cumT[n], x: Math.round(route.xs[n]), y: Math.round(route.ys[n]) }];
  return route;
}

// Fallback when the road graph can't be followed: draw the game's line, no turn arrows.
function geometryRoute(items, dest) {
  const n = items.length;
  const xs = new Float64Array(n), ys = new Float64Array(n), cumD = new Float64Array(n), cumT = new Float64Array(n);
  const total = items[0].d;
  for (let i = 0; i < n; i++) {
    xs[i] = items[i].x; ys[i] = items[i].y;
    cumD[i] = i ? Math.max(cumD[i - 1], total - items[i].d) : 0;
    cumT[i] = cumD[i] / 22;
  }
  const coords = [];
  for (let i = 0; i < n; i++) coords.push(Math.round(xs[i] * 2) / 2, Math.round(ys[i] * 2) / 2);
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    dest, nodes: [], xs, ys, cumD, cumT, coords,
    maneuvers: [{ i: n - 1, d: cumD[n - 1], type: 'arrive', mod: '', x: Math.round(xs[n - 1]), y: Math.round(ys[n - 1]), angle: 0 }],
    totalD: cumD[n - 1], totalT: cumT[n - 1], progressIdx: 0, offCount: 0,
  };
}

// Name the game's destination: the job's company if it ends there, else a nearby company or city.
export function labelForPoint(md, job, x, y) {
  let best = null, bd = Infinity;
  for (const c of md.places.companies) {
    const d = Math.hypot(c.x - x, c.y - y);
    if (d < bd) { bd = d; best = c; }
  }
  if (job && best && bd < 400 && best.t === job.compId && best.city === job.cityId) return { label: `${job.comp}, ${job.city}`, job: true };
  if (best && bd < 250) return { label: `${best.n}, ${best.cn}` };
  let city = null, cd = Infinity;
  for (const c of md.places.cities) { const d = Math.hypot(c.x - x, c.y - y); if (d < cd) { cd = d; city = c; } }
  return { label: city ? (cd < 1500 ? city.n : `Near ${city.n}`) : 'In-game destination' };
}
