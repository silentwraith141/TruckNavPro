import { roadName } from './mapdata.mjs';
// Turns a planned state path into a drivable route: geometry, distances,
// turn-by-turn maneuvers, and live progress tracking.

const bearing = (ax, ay, bx, by) => Math.atan2(bx - ax, -(by - ay)) * 180 / Math.PI; // 0 = north, clockwise
const norm = (a) => { while (a > 180) a -= 360; while (a < -180) a += 360; return a; };

// Is this state on a roundabout ring built from separate road pieces? Walks the road always taking the inside way
// (leftmost where traffic goes round anticlockwise, rightmost for clockwise, as in the UK). A ring: back at the start
// within 1.5 km after one smooth full circle (no sharp turns, no long straight sides), one-way all round.
// Returns { dir } (+1 clockwise, -1 anticlockwise) or null. Remembered per state.
export function ringAt(md, s0) {
  const C = md._ring || (md._ring = new Map());
  if (C.has(s0)) return C.get(s0);
  let found = null;
  const n0 = s0 >> 1, x0 = md.x[n0], y0 = md.y[n0];
  const backOk = (from, to) => { for (let e = md.off[to ^ 1]; e < md.off[(to ^ 1) + 1]; e++) if ((md.to[e] >> 1) === (from >> 1)) return false; return true; }; // one-way
  outer: for (let e0 = md.off[s0]; e0 < md.off[s0 + 1]; e0++) {
    const t1 = md.to[e0], n1 = t1 >> 1, L1 = Math.hypot(md.x[n1] - x0, md.y[n1] - y0);
    if (L1 < 0.5 || !backOk(s0, t1)) continue;
    const b1 = bearing(x0, y0, md.x[n1], md.y[n1]);
    for (const dir of [-1, 1]) {
      let cur = t1, cx = md.x[n1], cy = md.y[n1], inB = b1, total = 0, walked = L1, steps = 0, run = 0, maxRun = 0;
      const visited = [s0, t1];
      while (steps++ < 240 && walked < 1500) {
        let pick = -1, pickD = 0;
        for (let e = md.off[cur]; e < md.off[cur + 1]; e++) {
          const t = md.to[e], tn = t >> 1;
          if (Math.hypot(md.x[tn] - cx, md.y[tn] - cy) < 0.5) continue;
          const dl = norm(bearing(cx, cy, md.x[tn], md.y[tn]) - inB);
          if (Math.abs(dl) > 150) continue; // turning back
          if (pick < 0 || dl * dir > pickD * dir) { pick = t; pickD = dl; }
        }
        if (pick < 0 || Math.abs(pickD) > 50 || pickD * dir < -8 || !backOk(cur, pick)) break; // a dead end, a sharp corner, the wrong way, two-way
        const tn = pick >> 1, L = Math.hypot(md.x[tn] - cx, md.y[tn] - cy);
        total += pickD; walked += L;
        if (Math.abs(pickD) < 1.5) { run += L; maxRun = Math.max(maxRun, run); } else run = 0;
        if (walked > 100 && Math.abs(total) < (walked / 1500) * 360 * 0.6) break; // not turning enough to close a ring
        inB = bearing(cx, cy, md.x[tn], md.y[tn]); cx = md.x[tn]; cy = md.y[tn]; cur = pick;
        if (cur === s0) {
          total += norm(b1 - inB); // and on round into the first piece again
          if (walked >= 60 && Math.abs(Math.abs(total) - 360) < 60 && total * dir > 0 && maxRun < walked * 0.3) { found = { dir }; for (const v of visited) C.set(v, found); break outer; }
          break;
        }
        visited.push(cur);
      }
    }
  }
  if (!C.has(s0)) C.set(s0, found);
  return found;
}

const BOARD_SEC = 15; // real seconds a crossing takes: the game's own menu
export function buildRoute(md, router, states, dest) {
  const n = states.length;
  const nodes = states.map((s) => s >> 1);
  const xs = new Float64Array(n), ys = new Float64Array(n);
  const cumD = new Float64Array(n), cumT = new Float64Array(n);
  const speed = new Float32Array(n); // speed of edge arriving at i
  const ferryIn = new Uint8Array(n); // 2.13.9: the piece arriving at i is a ferry (or train) crossing
  for (let i = 0; i < n; i++) {
    xs[i] = md.x[nodes[i]]; ys[i] = md.y[nodes[i]];
    if (i > 0) {
      const e = router.edgeBetween(states[i - 1], states[i]);
      if (e >= 0 && md.flags && md.flags[e] & 1) ferryIn[i] = 1;
      const d = e >= 0 && md.dist[e] > 0 ? md.dist[e] : Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
      const t = e >= 0 ? md.dur[e] : d / 15;
      cumD[i] = cumD[i - 1] + d; cumT[i] = cumT[i - 1] + t;
      speed[i] = t > 0 ? d / t : 15;
    }
  }
  speed[0] = speed[1] || 15;
  // Crossings (2.20.0): the game skips a ferry at once, for you it takes the time of a menu, while its clock jumps hours
  // ahead. They counted as a quarter of an hour of driving, so both arrival times were wrong on every ferry route.
  const crossings = new Map(); // board index -> { price, min, train, to }
  if (md.crossing) for (let i = 1; i < n; i++) if (ferryIn[i] && !ferryIn[i - 1]) {
    let b = i; while (b + 1 < n && ferryIn[b + 1]) b++;
    const c = md.crossing(xs[i - 1], ys[i - 1], xs[b], ys[b]); if (!c || !c.min) continue;
    crossings.set(i - 1, c);
    const cut = cumT[b] - cumT[i - 1] - BOARD_SEC, from = cumT[i - 1]; if (cut <= 0) continue;
    for (let q = i; q <= b; q++) cumT[q] = from + BOARD_SEC * (cumD[q] - cumD[i - 1]) / ((cumD[b] - cumD[i - 1]) || 1);
    for (let q = b + 1; q < n; q++) cumT[q] -= cut;
  }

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
  // Which way the route heads between two distances from node i (2.13.6). Kept on the route: close to its start or end
  // the stretch is cut short, and when nothing is left, the piece of road right there counts. (Before, a turn just
  // before the destination measured "after the turn" from the route's end point to itself: a random left or right.)
  const routeBearing = (i, offA, offB) => {
    const total = cumD[n - 1], dA = Math.max(0, Math.min(total, cumD[i] + offA)), dB = Math.max(0, Math.min(total, cumD[i] + offB));
    if (Math.abs(dB - dA) >= 2) { const a = pointAlong(i, dA - cumD[i]), b = pointAlong(i, dB - cumD[i]); return bearing(a[0], a[1], b[0], b[1]); }
    const fwd = offB > 0; // the piece of road at that end of the stretch
    let j = fwd ? Math.min(n - 2, i) : Math.max(0, i - 1);
    if (fwd) { while (j < n - 2 && cumD[j + 1] <= dA) j++; while (j > 0 && cumD[j + 1] - cumD[j] < 0.5) j--; }
    else { while (j > 0 && cumD[j] >= dB) j--; while (j < n - 2 && cumD[j + 1] - cumD[j] < 0.5) j++; }
    return bearing(xs[j], ys[j], xs[j + 1], ys[j + 1]);
  };
  const maneuvers = [];
  // Ferries (2.13.9): a crossing is one straight piece from port to port, kilometres long. No turns are worked out across
  // it (the way off the boat would measure against the line over the water: "make a U-turn" at the far port); instead
  // one "Take the ferry to ..." at the port where you board.
  const ferries = []; // [board index, land index]
  for (let i = 1; i < n; i++) if (ferryIn[i]) { if (ferries.length && ferries[ferries.length - 1][1] === i - 1) ferries[ferries.length - 1][1] = i; else ferries.push([i - 1, i]); }
  const nearFerry = (i, back, fwd) => ferries.some(([a, b]) => cumD[a] < cumD[i] + fwd && cumD[b] > cumD[i] - back);
  // decision points: where the route could go more than one way
  const isDec = (i) => md.off[states[i] + 1] - md.off[states[i]] >= 2;
  const decs = []; for (let i = 1; i < n - 1; i++) if (isDec(i)) decs.push(i);
  let dq = 0;
  const from = dest && dest.startFrom; // leaving a yard (2.13.7): the route starts at its gate, coming from inside the yard
  if (from && n > 2) { // out of the gate: left or right onto the road is always a choice (each way along it is its own state)
    const delta = norm(routeBearing(0, 15, 60) - bearing(from.x, from.y, xs[0], ys[0]));
    if (Math.abs(delta) >= 30) maneuvers.push({ i: 0, d: 0, type: Math.abs(delta) > 150 ? 'uturn' : 'turn', mod: delta > 0 ? 'right' : 'left', x: Math.round(xs[0]), y: Math.round(ys[0]), angle: Math.round(delta), gate: true });
  }
  for (let i = 1; i < n - 1; i++) {
    const s = states[i];
    if (md.off[s + 1] - md.off[s] < 2) continue;
    if (ferries.length && nearFerry(i, 75, 115)) continue;
    while (dq < decs.length && decs[dq] <= i) dq++;
    const gapN = dq < decs.length ? cumD[decs[dq]] - cumD[i] : Infinity, gapP = dq >= 2 ? cumD[i] - cumD[decs[dq - 2]] : Infinity;
    // how much the route turns here: from 70..5 m before to 45..110 m after. When the next (or last) junction is closer
    // than that (2.13.5: a right then a left 35 m apart), the same measured only up to it; the sharper of the two counts,
    // so a turn in a big junction measures the same as before, and two quick turns no longer cancel each other out
    const turnAt = (i0, i1, o0, o1) => { const bin = routeBearing(i, -i0, -i1); return { bin, delta: norm(routeBearing(i, o0, o1) - bin) }; };
    let { bin, delta } = turnAt(70, 5, 45, 110);
    if (gapN < 113 || gapP < 73) {
      const o1 = Math.max(12, Math.min(110, gapN - 3)), o0 = Math.min(45, Math.max(3, o1 * 0.3)), i0 = Math.max(12, Math.min(70, gapP - 3)), i1 = Math.min(5, i0 * 0.3);
      const sh = turnAt(i0, i1, o0, o1); if (Math.abs(sh.delta) > Math.abs(delta) + 10) ({ bin, delta } = sh);
    }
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
      // which side of ours the other road lies on (2.13.9), where the two split: ours minus it, across the way they both
      // go. The angles at 45..110 m can't tell when both ways run almost straight on (an exit leaving at 3 degrees, a ramp
      // joining a freeway): left and right came out at random there.
      let lat = 0, altLen = 0;
      for (let k = 1; k < pts.length; k++) altLen += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      const stub = altLen < 50; // a stub that ends right there (the map's road stops): no real way on
      for (const D of [40, 80, 120]) {
        if (D > altLen + 1) break;
        const o = pointAlong(i, D), q = pointOnPts(pts, D), mx = (o[0] + q[0]) / 2 - xs[i], my = (o[1] + q[1]) / 2 - ys[i], ml = Math.hypot(mx, my);
        if (ml < 1) continue;
        lat += ((o[0] - q[0]) * -my + (o[1] - q[1]) * mx) / ml; // > 0: ours is on the right
      }
      alts.push({ stub, lat, angle: norm(bearing(q0[0], q0[1], q1[0], q1[1]) - bin), speed: edgeSpeed(e), sep: Math.max(Math.hypot(p250[0] - ours250[0], p250[1] - ours250[1]), Math.hypot(p420[0] - ours420[0], p420[1] - ours420[1])), speedSplit });
    }
    if (!alts.length) continue; // nothing else you could take: just follow the road
    // a stub of road that stops after a few metres doesn't make a keep left / exit / ramp out of a road that runs on
    // (2.13.9); a real turn is still said, the way it always was
    if (Math.abs(delta) < 55) { const real = alts.filter((a) => !a.stub); if (!real.length) continue; alts.length = 0; alts.push(...real); }
    const ad = Math.abs(delta);
    const weAreStraightest = alts.every((a) => Math.abs(a.angle) > ad - 5);
    const vin = speed[i], vout = speed[Math.min(n - 1, i + 2)];
    const side = delta > 0 ? 'right' : 'left';
    // left or right of another way out (2.13.9): from where the roads lie, unless they don't split apart at all
    const sideOf = (a, fallback) => (a && Math.abs(a.lat) > 1.5 ? (a.lat > 0 ? 'right' : 'left') : fallback);
    const closest = alts.reduce((b, a) => (Math.abs(a.angle - delta) < Math.abs(b.angle - delta) ? a : b));
    let type = null, mod = '', leaving = false;
    const fastAlt = alts.find((a) => a.speed >= 22);
    if (ad <= 50 && vin >= 22 && fastAlt && vout < fastAlt.speed - 5) { type = 'exit'; mod = sideOf(fastAlt, fastAlt.angle < delta ? 'right' : 'left'); } // leaving the freeway (freeway on our left = exit right)
    else if (ad > 150) { type = 'uturn'; mod = side; }
    else if (ad >= 55) { type = 'turn'; mod = side; }
    else if (weAreStraightest && vin < 20 && vout >= 22) { type = 'ramp'; mod = sideOf(closest, side); } // getting on the freeway
    else if (weAreStraightest && vin >= 22 && vout < vin - 6 && alts.some((a) => a.speed >= 22)) { type = 'exit'; mod = sideOf(alts.filter((a) => a.speed >= 22).reduce((b, a) => (Math.abs(a.angle - delta) < Math.abs(b.angle - delta) ? a : b)), side); } // freeway carries on, we leave it
    else if (weAreStraightest) {
      // staying on the main road. Only a true freeway split (both branches fast, clearly separating) is announced.
      const split = alts.find((a) => Math.abs(a.angle - delta) < 35 && a.speed >= 20 && vin >= 20 && a.sep > 60);
      // a fork (2.13.5): another branch that's about as straight as ours and goes its own way, at any speed
      // (only where our own way bends too: staying straight past an exit ramp or a side road is not a fork)
      const fork = split || (ad >= 8 && alts.find((a) => Math.abs(Math.abs(a.angle) - ad) < 20 && Math.abs(a.angle - delta) >= 12 && a.sep > 60 && (vin < 20 || a.speed >= 20)));
      if (!fork) continue;
      type = 'keep'; mod = sideOf(fork, fork.angle > delta ? 'left' : 'right');
    } else {
      // we leave the straightest road at a shallow angle: exit, ramp, fork or slight turn
      if (vin >= 22 && vout < vin - 4) { type = 'exit'; mod = sideOf(closest, side); }
      else if (vin < 20 && vout >= 22) { type = 'ramp'; mod = sideOf(closest, side); }
      else if (ad >= 30) { type = 'turn'; mod = 'slight ' + side; }
      else {
        const main = alts.reduce((b, a) => (Math.abs(a.angle) < Math.abs(b.angle) ? a : b));
        if (main.sep < 60) continue; // the two roads stay close together: no real fork
        type = 'keep'; mod = sideOf(main, main.angle > delta ? 'left' : 'right'); leaving = true; // we take the branch off the main road
      }
    }
    // a loop ramp inside an interchange that's one piece (2.18.0): much longer than the straight line across, and you come out
    // to the left: so it went three quarters of the way round to the right, and that's the side you leave on (and mirrored)
    { const L = cumD[i + 1] - cumD[i], c = Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i]), net = norm(routeBearing(i + 1, 3, 40) - routeBearing(i, -40, -3));
      if (c > 100 && L > 400 && L > c * 1.6 && L < 2000 && Math.abs(net) > 45 && Math.abs(net) < 135) { type = vin >= 20 ? 'exit' : 'ramp'; mod = net < 0 ? 'right' : 'left'; } }
    maneuvers.push({ i, d: cumD[i], type, mod, x: Math.round(xs[i]), y: Math.round(ys[i]), angle: Math.round(delta), ...(leaving ? { leave: true } : {}) });
  }
  // roundabouts (2.12.11, maps that know them): one prompt as you come to the ring, "take the 2nd exit", and nothing else
  // until you're out; the way round is kept with the prompt (len) so the next turn waits until you've left the ring
  if (md.rb && md.rb.size) for (let i = 0; i < n - 1; i++) {
    const v = md.rb.get(`${nodes[i]}_${nodes[i + 1]}`); if (!v) continue;
    let L = 0; for (let k = 3; k < v.length; k += 2) L += Math.hypot(v[k] - v[k - 2], v[k + 1] - v[k - 1]);
    const delta = norm(routeBearing(i + 1, 3, 40) - routeBearing(i, -40, -3));
    let turn = 0; for (let k = 5; k < v.length; k += 2) turn += norm(bearing(v[k - 2], v[k - 1], v[k], v[k + 1]) - bearing(v[k - 4], v[k - 3], v[k - 2], v[k - 1]));
    for (let q = maneuvers.length - 1; q >= 0; q--) if (maneuvers[q].d >= cumD[i] - 30 && maneuvers[q].d <= cumD[i + 1] + 30) maneuvers.splice(q, 1);
    maneuvers.push({ i, d: cumD[i], type: 'roundabout', mod: Math.abs(delta) < 25 ? '' : delta > 0 ? 'right' : 'left', exitNo: v[0] || 0, len: Math.round(L), x: Math.round(xs[i]), y: Math.round(ys[i]), angle: Math.round(delta), rb: 1, cw: turn > 0 });
  }
  // roundabouts built from separate road pieces (2.13.5): ETS2's big roundabouts are a ring of roads joined by junction
  // pieces, so no single piece holds the loop and the map data has no roundabout for them. Found here from the road
  // network itself: a short one-way ring that turns smoothly one way all round. Same prompt as above: "take the 2nd exit".
  {
    const onRing = (i) => !!ringAt(md, states[i]);
    for (let i = 1; i < n - 2; i++) {
      if (!onRing(i) || onRing(i - 1)) continue;
      let j = i; while (j + 1 < n - 1 && onRing(j + 1)) j++;
      if (j === i) continue;
      const L = cumD[j] - cumD[i];
      if (maneuvers.some((m) => m.rb && m.d >= cumD[i] - 30 && m.d <= cumD[j] + 30)) { i = j; continue; } // the map data has it
      const ring = ringAt(md, states[i]);
      // exits passed on the way round, then yours: junctions where a road leaves the ring to the outside (close ones count once)
      let exitNo = 1, lastExitD = -Infinity;
      for (let k = i + 1; k < j; k++) { // not where you joined: the way out there is behind you
        const kk = states[k];
        const inB = bearing(xs[k - 1], ys[k - 1], xs[k], ys[k]), ringOut = norm(bearing(xs[k], ys[k], xs[k + 1], ys[k + 1]) - inB);
        let leaves = false;
        for (let e = md.off[kk]; e < md.off[kk + 1]; e++) {
          const t = md.to[e]; if (t === states[k + 1]) continue;
          const tn = t >> 1; if (Math.hypot(md.x[tn] - xs[k], md.y[tn] - ys[k]) < 1) continue;
          const dl = norm(bearing(xs[k], ys[k], md.x[tn], md.y[tn]) - inB);
          if (Math.abs(dl) < 150 && (dl - ringOut) * -ring.dir > 10) leaves = true; // to the outside of the ring
        }
        if (leaves && cumD[k] - lastExitD > 15) { exitNo++; lastExitD = cumD[k]; }
      }
      const delta = norm(routeBearing(j, 3, 40) - routeBearing(i, -40, -3));
      for (let q = maneuvers.length - 1; q >= 0; q--) if (maneuvers[q].d >= cumD[i] - 30 && maneuvers[q].d <= cumD[j] + 30) maneuvers.splice(q, 1);
      maneuvers.push({ i, d: cumD[i], type: 'roundabout', mod: Math.abs(delta) < 25 ? '' : delta > 0 ? 'right' : 'left', exitNo, len: Math.round(L), x: Math.round(xs[i]), y: Math.round(ys[i]), angle: Math.round(delta), rb: 1, ring: 1, cw: ring.dir > 0 });
      i = j;
    }
  }
  // A piece of road that is much longer than the straight line across it goes round something (2.13.6): a roundabout in
  // one piece that the map data doesn't know as one, a loop ramp. It's drawn as an arc of the right length leaving the
  // way you come in (before: a curve straight across the middle, so a 3rd exit looked like "go left"). Where the
  // junction has 3 or more ways out and one of them goes most of the way round, it's a roundabout: the exit number is
  // how many ways out are shorter than yours, plus one.
  const arcs = new Map();
  for (let i = 1; i < n - 1; i++) {
    const L = cumD[i + 1] - cumD[i], c = Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i]);
    if (L < 10 || L > 900 || c < 1) continue;
    if (L < c * 1.25 && md.off[states[i] + 1] - md.off[states[i]] < 3) continue; // fairly straight, and not a junction of 3+ ways
    const dl = Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]); if (dl < 0.5) continue;
    const dx = (xs[i] - xs[i - 1]) / dl, dy = (ys[i] - ys[i - 1]) / dl;
    const known = md.rb && md.rb.get(`${nodes[i]}_${nodes[i + 1]}`);
    // the ways out from here
    const st = states[i], opts = [];
    for (let e = md.off[st]; e < md.off[st + 1]; e++) { const tn = md.to[e] >> 1, ce = Math.hypot(md.x[tn] - xs[i], md.y[tn] - ys[i]); if (ce >= 1) opts.push({ L: md.dist[e], k: md.dist[e] / ce, c: ce, x: md.x[tn], y: md.y[tn] }); }
    // (a U-turn inside an ordinary junction also goes a long way round, but comes out a few metres from where you came in)
    // (nor is a whole motorway interchange in one piece, with its loop ramps: its ways out are hundreds of metres apart (2.18.0))
    const isRb = opts.length >= 3 && opts.some((o) => o.k >= 1.8 && o.c >= 15) && !opts.some((o) => o.c > 250);
    // a roundabout's direction: its ways out, from the nearest round to the farthest, step round its middle that way
    let want = 0;
    if (isRb) {
      let mx = xs[i], my = ys[i]; for (const o of opts) { mx += o.x; my += o.y; } mx /= opts.length + 1; my /= opts.length + 1;
      const ang = (x, y) => Math.atan2(y - my, x - mx), srt = [{ x: xs[i], y: ys[i], L: 0 }, ...opts].sort((p, q) => p.L - q.L);
      let turn = 0; for (let q = 1; q < srt.length; q++) { let d = ang(srt[q].x, srt[q].y) - ang(srt[q - 1].x, srt[q - 1].y); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; turn += d; }
      want = turn > 0 ? 1 : -1; // > 0: clockwise on the map
    }
    if (!isRb && L < c * 1.25) continue;
    const arc = L >= c * 1.05 ? fitArc(xs[i], ys[i], xs[i + 1], ys[i + 1], L, dx, dy, want) : null;
    if (!arc && !isRb) continue;
    if (arc && !known && L >= c * 1.25) arcs.set(i, arc); // a gentle way round draws fine as it is
    if (!isRb || maneuvers.some((m) => m.rb && m.d >= cumD[i] - 40 && m.d <= cumD[i + 1] + 40)) continue; // not one, or already a roundabout
    const exitNo = opts.filter((o) => o.L < L - 0.5).length + 1;
    const delta = norm(routeBearing(i + 1, 3, 40) - routeBearing(i, -40, -3));
    for (let q = maneuvers.length - 1; q >= 0; q--) if (maneuvers[q].d >= cumD[i] - 30 && maneuvers[q].d <= cumD[i + 1] + 30) maneuvers.splice(q, 1);
    maneuvers.push({ i, d: cumD[i], type: 'roundabout', mod: Math.abs(delta) < 25 ? '' : delta > 0 ? 'right' : 'left', exitNo, len: Math.round(L), x: Math.round(xs[i]), y: Math.round(ys[i]), angle: Math.round(delta), rb: 1, arc: 1, cw: want > 0 });
  }
  for (const [a, b] of ferries) {
    for (let q = maneuvers.length - 1; q >= 0; q--) if (maneuvers[q].d >= cumD[a] - 30 && maneuvers[q].d <= cumD[b] + 30) maneuvers.splice(q, 1);
    // where it goes: the town at the far port
    let to = null, bd = 12000;
    for (const c of (md.places && md.places.cities) || []) { const d = Math.hypot(c.x - xs[b], c.y - ys[b]); if (d < bd) { bd = d; to = c.n; } }
    maneuvers.push({ i: a, d: cumD[a], type: 'ferry', mod: '', to, mins: Math.round((cumT[b] - cumT[a]) / 60), x: Math.round(xs[a]), y: Math.round(ys[a]), angle: 0, ...(crossings.has(a) ? { price: crossings.get(a).price, gmin: crossings.get(a).min, train: crossings.get(a).train } : {}), land: { i: b, x: Math.round(xs[b]), y: Math.round(ys[b]) } });
  }
  maneuvers.sort((a, b) => a.d - b.d);
  // merge maneuvers that are too close together (inside one big intersection); a roundabout always stays
  const merged = [];
  for (const m of maneuvers) {
    const last = merged[merged.length - 1];
    const fixed = (x) => x.rb || x.type === 'ferry';
    const opposite = last && !fixed(m) && !fixed(last) && Math.abs(m.angle) >= 30 && Math.abs(last.angle) >= 30 && Math.sign(m.angle) !== Math.sign(last.angle);
    if (last && m.d - last.d < 40 && !opposite) {
      if (fixed(last) && !fixed(m)) continue;
      if (fixed(m) || Math.abs(m.angle) > Math.abs(last.angle)) merged[merged.length - 1] = m;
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
    if (m.type === 'ferry') continue;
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
  // the lanes at every junction on the way (2.18.0), turns and straight on alike: [node, lanes], for
  // the line on the map, so it's out of an exit-only lane before the exit
  const ways = []; if (md.lanes && md.lanes.size) for (let k = 0; k < n - 1; k++) { const l = md.lanes.get(`${nodes[k]}_${nodes[k + 1]}`); if (l && l.includes('>')) ways.push([k, l]); }
  merged.push({ i: n - 1, d: cumD[n - 1], type: 'arrive', mod: '', x: Math.round(xs[n - 1]), y: Math.round(ys[n - 1]), angle: 0 });

  const coords = [];
  for (let i = 0; i < n; i++) coords.push(Math.round(xs[i] * 2) / 2, Math.round(ys[i] * 2) / 2);
  const draw = smoothLine(md, nodes, xs, ys, arcs, new Set(ferries.flatMap(([a, b]) => Array.from({ length: b - a }, (_, k) => a + k))));
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    dest, nodes, xs, ys, cumD, cumT, speed, maneuvers: merged, ways, coords, draw, road0,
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
  // the road you come along (2.13.6): measured before the last 30 m, which can already curve into the place
  let b = e; while (b > 0 && cumD[e] - cumD[b] < 30) b--;
  let a = b; while (a > 0 && cumD[b] - cumD[a] < 50) a--;
  if (cumD[b] - cumD[a] < 5) { b = e; a = e; while (a > 0 && cumD[e] - cumD[a] < 30) a--; }
  if (cumD[b] - cumD[a] < 5) return '';
  const delta = norm(bearing(xs[b], ys[b], px, py) - bearing(xs[a], ys[a], xs[b], ys[b]));
  if (Math.abs(delta) < 20 || Math.abs(delta) > 160) return '';
  return delta > 0 ? 'right' : 'left';
}

// The route as tracked (2.13.4): the road's real curves (the drawn line, ~0.4 m accurate), not straight lines between
// road points that can be hundreds of metres apart. Each point carries its distance along the route (the map's road
// lengths, shared out along the curve) and the road piece it's on. Built once per route shape, nothing shown or said.
export function routeTrack(route) {
  if (route._track && route._trackFor === route.draw && route._trackN === route.xs.length) return route._track;
  const { xs, ys, cumD } = route, n = xs.length, D = route.draw;
  const tx = [], ty = [], ta = [], tsg = [];
  // the drawn line's points inside each road piece (0 < t < 1), in order
  const inner = new Map();
  if (D && D.s && D.c) for (let q = 0; q < D.s.length; q++) {
    const sg = D.s[q], t = D.t[q]; if (!(t > 0 && t < 1) || sg < 0 || sg >= n - 1) continue;
    let a = inner.get(sg); if (!a) inner.set(sg, (a = [])); a.push(D.c[2 * q], D.c[2 * q + 1]);
  }
  for (let sg = 0; sg < n - 1; sg++) {
    const pts = [xs[sg], ys[sg], ...(inner.get(sg) || []), xs[sg + 1], ys[sg + 1]];
    const m = pts.length / 2, len = [0];
    for (let k = 1; k < m; k++) len.push(len[k - 1] + Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]));
    const L = len[m - 1] || 1, chord = Math.hypot(xs[sg + 1] - xs[sg], ys[sg + 1] - ys[sg]);
    const ok = len[m - 1] >= chord - 0.5 && len[m - 1] <= chord * 1.8 + 5; // a curve that wanders off: use the straight line
    const last = ok ? m - 1 : 1;
    for (let k = 0; k < last; k++) {
      const kk = ok ? k : 0;
      tx.push(pts[2 * kk]); ty.push(pts[2 * kk + 1]); ta.push(cumD[sg] + (ok ? len[k] / L : 0) * (cumD[sg + 1] - cumD[sg])); tsg.push(sg);
    }
  }
  tx.push(xs[n - 1]); ty.push(ys[n - 1]); ta.push(cumD[n - 1]); tsg.push(Math.max(0, n - 2));
  const T = { x: Float64Array.from(tx), y: Float64Array.from(ty), a: Float64Array.from(ta), s: Int32Array.from(tsg) };
  route._track = T; route._trackFor = route.draw; route._trackN = n; route.trackIdx = 0; route.trackAlong = null; // new shape: find the truck afresh
  return T;
}

// Project the truck onto the route. Returns progress info.
// 2.13.4: onto the road's real curves (routeTrack), so the distance to the next turn and the distance off the route are
// right on bends too. It stays with the stretch you're driving: a later part of the route that passes close by
// (a loop, a ramp back under the road, a yard next to the street) only wins when you're clearly on it.
// the ferries still ahead (2.20.0): seconds of driving until you board, the game minutes the crossing takes, what it costs
export function crossingsAhead(route, p) {
  const along = p ? p.along : 0, t = p ? route.totalT - p.remainT : 0;
  return route.maneuvers.filter((m) => m.type === 'ferry' && m.gmin && m.land && along < route.cumD[m.land.i] - 5)
    .map((m) => ({ d: m.d, t: Math.max(0, Math.round(route.cumT[m.i] - t)), min: m.gmin, sea: Math.round(route.cumD[m.land.i] - m.d), dist: Math.max(0, Math.round(m.d - along)), price: m.price, to: m.to, train: m.train }));
}
export function trackProgress(route, x, y) {
  const { cumD, cumT } = route;
  const n = route.xs.length;
  if (n < 2) return null;
  const T = routeTrack(route), m = T.x.length;
  const first = route.trackAlong == null, cur = first ? 0 : route.trackAlong;
  let j0 = first ? 0 : Math.min(route.trackIdx || 0, m - 2); while (j0 > 0 && T.a[j0] > cur - 80) j0--;
  const win = [], best = { d: Infinity, j: j0, f: 0 }, cont = { d: Infinity, j: j0, f: 0 }, early = { d: Infinity, j: j0, f: 0, a0: null };
  for (let j = j0; j < m - 1; j++) {
    if (!first && T.a[j] > cur + 6000) break;
    const ax = T.x[j], ay = T.y[j], dx = T.x[j + 1] - ax, dy = T.y[j + 1] - ay, L = dx * dx + dy * dy;
    const f = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    const d = Math.hypot(ax + f * dx - x, ay + f * dy - y);
    if (d < best.d) Object.assign(best, { d, j, f });
    const a = T.a[j] + f * (T.a[j + 1] - T.a[j]);
    if (!first && a >= cur - 80 && a <= cur + 150 && d < 35) win.push({ d, j, f, a }); // the truck moves a few metres per update
    // the first time (a new route, planned from where the truck is): the earliest stretch near the truck, not a later
    // part of the route that happens to pass a few metres closer
    if (first && d < 35 && (early.a0 == null || a <= early.a0 + 400)) { if (early.a0 == null) early.a0 = a; if (d < early.d) Object.assign(early, { d, j, f }); }
  }
  // staying on your stretch: start at the piece where you just were and slide along the route to the nearest point from
  // there (a different stretch a little closer, like the street back from a loop, doesn't pull you over)
  if (win.length) {
    let k = 0; for (let q = 1; q < win.length; q++) if (Math.abs(win[q].a - cur) < Math.abs(win[k].a - cur)) k = q;
    for (let moved = true; moved;) {
      moved = false;
      for (const q of [k - 1, k + 1]) if (q >= 0 && q < win.length && Math.abs(win[q].j - win[k].j) === 1 && win[q].d < win[k].d - 1e-6) { k = q; moved = true; break; }
    }
    Object.assign(cont, win[k]);
  }
  const pick = first ? (early.a0 != null && early.d <= best.d + 15 ? early : best) : cont.d < 35 && !(best.d < cont.d - 15) ? cont : best;
  const along = T.a[pick.j] + pick.f * (T.a[pick.j + 1] - T.a[pick.j]);
  route.trackIdx = pick.j; route.trackAlong = along;
  const bi = T.s[pick.j]; route.progressIdx = bi;
  const bt = cumD[bi + 1] > cumD[bi] ? Math.max(0, Math.min(1, (along - cumD[bi]) / (cumD[bi + 1] - cumD[bi]))) : 0;
  const best0 = pick.d;
  const tAlong = cumT[bi] + bt * (cumT[bi + 1] - cumT[bi]);
  // a ferry (2.13.9) stays the next thing to do until you're over the water: at the port you wait for the boat
  const next = route.maneuvers.find((m) => m.d > along + 5 || (m.land && along < cumD[m.land.i] - 5)) || route.maneuvers[route.maneuvers.length - 1];
  const after = route.maneuvers.find((m) => m.d > next.d + 1) || null;
  // which way the route runs where you are (2.13.8), so turning down the wrong street counts even while still close to it
  const ddx = T.x[pick.j + 1] - T.x[pick.j], ddy = T.y[pick.j + 1] - T.y[pick.j], dl = Math.hypot(ddx, ddy);
  return {
    offset: best0, idx: bi, along, dir: dl > 0.01 ? [ddx / dl, ddy / dl] : null,
    remainD: Math.max(0, route.totalD - along), remainT: Math.max(0, route.totalT - tAlong),
    next: next ? { ...next, dist: Math.max(0, next.d - along) } : null,
    then: after && after.d - next.d < 400 ? { type: after.type, mod: after.mod, label: after.label, road: after.road, exitNo: after.exitNo, angle: after.angle, rb: after.rb } : null,
    prev: (() => { const k = route.maneuvers.indexOf(next); const pm = k > 0 ? route.maneuvers[k - 1] : null; return pm ? { road: pm.road || null } : { road: route.road0 || null }; })(),
  };
}

// Off the route? (2.13.8) Far from the line, or still close to it but driving across it or the other way: the first
// metres down a wrong street are within 35 m of the route, and in a city grid you can stay that close for a block.
// Returns 0 (on the route), 1 (heading away from it) or 2 (off it). (hx, hy) = truck heading, speed in m/s.
export function offRoute(p, hx, hy, speed) {
  if (!p || !(speed > 1)) return 0;
  if (p.offset > 35) return 2;
  if (p.dir && speed > 2 && p.offset > 12 && hx * p.dir[0] + hy * p.dir[1] < 0.4) return 1;
  return 0;
}

// Driving the route backwards (2.20.0): on the line, but every metre takes you further from the end. Coming out of a yard
// the other way than the route goes looked like being on it, for as long as you kept going. Metres driven back so far.
export function drivenBack(route, p, hx, hy) {
  if (!route || !p) return 0;
  if (route.furthest == null || p.along > route.furthest || p.offset > 35) route.furthest = p.along;
  if (!p.dir || hx * p.dir[0] + hy * p.dir[1] > -0.5) return 0; // facing along it again (or across: the U-turn itself)
  return route.furthest - p.along;
}

// Still on the way to the pickup (2.18.3)? "Hook up your trailer first" used to replace the directions and the blue line
// as soon as the trailer was within 250 m, with the last turn still ahead (Golden Meadows, Columbia: gone 270 m before the
// entrance, at 33 mph). It waits until you're in the yard or at the end of the way there. pk = where the trailer is.
export function stillDrivingTo(route, p, arrived, pk, inYard) {
  if (inYard || arrived || !route || !p) return false;
  const n = route.xs.length - 1, near = (x, y) => Math.hypot(x - pk.x, y - pk.y) < 300;
  const leg = (route.legs || []).find((l) => !l.done && l.d > p.along && near(route.xs[l.end], route.ys[l.end])); // the first end near the trailer
  const left = leg ? leg.d - p.along : near(route.xs[n], route.ys[n]) ? p.remainD : null;
  return left != null && left > 45;
}
// The game planned a new way because you drove past the turn (2.18.3): it's clearly longer than what's left of ours. Its
// end and its last bit are the same, so it used to be taken for our own route sent again, and thrown away.
export function gameTurnedRound(items, t, remainD) {
  if (!items || items.length < 2 || remainD == null) return false;
  let k = 0, bd = Infinity; for (let i = 0; i < items.length; i++) { const d = Math.hypot(items[i].x - t.x, items[i].y - t.y); if (d < bd) { bd = d; k = i; } }
  let L = 0; for (let i = k + 1; i < items.length; i++) L += Math.hypot(items[i].x - items[i - 1].x, items[i].y - items[i - 1].y);
  return L > remainD + 25 && remainD < 3000;
}
// ... or ours has a detour the game's doesn't (2.20.0): the same roads and the same end, and clearly longer
export function gameShorter(items, t, remainD) {
  if (!items || items.length < 2 || remainD == null || Math.hypot(items[0].x - t.x, items[0].y - t.y) > 150) return false;
  let L = Math.hypot(items[0].x - t.x, items[0].y - t.y); for (let i = 1; i < items.length; i++) L += Math.hypot(items[i].x - items[i - 1].x, items[i].y - items[i - 1].y);
  return remainD > L * 1.05 + 120;
}

// Does the game's route (its road points, from the truck on) follow our route? (2.13.8) Used to keep our route when the
// game re-sends the same one; a stop added in game, or the game's own reroute after a wrong turn, changes the way and so
// isn't the same route even though it ends at the same place. pts = [{x, y}], fromAlong = where the truck is on ours.
export function routeFollows(route, pts, fromAlong = 0, tol = 25) {
  const T = routeTrack(route), C = 64;
  if (route._grid !== T) {
    const g = new Map();
    for (let j = 0; j < T.x.length - 1; j++) {
      const x0 = Math.floor((Math.min(T.x[j], T.x[j + 1]) - tol) / C), x1 = Math.floor((Math.max(T.x[j], T.x[j + 1]) + tol) / C);
      const y0 = Math.floor((Math.min(T.y[j], T.y[j + 1]) - tol) / C), y1 = Math.floor((Math.max(T.y[j], T.y[j + 1]) + tol) / C);
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { const k = cx * 100003 + cy; let a = g.get(k); if (!a) g.set(k, (a = [])); a.push(j); }
    }
    route._grid = T; route._gridCells = g;
  }
  const g = route._gridCells;
  for (const pt of pts) {
    const list = g.get(Math.floor(pt.x / C) * 100003 + Math.floor(pt.y / C)); let ok = false;
    for (const j of list || []) {
      if (T.a[j + 1] < fromAlong - 150) continue; // a part of our route already behind you doesn't count
      const ax = T.x[j], ay = T.y[j], dx = T.x[j + 1] - ax, dy = T.y[j + 1] - ay, L = dx * dx + dy * dy;
      const f = L ? Math.max(0, Math.min(1, ((pt.x - ax) * dx + (pt.y - ay) * dy) / L)) : 0;
      if (Math.hypot(ax + f * dx - pt.x, ay + f * dy - pt.y) <= tol) { ok = true; break; }
    }
    if (!ok) return false;
  }
  return true;
}

// The route line as drawn: the road's real curves between nodes. With node directions (maps from 2.6 on)
// each piece is the same Hermite curve the game uses for its roads; otherwise a Catmull-Rom curve through the nodes.
// Returns { c: [x, y, ...], s: [segment index, ...], t: [0..1 along that segment, ...] }, thinned to ~0.4 m accuracy.
// A circular arc from A to B that is L long and leaves A heading (dx, dy) (2.13.6). Returns { cx, cy, r, a0, sw } (sw > 0:
// clockwise on the map) or null when no such arc fits.
export function fitArc(ax, ay, bx, by, L, dx, dy, want = 0) {
  const c = Math.hypot(bx - ax, by - ay); if (c < 1 || L <= c * 1.05) return null;
  const k = c / L; let lo = 1e-6, hi = 2 * Math.PI - 1e-6;
  for (let it = 0; it < 60; it++) { const mid = (lo + hi) / 2; if (2 * Math.sin(mid / 2) / mid > k) lo = mid; else hi = mid; }
  const th = (lo + hi) / 2, r = L / th, mx = (ax + bx) / 2, my = (ay + by) / 2, ux = -(by - ay) / c, uy = (bx - ax) / c, h = r * Math.cos(th / 2);
  let best = null;
  for (const sd of [1, -1]) {
    const cx = mx + sd * h * ux, cy = my + sd * h * uy, a0 = Math.atan2(ay - cy, ax - cx);
    for (const sw of [th, -th]) {
      if (want && Math.sign(sw) !== want) continue; // the way round is known (a roundabout's direction)
      if (Math.hypot(cx + r * Math.cos(a0 + sw) - bx, cy + r * Math.sin(a0 + sw) - by) > Math.max(1, c * 0.02)) continue;
      const g = Math.sign(sw), dot = -Math.sin(a0) * g * dx + Math.cos(a0) * g * dy;
      if (!best || dot > best.dot) best = { cx, cy, r, a0, sw, dot };
    }
  }
  return best && (want || best.dot > 0.3) ? best : null;
}
export function smoothLine(md, nodes, xs, ys, arcs = null, straight = null) {
  const n = xs.length, c = [], sg = [], tt = [];
  const push = (x, y, i, t) => { c.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10); sg.push(i); tt.push(Math.round(t * 1000) / 1000); };
  for (let i = 0; i < n - 1; i++) {
    const ax = xs[i], ay = ys[i], bx = xs[i + 1], by = ys[i + 1], L = Math.hypot(bx - ax, by - ay);
    if (i === 0) push(ax, ay, 0, 0);
    if (L < 1 || (straight && straight.has(i))) { push(bx, by, i, 1); continue; } // a ferry crossing: straight over the water
    const arc = arcs && arcs.get(i);
    if (arc) { // round the ring (2.13.6)
      const steps = Math.min(120, Math.max(4, Math.ceil(Math.abs(arc.sw) * arc.r / 3)));
      for (let k = 1; k < steps; k++) { const t = k / steps; push(arc.cx + arc.r * Math.cos(arc.a0 + arc.sw * t), arc.cy + arc.r * Math.sin(arc.a0 + arc.sw * t), i, t); }
      push(bx, by, i, 1); continue;
    }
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
