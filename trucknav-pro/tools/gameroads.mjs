// Close-up roads straight from the game's own road pieces (2.16.0). Used by build-mapdata; kept here so it can be tested.
// The map generator joins a whole highway into one long line and gives all of it the lanes and shoulders of ONE of its
// pieces (US-54 at Jefferson City: 2.4 km marked as 2 lanes, though the game has 3 after the merge), so every added or
// dropped lane and every change of shoulder was lost and junctions didn't fit the roads they meet. The unpacker's own
// files have every piece as it is in the game: its look (lanes, shoulders, centre gap) and its two ends.
//
// Where the lanes sit on a piece's line, measured against the game's junction lanes (Columbia / Jefferson City, about
// 400 road ends: the lanes land on these places every time):
//   two-way:  from the line outwards, after half the centre gap (the look's offset; or the middle lanes in its name,
//             "2-1-2": one turn lane in the middle)
//   one-way:  a lane edge is on the line, with half the lanes each side; an odd lane goes on the left. So a 1- or
//             3-lane road is half a lane (2.25 m) left of its line, a 2-lane road is centred on it.
export const LANE = 4.5, CHAIN_M = 500;
// road class from a look's lanes (ATS: freeway / divided / local, ETS2: motorway / expressway / local); null: rail or tram.
// no_vehicles: dirt and field roads (no traffic on them)
const CLASS = { freeway: 0, motorway: 0, divided: 1, expressway: 1, local: 2 };
export function lookClass(l) {
  let c = null;
  for (const n of [...(l.lanesLeft || []), ...(l.lanesRight || [])]) { const m = /^traffic_lane\.(?:road\.(\w+)|(no_vehicles|side_road|slow_road))/.exec(n), k = m ? (m[2] ? 2 : CLASS[m[1]]) : undefined; if (k !== undefined) c = c === null ? k : Math.min(c, k); }
  return c;
}

// half the centre gap of a look, metres
export function halfGap(look) {
  const l = (look.lanesLeft || []).length, r = (look.lanesRight || []).length; if (!l || !r) return 0;
  if (look.offset > 0) return look.offset;
  const m = /(?:^|\s)(\d)-(\d)-(\d)(?=\s|$)/.exec(look.name || '');
  return m && +m[1] === l && +m[3] === r ? (+m[2] * LANE) / 2 : 0; // "2-1-2" with 3 + 2 lanes: the middle one is counted already
}
// what's in that gap: 2 = a turn lane ("2-1-2", painted), 4 = a raised or barrier median (the look has an offset of its own)
export function gapKind(look) {
  const l = (look.lanesLeft || []).length, r = (look.lanesRight || []).length; if (!l || !r) return 0;
  if (look.offset >= 0.75) return 4; const m = /(?:^|\s)(\d)-(\d)-(\d)(?=\s|$)/.exec(look.name || ''); return m && +m[2] === 1 && +m[1] === l && +m[3] === r ? 2 : 0;
}
// dirt, field and service roads: no painted lines
export const unpainted = (l) => { const a = [...(l.lanesLeft || []), ...(l.lanesRight || [])]; return a.length > 0 && a.every((n) => /no_vehicles|\.dirt/.test(n)); };
// how the game itself paints a road, where its name tells ("Road 1 lane broken", "Road double no outer lanes"):
// 8 nothing, 16 / 32 / 64 a broken / single / double centre line, 128 no edge lines
export function paintOf(l) {
  const n = ` ${(l.name || '').toLowerCase()} `; if (unpainted(l) || /\bdirt\b|\bno lanes\b/.test(n)) return 8;
  return (/\b(broken)\b/.test(n) ? 16 : /\broad (?:\d lane )?single\b/.test(n) ? 32 : /\broad (?:\d lane )?double\b/.test(n) ? 64 : 0) | (/\bno outer\b/.test(n) ? 128 : 0) | (/\bno center\b/.test(n) ? 256 : 0);
}
// how far right of its line a one-way road's middle is, metres (travel along the line for right lanes)
export function laneShift(left, right) {
  if (left && right) return 0;
  if (right % 2) return -LANE / 2;
  if (left % 2) return LANE / 2; // lanes against the line: their left is the line's right
  return 0;
}
export function hermitePts(a, b, len, step = 5) {
  const L = len || Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(2, Math.ceil(L / step)), o = [];
  const ax = Math.cos(a.rotation) * L, ay = Math.sin(a.rotation) * L, bx = Math.cos(b.rotation) * L, by = Math.sin(b.rotation) * L;
  for (let i = 0; i <= n; i++) { const t = i / n, t2 = t * t, t3 = t2 * t, p = 2 * t3 - 3 * t2 + 1, q = t3 - 2 * t2 + t, r = -2 * t3 + 3 * t2, s = t3 - t2; o.push(p * a.x + q * ax + r * b.x + s * bx, p * a.y + q * ay + r * b.y + s * by); }
  return o;
}
// a line moved d metres to the right of travel
export function shiftRight(p, d) {
  const n = p.length / 2; if (!d || n < 2) return p; const o = new Array(p.length);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = p[2 * b] - p[2 * a], dy = p[2 * b + 1] - p[2 * a + 1], l = Math.hypot(dx, dy) || 1; o[2 * i] = p[2 * i] - (dy / l) * d; o[2 * i + 1] = p[2 * i + 1] + (dx / l) * d; }
  return o;
}
// The rule fits 96 to 99 % of road ends; a few road types don't follow it (narrow dirt roads, tram streets, "1 plus 1"
// roads, some offsets that count something else). Each two-way type is checked against the junction lanes at its own
// ends; where most don't fit, the gap that does is used (below 0: lanes closer together, a narrow road).
// laneEnds: [x, y, x, y, ...] ends of the game's junction lanes. Returns Map look token -> half gap, metres.
export function measureGaps({ roads, nodes, looks, laneEnds }) {
  const G = 20, grid = new Map(), ev = new Map(), S = String;
  for (let i = 0; i < laneEnds.length; i += 2) { const k = Math.floor(laneEnds[i] / G) * 1e6 + Math.floor(laneEnds[i + 1] / G); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(laneEnds[i], laneEnds[i + 1]); }
  for (const r of roads) {
    if (r.hidden) continue; const l = looks.get(r.look); if (!l) continue; const nl = (l.lanesLeft || []).length, nr = (l.lanesRight || []).length; if (!nl || !nr || lookClass(l) === null) continue;
    const g = halfGap(l), ol = (nl - 0.5) * LANE, or = (nr - 0.5) * LANE;
    for (const u of [r.startNodeUid, r.endNodeUid]) {
      const n = nodes.get(S(u)); if (!n) continue; const c = Math.cos(n.rotation), s = Math.sin(n.rotation), cx = Math.floor(n.x / G), cy = Math.floor(n.y / G); let R = null, L = null;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = grid.get((cx + i) * 1e6 + cy + j); if (!a) continue; for (let k = 0; k < a.length; k += 2) { const dx = a[k] - n.x, dy = a[k + 1] - n.y; if (Math.abs(dx * c + dy * s) > 1) continue; const lat = -dx * s + dy * c; if (lat > 0 && lat < or + g + 3) R = Math.max(R ?? 0, lat); if (lat < 0 && -lat < ol + g + 3) L = Math.max(L ?? 0, -lat); } }
      if (R === null || L === null || Math.abs(R - or - (L - ol)) > 0.8) continue; // both sides, telling the same
      let e = ev.get(r.look); if (!e) ev.set(r.look, (e = [])); e.push((R - or + L - ol) / 2);
    }
  }
  const out = new Map();
  for (const [t, e] of ev) {
    const l = looks.get(t), g = halfGap(l); if (e.length < 2 || e.filter((v) => Math.abs(v - g) < 0.7).length > 0.4 * e.length) continue;
    e.sort((a, b) => a - b); let m = e[e.length >> 1]; if (e.filter((v) => Math.abs(v - m) < 0.6).length < 0.6 * e.length) continue; // no clear answer: the rule stays
    if (m < 0 && l.lanesLeft.length === 1 && l.lanesRight.length === 1) m *= 2; // one narrow lane each way: its middle is that much closer in, its outer edge twice that
    out.set(t, Math.round(m * 4) / 4);
  }
  return out;
}
// roads: [{ startNodeUid, endNodeUid, hidden, look, length }], nodes: Map uid -> { x, y, rotation }, looks: Map token -> look.
// Returns [{ props, pts, shift }]: runs of pieces with the same look that carry on from each other, as one line each
// (up to CHAIN_M), on the game's own line; shift: move it this far right to get the middle of its lanes.
export function gameRoads({ roads, nodes, looks, laneEnds = null, log = null }) {
  const gaps = laneEnds ? measureGaps({ roads, nodes, looks, laneEnds }) : new Map(), gapOf = (r) => (gaps.has(r.look) ? gaps.get(r.look) : halfGap(looks.get(r.look)));
  if (log && gaps.size) log(`road types measured at their junctions: ${gaps.size} sit differently from the rule (${[...gaps].slice(0, 6).map(([t, g]) => `${looks.get(t).name}: ${g}`).join(', ')}${gaps.size > 6 ? ', ...' : ''})`);
  const S = String, list = [], at = new Map(); // node -> [pieces starting there], [pieces ending there]
  for (const r of roads) {
    if (r.hidden) continue; const look = looks.get(r.look), a = nodes.get(S(r.startNodeUid)), b = nodes.get(S(r.endNodeUid)); if (!look || !a || !b) continue;
    const cls = lookClass(look); if (cls === null) continue;
    const e = { r, look, cls, a, b, s: S(r.startNodeUid), e: S(r.endNodeUid), used: false }; list.push(e);
    for (const [u, k] of [[e.s, 0], [e.e, 1]]) { let v = at.get(u); if (!v) at.set(u, (v = [[], []])); v[k].push(e); }
  }
  const next = (e) => { const v = at.get(e.e); return v && v[0].length === 1 && v[1].length === 1 && v[0][0].r.look === e.r.look ? v[0][0] : null; };
  const prev = (e) => { const v = at.get(e.s); return v && v[0].length === 1 && v[1].length === 1 && v[1][0].r.look === e.r.look ? v[1][0] : null; };
  const out = [], sh = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : -1);
  const run = (first) => {
    let e = first, pts = [], len = 0;
    const emit = () => { const l = first.look, left = (l.lanesLeft || []).length, right = (l.lanesRight || []).length; if (pts.length >= 4) out.push({ props: { cls: first.cls, lanes: left + right, left, right, flags: gapKind(l) | paintOf(l), shL: sh(l.shoulderSpaceLeft), shR: sh(l.shoulderSpaceRight), off: gapOf(first.r) * 2 }, pts, shift: laneShift(left, right) }); };
    while (e && !e.used) {
      e.used = true; const p = hermitePts(e.a, e.b, e.r.length); pts = pts.length ? pts.concat(p.slice(2)) : p; len += e.r.length || 0;
      if (len > CHAIN_M) { emit(); pts = []; len = 0; }
      e = next(e);
    }
    emit();
  };
  for (const e of list) if (!e.used && !prev(e)) run(e);
  for (const e of list) if (!e.used) run(e); // rings
  return out;
}
