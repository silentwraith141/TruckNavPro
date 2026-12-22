// Road surfaces (map format 14), Apple Maps style.
// Up close, the app used to draw every road piece and every junction lane on its own, with its own edge lines, so
// wherever two pieces met at an angle, with different widths or a small gap between them, the asphalt had steps and
// notches and the white lines had breaks. This step builds all the asphalt of an area as ONE shape and traces the
// edge lines round that shape, so they run on without a break around every corner and join.
//
// The game data leaves gaps (pieces that stop a few metres short of each other, a two-lane ramp that becomes one lane,
// junction lanes with no width). Where it does, the shape is completed by map-wide rules (inferred, not exact):
//   1. pieces that carry on from each other are joined across a gap (up to GAP_M; two roads in line up to ROAD_GAP_M)
//   2. where a wider piece carries on as a narrower one (a lane drop), the wider one narrows smoothly to meet it
//   3. a dead end with asphalt just ahead of it is carried on to meet it (up to REACH_M)
//   4. seams, notches and steps of a metre or two are smoothed away (corners rounded, 1-1.5 m)
//   5. small grass holes inside a junction become asphalt (big islands and the V between a ramp and the road stay);
//      a crossroads' fanned-out turning lanes are filled in as one piece
//   6. two-way roads get their centre gap (turn lane, painted or grass median) from where the game's own junction
//      lanes start at their ends (the map data doesn't give it for "template" roads); stored on the road for the app
//   7. two roads in line with a short junction piece between them (signs, a road change) are joined at full width
//  15. one-way roads are moved sideways to line up with the junction lanes they run into (2.15.0; rules 8-14 are in
//      tileSurface below)
// The white edge line runs EDGE_IN m inside the shape's edge; on the median side of a divided road the road's own
// yellow line is the edge (drawn by the app as before), so no white line is traced there.
//
// Input is the finished close-up tiles, decoded and smoothed exactly as the app does, so the surface lines up with
// the lane lines the app draws. Each tile is worked out with its neighbours, so the shapes meet across tile edges.
// Output: tile.s = { v: 1, f: [ring, ...], e: [line, ...] }: rings to fill (even-odd) and edge lines, each delta
// encoded in decimetres from the tile's corner.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dropLeftovers } from './leftovers.mjs';
const ClipperLib = createRequire(import.meta.url)('./vendor/clipper.cjs');

export const SURFACE_VERSION = 12; // 12 (2.20.0): without the map generator's leftover lines on top of real roads (leftovers.mjs); 11 (2.18.3): no holes where a lane's outline folds over itself (rule 18); 10 (2.16.0): roads from the game's own pieces, overpasses not joined to the road below (rule 16), roundabout islands (rule 17); 2 (2.13.9): junction pieces that double back; 3: merges and splits carry the roads' shoulders (rule 8); 4: junctions between two roads filled in smoothly (rule 10); 5: road centre lines that stop short of each other joined (rule 11); 6 (2.14.1): lane stubs that lead nowhere left out (rule 12), spikes rounded off more; 7, 8 (2.15.0): dangling lane ends taper (13), driveway stubs dropped (14), one-way roads line up with junction lanes (15); 9 (2.15.0): edge lines tested every metre, unknown lanes worked out the same in every tile, no lane drop where a merge lane runs on into a road as wide
const LANE_W = 4.5, CURVE_HALF = LANE_W / 2 + 0.3; // a junction lane: one lane, drawn a bit wider so lanes side by side join
const GAP_M = 4.5, ROAD_GAP_M = 25, REACH_M = 10, CLOSE_M = 1.5, OPEN_M = 1.6, CROSS_M = 3, HOLE_M2 = 150, CRUMB_M2 = 6, EDGE_IN = 0.4, STUB_M = 6, MARGIN = 90;
export const MEDIAN_M = 5; // a centre gap wider than this is a grass median, narrower a turn lane or painted median
const SC = 100; // Clipper works in whole numbers: centimetres

// ---- the app's own smoothing (web/app.js smoothLine), so the surface sits exactly under the app's lane lines
const SMOOTH_STEP = 2, SMOOTH_R = 3, SMOOTH_KEEP = 0.03;
export function smoothLine(pts) {
  const n = pts.length / 2; if (n < 2) return pts.slice();
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
  const L = cum[n - 1]; if (L < 2 * SMOOTH_STEP) return pts.slice();
  const m = Math.ceil(L / SMOOTH_STEP), x = new Float64Array(m + 1), y = new Float64Array(m + 1);
  for (let j = 0, i = 0; j <= m; j++) {
    const s = (L * j) / m; while (i < n - 2 && cum[i + 1] < s) i++;
    const seg = cum[i + 1] - cum[i], t = seg ? Math.min(1, (s - cum[i]) / seg) : 0;
    x[j] = pts[2 * i] + (pts[2 * i + 2] - pts[2 * i]) * t; y[j] = pts[2 * i + 1] + (pts[2 * i + 3] - pts[2 * i + 1]) * t;
  }
  for (let pass = 0; pass < 2; pass++) {
    const sx = x.slice(), sy = y.slice();
    for (let j = 1; j < m; j++) {
      const r = Math.min(SMOOTH_R, j, m - j); let ax = 0, ay = 0;
      for (let q = -r; q <= r; q++) { ax += sx[j + q]; ay += sy[j + q]; }
      x[j] = ax / (2 * r + 1); y[j] = ay / (2 * r + 1);
    }
  }
  // drop points that sit on a straight stretch (keeps long straight roads cheap to draw)
  const keep = new Uint8Array(m + 1); keep[0] = keep[m] = 1;
  const stack = [[0, m]], t2 = SMOOTH_KEEP * SMOOTH_KEEP;
  while (stack.length) {
    const [a, b] = stack.pop(), dx = x[b] - x[a], dy = y[b] - y[a], LL = dx * dx + dy * dy;
    let best = -1, bi = -1;
    for (let j = a + 1; j < b; j++) {
      const t = LL ? Math.max(0, Math.min(1, ((x[j] - x[a]) * dx + (y[j] - y[a]) * dy) / LL)) : 0;
      const ex = x[a] + t * dx - x[j], ey = y[a] + t * dy - y[j], d = ex * ex + ey * ey;
      if (d > best) { best = d; bi = j; }
    }
    if (best > t2) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  const out = []; for (let j = 0; j <= m; j++) if (keep[j]) out.push(x[j], y[j]);
  return Array.from(Float32Array.from(out)); // as the app: kept to float32
}

// A junction piece can double back on itself (2.13.9): the map gives one line through a merge's nodes that runs along the
// road and then back out to the ramp. Split where it turns round (more than 120°), so each part is drawn on its own
// instead of a bulge where it turns.Same as web/app.js splitBacktracks.
export function splitBacktracks(p) {
  const n = p.length / 2; if (n < 3) return [p];
  const out = []; let start = 0;
  for (let i = 1; i < n - 1; i++) {
    const ax = p[2 * i] - p[2 * i - 2], ay = p[2 * i + 1] - p[2 * i - 1], bx = p[2 * i + 2] - p[2 * i], by = p[2 * i + 3] - p[2 * i + 1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la > 0.01 && lb > 0.01 && (ax * bx + ay * by) / (la * lb) < -0.5) { out.push(p.slice(2 * start, 2 * i + 2)); start = i; }
  }
  out.push(p.slice(2 * start));
  return out.filter((q) => q.length >= 4);
}
const dec = (enc, ox, oy) => { const o = new Array(enc.length); let x = 0, y = 0; for (let i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; o[i] = ox + x / 2; o[i + 1] = oy + y / 2; } return o; };
const lenOf = (p) => { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; };

// ---- the pieces of asphalt in an area: roads (with lanes and shoulders) and junction lanes
// lateral extents [lo, hi]: metres right of the piece's line (+ = right of its direction; y grows south)
function roadExtents(left, right, sl, sr, off = 0) {
  if (left && right) return [-left * LANE_W - off / 2 - sl, right * LANE_W + off / 2 + sr]; // off: a centre gap (turn lane, painted median)
  const n = Math.max(1, left || right);
  return [-(n * LANE_W) / 2 - sl, (n * LANE_W) / 2 + sr];
}
// junction pieces whose lanes the map doesn't know: from the road they carry on from (as web/app.js decodeTile)
// (2.15.0) also from roads just past the area worked on (outside): a tile and its neighbour gave the same rough road
// different lanes when the road it carries on from was in reach of one and not the other, and the asphalt stepped at
// the tile edge (Jefferson City, US-54 ramp merge)
function resolveUnknown(raw, outside = []) {
  const all = outside.length ? raw.concat(outside) : raw;
  for (const d of raw) {
    if (!d.unknown) continue;
    const p = d.pts, n = p.length; let got = null;
    for (const [ex, ey, ux, uy] of [[p[0], p[1], p[2] - p[0], p[3] - p[1]], [p[n - 2], p[n - 1], p[n - 4] - p[n - 2], p[n - 3] - p[n - 1]]]) {
      for (const o of all) {
        if (o.unknown || o === d) continue;
        const q = o.pts, m = q.length;
        for (const [qx, qy, vx, vy] of [[q[0], q[1], q[2] - q[0], q[3] - q[1]], [q[m - 2], q[m - 1], q[m - 4] - q[m - 2], q[m - 3] - q[m - 1]]]) {
          if ((qx - ex) ** 2 + (qy - ey) ** 2 > 9) continue;
          const dot = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1); if (dot > -0.9) continue;
          const same = (qx === q[0]) === (ex === p[0]);
          got = same ? [o.right, o.left] : [o.left, o.right]; break;
        }
        if (got) break;
      }
      if (got) break;
    }
    if (got) { [d.left, d.right] = got; d.unknown = false; } else { d.left = 0; d.right = 1; }
  }
}
// every piece in the 3 x 3 tiles round (tx, ty), each once (a piece is stored whole in every tile it touches)
function gather(getTile, tx, ty, size, box, offs = null, shifts = null) {
  const seen = new Set(), raw = [], curves = [], outside = []; // outside: roads past the box, only to tell unknown lanes
  const hits = (p) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } return x1 >= box[0] && x0 <= box[2] && y1 >= box[1] && y0 <= box[3]; };
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const d = getTile(tx + i, ty + j); if (!d) continue;
    const ox = (tx + i) * size, oy = (ty + j) * size;
    for (const [cls, , enc, left, right, flags, shL, shR, off0] of d.r || []) {
      if (left === undefined) continue;
      const p0 = dec(enc, ox, oy), key = 'r' + p0.join(','); if (seen.has(key)) continue; seen.add(key);
      if (!hits(p0)) { if (left >= 0 && right >= 0) outside.push({ pts: p0, left, right }); continue; }
      const sh = shifts && shifts.get(key), parts = splitBacktracks(p0);
      for (const part of parts) raw.push({ key, off: offs && offs.has(key) ? offs.get(key) : off0 || 0, pts: sh ? shiftLine(smoothLine(part), parts.length > 1 ? (sh[0] + sh[1]) / 2 : sh[0], parts.length > 1 ? (sh[0] + sh[1]) / 2 : sh[1]) : smoothLine(part), cls, left, right, flags, unknown: left < 0 || right < 0, sl: shL != null && shL >= 0 ? shL : (cls === 0 ? 1.5 : 0.6), sr: shR != null && shR >= 0 ? shR : (cls === 0 ? 1.5 : 0.6) });
    }
    for (const [, marks, enc] of d.c || []) { // marks 0: a lane through a crossroads (stop signs, lights)
      const p0 = dec(enc, ox, oy), key = 'c' + p0.join(','); if (seen.has(key)) continue; seen.add(key);
      if (!hits(p0)) continue;
      curves.push({ pts: smoothLine(p0), marks: !!marks });
    }
  }
  resolveUnknown(raw, outside);
  const cm = splitsAsRamps(curves.map((c) => c.pts), curves.map((c) => c.marks));
  curves.forEach((c, i) => { c.cross = !cm[i]; });
  const pieces = [];
  for (const d of raw) { if (d.pts.length < 4) continue; const off = d.left && d.right ? d.off : 0, [lo, hi] = roadExtents(d.left, d.right, d.sl, d.sr, off); pieces.push({ road: true, jp: !!(d.flags & 1), key: d.key, off, pts: d.pts, lo, hi, left: d.left, right: d.right, sl: d.sl, sr: d.sr, marks: !d.unknown && (!(d.flags & 1) || lenOf(d.pts) > 80) }); }
  for (const c of curves) if (c.pts.length >= 4) pieces.push({ road: false, cross: c.cross, pts: c.pts, lo: -CURVE_HALF, hi: CURVE_HALF });
  return pieces;
}

// the app's own test (web/app.js splitsAsRamps): a group of junction lanes where none cross each other is a split or
// a merge, not a crossroads, even when the map marks it as one
export function splitsAsRamps(list, marks) {
  const n = list.length, par = Array.from({ length: n }, (_, i) => i), root = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  const ends = (p) => [p[0], p[1], p[p.length - 2], p[p.length - 1]];
  const idx = []; for (let i = 0; i < n; i++) if (!marks[i] && list[i].length >= 4) idx.push(i);
  const key = (x, y) => Math.round(x / 2) * 1e5 + Math.round(y / 2), at = new Map();
  for (const i of idx) { const e = ends(list[i]); for (const [x, y] of [[e[0], e[1]], [e[2], e[3]]]) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = key(x, y) + a * 1e5 + b; const o = at.get(k); if (o !== undefined && root(o) !== root(i)) { const pe = ends(list[o]); if ([[pe[0], pe[1]], [pe[2], pe[3]]].some(([u, v]) => (u - x) ** 2 + (v - y) ** 2 < 4)) par[root(o)] = root(i); } } for (const [x, y] of [[e[0], e[1]], [e[2], e[3]]]) at.set(key(x, y), i); }
  const groups = new Map(); for (const i of idx) { const r = root(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); }
  const crosses = (a, b) => { // two lanes cutting across each other (not just touching at an end, not a gentle lane shift)
    for (let i = 0; i + 3 < a.length; i += 2) for (let j = 0; j + 3 < b.length; j += 2) {
      const ax = a[i], ay = a[i + 1], bx = a[i + 2] - ax, by = a[i + 3] - ay, cx = b[j], cy = b[j + 1], dx = b[j + 2] - cx, dy = b[j + 3] - cy;
      const den = bx * dy - by * dx; if (Math.abs(den) < 1e-9) continue;
      const t = ((cx - ax) * dy - (cy - ay) * dx) / den, u = ((cx - ax) * by - (cy - ay) * bx) / den;
      if (t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98 && Math.abs(den) / (Math.hypot(bx, by) * Math.hypot(dx, dy)) > 0.34) return true; // > 20°
    }
    return false;
  };
  const out = marks.slice();
  for (const ids of groups.values()) {
    if (ids.length > 40) continue;
    let x = false; for (let u = 0; u < ids.length && !x; u++) for (let v = u + 1; v < ids.length && !x; v++) x = crosses(list[ids[u]], list[ids[v]]);
    if (!x) for (const i of ids) out[i] = true;
  }
  return out;
}

// ---- geometry helpers
const nrm = (ux, uy) => [-uy, ux]; // right of travel
function dirAt(p, i) { const n = p.length / 2, a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = p[2 * b] - p[2 * a], dy = p[2 * b + 1] - p[2 * a + 1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; }
// a strip along a line, lateral extents a(s), b(s) by distance s along it
function strip(p, ext) {
  const n = p.length / 2, L = [], R = []; let s = 0;
  for (let i = 0; i < n; i++) {
    if (i) s += Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]);
    const [ux, uy] = dirAt(p, i), [nx, ny] = nrm(ux, uy), [a, b] = ext(s);
    L.push([p[2 * i] + nx * a, p[2 * i + 1] + ny * a]); R.push([p[2 * i] + nx * b, p[2 * i + 1] + ny * b]);
  }
  return L.concat(R.reverse());
}
function hull(P) {
  P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], hi = [];
  for (const q of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let k = P.length - 1; k >= 0; k--) { const q = P[k]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
const toPath = (ring) => ring.map(([x, y]) => ({ X: Math.round(x * SC), Y: Math.round(y * SC) }));
// rule 18 (2.18.3, map surfaces 11): a piece's outline that folds over itself or runs backwards. A lane bit under a metre
// long, wide as the whole road and turned a little at one end, sweeps back over the road; its area counts the other way
// round, so where it lay on the road the two cancelled out: a hole in the highway (Columbia, the turn into Golden
// Meadows). A folded one is taken apart, and every part counts as asphalt.
const signed = (q) => { let a = 0; for (let i = 0, n = q.length; i < n; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % n]; a += x1 * y2 - x2 * y1; } return a / 2; };
export function folded(q, m2 = 0.01) { // strips only: one quad after the other, each should run the same way round
  const n = q.length; if (n < 4) return false; if (n % 2) return signed(q) < -m2;
  for (let i = 0; i + 1 < n / 2; i++) if (signed([q[i], q[i + 1], q[n - 2 - i], q[n - 1 - i]]) < -m2) return true;
  return false;
}
function toSolid(q, kind) {
  if (kind === 'loft' ? signed(q) >= 0 : kind === 'gap' || kind === 'reach' ? signed(q) >= 0 : !folded(q)) return [toPath(q)];
  const parts = ClipperLib.Clipper.SimplifyPolygon(toPath(q), ClipperLib.PolyFillType.pftNonZero);
  for (const r of parts) if (ClipperLib.Clipper.Area(r) < 0) r.reverse();
  return parts;
}


// rule 9: each ring resampled every metre and averaged over SMOOTH_SIGMA (Gaussian), then cleaned up
const SMOOTH_SIGMA0 = 2.5;
export function smoothOutline(paths, SMOOTH_SIGMA = SMOOTH_SIGMA0) {
  const out = [], step = 1, R = Math.ceil(3 * SMOOTH_SIGMA / step), wts = []; let wsum = 0;
  for (let k = -R; k <= R; k++) { const w = Math.exp(-0.5 * (k * step / SMOOTH_SIGMA) ** 2); wts.push(w); wsum += w; }
  for (const ring of paths) {
    const n0 = ring.length; if (n0 < 3) continue;
    // resample, closed
    const P = ring.map((q) => [q.X / SC, q.Y / SC]); let per = 0; for (let i = 0; i < n0; i++) { const a = P[i], b = P[(i + 1) % n0]; per += Math.hypot(b[0] - a[0], b[1] - a[1]); }
    if (per < 8 * SMOOTH_SIGMA) { out.push(ring); continue; } // small: as it is
    const m = Math.max(8, Math.round(per / step)), Q = []; let i = 0, acc = 0, segL = Math.hypot(P[1 % n0][0] - P[0][0], P[1 % n0][1] - P[0][1]);
    for (let k = 0; k < m; k++) {
      const s = (per * k) / m; while (acc + segL < s && i < n0 - 1) { acc += segL; i++; segL = Math.hypot(P[(i + 1) % n0][0] - P[i][0], P[(i + 1) % n0][1] - P[i][1]); }
      const t = segL ? (s - acc) / segL : 0, a = P[i], b = P[(i + 1) % n0]; Q.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    const S = Q.map((_, k) => { let x = 0, y = 0; for (let j = -R; j <= R; j++) { const q = Q[(k + j + m) % m], w = wts[j + R]; x += q[0] * w; y += q[1] * w; } return { X: Math.round((x / wsum) * SC), Y: Math.round((y / wsum) * SC) }; });
    out.push(ClipperLib.Clipper.CleanPolygon(S, 0.02 * SC));
  }
  // smoothing can make a ring cross itself where a narrow neck closes: sorted out by a union of the whole set
  const c = new ClipperLib.Clipper(); c.AddPaths(out, ClipperLib.PolyType.ptSubject, true); const o = new ClipperLib.Paths(); c.Execute(ClipperLib.ClipType.ctUnion, o, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return o;
}

// rule 12 (2.14.1, map surfaces 6): a junction lane shorter than 35 m that leads nowhere (into a side road or driveway
// the map doesn't have) is left out: it made a stub or a block sticking out of the road
function dropStubs(pieces) {
  for (let pass = 0; pass < 3; pass++) {
    const G = 4, grid = new Map(); const key = (x, y) => Math.floor(x / G) * 1e6 + Math.floor(y / G);
    pieces.forEach((pc, i) => { const p = pc.pts, n = p.length; for (const [x, y] of [[p[0], p[1]], [p[n - 2], p[n - 1]]]) { const k = key(x, y); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(i, x, y); } });
    const meets = (i, x, y) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const arr = grid.get(key(x, y) + a * 1e6 + b); if (arr) for (let q = 0; q < arr.length; q += 3) if (arr[q] !== i && (arr[q + 1] - x) ** 2 + (arr[q + 2] - y) ** 2 < 6.25) return true; } return false; };
    const onRoad = (x, y) => pieces.some((pc) => { if (!pc.road) return false; const p = pc.pts; for (let k = 0; k + 3 < p.length; k += 2) { const dx = p[k + 2] - p[k], dy = p[k + 3] - p[k + 1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - p[k]) * dx + (y - p[k + 1]) * dy) / L2)), lat = ((x - p[k]) * -dy + (y - p[k + 1]) * dx) / Math.sqrt(L2); if ((p[k] + t * dx - x) ** 2 + (p[k + 1] + t * dy - y) ** 2 < 400 && lat >= pc.lo - 1.5 && lat <= pc.hi + 1.5) return true; } return false; });
    const keep = pieces.filter((pc, i) => { if (pc.road || pc.cross) return true; const p = pc.pts, n = p.length; if (lenOf(p) >= 35) return true; return [[p[0], p[1]], [p[n - 2], p[n - 1]]].every(([x, y]) => meets(i, x, y) || onRoad(x, y)); });
    if (keep.length === pieces.length) return pieces;
    pieces = keep;
  }
  return pieces;
}
// rule 14 (2.15.0, map surfaces 7): driveways to nowhere. A side turning the map has no road for is a little fan of
// junction lanes that all start from one point off the road; they meet each other there, so rule 12 kept them, and the
// road bulged out at every farm gate and car park entrance. A point where lanes end that is off the road's asphalt and
// that every lane leaves the same way (none carries on through it) leads nowhere: its short lanes (under DRIVE_M) are
// left out (once: see below).
const DRIVE_M = 20;
function dropDriveways(pieces) {
  for (let pass = 0; pass < 1; pass++) { // once only: going on, a real junction's lanes can be eaten away from a far end
    const G = 3, grid = new Map(), key = (x, y) => Math.floor(x / G) * 1e6 + Math.floor(y / G);
    const endsOf = (pc) => { const p = pc.pts, n = p.length, a = dirAt(p, 0), b = dirAt(p, n / 2 - 1); return [[p[0], p[1], a[0], a[1]], [p[n - 2], p[n - 1], -b[0], -b[1]]]; }; // point, direction into the piece
    pieces.forEach((pc, i) => { for (const [x, y, ux, uy] of endsOf(pc)) { const k = key(x, y); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push({ i, x, y, ux, uy }); } });
    const at = (x, y) => { const out = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const E of grid.get(key(x, y) + a * 1e6 + b) || []) if ((E.x - x) ** 2 + (E.y - y) ** 2 < 2.25) out.push(E); return out; };
    const onRoad = (x, y) => pieces.some((pc) => { if (!pc.road) return false; const p = pc.pts; for (let k = 0; k + 3 < p.length; k += 2) { const dx = p[k + 2] - p[k], dy = p[k + 3] - p[k + 1], L2 = dx * dx + dy * dy || 1, t = ((x - p[k]) * dx + (y - p[k + 1]) * dy) / L2; if (t < -0.05 || t > 1.05) continue; const lat = ((x - p[k]) * -dy + (y - p[k + 1]) * dx) / Math.sqrt(L2); if (lat >= pc.lo - 0.5 && lat <= pc.hi + 0.5) return true; } return false; });
    const roadEndNear = (x, y) => pieces.some((pc) => { if (!pc.road && !pc.cross) return false; const p = pc.pts, n = p.length; return (p[0] - x) ** 2 + (p[1] - y) ** 2 < GAP_M * GAP_M || (p[n - 2] - x) ** 2 + (p[n - 1] - y) ** 2 < GAP_M * GAP_M; }); // a road that rule 1 joins it to
    const drop = new Set();
    pieces.forEach((pc, i) => {
      if (pc.road || pc.cross || lenOf(pc.pts) >= DRIVE_M) return;
      for (const [x, y] of endsOf(pc)) {
        const here = at(x, y).filter((E) => E.i !== i || (E.x === x && E.y === y)); if (here.some((E) => pieces[E.i].road || pieces[E.i].cross) || roadEndNear(x, y)) continue;
        let through = false; for (let u = 0; u < here.length && !through; u++) for (let v = u + 1; v < here.length && !through; v++) through = here[u].i !== here[v].i && here[u].ux * here[v].ux + here[u].uy * here[v].uy < -0.8; // one lane carries on from another
        if (through || onRoad(x, y)) continue;
        for (const E of here) if (lenOf(pieces[E.i].pts) < DRIVE_M && !pieces[E.i].road && !pieces[E.i].cross) drop.add(E.i);
      }
    });
    if (!drop.size) return pieces;
    pieces = pieces.filter((_, i) => !drop.has(i));
  }
  return pieces;
}
// ---- the surface of one tile
export function tileSurface(getTile, tx, ty, size, offs = null, edits = null, shifts = null, onlyFolded = false) {
  const ox = tx * size, oy = ty * size, box = [ox - MARGIN, oy - MARGIN, ox + size + MARGIN, oy + size + MARGIN];
  const pieces = dropDriveways(dropStubs(gather(getTile, tx, ty, size, box, offs, shifts)));
  if (!pieces.length) return null;
  const polys = [], kinds = []; // kinds: for the debug view only
  // the ends of the pieces: point, direction into the piece, extents in that direction's frame
  const G = 8, grid = new Map(), ends = [];
  pieces.forEach((pc, i) => {
    const p = pc.pts, n = p.length; pc.cut = [null, null];
    for (const e of [0, 1]) {
      const [dx, dy] = e ? (() => { const [a, b] = dirAt(p, n / 2 - 1); return [-a, -b]; })() : dirAt(p, 0);
      const E = { i, e, x: e ? p[n - 2] : p[0], y: e ? p[n - 1] : p[1], ux: dx, uy: dy, a: e ? -pc.hi : pc.lo, b: e ? -pc.lo : pc.hi };
      E.w = E.b - E.a; ends.push(E);
      const k = Math.floor(E.x / G) * 1e6 + Math.floor(E.y / G); let arr = grid.get(k); if (!arr) grid.set(k, (arr = [])); arr.push(E);
    }
  });
  const near = (x, y, r) => { const out = [], cx = Math.floor(x / G), cy = Math.floor(y / G), m = Math.ceil(r / G); for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) for (const E of grid.get((cx + i) * 1e6 + cy + j) || []) if ((E.x - x) ** 2 + (E.y - y) ** 2 <= r * r) out.push(E); return out; };
  const at = (E, t) => { const [nx, ny] = nrm(E.ux, E.uy); return [E.x + nx * t, E.y + ny * t]; };

  // rules 1 + 2: pieces that carry on from each other (ends within GAP_M, facing each other). The wider piece narrows
  // over its last metres to what carries on from it (a lane drop: two lanes into one), never wider than its own
  // asphalt, so the grass V where a ramp leaves stays grass. Then the gap between the ends is filled.
  const linked = new Set(), joins = [];
  for (const W of ends) {
    const narrower = (N) => N.w < W.w - 0.05 || (Math.abs(N.w - W.w) <= 0.05 && N.i > W.i);
    // what starts across W's end, anywhere over its width, facing it (not just near its middle line)
    const conts = near(W.x, W.y, GAP_M + Math.max(-W.a, W.b)).filter((N) => {
      if (N.i === W.i || N.ux * W.ux + N.uy * W.uy >= -0.6 || !narrower(N)) return false;
      const dx = N.x - W.x, dy = N.y - W.y, along = -(dx * W.ux + dy * W.uy), lat = dx * -W.uy + dy * W.ux;
      return along > -GAP_M && along < GAP_M && lat > W.a - 1 && lat < W.b + 1;
    });
    // two roads in line, facing each other across a short junction piece (signs, a road change): joined at full width
    if (pieces[W.i].road) for (const N of near(W.x, W.y, ROAD_GAP_M)) {
      if (N.i === W.i || !pieces[N.i].road || pieces[N.i].jp || pieces[W.i].jp || conts.includes(N) || !narrower(N) || N.ux * W.ux + N.uy * W.uy > -0.97) continue;
      const dx = N.x - W.x, dy = N.y - W.y, along = -(dx * W.ux + dy * W.uy), lat = Math.abs(dx * -W.uy + dy * W.ux);
      if (along > GAP_M && lat < 2) conts.push(N);
    }
    // a junction's lane that stops and starts again further on, in line (lanes of two junction pieces with a short gap
    // between them, 2.13.9): joined across, at the lane's width
    if (!pieces[W.i].road && !pieces[W.i].cross) for (const N of near(W.x, W.y, ROAD_GAP_M)) {
      if (N.i === W.i || pieces[N.i].road || pieces[N.i].cross || conts.includes(N) || !narrower(N) || N.ux * W.ux + N.uy * W.uy > -0.97) continue;
      const dx = N.x - W.x, dy = N.y - W.y, along = -(dx * W.ux + dy * W.uy), lat = Math.abs(dx * -W.uy + dy * W.ux);
      if (along > GAP_M && lat < 1.5 && !near(W.x - W.ux * 3, W.y - W.uy * 3, 2).some((F) => F.i !== W.i && F.i !== N.i)) conts.push(N);
    }
    if (!conts.length) continue;
    const [wnx, wny] = nrm(W.ux, W.uy);
    let lo = Infinity, hi = -Infinity; // what carries on, across W's end (W's frame)
    for (const N of conts) for (const t of [N.a, N.b]) { const [x, y] = at(N, t), u = (x - W.x) * wnx + (y - W.y) * wny; lo = Math.min(lo, u); hi = Math.max(hi, u); }
    const ta = Math.max(W.a, Math.min(lo, W.b - 1)), tb = Math.min(W.b, Math.max(hi, ta + 1)), d = Math.max(ta - W.a, W.b - tb);
    const pc = pieces[W.i], lanesW = pc.road ? Math.max(1, pc.left + pc.right) : 1, roadsOn = conts.filter((N) => pieces[N.i].road && !pieces[N.i].jp).length; // real roads, not a junction piece's own road bits
    // narrow only for a real drop: something narrower carries on that includes a road (a lane drop, a merge, shoulders
    // getting narrower), or only junction lanes but fewer than the road has lanes (two lanes into one). Junction lanes
    // alone never narrow a road: they have no shoulders. A crossroads keeps the road's full width.
    // (2.15.0) not where the junction's lanes run on into a road at least as wide as this one: they're a merge's or a
    // split's lanes, and rule 8 eases them out to that road's edges, so narrowing here first made an S in the edge
    // (Jefferson City, US-54: a 2-lane ramp onto a 1-lane merge lane that joins a 2-lane road)
    const widensOn = roadsOn === 0 && conts.every((N) => { const P = pieces[N.i], q = P.pts, m = q.length, fx = N.e ? q[0] : q[m - 2], fy = N.e ? q[1] : q[m - 1];
      return near(fx, fy, 3).some((F) => F.i !== N.i && F.i !== W.i && pieces[F.i].road && !pieces[F.i].jp && Math.max(1, pieces[F.i].left + pieces[F.i].right) >= lanesW); });
    const drop = d > 0.3 && !conts.some((N) => pieces[N.i].cross) && (roadsOn > 0 || (conts.length < lanesW && !widensOn));
    if (drop) { const LT = Math.min(Math.max(6, 5 * d), 40, 0.45 * lenOf(pc.pts)); pc.cut[W.e] = W.e ? { lo: -tb, hi: -ta, L: LT } : { lo: ta, hi: tb, L: LT }; }
    for (const N of conts) { linked.add(N); linked.add(W); joins.push([W, N, drop ? ta : W.a, drop ? tb : W.b]); }
    // a junction's lanes where they leave a road: kept within the road's edges, so the junction meets the road exactly
    if (pc.road && !drop) for (const N of conts) {
      const P = pieces[N.i]; if (P.road) continue;
      const [nx, ny] = nrm(N.ux, N.uy), [Ax, Ay] = at(W, W.a), [Bx, By] = at(W, W.b);
      const u1 = (Ax - N.x) * nx + (Ay - N.y) * ny, u2 = (Bx - N.x) * nx + (By - N.y) * ny, lo = Math.min(u1, u2), hi = Math.max(u1, u2);
      const ca = lo, cb = hi; if (cb - ca < 1) continue; // the road's edges (the lane's own width, with the shoulders rule 8 gives it, is only ever narrowed to them)
      const c = { lo: N.e ? -cb : ca, hi: N.e ? -ca : cb, L: Math.min(10, 0.45 * lenOf(P.pts)) };
      P.cut[N.e] = P.cut[N.e] ? { lo: Math.max(P.cut[N.e].lo, c.lo), hi: Math.min(P.cut[N.e].hi, c.hi), L: Math.max(P.cut[N.e].L, c.L) } : c;
    }
  }
  // rule 8 (2.13.9, map surfaces 3): a merge's or split's lanes reach out to the edges of the roads they join, easing
  // from one end's to the other's, so a road's edge runs on smoothly through the junction instead of stepping in at its
  // end. A lane reaches a road's edge on a side where it is that road's outermost lane, else stays a lane wide there:
  // where a ramp joins, the ramp's inner edge and the main road's outer one both ease in to the lanes, and the grass
  // between them closes in a clean, sharp V. Lane to lane (no road at an end): as the lane it carries on from.
  const sh = new Map(); // lane piece index -> [[lo, hi] at its start, [lo, hi] at its end], in its own frame (null: not known)
  pieces.forEach((pc, i) => { if (!pc.road && !pc.cross) sh.set(i, [null, null]); });
  const setEnd = (N, lo, hi) => { const v = sh.get(N.i); if (v) v[N.e] = N.e ? [-hi, -lo] : [lo, hi]; }; // E frame -> the piece's own
  const endSh = (N) => { const v = sh.get(N.i)[N.e]; return v && (N.e ? [-v[1], -v[0]] : v); }; // the piece's own -> E frame
  const fromRoad = new Map(); for (const [W, N] of joins) if (pieces[W.i].road && sh.has(N.i)) { if (!fromRoad.has(W)) fromRoad.set(W, []); fromRoad.get(W).push(N); }
  for (const [W, list] of fromRoad) {
    const [wnx, wny] = nrm(W.ux, W.uy), [Ax, Ay] = at(W, W.a), [Bx, By] = at(W, W.b), lat = (N) => (N.x - W.x) * wnx + (N.y - W.y) * wny;
    for (const N of list) {
      const [nx, ny] = nrm(N.ux, N.uy), u1 = (Ax - N.x) * nx + (Ay - N.y) * ny, u2 = (Bx - N.x) * nx + (By - N.y) * ny; // the road's edges, across N
      const flip = nx * wnx + ny * wny < 0, u = lat(N);
      const outLo = !list.some((M) => M !== N && lat(M) < u - 1.5), outHi = !list.some((M) => M !== N && lat(M) > u + 1.5); // outermost on W's a / b side
      // W's a side is N's lo side unless N faces back at W
      const loOut = flip ? outHi : outLo, hiOut = flip ? outLo : outHi;
      const lo = loOut ? Math.min(-CURVE_HALF, Math.min(u1, u2)) : -CURVE_HALF, hi = hiOut ? Math.max(CURVE_HALF, Math.max(u1, u2)) : CURVE_HALF;
      setEnd(N, lo, hi);
    }
  }
  // lane to lane: carry on from the lane that ends (or starts) right there, facing it
  for (let pass = 0; pass < 4; pass++) for (const N of ends) {
    if (!sh.has(N.i) || endSh(N)) continue;
    let best = null, bd = 2.5;
    for (const M of near(N.x, N.y, 2.5)) { if (M.i === N.i || !sh.has(M.i) || !endSh(M)) continue; const dot = M.ux * N.ux + M.uy * N.uy; if (dot > -0.9) continue; const d = Math.hypot(M.x - N.x, M.y - N.y) + (1 + dot) * 4; if (d < bd) { bd = d; best = M; } }
    if (best) { const [lo, hi] = endSh(best); setEnd(N, -hi, -lo); } // facing each other: one's right is the other's left
  }
  // a lane end still not known: as the lane's other end; then once more lane to lane, so a chain of lanes runs on
  // without a step where one meets the next
  const guessed = new Set();
  for (const v of sh.values()) { if (!v[0] && v[1]) { v[0] = v[1].slice(); guessed.add(v); v.g0 = true; } else if (!v[1] && v[0]) { v[1] = v[0].slice(); v.g1 = true; } }
  for (let pass = 0; pass < 3; pass++) for (const N of ends) {
    const v = sh.get(N.i); if (!v || !(N.e ? v.g1 : v.g0)) continue;
    for (const M of near(N.x, N.y, 2.5)) { const w = sh.get(M.i); if (M.i === N.i || !w || !w[M.e] || (M.e ? w.g1 : w.g0) || M.ux * N.ux + M.uy * N.uy > -0.9) continue; const [lo, hi] = endSh(M); setEnd(N, -hi, -lo); if (N.e) v.g1 = false; else v.g0 = false; break; }
  }
  for (const [i, v] of sh) if (v[0] && v[1]) pieces[i].sh = v;
  // rule 10 (2.13.9, map surfaces 4): a junction piece between two roads (a lane drop, a road changing width, a ramp
  // leaving or joining) is filled in as one smooth stretch of road from the one road's edges to the other's, along the
  // way its lanes go: the shape drawn by hand with the Road Editor's Blend tool, where the lanes alone left the road
  // pinched or stepped in the middle of the junction
  // a smooth stretch of road from road end A to road end B (Hermite centre line, width eased from A's edges to B's)
  const loftEdges = (A, B, D) => {
    // a: at A, heading out of A's road towards B; b: at B, heading on into B's road
    const a = { x: A.x, y: A.y, ux: -A.ux, uy: -A.uy, lo: -A.b, hi: -A.a }, b = { x: B.x, y: B.y, ux: B.ux, uy: B.uy, lo: B.a, hi: B.b }, T = D;
    const edge = (side) => { const out = [], m = Math.max(8, Math.ceil(D / 2)); for (let i = 0; i <= m; i++) { const t = i / m, h00 = 2 * t ** 3 - 3 * t ** 2 + 1, h10 = t ** 3 - 2 * t ** 2 + t, h01 = -2 * t ** 3 + 3 * t ** 2, h11 = t ** 3 - t ** 2, w = side < 0 ? a.lo + (b.lo - a.lo) * (3 * t * t - 2 * t * t * t) : a.hi + (b.hi - a.hi) * (3 * t * t - 2 * t * t * t);
      const cx = h00 * a.x + h10 * T * a.ux + h01 * b.x + h11 * T * b.ux, cy = h00 * a.y + h10 * T * a.uy + h01 * b.y + h11 * T * b.uy, dxt = 6 * t * t - 6 * t, tx = dxt * a.x + (3 * t * t - 4 * t + 1) * T * a.ux - dxt * b.x + (3 * t * t - 2 * t) * T * b.ux, ty = dxt * a.y + (3 * t * t - 4 * t + 1) * T * a.uy - dxt * b.y + (3 * t * t - 2 * t) * T * b.uy, tl = Math.hypot(tx, ty) || 1;
      out.push([cx - (ty / tl) * w, cy + (tx / tl) * w, cx, cy]); } return out; };
    return [edge(-1), edge(1)];
  };
  const lofts = [];
  {
    const laneIdx = [...sh.keys()], par = new Map(laneIdx.map((i) => [i, i])), root = (a) => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
    for (const E of ends) { if (!sh.has(E.i)) continue; for (const F of near(E.x, E.y, 2.5)) if (F.i !== E.i && sh.has(F.i)) par.set(root(E.i), root(F.i)); }
    const groups = new Map(); for (const [W, N] of joins) { if (!pieces[W.i].road || pieces[W.i].jp || !sh.has(N.i)) continue; const g = root(N.i); if (!groups.has(g)) groups.set(g, new Set()); groups.get(g).add(W); }
    const members = new Map(); for (const i of laneIdx) { const g = root(i); if (!members.has(g)) members.set(g, []); members.get(g).push(i); }
    const nearLane = (x, y, list, r) => list.some((i) => { const p = pieces[i].pts; for (let k = 0; k + 3 < p.length; k += 2) { const dx = p[k + 2] - p[k], dy = p[k + 3] - p[k + 1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - p[k]) * dx + (y - p[k + 1]) * dy) / L2)); if ((p[k] + t * dx - x) ** 2 + (p[k + 1] + t * dy - y) ** 2 < r * r) return true; } return false; });
    for (const [g, Ws] of groups) {
      const list = members.get(g), W = [...Ws]; if (W.length < 2 || W.length > 6 || list.length > 40) continue;
      for (let u = 0; u < W.length; u++) for (let v = u + 1; v < W.length; v++) {
        const A = W[u], B = W[v], dx = B.x - A.x, dy = B.y - A.y, D = Math.hypot(dx, dy);
        if (D < 8 || D > 160 || A.ux * B.ux + A.uy * B.uy > -0.6) continue; // facing each other across the junction
        if (pieces[A.i].off > MEDIAN_M || pieces[B.i].off > MEDIAN_M) continue; // a grass median stays grass
        if (-(A.ux * dx + A.uy * dy) < 0.5 * D || B.ux * dx + B.uy * dy < 0.5 * D) continue; // each road's end looks at the other
        const [L, R] = loftEdges(A, B, D);
        // only where the junction's own lanes run that way (its middle line never more than a lane and a half from one)
        if (!L.every((q, i) => i % 3 || nearLane(q[2], q[3], list, 7))) continue;
        lofts.push(L.map((q) => [q[0], q[1]]).concat(R.map((q) => [q[0], q[1]]).reverse()));
      }
    }
  }
  // rule 11 (2.13.9, map surfaces 5): a road's centre line that stops short of the next road's, with nothing but a
  // junction's narrow lanes (or nothing at all) between them: the two roads joined as one smooth stretch at their own
  // widths, as in the game. Before, the road pinched to a lane's width there or broke into lumps and pieces.
  {
    const done = new Set(), mids = [];
    const isRoad = (E) => pieces[E.i].road && !(pieces[E.i].off > MEDIAN_M);
    for (const A of ends) {
      if (!isRoad(A) || near(A.x, A.y, 1).some((E) => E.i !== A.i && pieces[E.i].road)) continue; // already meets a road
      let best = null, bs = Infinity;
      for (const B of near(A.x, A.y, 45)) {
        if (B.i === A.i || !isRoad(B) || A.ux * B.ux + A.uy * B.uy > -0.8) continue; // facing each other
        const dx = B.x - A.x, dy = B.y - A.y, D = Math.hypot(dx, dy); if (D <= GAP_M) continue; // rule 1 joins those
        const along = -(A.ux * dx + A.uy * dy), side = Math.abs(A.ux * dy - A.uy * dx);
        if (along < 0.85 * D || B.ux * dx + B.uy * dy < 0.85 * D || side > 3.5) continue; // in line: the same road carrying on
        if (near(B.x, B.y, 1).some((E) => E.i !== B.i && pieces[E.i].road && E !== A)) continue;
        const sc = D + side * 4; if (sc < bs) { bs = sc; best = { B, D }; }
      }
      if (!best) continue;
      const key = A.i < best.B.i ? `${A.i}_${A.e}_${best.B.i}_${best.B.e}` : `${best.B.i}_${best.B.e}_${A.i}_${A.e}`; if (done.has(key)) continue; done.add(key);
      const [L, R] = loftEdges(A, best.B, best.D);
      lofts.push(L.map((q) => [q[0], q[1]]).concat(R.map((q) => [q[0], q[1]]).reverse()));
      mids.push(...L.map((q) => [q[2], q[3]]));
    }
    // a junction lane that only got its width from one road (its other end meets no lane or road of its own) and ends
    // inside that stretch: back to a lane's width there, so it doesn't stick out past the stretch as a lump
    if (mids.length) for (const [i, v] of sh) for (const e of [0, 1]) {
      const gs = e ? v.g1 : v.g0; if (!gs) continue;
      const p = pieces[i].pts, x = e ? p[p.length - 2] : p[0], y = e ? p[p.length - 1] : p[1];
      if (mids.some((m) => (m[0] - x) ** 2 + (m[1] - y) ** 2 < 36)) v[e] = [-CURVE_HALF, CURVE_HALF];
    }
  }
  // rule 3: a dead end with asphalt just ahead: carry it on to meet it
  const segGrid = new Map(), SG = 16;
  pieces.forEach((pc, i) => { const p = pc.pts; for (let k = 0; k + 3 < p.length; k += 2) { const x0 = Math.floor(Math.min(p[k], p[k + 2]) / SG), x1 = Math.floor(Math.max(p[k], p[k + 2]) / SG), y0 = Math.floor(Math.min(p[k + 1], p[k + 3]) / SG), y1 = Math.floor(Math.max(p[k + 1], p[k + 3]) / SG); for (let a = x0; a <= x1; a++) for (let b = y0; b <= y1; b++) { const key = a * 1e6 + b; let arr = segGrid.get(key); if (!arr) segGrid.set(key, (arr = [])); arr.push(i, k); } } });
  const onAsphalt = (x, y, self) => {
    const a = segGrid.get(Math.floor(x / SG) * 1e6 + Math.floor(y / SG)); if (!a) return false;
    for (let q = 0; q < a.length; q += 2) {
      const i = a[q]; if (i === self) continue;
      const pc = pieces[i], p = pc.pts, k = a[q + 1], dx = p[k + 2] - p[k], dy = p[k + 3] - p[k + 1], L2 = dx * dx + dy * dy || 1;
      const t = ((x - p[k]) * dx + (y - p[k + 1]) * dy) / L2; if (t < -0.02 || t > 1.02) continue;
      const lat = ((x - p[k]) * -dy + (y - p[k + 1]) * dx) / Math.sqrt(L2);
      if (lat >= pc.lo - 0.2 && lat <= pc.hi + 0.2) return true;
    }
    return false;
  };
  // rule 13 (2.15.0, map surfaces 7): a junction lane that stops dead beside the road (a lane of the junction piece the
  // map gives no road for) tapers away into the asphalt next to it over its last metres, as a lane drop does, instead of
  // ending square: those square ends were the bumps and notches round junctions like the Mannheim cloverleaf
  const dangling = (E) => !linked.has(E) && !near(E.x, E.y, 2.5).some((F) => F.i !== E.i) && !onAsphalt(E.x, E.y, E.i);
  for (const E of ends) {
    const pc = pieces[E.i]; if (pc.road || pc.cross || !dangling(E)) continue;
    let ahead = false; for (let s = 1; s <= REACH_M && !ahead; s += 0.5) ahead = onAsphalt(E.x - E.ux * s, E.y - E.uy * s, E.i); if (ahead) continue; // rule 3 carries it on
    const tot = lenOf(pc.pts); if (tot < 8) continue;
    const ex = pc.sh ? pc.sh[E.e] : [pc.lo, pc.hi], back = Math.min(4, tot / 3);
    const bx = E.x + E.ux * back, by = E.y + E.uy * back, [nx, ny] = nrm(E.ux, E.uy), side = (t) => { for (let d = 0.5; d <= 2.5; d += 0.5) { const tt = t + Math.sign(t) * d, q = E.e ? -tt : tt; if (onAsphalt(bx + nx * q, by + ny * q, E.i)) return true; } return false; };
    const onHi = side(ex[1] + 0.01), onLo = side(ex[0] - 0.01); if (onHi === onLo) continue; // asphalt on neither side (a real dead end) or both (between two roads: filled anyway)
    const L = Math.min(30, 0.6 * tot), t = onHi ? ex[1] : ex[0], c = { lo: t, hi: t, L };
    pc.cut[E.e] = pc.cut[E.e] ? { lo: Math.max(pc.cut[E.e].lo, c.lo), hi: Math.min(pc.cut[E.e].hi, c.hi), L: Math.max(pc.cut[E.e].L, L) } : c;
  }
  // the pieces themselves (narrowed at their ends where rule 2 says)
  const crossIdx = new Set();
  for (const pc of pieces) {
    if (pc.cross) crossIdx.add(polys.length);
    const tot = lenOf(pc.pts), ease = (g) => g * g * (3 - 2 * g);
    const ease2 = (g) => g * g * (3 - 2 * g);
    const ext = (s) => {
      let lo = pc.lo, hi = pc.hi;
      if (pc.sh) { const g = ease2(Math.max(0, Math.min(1, s / (tot || 1)))), [a0, b0] = pc.sh[0], [a1, b1] = pc.sh[1]; lo = a0 + (a1 - a0) * g; hi = b0 + (b1 - b0) * g; }
      const lo0 = lo, hi0 = hi; for (const [c, u] of [[pc.cut[0], s], [pc.cut[1], tot - s]]) if (c && u < c.L) { const f = ease(1 - u / c.L); lo = Math.max(lo, lo0 + (c.lo - lo0) * f); hi = Math.min(hi, hi0 + (c.hi - hi0) * f); }
      return [lo, hi];
    };
    if (pc.off > MEDIAN_M) { // a grass median: the two carriageways
      const O = pc.off / 2;
      polys.push(strip(pc.pts, (s) => { const [lo] = ext(s); return [lo, -O]; }), strip(pc.pts, (s) => { const [, hi] = ext(s); return [O, hi]; })); kinds.push(pc.road ? 'road' : 'lane', pc.road ? 'road' : 'lane');
    } else { polys.push(strip(pc.pts, ext)); kinds.push(pc.road ? 'road' : pc.cross ? 'cross' : 'lane'); }
  }
  // the gaps between joined ends, filled
  for (const [W, N, ta, tb] of joins) { polys.push(hull([at(W, ta), at(W, tb), at(N, N.a), at(N, N.b)])); kinds.push('gap'); }
  for (const q of lofts) { polys.push(q); kinds.push('loft'); }
  // rule 3: a dead end with asphalt just ahead: carry it on to meet it (asphalt test moved up, used by rule 13)
  for (const E of ends) {
    if (linked.has(E)) continue;
    if (near(E.x, E.y, 2.5).some((F) => F.i !== E.i)) continue; // meets other pieces right here (a junction)
    if (onAsphalt(E.x, E.y, E.i)) continue; // already ends on another road
    for (let s = 1; s <= REACH_M; s += 0.5) {
      const x = E.x - E.ux * s, y = E.y - E.uy * s;
      if (onAsphalt(x, y, E.i)) { const [nx, ny] = nrm(E.ux, E.uy), x2 = x - E.ux * 0.8, y2 = y - E.uy * 0.8; polys.push([[E.x + nx * E.a, E.y + ny * E.a], [E.x + nx * E.b, E.y + ny * E.b], [x2 + nx * E.b, y2 + ny * E.b], [x2 + nx * E.a, y2 + ny * E.a]]); kinds.push('reach'); break; }
    }
  }

  if (globalThis.__surfDebug) globalThis.__surfDebug.push({ polys, kinds, pieces: pieces.map((pc) => ({ road: pc.road, pts: pc.pts, off: pc.off })), full: pieces });
  if (onlyFolded && !polys.some((q, i) => (kinds[i] === 'road' || kinds[i] === 'lane' || kinds[i] === 'cross') ? folded(q, 1.5) : signed(q) < -1.5)) return 'same'; // nothing big enough to leave a hole: version 10 drew it as it would be now
  // one shape: union, then seams and notches smoothed (closing), then small holes filled
  const offset = (paths, d) => { const co = new ClipperLib.ClipperOffset(2, 0.05 * SC); co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon); const o = new ClipperLib.Paths(); co.Execute(o, d * SC); return o; };
  const union = (paths) => { const c = new ClipperLib.Clipper(); c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true); const o = new ClipperLib.Paths(); c.Execute(ClipperLib.ClipType.ctUnion, o, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero); return o; };
  // rule 5a: a crossroads' turning lanes fan out with dents between them; filled in as one piece (rounding CROSS_M)
  const crossPolys = polys.filter((q, i) => crossIdx.has(i));
  const cross = crossPolys.length ? offset(offset(offset(offset(union(crossPolys.flatMap((q) => toSolid(q, 'cross'))), CROSS_M), -CROSS_M), -OPEN_M), OPEN_M) : [];
  const solid = polys.map((q, i) => toSolid(q, kinds[i]));
  let sol = union(solid.flat().concat(cross));
  sol = offset(offset(sol, CLOSE_M), -CLOSE_M); // seams, gaps and inside corners
  sol = offset(offset(sol, -OPEN_M), OPEN_M); // steps and spikes: outside corners rounded too
  const A2 = SC * SC;
  sol = sol.filter((r) => { const a = ClipperLib.Clipper.Area(r) / A2; return a > 0 ? a >= CRUMB_M2 : -a >= HOLE_M2; });
  // rule 9 (2.13.9, map surfaces 3): the outline smoothed along its length (a few metres), as the game's roads are:
  // a step where two pieces meet becomes a short taper, a notch or a bump fades out, and every edge runs on as one
  // smooth line. Long straight edges and gentle curves don't move.
  sol = smoothOutline(sol);
  sol = sol.filter((r) => { const a = ClipperLib.Clipper.Area(r) / A2; return a > 0 ? a >= CRUMB_M2 : -a >= HOLE_M2; });
  // rule 17 (2.16.0, map surfaces 10): roundabouts. A hole that lanes circle, all the same way round, is the island of a
  // roundabout: it stays however small it is (rule 5 filled the small ones in), and a round one is drawn truly round.
  for (const r of union(solid.filter((q, i) => kinds[i] !== 'loft' && kinds[i] !== 'gap').flat())) { // the lanes and roads alone, not what was filled in between them
    const area = -ClipperLib.Clipper.Area(r) / A2; if (area < 8 || area > 8000) continue;
    const P1 = r.map((q) => [q.X / SC, q.Y / SC]), n = P1.length; let per = 0; for (let i = 0; i < n; i++) per += Math.hypot(P1[(i + 1) % n][0] - P1[i][0], P1[(i + 1) % n][1] - P1[i][1]);
    if ((4 * Math.PI * area) / (per * per) < 0.6) continue;
    let cx = 0, cy = 0, w = 0; for (let i = 0; i < n; i++) { const a = P1[i], b = P1[(i + 1) % n], c = a[0] * b[1] - b[0] * a[1]; cx += (a[0] + b[0]) * c; cy += (a[1] + b[1]) * c; w += c; } if (Math.abs(w) < 1e-6) continue; cx /= 3 * w; cy /= 3 * w;
    let cw = 0, ccw = 0, lost = 0; const Rm = Math.sqrt(area / Math.PI), N2 = 24;
    for (let i = 0; i < N2; i++) { // looking out from the middle: the first lane met, and which way it runs
      const t = (i / N2) * 2 * Math.PI, vx = Math.cos(t), vy = Math.sin(t); let bd = Infinity, sg = 0;
      for (const pc of pieces) { if (pc.road && pc.left && pc.right) continue; const p = pc.pts, f = pc.road && pc.left ? -1 : 1; if (Math.hypot(p[0] - cx, p[1] - cy) > Rm + 60 && Math.hypot(p[p.length - 2] - cx, p[p.length - 1] - cy) > Rm + 60) continue;
        for (let k = 0; k + 3 < p.length; k += 2) { const ax = p[k] - cx, ay = p[k + 1] - cy, dx = p[k + 2] - p[k], dy = p[k + 3] - p[k + 1], den = vx * dy - vy * dx; if (Math.abs(den) < 1e-9) continue; const d = (ax * dy - ay * dx) / den, u = (ax * vy - ay * vx) / den; if (d <= 0 || d >= bd || u < 0 || u > 1) continue; bd = d; sg = f * Math.sign(den); } }
      if (bd > Rm * 1.7 + 6) lost++; else if (sg > 0) cw++; else ccw++;
    }
    if (lost > 3 || Math.min(cw, ccw) > 2) continue;
    const rs = Array.from({ length: 72 }, (_, i) => { const t = (i / 72) * 2 * Math.PI, vx = Math.cos(t), vy = Math.sin(t); let best = 0; for (let k = 0; k < n; k++) { const a = P1[k], b = P1[(k + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], den = vx * dy - vy * dx; if (Math.abs(den) < 1e-9) continue; const ax = a[0] - cx, ay = a[1] - cy, d = (ax * dy - ay * dx) / den, u = (ax * vy - ay * vx) / den; if (d > best && u >= 0 && u <= 1) best = d; } return best; });
    const mean = rs.reduce((a, b) => a + b, 0) / rs.length, dev = Math.max(...rs.map((v) => Math.abs(v - mean))), disc = (R1) => Array.from({ length: 72 }, (_, i) => ({ X: Math.round((cx + R1 * Math.cos((i / 36) * Math.PI)) * SC), Y: Math.round((cy + R1 * Math.sin((i / 36) * Math.PI)) * SC) }));
    const round = dev < Math.max(1.5, 0.15 * mean), op2 = (type, B3) => { const c = new ClipperLib.Clipper(); c.AddPaths(sol, ClipperLib.PolyType.ptSubject, true); c.AddPaths(B3, ClipperLib.PolyType.ptClip, true); const o = new ClipperLib.Paths(); c.Execute(type, o, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero); sol = o; };
    if (round) { op2(ClipperLib.ClipType.ctUnion, [disc(mean + dev + 0.5)]); op2(ClipperLib.ClipType.ctDifference, [disc(mean)]); }
    else op2(ClipperLib.ClipType.ctDifference, [r.slice().reverse()]);
  }
  // rule 16 (2.16.0, map surfaces 10): a road passing under or over another isn't joined to it. The smoothing above
  // rounded the four corners where they cross as if it were a crossroads; round each crossing the shape goes back to the
  // plain outlines of the two roads, square where the deck's edge meets the road below.
  const crossings = bridgeCrossings(getTile, tx, ty, size, box, pieces);
  if (crossings.length) {
    const zone = union(crossings.map(toPath)), op = (type, A3, B3) => { const c = new ClipperLib.Clipper(); c.AddPaths(A3, ClipperLib.PolyType.ptSubject, true); c.AddPaths(B3, ClipperLib.PolyType.ptClip, true); const o = new ClipperLib.Paths(); c.Execute(type, o, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero); return o; };
    const plain = op(ClipperLib.ClipType.ctIntersection, offset(offset(union(solid.flat()), 0.3), -0.3), offset(zone, 0.05));
    sol = op(ClipperLib.ClipType.ctUnion, op(ClipperLib.ClipType.ctDifference, sol, zone), plain);
    sol = sol.filter((r) => { const a = ClipperLib.Clipper.Area(r) / A2; return a > 0 ? a >= CRUMB_M2 : -a >= 1; });
  }
  // your own road edits (Road Editor, 2.13.9): road added, then road taken away, in the order you drew them
  const mine = edits ? edits.filter((e) => e.bb[2] >= box[0] && e.bb[0] <= box[2] && e.bb[3] >= box[1] && e.bb[1] <= box[3]) : [];
  for (const e of mine) {
    if (e.kind !== 'asphalt' && e.kind !== 'grass') continue;
    const c = new ClipperLib.Clipper(); c.AddPaths(sol, ClipperLib.PolyType.ptSubject, true); c.AddPaths([toPath(e.ring)], ClipperLib.PolyType.ptClip, true);
    const o = new ClipperLib.Paths(); c.Execute(e.kind === 'asphalt' ? ClipperLib.ClipType.ctUnion : ClipperLib.ClipType.ctDifference, o, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero); sol = o;
  }
  if (!sol.length) return null;

  // edge lines: the shape's outline, EDGE_IN inside; not along the median side of a divided road (its yellow line)
  const inner = offset(sol, -EDGE_IN);
  const medians = pieces.filter((pc) => pc.road && pc.marks && (!pc.left || !pc.right || pc.off > MEDIAN_M));
  const mGrid = new Map(); medians.forEach((pc, i) => { const p = pc.pts; for (let k = 0; k + 3 < p.length; k += 2) { const cx = Math.floor((p[k] + p[k + 2]) / 2 / SG), cy = Math.floor((p[k + 1] + p[k + 3]) / 2 / SG); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const key = (cx + a) * 1e6 + cy + b; let arr = mGrid.get(key); if (!arr) mGrid.set(key, (arr = [])); arr.push(i, k); } } });
  const onMedian = (x, y, ux, uy) => {
    const a = mGrid.get(Math.floor(x / SG) * 1e6 + Math.floor(y / SG)); if (!a) return false;
    for (let q = 0; q < a.length; q += 2) {
      const pc = medians[a[q]], p = pc.pts, k = a[q + 1], dx = p[k + 2] - p[k], dy = p[k + 3] - p[k + 1], L2 = dx * dx + dy * dy || 1, L = Math.sqrt(L2);
      if (Math.abs((dx * ux + dy * uy) / L) < 0.85) continue;
      const t = ((x - p[k]) * dx + (y - p[k + 1]) * dy) / L2; if (t < -0.05 || t > 1.05) continue;
      const lat = ((x - p[k]) * -dy + (y - p[k + 1]) * dx) / L, n = Math.max(1, pc.left || pc.right), h = (n * LANE_W) / 2;
      if (pc.left && pc.right) { const O = pc.off / 2; if (Math.abs(Math.abs(lat) - O) < 0.8) return true; continue; } // both sides of a grass median
      if (pc.right > 0 ? lat >= -h - pc.sl - 0.7 && lat <= -h + 0.8 : lat >= h - 0.8 && lat <= h + pc.sr + 0.7) return true;
    }
    return false;
  };
  const lines = [];
  for (const r of inner) {
    const P0 = r.map((q) => [q.X / SC, q.Y / SC]); if (P0.length < 3) continue;
    P0.push(P0[0]);
    // tested every metre or so (2.15.0): a long straight bit of outline that ran up to a median was dropped whole, so the
    // edge line stopped metres short (Jefferson City, US-54 ramp merge: an 11 m gap)
    const P = [P0[0]]; for (let k = 1; k < P0.length; k++) { const a = P0[k - 1], b = P0[k], m = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1])); for (let j = 1; j < m; j++) P.push([a[0] + ((b[0] - a[0]) * j) / m, a[1] + ((b[1] - a[1]) * j) / m]); P.push(b); }
    let cur = [];
    for (let k = 0; k < P.length; k++) {
      const a = P[Math.max(0, k - 1)], b = P[Math.min(P.length - 1, k + 1)], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      if (onMedian(P[k][0], P[k][1], dx / L, dy / L)) { if (cur.length >= 2) lines.push(cur); cur = []; } else cur.push(P[k]);
    }
    if (cur.length >= 2) lines.push(cur);
  }
  // left-over bits of edge line shorter than STUB_M (where carriageways touch, or round a tiny island): not drawn
  for (let i = lines.length - 1; i >= 0; i--) { let L = 0; const l = lines[i]; for (let k = 1; k < l.length; k++) L += Math.hypot(l[k][0] - l[k - 1][0], l[k][1] - l[k - 1][1]); if (L < STUB_M) lines.splice(i, 1); }
  // your own edits: the map's lines cleared where you said (hide areas, under and beside your road shapes), then the
  // lines you painted (white; yellow and dashed ones aren't map lines yet)
  if (mine.length) {
    const clear = [];
    for (const e of mine) {
      if (e.kind === 'hide') clear.push(toPath(e.ring));
      if (e.kind === 'asphalt' && e.clearLines) { const co = new ClipperLib.ClipperOffset(2, 0.05 * SC); co.AddPath(toPath(e.ring), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon); const o = new ClipperLib.Paths(); co.Execute(o, -0.9 * SC); clear.push(...o); }
      if (e.kind === 'asphalt' && e.side) clear.push(toPath(e.side));
    }
    if (clear.length) {
      const c = new ClipperLib.Clipper(); c.AddPaths(lines.map(toPath), ClipperLib.PolyType.ptSubject, false); c.AddPaths(clear, ClipperLib.PolyType.ptClip, true);
      const t = new ClipperLib.PolyTree(); c.Execute(ClipperLib.ClipType.ctDifference, t, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
      lines.length = 0; for (const q of ClipperLib.Clipper.OpenPathsFromPolyTree(t)) if (q.length >= 2) lines.push(q.map((v) => [v.X / SC, v.Y / SC]));
    }
    for (const e of mine) if (e.kind === 'line' && (e.line || 'white') === 'white' && e.ring.length >= 2) lines.push(e.ring);
  }
  // join a line that ends where the ring started (the ring was cut open at an arbitrary point)
  // clip both to the tile
  const rect = [[{ X: ox * SC, Y: oy * SC }, { X: (ox + size) * SC, Y: oy * SC }, { X: (ox + size) * SC, Y: (oy + size) * SC }, { X: ox * SC, Y: (oy + size) * SC }]];
  const fc = new ClipperLib.Clipper(); fc.AddPaths(sol, ClipperLib.PolyType.ptSubject, true); fc.AddPaths(rect, ClipperLib.PolyType.ptClip, true);
  const fill = new ClipperLib.Paths(); fc.Execute(ClipperLib.ClipType.ctIntersection, fill, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftNonZero);
  const lc = new ClipperLib.Clipper(); lc.AddPaths(lines.map(toPath), ClipperLib.PolyType.ptSubject, false); lc.AddPaths(rect, ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree(); lc.Execute(ClipperLib.ClipType.ctIntersection, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  const open = ClipperLib.Clipper.OpenPathsFromPolyTree(tree);
  if (!fill.length) return null;
  const enc = (path, closed) => { const o = []; let px = 0, py = 0; for (const q of path) { const x = Math.round((q.X / SC - ox) * 10), y = Math.round((q.Y / SC - oy) * 10); if (o.length && x === px && y === py) continue; o.push(x - px, y - py); px = x; py = y; } return o.length >= (closed ? 6 : 4) ? o : null; };
  return { v: SURFACE_VERSION, f: fill.map((p) => enc(p, true)).filter(Boolean), e: open.map((p) => enc(p, false)).filter(Boolean) };
}

// where a bridge (tile.g) crosses another road at an angle: a patch round each crossing, big enough for the corners
// the smoothing rounded (rule 16). Not where the other road ends there (a real junction at the bridge's end).
const CROSS_PAD = 9;
function bridgeCrossings(getTile, tx, ty, size, box, pieces) {
  const out = [], seen = new Set();
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const d = getTile(tx + i, ty + j); if (!d || !d.g) continue;
    for (const [, , enc, left, right, , shL, shR] of d.g) {
      const p = dec(enc, (tx + i) * size, (ty + j) * size), key = p.join(','); if (seen.has(key)) continue; seen.add(key);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let k = 0; k < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); y0 = Math.min(y0, p[k + 1]); y1 = Math.max(y1, p[k + 1]); }
      if (x1 < box[0] || x0 > box[2] || y1 < box[1] || y0 > box[3]) continue;
      const hb = (Math.max(1, Math.max(0, left) + Math.max(0, right)) * LANE_W) / 2 + Math.max(shL > 0 ? shL : 0.6, shR > 0 ? shR : 0.6);
      for (const pc of pieces) {
        const q = pc.pts, n = q.length;
        for (let k = 0; k + 3 < n; k += 2) {
          if (Math.max(q[k], q[k + 2]) < x0 || Math.min(q[k], q[k + 2]) > x1 || Math.max(q[k + 1], q[k + 3]) < y0 || Math.min(q[k + 1], q[k + 3]) > y1) continue;
          const sx = q[k + 2] - q[k], sy = q[k + 3] - q[k + 1], sl = Math.hypot(sx, sy); if (sl < 1e-6) continue;
          for (let m = 0; m + 3 < p.length; m += 2) {
            const rx = p[m + 2] - p[m], ry = p[m + 3] - p[m + 1], den = rx * sy - ry * sx, rl = Math.hypot(rx, ry); if (rl < 1e-6) continue;
            const sin = Math.abs(den) / (rl * sl); if (sin < 0.3) continue; // running alongside: not a crossing
            const wx = q[k] - p[m], wy = q[k + 1] - p[m + 1], t = (wx * sy - wy * sx) / den, u = (wx * ry - wy * rx) / den; if (t < 0 || t > 1 || u < 0 || u > 1) continue;
            const X = p[m] + rx * t, Y = p[m + 1] + ry * t, hp = Math.max(-pc.lo, pc.hi);
            const along = hp / sin + hb * Math.sqrt(1 - sin * sin) / sin + CROSS_PAD, across = hb + CROSS_PAD, ux = rx / rl, uy = ry / rl; // along the deck, across it
            out.push([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [X + ux * along * a - uy * across * b, Y + uy * along * a + ux * across * b]));
          }
        }
      }
    }
  }
  return out;
}

// ---- centre gaps (rule 6): many two-way roads have a turn lane or a painted median in the middle that the map data
// doesn't give (the game's "template" roads, e.g. "us 2-1-2": 2 lanes, a turn lane, 2 lanes). The junction lanes at a
// road's ends are the game's own lanes, so where they start shows where the road's lanes really are: if the outermost
// ones sit further out than the road's lanes as drawn, the difference is the centre gap. Roads with no junction at
// either end take it from the road they carry straight on from. Returns road key -> centre gap (m).
export function inferOffsets(getTile, keys, size, log = () => {}) {
  const ev = new Map(), info = new Map(), endsAt = new Map(), pk = (x, y) => `${Math.round(x)}_${Math.round(y)}`;
  for (const k of keys) {
    const [tx, ty] = k.split('_').map(Number), ox = tx * size, oy = ty * size;
    const pieces = gather(getTile, tx, ty, size, [ox - 20, oy - 20, ox + size + 20, oy + size + 20]);
    const curveEnds = [];
    for (const pc of pieces) if (!pc.road) { const p = pc.pts, n = p.length; curveEnds.push([p[0], p[1]], [p[n - 2], p[n - 1]]); }
    for (const pc of pieces) {
      if (!pc.road || !pc.left || !pc.right) continue;
      const p = pc.pts, n = p.length;
      if (!info.has(pc.key)) info.set(pc.key, { left: pc.left, right: pc.right, ends: [[p[0], p[1]], [p[n - 2], p[n - 1]]] });
      for (const e of [0, 1]) {
        const x = e ? p[n - 2] : p[0], y = e ? p[n - 1] : p[1]; if (x < ox || x >= ox + size || y < oy || y >= oy + size) continue; // each end once
        const [ux, uy] = dirAt(p, e ? n / 2 - 1 : 0), [nx, ny] = nrm(ux, uy);
        let mn = Infinity, mx = -Infinity, hits = 0;
        for (const [cx, cy] of curveEnds) {
          const dx = cx - x, dy = cy - y, along = dx * ux + dy * uy, lat = dx * nx + dy * ny;
          if (Math.abs(along) > 2 || Math.abs(lat) > (Math.max(pc.left, pc.right) + 3) * LANE_W) continue; // lanes starting across this end
          mn = Math.min(mn, lat); mx = Math.max(mx, lat); hits++;
        }
        if (hits < 2) continue;
        const hs = [];
        if (mx > 0) hs.push(mx - (pc.right - 0.5) * LANE_W);
        if (mn < 0) hs.push(-mn - (pc.left - 0.5) * LANE_W);
        if (!hs.length || hs.some((h) => h < -0.6 || h > 6) || (hs.length === 2 && Math.abs(hs[0] - hs[1]) > 1)) continue; // doesn't fit: no guess
        let a = ev.get(pc.key); if (!a) ev.set(pc.key, (a = [])); a.push(Math.max(0, (hs[0] + (hs[1] ?? hs[0])) / 2));
      }
    }
  }
  const offs = new Map();
  for (const [key, a] of ev) { a.sort((x, y) => x - y); const h = a[a.length >> 1], off = Math.round(h * 2 * 4) / 4; if (off >= 0.75) offs.set(key, off); else offs.set(key, 0); }
  // roads with no junction at either end: from the road they carry on from (same lanes)
  for (const [key, r] of info) for (const [x, y] of r.ends) { const k = pk(x, y); let a = endsAt.get(k); if (!a) endsAt.set(k, (a = [])); a.push(key); }
  let added = 0;
  for (let pass = 0; pass < 20; pass++) {
    let ch = 0;
    for (const [key, r] of info) {
      if (offs.has(key)) continue;
      for (const [x, y] of r.ends) for (const o of endsAt.get(pk(x, y)) || []) {
        if (o === key || !offs.has(o)) continue; const q = info.get(o);
        if ((q.left === r.left && q.right === r.right) || (q.left === r.right && q.right === r.left)) { offs.set(key, offs.get(o)); ch++; added++; break; }
      }
    }
    if (!ch) break;
  }
  let gaps = 0; for (const v of offs.values()) if (v > 0) gaps++;
  log(`centre gaps: ${ev.size} two-way roads measured at their junctions, ${added} carried on; ${gaps} have a turn lane or median`);
  for (const [k, v] of [...offs]) if (!v) offs.delete(k);
  return offs;
}


// ---- rule 15 (2.15.0): one-way roads line up with the junction lanes they run into
// The game places a one-way road's lanes beside its centre line in a way the map data doesn't say (for many road
// types they sit up to half a lane towards the median), while the app centres them on the line. Where the road meets
// a junction, its lanes then jumped sideways onto the junction's own lanes (Mannheim: the road above the loop sat 2 m
// off the road below). The real lane positions are where the junction's lanes start, so each one-way road end that
// meets junction lanes is measured there, and the road is moved sideways by that much: the whole way along a run of
// roads that carry on from each other, changing gradually along the run when its two ends differ.
// Stored on the road (fields 9 and 10: metres to the right of the line at its first and last point) for the app.
export function shiftLine(pts, s0, s1) {
  const n = pts.length / 2; if (n < 2 || (!s0 && !s1)) return pts;
  const cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]));
  const L = cum[n - 1] || 1, out = new Array(pts.length);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = pts[2 * b] - pts[2 * a], dy = pts[2 * b + 1] - pts[2 * a + 1], l = Math.hypot(dx, dy) || 1;
    const t = cum[i] / L, d = s0 + (s1 - s0) * t;
    out[2 * i] = pts[2 * i] - (dy / l) * d; out[2 * i + 1] = pts[2 * i + 1] + (dx / l) * d; // +d = right of travel, as web/app.js offsetInto
  }
  return out;
}
const SHIFT_MIN = 0.4, SHIFT_MAX = 3.4;
export function inferShifts(getTile, keys, size, offs = null, log = () => {}) {
  const info = new Map(), meas = new Map(), pk = (x, y) => `${Math.round(x)}_${Math.round(y)}`; // meas: key -> [end0, end1]
  for (const k of keys) {
    const [tx, ty] = k.split('_').map(Number), ox = tx * size, oy = ty * size;
    const pieces = gather(getTile, tx, ty, size, [ox - 20, oy - 20, ox + size + 20, oy + size + 20], offs);
    const ce = []; // junction lane ends: x, y, direction
    for (const pc of pieces) if (!pc.road) { const p = pc.pts, n = p.length / 2; if (n < 2) continue; ce.push([p[0], p[1], ...dirAt(p, 0)], [p[2 * n - 2], p[2 * n - 1], ...dirAt(p, n - 1)]); }
    for (const pc of pieces) {
      if (!pc.road || pc.jp || (pc.left > 0) === (pc.right > 0)) continue; // one-way roads only (left or right lanes, not both)
      const p = pc.pts, n = p.length / 2, nl = Math.max(pc.left, pc.right);
      if (!info.has(pc.key)) info.set(pc.key, { n: nl, len: lenOf(p), ends: [[p[0], p[1], ...dirAt(p, 0)], [p[2 * n - 2], p[2 * n - 1], ...dirAt(p, n - 1)]] });
      for (const e of [0, 1]) {
        const [x, y, ux, uy] = info.get(pc.key).ends[e]; if (x < ox || x >= ox + size || y < oy || y >= oy + size) continue; // each end once
        const [nx, ny] = nrm(ux, uy), lats = [];
        for (const [cx, cy, vx, vy] of ce) {
          const dx = cx - x, dy = cy - y; if (Math.abs(dx * ux + dy * uy) > 2.5 || Math.abs(vx * ux + vy * uy) < 0.9) continue;
          const lat = dx * nx + dy * ny; if (Math.abs(lat) < (nl / 2 + 1) * LANE_W) lats.push(lat);
        }
        if (!lats.length) continue;
        // one sideways move that puts the most lanes onto junction lanes (lanes half a lane off matched different
        // neighbours lane by lane, so the old per-lane match gave up: Mannheim's 3-lane road above the loop)
        const want = []; for (let i = 0; i < nl; i++) want.push((i + 0.5 - nl / 2) * LANE_W);
        let best = null;
        for (const l of lats) for (const w of want) {
          const s = l - w; if (Math.abs(s) > SHIFT_MAX) continue;
          let hit = 0, res = 0; const ds = [];
          for (const w2 of want) { let b = null; for (const l2 of lats) { const r = l2 - w2 - s; if (Math.abs(r) < 0.6 && (b === null || Math.abs(r) < Math.abs(b))) b = r; } if (b !== null) { hit++; res += Math.abs(b); ds.push(s + b); } }
          if (!best || hit > best.hit || (hit === best.hit && (res < best.res - 0.05 || (Math.abs(res - best.res) <= 0.05 && Math.abs(s) < Math.abs(best.s))))) best = { hit, res, s, ds };
        }
        if (!best || best.hit < Math.min(nl, 2)) continue; // the lanes don't fit one move: no guess
        const ds = best.ds, m = ds.reduce((a, b) => a + b, 0) / ds.length;
        let a = meas.get(pc.key); if (!a) meas.set(pc.key, (a = [null, null])); a[e] = Math.abs(m) < SHIFT_MIN ? 0 : Math.round(m * 10) / 10;
      }
    }
  }
  // runs of one-way roads that carry on from each other (two road ends meet in line, same lanes, nothing else there)
  const at = new Map(); for (const [key, r] of info) r.ends.forEach(([x, y], e) => { const k = pk(x, y); let a = at.get(k); if (!a) at.set(k, (a = [])); a.push([key, e]); });
  const link = (key, e) => { // the road end that carries on from this one, or null
    const r = info.get(key), [x, y, ux, uy] = r.ends[e], a = at.get(pk(x, y)); if (!a || a.length !== 2) return null;
    const [ok, oe] = a[0][0] === key && a[0][1] === e ? a[1] : a[0]; if (ok === key) return null;
    const q = info.get(ok), [, , vx, vy] = q.ends[oe]; if (q.n !== r.n) return null;
    const dot = ux * vx + uy * vy; if ((e === oe ? -dot : dot) < 0.9) return null; // in line, same way on
    return [ok, oe];
  };
  const out = new Map(), done = new Set(); let runs = 0, moved = 0;
  for (const start of info.keys()) {
    if (done.has(start)) continue;
    // walk back to the run's first piece, then forward along it
    let key = start, e = 0, guard = 0;
    for (;;) { const l = link(key, e); if (!l || l[0] === start || ++guard > 5000) break; key = l[0]; e = 1 - l[1]; }
    const run = []; let k2 = key, from = e; guard = 0; // from: the end we enter by
    for (;;) { if (done.has(k2)) break; done.add(k2); run.push([k2, from]); const l = link(k2, 1 - from); if (!l || ++guard > 5000) break; k2 = l[0]; from = l[1]; }
    runs++;
    const first = meas.get(run[0][0]), last = meas.get(run[run.length - 1][0]);
    const v0 = first ? first[run[0][1]] : null, v1 = last ? last[1 - run[run.length - 1][1]] : null;
    // the far end's value is measured against the last piece's own direction; along the run all pieces face the same way
    // only if they were drawn the same way, so convert every value to the run's direction (+ = right of travel along the run)
    const flipOf = ([, f]) => (f === 1 ? -1 : 1); // a piece entered by its last point runs backwards along the run
    const a0 = v0 === null ? null : v0 * flipOf(run[0]), a1 = v1 === null ? null : v1 * flipOf(run[run.length - 1]);
    if (a0 === null && a1 === null) continue;
    const s0 = a0 ?? a1, s1 = a1 ?? a0; if (!s0 && !s1) continue;
    const total = run.reduce((t, [k]) => t + info.get(k).len, 0) || 1; let pos = 0;
    for (const r of run) {
      const L = info.get(r[0]).len, ta = pos / total, tb = (pos + L) / total; pos += L;
      const va = s0 + (s1 - s0) * ta, vb = s0 + (s1 - s0) * tb, f = flipOf(r);
      out.set(r[0], f === 1 ? [Math.round(va * 100) / 100, Math.round(vb * 100) / 100] : [Math.round(-vb * 100) / 100, Math.round(-va * 100) / 100]);
      moved++;
    }
  }
  let ends = 0; for (const a of meas.values()) for (const v of a) if (v) ends++;
  log(`lane line-up: ${meas.size} one-way roads measured at junctions (${ends} ends off by ${SHIFT_MIN} m or more), ${moved} roads in ${runs} runs moved`);
  return out;
}

// ---- your own road edits (Road Editor): <map folder>/road-edits.json, applied when the surfaces are drawn
export function loadEdits(dir) {
  let d = null; try { d = JSON.parse(fs.readFileSync(path.join(dir, 'road-edits.json'), 'utf8')); } catch { return null; }
  if (!d || d.format !== 'trucknav-road-edits' || !Array.isArray(d.edits)) return null;
  const out = [];
  for (const e of d.edits) {
    const pts = (Array.isArray(e.shape) && e.shape.length ? e.shape : e.pts) || []; if (pts.length < (e.kind === 'line' ? 2 : 3) || !['asphalt', 'grass', 'line', 'hide'].includes(e.kind)) continue;
    const ring = pts.filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])).map((q) => [q[0], q[1]]);
    let side = null;
    if (e.kind === 'asphalt' && e.clearSide > 0 && e.blend && e.blend.a && e.blend.b) { // as the editor's blendSideZone
      const a = e.blend.a, b = e.blend.b, X = +e.clearSide, T = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y) * (e.blend.tension || 1));
      const edge = (sd) => { const o = []; const pa = sd < 0 ? a.lo - X : a.hi + X, pb = sd < 0 ? b.lo - X : b.hi + X, P0 = [a.x - a.uy * pa, a.y + a.ux * pa], P1 = [b.x - b.uy * pb, b.y + b.ux * pb]; for (let i = 0; i <= 40; i++) { const t = i / 40, h00 = 2 * t ** 3 - 3 * t ** 2 + 1, h10 = t ** 3 - 2 * t ** 2 + t, h01 = -2 * t ** 3 + 3 * t ** 2, h11 = t ** 3 - t ** 2; o.push([h00 * P0[0] + h10 * T * a.ux + h01 * P1[0] + h11 * T * b.ux, h00 * P0[1] + h10 * T * a.uy + h01 * P1[1] + h11 * T * b.uy]); } return o; };
      side = edge(-1).concat(edge(1).reverse());
    }
    const all = side ? ring.concat(side) : ring, xs = all.map((q) => q[0]), ys = all.map((q) => q[1]);
    out.push({ kind: e.kind, line: e.line, clearLines: !!e.clearLines, ring, side, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  }
  return out.length ? out : null;
}

// ---- a whole map folder: adds the surface to every close-up tile (run by build-mapdata.mjs, or on its own:
//      node tools/surfaces.mjs <map folder>   e.g. %LOCALAPPDATA%\TruckNavPro\data\ats)
function givenOffsets(getTile, keys, size) {
  const offs = new Map();
  for (const k of keys) { const [x, y] = k.split('_').map(Number); for (const e of (getTile(x, y) || {}).r || []) if (e[8]) offs.set('r' + dec(e[2], x * size, y * size).join(','), e[8]); }
  return offs;
}
export function addSurfaces(dir, log = console.log, only = null) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')), L0 = meta.levels[0], size = L0.size;
  const have = new Set(L0.tiles.filter((k) => fs.existsSync(path.join(dir, 'tiles', 'L0', `${k}.json.gz`)))), cache = new Map();
  const getTile = (x, y) => {
    const k = `${x}_${y}`; if (!have.has(k)) return null;
    if (!cache.has(k)) { cache.set(k, JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, 'tiles', 'L0', `${k}.json.gz`))))); if (cache.size > 800) cache.delete(cache.keys().next().value); } // up to 800 tiles: a few rows, so a tile's neighbours stay loaded
    return cache.get(k);
  };
  // in rows, so the neighbours a tile needs are still in the cache
  const keys = (only ? only.filter((k) => have.has(k)) : [...have]).slice().sort((a, b) => { const [ax, ay] = a.split('_').map(Number), [bx, by] = b.split('_').map(Number); return ay - by || ax - bx; });
  log(`road surfaces: ${keys.length} tiles (about 10 minutes for a whole map, once)`);
  const touched = meta.exactRoads && !only && !(meta.surfaces >= SURFACE_VERSION) ? dropLeftovers(getTile, keys, size, (k, d) => fs.writeFileSync(path.join(dir, 'tiles', 'L0', `${k}.json.gz`), zlib.gzipSync(JSON.stringify(d), { level: 9 })), log) : new Set();
  const t0 = Date.now(), exact = !!meta.exactRoads, edits = loadEdits(dir);
  // 2.16.0: roads from the game's own pieces (gameroads.mjs) already have their lanes in place and their real centre gap
  const offs = exact ? givenOffsets(getTile, keys, size) : inferOffsets(getTile, keys, size, log), shifts = exact ? new Map() : inferShifts(getTile, keys, size, offs, log);
  if (edits) log(`road surfaces: with ${edits.length} of your own road edits`);
  // a current map: only what changed since. From 10: where a hole could be (2.18.3); from 10 or 11: where a leftover line was
  const quick = meta.surfaces === 10 && !only, part = (quick || meta.surfaces === 11) && !only; let redone = 0;
  if (part) log(`road surfaces: only what changed, ${quick ? 'a few minutes' : 'under a minute'}`);
  const out = new Map(); let n = 0;
  for (const k of keys) {
    const [x, y] = k.split('_').map(Number);
    if (part && !quick && !touched.has(k)) continue;
    let s = null; try { s = tileSurface(getTile, x, y, size, offs, edits, shifts, quick && !touched.has(k)); } catch (e) { log(`surface ${k}: skipped (${e.message})`); }
    if (s !== 'same') { out.set(k, s); redone++; }
    if (++n % 200 === 0) log(`  road surfaces: ${n} / ${keys.length} tiles`);
  }
  // written after all are worked out (a tile's neighbours read the tiles as they were)
  for (const [k, s] of out) {
    const [x0, y0] = k.split('_').map(Number);
    const f = path.join(dir, 'tiles', 'L0', `${k}.json.gz`), d = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)));
    if (s) d.s = s; else delete d.s;
    // the centre gaps (field 8) and the sideways moves (fields 9, 10: rule 15) on the roads themselves, for the app
    for (const e of d.r || []) {
      if (e[3] === undefined) continue;
      const key = 'r' + dec(e[2], x0 * size, y0 * size).join(','), off = offs.get(key), sh = shifts.get(key);
      if (e.length > 8) e.length = 8;
      if (off || sh) { while (e.length < 8) e.push(-1); e[8] = off || 0; }
      if (sh) e.push(sh[0], sh[1]);
    }
    fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(d), { level: 9 }));
  }
  meta.version = Math.max(meta.version || 0, 14); if (!only) meta.surfaces = SURFACE_VERSION; // only some tiles redrawn (your road edits): the rest are as they were
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
  const lines = meta.markings ? [...touched].filter((k) => have.has(k)) : []; // their painted lines too (a new map gets all of its lines after this)
  log(`road surfaces: ${keys.length} tiles${part ? `, ${redone} redrawn,` : ''} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return lines;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const dir = process.argv[2]; if (!dir) { console.log('usage: node tools/surfaces.mjs <map folder> [--tiles x_y,x_y,...]'); process.exit(1); }
  const ti = process.argv.indexOf('--tiles'), only = ti > 0 && process.argv[ti + 1] ? process.argv[ti + 1].split(',').filter((k) => /^-?\d+_-?\d+$/.test(k)) : null;
  const lines = addSurfaces(dir, console.log, only && only.length ? only : null);
  if (lines && lines.length) spawnSync(process.execPath, [...process.execArgv, fileURLToPath(new URL('./markings.mjs', import.meta.url)), dir, '--tiles', lines.join(',')], { stdio: 'inherit' }); // its own program: it loads this file
  // Update redraws the surfaces of a map that's otherwise current: the regional roads along with them (2.18.3)
  if (!only) try { const { redrawFar } = await import('./farview.mjs'); await redrawFar(dir); } catch (e) { console.log(`regional roads: not redrawn (${e.message})`); }
}
