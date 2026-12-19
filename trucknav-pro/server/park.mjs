// Parking assist: at the delivery, a view from above of the truck, the trailer and the drop-off spot.
// Opens by itself near the destination company with a trailer hooked up, closes when the job is done.
//
// World: x = east, y (game z) = south, metres. Telemetry headings are 0..1 turns, 0 = north, counter-clockwise.
// Delivery spots come from the map (places.json companies[].spots = [x, y, rotation|null, type]);
// a spot's rotation is in the game's map convention: direction (cos r, sin r).
//
// How a trailer is judged "in the spot": the game places trailers by the trailer's own position (its placement point, which
// telemetry reports), not by the middle of the box. So we compare that point with the spot. Each delivery also teaches us the
// exact offset the game accepted (calibration), which is then used for the next ones.
//
// One target spot per job: picked from the game's route end when it lands on a spot, otherwise the spot nearest to where
// you approach. It stays put while you manoeuvre, and only moves if the trailer ends up on another spot (or you tap one).

const TAU = Math.PI * 2;
const toWorld = (h, lx, lz) => { const a = h * TAU, c = Math.cos(a), s = Math.sin(a); return [lx * c + lz * s, -lx * s + lz * c]; };
const wrap = (d) => { while (d > 180) d -= 360; while (d < -180) d += 360; return d; };
const SHOW_WITHIN = 70;   // m from the trailer to the target spot
const HIDE_BEYOND = 110;
const MAX_SPEED = 7;      // m/s
const TRAILER_LEN = 16.15, TRAILER_FRONT = 0.9; // 53 ft van; its nose sits 0.9 m ahead of the kingpin
const DONE_SHOW_MS = 3500;
const IN_DIST = 1.5, IN_ANGLE = 5; // how close counts as parked (m, degrees)
const SWITCH_NEAR = 3, SWITCH_FAR = 8;

export function createPark() { return { show: false, dismissed: false, doneAt: 0, data: null, jobKey: null, lock: null, last: null }; }

// nearest spot of a company to a point (null if none within maxD)
export function nearestSpot(company, x, y, maxD = Infinity) {
  let best = null;
  for (const s of (company && company.spots) || []) { if (!Number.isFinite(s[0])) continue; const d = Math.hypot(s[0] - x, s[1] - y); if (d < maxD && (!best || d < best.d)) best = { s, d }; }
  return best;
}

// spot frame lined up with the trailer: u along the spot (the way the trailer faces), r to its right
function frame(spot, trailerFront) {
  if (spot[2] == null) return null;
  let ux = Math.cos(spot[2]), uy = Math.sin(spot[2]);
  if (ux * trailerFront[0] + uy * trailerFront[1] < 0) { ux = -ux; uy = -uy; }
  return { u: [ux, uy], r: [-uy, ux] };
}

// raw: telemetry line; job: current job (null when none); company: destination company from places.json
// opts.hint: [x, y] the game's route end (if known); opts.calib: { along, lateral, n } learned offset of the trailer point
// from the spot; opts.onSample(sample): called once per delivery with the offset the game accepted
export function updatePark(st, raw, job, company, opts = {}) {
  const now = Date.now();
  const key = job ? `${job.compId}@${job.cityId}|${job.srcCompId || ''}|${job.income || ''}` : null;
  // job finished: learn where the game accepted the trailer, show "Delivered" for a moment, then go back to the map
  if (!job && st.last && now - st.last.at < 4000 && !st.sampled) {
    st.sampled = true;
    if (st.last.near && opts.onSample) opts.onSample({ along: st.last.oa, lateral: st.last.ol, type: st.last.type });
  }
  if (!job && st.show && st.data && !st.doneAt) { st.doneAt = now; st.data = { ...st.data, done: true }; }
  if (st.doneAt) { if (now - st.doneAt < DONE_SHOW_MS) return st.data; st.doneAt = 0; st.show = false; st.data = null; }
  if (key !== st.jobKey) { st.jobKey = key; st.dismissed = false; st.lock = null; st.last = null; st.sampled = false; st.picked = false; }
  if (!job || !company || !raw || !raw.sdk || raw.paused) { st.show = false; st.data = null; return null; }
  const spots = (company.spots || []).filter((s) => Number.isFinite(s[0]));
  const tr = (Array.isArray(raw.tr) ? raw.tr : []).find((t) => t[0]); // hooked trailer
  if (!spots.length || !tr) { st.show = false; st.data = null; return null; }

  // trailer: its placement point O, kingpin K, middle C
  const [, tx, , tz, th, kx, , kz] = tr;
  const O = [tx, tz];
  const [kwx, kwz] = toWorld(th, kx, kz);
  const K = [tx + kwx, tz + kwz];
  const [bx, bz] = toWorld(th, 0, TRAILER_LEN / 2 - TRAILER_FRONT);
  const C = [K[0] + bx, K[1] + bz];
  const midFwd = -kz - (TRAILER_LEN / 2 - TRAILER_FRONT); // how far the middle sits ahead of the placement point
  const tf = toWorld(th, 0, -1), trailerAng = Math.atan2(tf[1], tf[0]);
  const cal = opts.calib && opts.calib.n ? opts.calib : { along: 0, lateral: 0, n: 0 };

  // where the trailer point must go for a spot (spot point + learned offset, in the spot's frame)
  const targetOf = (s) => { const f = frame(s, tf); if (!f) return [s[0], s[1]]; return [s[0] + f.u[0] * cal.along + f.r[0] * cal.lateral, s[1] + f.u[1] * cal.along + f.r[1] * cal.lateral]; };
  const distTo = (s) => { const t = targetOf(s); return Math.hypot(O[0] - t[0], O[1] - t[1]); };

  // the target spot for this job: chosen once, kept while you manoeuvre
  if (st.lock && !spots.some((s) => s === st.lock || (s[0] === st.lock[0] && s[1] === st.lock[1]))) st.lock = null;
  if (st.pick != null && spots[st.pick]) { st.lock = spots[st.pick]; st.pick = null; st.picked = true; }
  // Yards have spots for each parking difficulty (easy / medium / hard); the game picks one by the difficulty you chose.
  // Prefer the kind you've been delivering to (learned), and keep following the nearest one until you're close.
  const pref = opts.prefType != null ? spots.filter((s) => s[3] === opts.prefType) : [];
  const cands = pref.length ? pref : spots;
  const nearestCand = () => cands.map((s) => ({ s, d: distTo(s) })).sort((a, b) => a.d - b.d)[0];
  if (!st.lock || (distTo(st.lock) > 30 && st.pick == null && !st.picked)) {
    const h = opts.hint && nearestSpot({ spots: cands }, opts.hint[0], opts.hint[1], 12); // the game's route end, when it lands on a spot
    const n = nearestCand();
    if (h) st.lock = h.s;
    else if (n && n.d <= SHOW_WITHIN && (!st.lock || n.d < distTo(st.lock) - 10)) st.lock = n.s; // move only to a clearly nearer one
  } else if (distTo(st.lock) > SWITCH_FAR) {
    const other = spots.find((s) => s !== st.lock && distTo(s) < SWITCH_NEAR);   // the trailer is clearly on another spot
    if (other) st.lock = other;
  }
  const spot = st.lock;
  const d = spot ? distTo(spot) : spots.reduce((m, s) => Math.min(m, distTo(s)), Infinity);
  const speed = Math.abs(raw.speed || 0);
  if (d > HIDE_BEYOND) st.dismissed = false;
  if (!spot || (st.show ? d > HIDE_BEYOND : d > SHOW_WITHIN || speed > MAX_SPEED)) { st.show = false; st.data = null; return null; }
  if (st.dismissed) return null;
  st.show = true;

  const f = frame(spot, tf), T = targetOf(spot);
  let angle = null, along = null, lateral = null;
  if (f) {
    angle = +wrap(((trailerAng - Math.atan2(f.u[1], f.u[0])) * 180) / Math.PI).toFixed(1);
    const dx = O[0] - T[0], dy = O[1] - T[1];
    along = +(dx * f.u[0] + dy * f.u[1]).toFixed(2); lateral = +(dx * f.r[0] + dy * f.r[1]).toFixed(2);
    // remember the trailer point relative to the spot, for learning when the job completes
    const ox = O[0] - spot[0], oy = O[1] - spot[1];
    st.last = { at: now, near: d < 15 && speed < 1 && Math.abs(angle) < 20, oa: ox * f.u[0] + oy * f.u[1], ol: ox * f.r[0] + oy * f.r[1], type: spot[3] };
  }
  // where the trailer's middle sits when parked right: the picture draws the spot rectangle there
  const rect = (s) => { const fr = frame(s, tf), t = targetOf(s); return fr ? [t[0] + fr.u[0] * midFwd, t[1] + fr.u[1] * midFwd] : [s[0], s[1]]; };
  const rc = rect(spot);
  const hook = raw.hook || [0, 0, 0], [fwx, fwz] = toWorld(raw.h || 0, hook[0], hook[2]);
  st.data = {
    dist: +d.toFixed(2), angle, along, lateral, hasDir: !!f, calibrated: cal.n > 0,
    inSpot: d < IN_DIST && (angle == null || Math.abs(angle) < IN_ANGLE),
    truck: { x: raw.x, y: raw.y, h: raw.h || 0, fx: raw.x + fwx, fy: raw.y + fwz },
    trailer: { kx: K[0], ky: K[1], h: th, len: TRAILER_LEN, front: TRAILER_FRONT, mx: C[0], my: C[1] },
    spot: { x: rc[0], y: rc[1], rot: spot[2], i: spots.indexOf(spot), flag: [spot[0], spot[1]] },
    others: spots.map((s, i) => ({ s, i })).filter(({ s }) => s !== spot && Math.hypot(s[0] - spot[0], s[1] - spot[1]) < 60).slice(0, 10)
      .map(({ s, i }) => { const p = rect(s); return { x: p[0], y: p[1], rot: s[2], i }; }),
    reversing: (raw.speed || 0) < -0.05,
    done: false,
  };
  return st.data;
}

export function pickParkSpot(st, i) { st.pick = Number(i); }
export function dismissPark(st) { st.dismissed = true; st.show = false; st.data = null; }

// the kind of spot (parking difficulty) you've delivered to most lately, or null
export function prefTypeFrom(samples) {
  const n = new Map(); for (const s of samples.filter((x) => x.type != null).slice(-8)) n.set(s.type, (n.get(s.type) || 0) + 1);
  let best = null, bn = 0; for (const [t, c] of n) if (c > bn) { best = t; bn = c; }
  return best;
}
// learned offset from a list of samples (median, ignoring wild ones)
export function calibFrom(samples) {
  const ok = samples.filter((s) => Math.hypot(s.along, s.lateral) < 25).slice(-12);
  if (!ok.length) return { along: 0, lateral: 0, n: 0 };
  const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };
  return { along: +med(ok.map((s) => s.along)).toFixed(2), lateral: +med(ok.map((s) => s.lateral)).toFixed(2), n: ok.length };
}
