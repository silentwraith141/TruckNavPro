import { roadName } from './mapdata.mjs';
// Turns a planned state path into a drivable route: geometry, distances,
// turn-by-turn maneuvers, and live progress tracking.

const bearing = (ax, ay, bx, by) => Math.atan2(bx - ax, -(by - ay)) * 180 / Math.PI; // 0 = north, clockwise
const norm = (a) => { while (a > 180) a -= 360; while (a < -180) a += 360; return a; };

export function buildRoute(md, router, states, dest) {
  const n = states.length;
  const nodes = states.map((s) => s >> 1);
  const xs = new Float64Array(n), ys = new Float64Array(n);
  const cumD = new Float64Array(n), cumT = new Float64Array(n);
  const speed = new Float32Array(n); // speed of edge arriving at i
  for (let i = 0; i < n; i++) {
    xs[i] = md.x[nodes[i]]; ys[i] = md.y[nodes[i]];
    if (i > 0) {
      const e = router.edgeBetween(states[i - 1], states[i]);
      const d = e >= 0 && md.dist[e] > 0 ? md.dist[e] : Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
      const t = e >= 0 ? md.dur[e] : d / 15;
      cumD[i] = cumD[i - 1] + d; cumT[i] = cumT[i - 1] + t;
      speed[i] = t > 0 ? d / t : 15;
    }
  }
  speed[0] = speed[1] || 15;

  // point at distance `off` along the path from index i (negative = backward)
  const pointAlong = (i, off) => {
    const target = cumD[i] + off;
    if (off >= 0) {
      let j = i; while (j < n - 1 && cumD[j + 1] < target) j++;
      if (j >= n - 1) return [xs[n - 1], ys[n - 1]];
      const f = (target - cumD[j]) / ((cumD[j + 1] - cumD[j]) || 1);
      return [xs[j] + (xs[j + 1] - xs[j]) * f, ys[j] + (ys[j + 1] - ys[j]) * f];
    }
    let j = i; while (j > 0 && cumD[j - 1] > target) j--;
    if (j <= 0) return [xs[0], ys[0]];
    const f = (cumD[j] - target) / ((cumD[j] - cumD[j - 1]) || 1);
    return [xs[j] + (xs[j - 1] - xs[j]) * f, ys[j] + (ys[j - 1] - ys[j]) * f];
  };

  // Follow another exit from a junction for `len` metres, always taking the straightest way on.
  // Returns points so we can see where that road really goes (turn lanes rejoin or end at the same spot).
  const walkBranch = (fromIdx, firstState, len) => {
    const pts = [[xs[fromIdx], ys[fromIdx]]];
    let s = firstState, total = 0, guard = 0;
    let px = xs[fromIdx], py = ys[fromIdx];
    while (total < len && guard++ < 60) {
      const j = s >> 1, x = md.x[j], y = md.y[j];
      const L = Math.hypot(x - px, y - py);
      total += L; pts.push([x, y]);
      const hb = L > 0.5 ? bearing(px, py, x, y) : null;
      px = x; py = y;
      let best = -1, bd = Infinity;
      for (let e = md.off[s]; e < md.off[s + 1]; e++) {
        const k = md.to[e] >> 1;
        const turn = hb == null ? 0 : Math.abs(norm(bearing(x, y, md.x[k], md.y[k]) - hb));
        if (turn < bd) { bd = turn; best = md.to[e]; }
      }
      if (best < 0) break;
      s = best;
    }
    return pts;
  };
  const pointOnPts = (pts, d) => {
    let acc = 0;
    for (let k = 1; k < pts.length; k++) {
      const L = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      if (acc + L >= d) { const f = (d - acc) / (L || 1); return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f]; }
      acc += L;
    }
    return pts[pts.length - 1];
  };
  const edgeSpeed = (e) => (md.dur[e] > 0 ? md.dist[e] / md.dur[e] : 15);

  // Apple Maps-style guidance: speak only at real decisions.
  // - Turn lanes, slip lanes and roads that rejoin ours are not real choices: ignored.
  // - Staying on the straightest road is never announced, even when it bends (no "bear right" for a curve).
  // - "Keep left/right" only where the road truly splits (freeway splits, or a fork where we take the less obvious branch).
  const maneuvers = [];
  for (let i = 1; i < n - 1; i++) {
    const s = states[i];
    if (md.off[s + 1] - md.off[s] < 2) continue;
    const a0 = pointAlong(i, -70), a1 = pointAlong(i, -5);
    const b0 = pointAlong(i, 45), b1 = pointAlong(i, 110);
    const bin = bearing(a0[0], a0[1], a1[0], a1[1]);
    const delta = norm(bearing(b0[0], b0[1], b1[0], b1[1]) - bin);
    const ours120 = pointAlong(i, 120), ours250 = pointAlong(i, 250), ours420 = pointAlong(i, 420);
    const vNext = speed[Math.min(n - 1, i + 2)];
    const alts = [];
    for (let e = md.off[s]; e < md.off[s + 1]; e++) {
      if (md.to[e] === states[i + 1]) continue;
      const j = md.to[e] >> 1;
      if (Math.hypot(md.x[j] - xs[i], md.y[j] - ys[i]) < 1) continue;
      const pts = walkBranch(i, md.to[e], 440);
      const p120 = pointOnPts(pts, 120), p250 = pointOnPts(pts, 250), p420 = pointOnPts(pts, 420);
      // lane split / slip lane that stays next to our road: not a real choice.
      // But a freeway lane that splits onto a slower road is an exit, even when the ramp runs alongside for a while.
      const speedSplit = speed[i] >= 20 && Math.abs(edgeSpeed(e) - vNext) >= 6;
      const staysClose = Math.hypot(p120[0] - ours120[0], p120[1] - ours120[1]) < 30 && Math.hypot(p250[0] - ours250[0], p250[1] - ours250[1]) < 40
        && Math.hypot(p420[0] - ours420[0], p420[1] - ours420[1]) < 45;
      if (staysClose && !speedSplit) continue;
      const q0 = pointOnPts(pts, 45), q1 = pointOnPts(pts, 110);
      alts.push({ angle: norm(bearing(q0[0], q0[1], q1[0], q1[1]) - bin), speed: edgeSpeed(e), sep: Math.max(Math.hypot(p250[0] - ours250[0], p250[1] - ours250[1]), Math.hypot(p420[0] - ours420[0], p420[1] - ours420[1])), speedSplit });
    }
    if (!alts.length) continue; // nothing else you could take: just follow the road
    const ad = Math.abs(delta);
    const weAreStraightest = alts.every((a) => Math.abs(a.angle) > ad - 5);
    const vin = speed[i], vout = speed[Math.min(n - 1, i + 2)];
    const side = delta > 0 ? 'right' : 'left';
    let type = null, mod = '', leaving = false;
    const fastAlt = alts.find((a) => a.speed >= 22);
    if (ad <= 50 && vin >= 22 && fastAlt && vout < fastAlt.speed - 5) { type = 'exit'; mod = fastAlt.angle < delta ? 'right' : 'left'; } // leaving the freeway (freeway on our left = exit right)
    else if (ad > 150) { type = 'uturn'; mod = side; }
    else if (ad >= 55) { type = 'turn'; mod = side; }
    else if (weAreStraightest && vin < 20 && vout >= 22) { type = 'ramp'; mod = side; } // getting on the freeway
    else if (weAreStraightest && vin >= 22 && vout < vin - 6 && alts.some((a) => a.speed >= 22)) { type = 'exit'; mod = side; } // freeway carries on, we leave it
    else if (weAreStraightest) {
      // staying on the main road. Only a true freeway split (both branches fast, clearly separating) is announced.
      const split = alts.find((a) => Math.abs(a.angle - delta) < 35 && a.speed >= 20 && vin >= 20 && a.sep > 60);
      if (!split) continue;
      type = 'keep'; mod = split.angle > delta ? 'left' : 'right';
    } else {
      // we leave the straightest road at a shallow angle: exit, ramp, fork or slight turn
      if (vin >= 22 && vout < vin - 4) { type = 'exit'; mod = side; }
      else if (vin < 20 && vout >= 22) { type = 'ramp'; mod = side; }
      else if (ad >= 30) { type = 'turn'; mod = 'slight ' + side; }
      else {
        const main = alts.reduce((b, a) => (Math.abs(a.angle) < Math.abs(b.angle) ? a : b));
        if (main.sep < 60) continue; // the two roads stay close together: no real fork
        type = 'keep'; mod = main.angle > delta ? 'left' : 'right'; leaving = true; // we take the branch off the main road
      }
    }
    maneuvers.push({ i, d: cumD[i], type, mod, x: Math.round(xs[i]), y: Math.round(ys[i]), angle: Math.round(delta), ...(leaving ? { leave: true } : {}) });
  }
  // roundabouts (2.12.11, maps that know them): one prompt as you come to the ring, "take the 2nd exit", and nothing else
  // until you're out; the way round is kept with the prompt (len) so the next turn waits until you've left the ring
  if (md.rb && md.rb.size) for (let i = 0; i < n - 1; i++) {
    const v = md.rb.get(`${nodes[i]}_${nodes[i + 1]}`); if (!v) continue;
    let L = 0; for (let k = 3; k < v.length; k += 2) L += Math.hypot(v[k] - v[k - 2], v[k + 1] - v[k - 1]);
    const a0 = pointAlong(i, -40), a1 = pointAlong(i, -3), b0 = pointAlong(i + 1, 3), b1 = pointAlong(i + 1, 40);
    const delta = norm(bearing(b0[0], b0[1], b1[0], b1[1]) - bearing(a0[0], a0[1], a1[0], a1[1]));
    for (let q = maneuvers.length - 1; q >= 0; q--) if (maneuvers[q].d >= cumD[i] - 30 && maneuvers[q].d <= cumD[i + 1] + 30) maneuvers.splice(q, 1);
    maneuvers.push({ i, d: cumD[i], type: 'roundabout', mod: Math.abs(delta) < 25 ? '' : delta > 0 ? 'right' : 'left', exitNo: v[0] || 0, len: Math.round(L), x: Math.round(xs[i]), y: Math.round(ys[i]), angle: Math.round(delta), rb: 1 });
  }
  maneuvers.sort((a, b) => a.d - b.d);
  // merge maneuvers that are too close together (inside one big intersection); a roundabout always stays
  const merged = [];
  for (const m of maneuvers) {
    const last = merged[merged.length - 1];
    if (last && m.d - last.d < 40) {
      if (m.rb || (!last.rb && Math.abs(m.angle) > Math.abs(last.angle))) merged[merged.length - 1] = m;
      continue;
    }
    merged.push(m);
  }
  // road names: the first road sign along the way after each maneuver (and from the start)
  let road0 = null;
  if (md.shieldGrid && md.shieldGrid.size) {
    const nameFrom = (i0, maxD) => { for (let i = i0; i < n && cumD[i] - cumD[i0] < maxD; i++) { const r = md.roadNear(xs[i], ys[i]); if (r) return r; } return null; };
    road0 = nameFrom(0, 5000);
    merged.forEach((m, k) => { const next = merged[k + 1]; m.road = nameFrom(m.i, Math.min(5000, next ? next.d - m.d + 50 : 5000)); });
    // which way that road goes, as its signs say it (2.12.9): US rule, even numbers run east-west, odd ones north-south;
    // the direction from where the route goes over the next 2 km on it ("onto I-80 East")
    merged.forEach((m, k) => {
      const mm = /^(?:I|US|[A-Z]{2})-(\d+)$/.exec(m.road || ''); if (!mm) return;
      const next = merged[k + 1], end = Math.min(m.d + 2000, next ? next.d : Infinity);
      let j = m.i; while (j < n - 1 && cumD[j + 1] <= end) j++;
      if (cumD[j] - m.d < 300) return; // too short to tell
      const dx = xs[j] - xs[m.i], dy = ys[j] - ys[m.i];
      m.roadDir = +mm[1] % 2 === 0 ? (dx > 0 ? 'East' : 'West') : (dy < 0 ? 'North' : 'South'); // y grows south
    });
  }
  // exit numbers: the exit sign on our side of the road closest to where we leave (signs from 1.5 km before to just after).
  // Route nodes on freeways can be hundreds of metres apart and the route runs down the middle of the median, so the
  // signs are looked for every 40 m along the way, up to 70 m to the right (2.12.8).
  if (md.exitGrid && md.exitGrid.size) for (const m of merged) {
    if (m.type !== 'exit' && m.type !== 'keep') continue;
    const cand = [], seen = new Set();
    for (let k = m.i; k > 0 && cumD[m.i] - cumD[k - 1] < 1500; k--) addFrom(k - 1);
    for (let k = m.i; k < n - 1 && cumD[k] - cumD[m.i] < 150; k++) addFrom(k);
    function addFrom(k) {
      const ax = xs[k], ay = ys[k], bx = xs[k + 1], by = ys[k + 1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
      for (let o = 0; o <= L + 1; o += 40) for (const e of md.exitsNear(ax + (dx * Math.min(o, L)) / L, ay + (dy * Math.min(o, L)) / L, 90)) {
        if (seen.has(e)) continue;
        const along = ((e[0] - ax) * dx + (e[1] - ay) * dy) / L, side = ((e[0] - ax) * -dy + (e[1] - ay) * dx) / L; // side > 0: right of the road
        if (along < -20 || along > L + 20) continue;
        if (side < -12 || side > 70) continue; // the other carriageway's signs are on the far side
        seen.add(e);
        const at = cumD[k] + along;
        if (at - m.d > 150 || m.d - at > 1500) continue;
        cand.push({ e, gap: Math.abs(at - m.d), roads: (e[5] || []).map(roadName).filter(Boolean) });
      }
    }
    if (!cand.length) continue;
    cand.sort((a, b) => a.gap - b.gap);
    const names = (c) => m.road && c.roads.includes(m.road);
    let pickC = null;
    if (m.type === 'keep' && !m.leave) pickC = cand.find(names) || null; // staying on the main road: only a sign naming the road we keep to
    else pickC = cand.find(names) || cand.find((c) => !c.roads.length || c.gap < 800) || null; // else the sign naming our road, or the nearest one
    if (!pickC) continue;
    const best = pickC.e;
    m.exit = { no: best[2], dir: best[3] || '', toward: best[4] || '', roads: pickC.roads };
  }
  // lane guidance from the intersection piece we pass through at each maneuver
  // Several junction pieces can be close together: pick the one whose lanes go the way this maneuver goes, nearest first,
  // and show none rather than another junction's arrows.
  if (md.lanes && md.lanes.size) for (const m of merged) {
    const right = (m.mod || '').includes('right'), sharpTurn = m.type === 'turn' && !(m.mod || '').startsWith('slight');
    let best = null, bestScore = -Infinity;
    for (const k of [m.i, m.i - 1, m.i + 1, m.i - 2, m.i + 2, m.i - 3]) {
      if (k < 0 || k >= n - 1) continue;
      const l = md.lanes.get(`${nodes[k]}_${nodes[k + 1]}`); if (!l) continue;
      const acts = l.split('|').map((x) => x.split('>')[1] || '').filter(Boolean);
      if (!acts.length) continue;
      const d = Math.hypot((xs[k] + xs[k + 1]) / 2 - m.x, (ys[k] + ys[k + 1]) / 2 - m.y);
      if (d > 120) continue;
      const wantRe = right ? /[abc]/ : /[ABC]/, otherRe = right ? /[ABC]/ : /[abc]/;
      const fits = acts.every((a) => wantRe.test(a)), against = acts.some((a) => otherRe.test(a)), straight = acts.every((a) => a === 'T');
      if (sharpTurn && !fits) continue;                 // a turn needs lanes that turn that way
      if (!sharpTurn && against) continue;              // keep right / exit right: no lanes leading left
      const score = (fits ? 2 : straight ? 1 : 0) - d / 60;
      if (score > bestScore) { bestScore = score; best = l; }
    }
    if (best) m.lanes = best;
  }
  merged.push({ i: n - 1, d: cumD[n - 1], type: 'arrive', mod: '', x: Math.round(xs[n - 1]), y: Math.round(ys[n - 1]), angle: 0 });

  const coords = [];
  for (let i = 0; i < n; i++) coords.push(Math.round(xs[i] * 2) / 2, Math.round(ys[i] * 2) / 2);
  const draw = smoothLine(md, nodes, xs, ys);
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    dest, nodes, xs, ys, cumD, cumT, speed, maneuvers: merged, coords, draw, road0,
    totalD: cumD[n - 1], totalT: cumT[n - 1],
    progressIdx: 0, offCount: 0,
  };
}

// Which side of the road the destination is on (2.13.2), for "Your destination is on the right". The road part of the
// route ends where the yard driveway starts (or at the route's end); the destination is a little way down the driveway,
// or else the place itself (a company, a dropped pin). '' when it's straight ahead, behind you or right on the road.
export function arrivalSide(route, place) {
  const { xs, ys, cumD } = route, n = xs.length; if (n < 3) return '';
  const post = route.yard ? route.yard.post || 0 : 0, e = n - 1 - post;
  if (e < 1) return '';
  let px, py;
  if (post > 0) { let j = e; while (j < n - 1 && cumD[j] - cumD[e] < 25) j++; px = xs[j]; py = ys[j]; }
  else if (place && Number.isFinite(place.x) && Number.isFinite(place.y)) { px = place.x; py = place.y; }
  else return '';
  const far = Math.hypot(px - xs[e], py - ys[e]); if (far < 8 || far > 1500) return '';
  let a = e; while (a > 0 && cumD[e] - cumD[a] < 30) a--;
  if (cumD[e] - cumD[a] < 5) return '';
  const delta = norm(bearing(xs[e], ys[e], px, py) - bearing(xs[a], ys[a], xs[e], ys[e]));
  if (Math.abs(delta) < 25 || Math.abs(delta) > 160) return '';
  return delta > 0 ? 'right' : 'left';
}

// Project the truck onto the route. Returns progress info.
export function trackProgress(route, x, y) {
  const { xs, ys, cumD, cumT } = route;
  const n = xs.length;
  if (n < 2) return null;
  const from = Math.max(0, route.progressIdx - 8), to = Math.min(n - 2, route.progressIdx + 400);
  let best = Infinity, bi = from, bt = 0;
  for (let i = from; i <= to; i++) {
    const ax = xs[i], ay = ys[i], dx = xs[i + 1] - ax, dy = ys[i + 1] - ay;
    const L = dx * dx + dy * dy;
    let t = L ? ((x - ax) * dx + (y - ay) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(ax + t * dx - x, ay + t * dy - y);
    if (d < best) { best = d; bi = i; bt = t; }
  }
  route.progressIdx = bi;
  const along = cumD[bi] + bt * (cumD[bi + 1] - cumD[bi]);
  const tAlong = cumT[bi] + bt * (cumT[bi + 1] - cumT[bi]);
  const next = route.maneuvers.find((m) => m.d > along + 5) || route.maneuvers[route.maneuvers.length - 1];
  const after = route.maneuvers.find((m) => m.d > next.d + 1) || null;
  return {
    offset: best, idx: bi, along,
    remainD: Math.max(0, route.totalD - along), remainT: Math.max(0, route.totalT - tAlong),
    next: next ? { ...next, dist: Math.max(0, next.d - along) } : null,
    then: after && after.d - next.d < 400 ? { type: after.type, mod: after.mod, label: after.label, road: after.road, exitNo: after.exitNo, angle: after.angle, rb: after.rb } : null,
    prev: (() => { const k = route.maneuvers.indexOf(next); const pm = k > 0 ? route.maneuvers[k - 1] : null; return pm ? { road: pm.road || null } : { road: route.road0 || null }; })(),
  };
}

// The route line as drawn: the road's real curves between nodes. With node directions (maps from 2.6 on)
// each piece is the same Hermite curve the game uses for its roads; otherwise a Catmull-Rom curve through the nodes.
// Returns { c: [x, y, ...], s: [segment index, ...], t: [0..1 along that segment, ...] }, thinned to ~0.4 m accuracy.
export function smoothLine(md, nodes, xs, ys) {
  const n = xs.length, c = [], sg = [], tt = [];
  const push = (x, y, i, t) => { c.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10); sg.push(i); tt.push(Math.round(t * 1000) / 1000); };
  for (let i = 0; i < n - 1; i++) {
    const ax = xs[i], ay = ys[i], bx = xs[i + 1], by = ys[i + 1], L = Math.hypot(bx - ax, by - ay);
    if (i === 0) push(ax, ay, 0, 0);
    if (L < 1) { push(bx, by, i, 1); continue; }
    const rb = md.rb && md.rb.size ? md.rb.get(`${nodes[i]}_${nodes[i + 1]}`) : null;
    if (rb && Math.hypot(rb[1] - ax, rb[2] - ay) < 6 && Math.hypot(rb[rb.length - 2] - bx, rb[rb.length - 1] - by) < 6) { // round the ring, not across it
      let tot = 0; for (let k = 3; k < rb.length; k += 2) tot += Math.hypot(rb[k] - rb[k - 2], rb[k + 1] - rb[k - 1]);
      let acc = 0;
      for (let k = 3; k < rb.length; k += 2) { acc += Math.hypot(rb[k] - rb[k - 2], rb[k + 1] - rb[k - 1]); if (k < rb.length - 2) push(rb[k], rb[k + 1], i, acc / (tot || 1)); }
      push(bx, by, i, 1); continue;
    }
    let t0x, t0y, t1x, t1y;
    if (md.rot) {
      const ra = md.rot[nodes[i]], rb = md.rot[nodes[i + 1]];
      t0x = Math.cos(ra); t0y = Math.sin(ra); t1x = Math.cos(rb); t1y = Math.sin(rb);
      if (t0x * (bx - ax) + t0y * (by - ay) < 0) { t0x = -t0x; t0y = -t0y; }
      if (t1x * (bx - ax) + t1y * (by - ay) < 0) { t1x = -t1x; t1y = -t1y; }
      // a tangent pointing well away from the chord means the direction doesn't belong to this piece: keep it straight
      if (t0x * (bx - ax) + t0y * (by - ay) < 0.2 * L || t1x * (bx - ax) + t1y * (by - ay) < 0.2 * L) { t0x = t1x = (bx - ax) / L; t0y = t1y = (by - ay) / L; }
      t0x *= L; t0y *= L; t1x *= L; t1y *= L;
    } else { // Catmull-Rom tangents from the neighbours
      const px = i > 0 ? xs[i - 1] : ax, py = i > 0 ? ys[i - 1] : ay, qx = i < n - 2 ? xs[i + 2] : bx, qy = i < n - 2 ? ys[i + 2] : by;
      t0x = (bx - px) / 2; t0y = (by - py) / 2; t1x = (qx - ax) / 2; t1y = (qy - ay) / 2;
      // don't swing wide on sharp corners at short pieces
      const k0 = Math.min(1, L / (Math.hypot(t0x, t0y) || 1)), k1 = Math.min(1, L / (Math.hypot(t1x, t1y) || 1));
      t0x *= k0; t0y *= k0; t1x *= k1; t1y *= k1;
    }
    const steps = Math.min(24, Math.max(2, Math.ceil(L / 5)));
    const pts = [];
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      pts.push([h00 * ax + h10 * t0x + h01 * bx + h11 * t1x, h00 * ay + h10 * t0y + h01 * by + h11 * t1y, t]);
    }
    // keep only the points that matter (Douglas-Peucker against the previous kept point)
    const keep = new Uint8Array(pts.length); keep[pts.length - 1] = 1;
    const dp = (sI, eI, sx, sy) => {
      const ex = pts[eI][0], ey = pts[eI][1], dx = ex - sx, dy = ey - sy, LL = Math.hypot(dx, dy) || 1;
      let best = -1, bd = 0.4;
      for (let k = sI; k < eI; k++) { const d = Math.abs((pts[k][0] - sx) * dy - (pts[k][1] - sy) * dx) / LL; if (d > bd) { bd = d; best = k; } }
      if (best >= 0) { keep[best] = 1; dp(sI, best, sx, sy); dp(best + 1, eI, pts[best][0], pts[best][1]); }
    };
    dp(0, pts.length - 1, ax, ay);
    pts.forEach((p, k) => { if (keep[k]) push(p[0], p[1], i, p[2]); });
  }
  return { c, s: sg, t: tt };
}

// Add yard driveways to the ends of a route (2.12.5): pre = points from the truck to the route's start, post = points
// from the route's end to the drop-off. Driven at yard speed, no turn prompts inside the yard; the arrival moves to the
// real end. Changes the route in place and returns how many points went in front.
export function spliceEnds(route, pre, post, yardSpeed = 4) {
  const n0 = route.xs.length, x0 = route.xs[0], y0 = route.ys[0], xl = route.xs[n0 - 1], yl = route.ys[n0 - 1];
  pre = (pre || []).slice(); post = (post || []).slice();
  while (pre.length && Math.hypot(pre[pre.length - 1][0] - x0, pre[pre.length - 1][1] - y0) < 1) pre.pop();
  while (post.length && Math.hypot(post[0][0] - xl, post[0][1] - yl) < 1) post.shift();
  if (!pre.length && !post.length) return 0;
  const k = pre.length, m = post.length, n = k + n0 + m;
  const xs = new Float64Array(n), ys = new Float64Array(n), cumD = new Float64Array(n), cumT = new Float64Array(n), speed = new Float32Array(n), nodes = new Array(n).fill(-1);
  const put = (i, x, y, sp) => { xs[i] = x; ys[i] = y; if (i) { const d = Math.hypot(x - xs[i - 1], y - ys[i - 1]); cumD[i] = cumD[i - 1] + d; cumT[i] = cumT[i - 1] + d / sp; } speed[i] = sp; };
  pre.forEach(([x, y], j) => put(j, x, y, yardSpeed));
  put(k, x0, y0, yardSpeed);
  const oD = cumD[k], oT = cumT[k];
  for (let i = 0; i < n0; i++) { xs[k + i] = route.xs[i]; ys[k + i] = route.ys[i]; cumD[k + i] = oD + route.cumD[i]; cumT[k + i] = oT + route.cumT[i]; speed[k + i] = i ? route.speed[i] : yardSpeed; nodes[k + i] = route.nodes[i]; }
  post.forEach(([x, y], j) => put(k + n0 + j, x, y, yardSpeed));
  for (const mv of route.maneuvers) {
    if (mv.type === 'arrive') Object.assign(mv, { i: n - 1, d: cumD[n - 1], x: Math.round(xs[n - 1]), y: Math.round(ys[n - 1]) });
    else { mv.i += k; mv.d += oD; }
  }
  if (route.draw) {
    const D = route.draw, c = [], s = [], t = [];
    pre.forEach(([x, y], j) => { c.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10); s.push(j); t.push(0); });
    for (let q = 0; q < D.s.length; q++) { c.push(D.c[2 * q], D.c[2 * q + 1]); s.push(D.s[q] + k); t.push(D.t[q]); }
    post.forEach(([x, y], j) => { c.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10); s.push(k + n0 - 1 + j); t.push(1); });
    route.draw = { c, s, t };
  }
  const coords = []; for (let i = 0; i < n; i++) coords.push(Math.round(xs[i] * 2) / 2, Math.round(ys[i] * 2) / 2);
  Object.assign(route, { xs, ys, cumD, cumT, speed, nodes, coords, totalD: cumD[n - 1], totalT: cumT[n - 1], yard: { pre: k, post: m } });
  return k;
}
