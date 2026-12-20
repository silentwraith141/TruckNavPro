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
export function buildGameRoute(md, router, items, labelFor) {
  if (items.length < 2) return { error: 'Game route is empty' };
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

  // 2. stitch consecutive nodes together with short local searches
  const states = [];
  let starts = [[seq[0] * 2, 0], [seq[0] * 2 + 1, 0]].filter(([s]) => md.off[s] !== md.off[s + 1]);
  let fails = 0;
  for (let k = 1; k < seq.length; k++) {
    if (!starts.length) break;
    const found = router.search(starts, new Set([seq[k]]), { maxPops: 3000, heapCap: 512 });
    if (!found) { fails++; continue; } // skip this node and try the next one from the same place
    const st = found.states;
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
