// Painted lines (map format 17, 2.17.0): worked out once, when the map is built, from the lanes themselves.
// Every lane in the game is LANE_W wide and its middle is known, so every line has one right place:
//   edge lines     the outline of all the lanes together. Two roads running into each other: their edges meet in a V.
//   lane lines     halfway between two lanes that run the same way side by side
//   centre lines   between lanes running opposite ways, or each side of a turn lane or median
//   stop lines     across the lanes that come up to a light or a stop sign
// What each line looks like (colour, dash, width) is a matter of the country's rules: web/markings.json, read by the app.
//
// Output: tile.m = { v: 1, l: [[type, zone, country, bridge, line], ...] }
//   type: L lane line, LS solid lane line, X dotted (beside an entry or exit lane), C centre line you may cross,
//         CS centre line you may not, CD the same on four or more lanes, TO / TI turn lane outer / inner line,
//         ER edge on the kerb side, EL edge on the median side, G edge of the V between a ramp and the road, S stop line
//         A + directions: an arrow, [x, y, heading in degrees] (T ahead, a b c slight / normal / sharp right, A B C left)
//   zone: 0 motorway / freeway, 1 other road, 2 in town. country: number plate code ("US" in ATS).
//   bridge: which of the tile's bridges (tile.g) the line is on, -1 none. line: decimetres from the tile's corner, deltas.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { smoothLine, splitBacktracks, smoothOutline, splitsAsRamps } from './surfaces.mjs';
const ClipperLib = createRequire(import.meta.url)('./vendor/clipper.cjs');
export const MARKINGS_VERSION = 2; // 2 (2.18.0): arrows, lines that never run over each other
const W = 4.5, SC = 100, STEP = 2, NEAR = 45, FAR = 330, G = 12;
const NOPASS_M = 100, NOPASS_TOWN_M = 30, STOP_SOLID_M = 30, EXIT_SOLID_M = 40, EXIT_DOTS_M = 200, MERGE_SOLID_M = 100, CURVE_R = 450, MIN_ZONE_M = 60;
const LEFT_HAND = new Set(['GB']);

const dec = (enc, ox, oy) => { const o = new Array(enc.length); let x = 0, y = 0; for (let i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; o[i] = ox + x / 2; o[i + 1] = oy + y / 2; } return o; };
// every STEP metres along p, moved d to the right: [x, y, ux, uy] and the distance between samples
export function sample(p, d = 0, step = STEP) {
  const n = p.length / 2, cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]));
  const L = cum[n - 1]; if (!(L > 0.2)) return null;
  const m = Math.max(1, Math.round(L / step)), at = (s) => { s = Math.max(0, Math.min(L, s)); let lo = 0, hi = n - 1; while (hi - lo > 1) { const k = (lo + hi) >> 1; if (cum[k] <= s) lo = k; else hi = k; } const t = cum[hi] > cum[lo] ? (s - cum[lo]) / (cum[hi] - cum[lo]) : 0; return [p[2 * lo] + (p[2 * hi] - p[2 * lo]) * t, p[2 * lo + 1] + (p[2 * hi + 1] - p[2 * lo + 1]) * t]; };
  const S = [];
  for (let i = 0; i <= m; i++) { const s = (L * i) / m, a = at(s - 1), b = at(s + 1), q = at(s), dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l; S.push([q[0] - uy * d, q[1] + ux * d, ux, uy]); }
  return { S, ds: L / m, L };
}
const flip = (S) => S.slice().reverse().map(([x, y, ux, uy]) => [x, y, -ux, -uy]);

function gather(getTile, tx, ty, size, box) {
  const seen = new Set(), roads = [], curves = [], blds = [], signs = [], where = [], turns = [];
  const hits = (p) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < y0) y0 = p[i + 1]; if (p[i + 1] > y1) y1 = p[i + 1]; } return x1 >= box[0] && x0 <= box[2] && y1 >= box[1] && y0 <= box[3]; };
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const d = getTile(tx + i, ty + j); if (!d) continue; const ox = (tx + i) * size, oy = (ty + j) * size;
    for (const [cls, , enc, left, right, flags, , , off] of d.r || []) {
      if (left === undefined || left < 0 || right < 0 || !(left + right)) continue;
      const p0 = dec(enc, ox, oy), key = 'r' + p0.join(','); if (seen.has(key) || !hits(p0)) continue; seen.add(key);
      for (const part of splitBacktracks(p0)) roads.push({ pts: smoothLine(part), cls, left, right, off: left && right ? off || 0 : 0, gap: (flags || 0) & 6, plain: !!((flags || 0) & 8), ink: (flags || 0) & 496 });
    }
    for (const [, marks, enc, pf, z0, z1] of d.c || []) { const p0 = dec(enc, ox, oy), key = 'c' + p0.join(','); if (seen.has(key) || !hits(p0)) continue; seen.add(key); curves.push({ pts: smoothLine(p0), marks: !!marks, pf, z: ((z0 || 0) + (z1 || 0)) / 2 }); }
    for (const [, enc] of d.b || []) { let x = 0, y = 0, sx = 0, sy = 0; const n = enc.length / 2; for (let k = 0; k < enc.length; k += 2) { x += enc[k]; y += enc[k + 1]; sx += x; sy += y; } sx = ox + sx / n / 2; sy = oy + sy / n / 2; if (sx > box[0] && sx < box[2] && sy > box[1] && sy < box[3]) blds.push(sx, sy); }
    for (const [kind, x, y] of d.i || []) if (kind === 'light' || kind === 'stop') { const k = `${kind}${ox + x / 2},${oy + y / 2}`; if (!seen.has(k)) { seen.add(k); signs.push({ light: kind === 'light', x: ox + x / 2, y: oy + y / 2 }); } }
    for (const [x, y, h, chars, lit] of d.w || []) { const X = ox + x / 2, Y = oy + y / 2; if (X > box[0] && X < box[2] && Y > box[1] && Y < box[3]) turns.push({ x: X, y: Y, h: h * Math.PI / 180, chars, lit: !!lit }); }
    if (d.k) where.push(...(typeof d.k === 'string' ? [[d.k, ox + size / 2, oy + size / 2]] : d.k.map(([c, x, y]) => [c, ox + x, oy + y])));
  }
  const cm = splitsAsRamps(curves.map((c) => c.pts), curves.map((c) => c.marks)); curves.forEach((c, i) => { c.cross = !cm[i]; });
  return { roads, curves, blds, signs, where, turns };
}

export function tileMarkings(getTile, tx, ty, size, game = 'ats') {
  const own = getTile(tx, ty); if (!own || (!(own.r || []).length && !(own.c || []).length)) return null;
  const X0 = tx * size, Y0 = ty * size, far = [X0 - FAR, Y0 - FAR, X0 + size + FAR, Y0 + size + FAR], near = [X0 - NEAR, Y0 - NEAR, X0 + size + NEAR, Y0 + size + NEAR];
  const { roads, curves, blds, signs, where, turns } = gather(getTile, tx, ty, size, far);
  const country = (x, y) => { if (game === 'ats') return 'US'; let b = 'EU', bd = Infinity; for (const [c, a, e] of where) { const d = (a - x) ** 2 + (e - y) ** 2; if (d < bd) { bd = d; b = c; } } return b; };
  const oneCountry = game === 'ats' || new Set(where.map((w) => w[0])).size < 2, C1 = oneCountry ? country(X0, Y0) : null;
  // in town: buildings along the road
  const bg = new Map(); for (let i = 0; i < blds.length; i += 2) { const k = Math.floor(blds[i] / 60) * 1e6 + Math.floor(blds[i + 1] / 60); bg.set(k, (bg.get(k) || 0) + 1); }
  const built = (x, y) => { let n = 0; const cx = Math.floor(x / 60), cy = Math.floor(y / 60); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += bg.get((cx + i) * 1e6 + cy + j) || 0; return n; };

  // ---- the lanes, each in its own direction of travel
  const lanes = [], add = (S, ds, o) => { const l = { S, ds, len: ds * (S.length - 1), id: lanes.length, ...o }; lanes.push(l); return l; };
  for (const r of roads) {
    const c = sample(r.pts); if (!c) { r.dead = true; continue; } r.c = c; const mid = c.S[c.S.length >> 1];
    r.country = C1 || country(mid[0], mid[1]); const lh = LEFT_HAND.has(r.country);
    let t = 0; for (let i = 0; i < c.S.length; i += 20) t += built(c.S[i][0], c.S[i][1]) >= 4 ? 1 : -1;
    r.zone = r.cls === 0 ? 0 : t > 0 ? 2 : 1; r.edges = !(r.ink & 128);
    r.lanesR = []; r.lanesL = []; const O = r.off / 2, two = r.left && r.right, n = r.left + r.right; if (r.plain) continue;
    for (let i = 0; i < r.right; i++) { const q = sample(r.pts, two ? O + (i + 0.5) * W : (i + 0.5 - n / 2) * W); r.lanesR.push(add(lh && two ? flip(q.S) : q.S, q.ds, { road: r, zone: r.zone, country: r.country, edges: r.edges })); }
    for (let i = 0; i < r.left; i++) { const q = sample(r.pts, two ? -O - (i + 0.5) * W : -(i + 0.5 - n / 2) * W); r.lanesL.push(add(lh && two ? q.S : flip(q.S), q.ds, { road: r, zone: r.zone, country: r.country, edges: r.edges })); }
  }
  const curveLanes = [];
  // some junctions are one piece hundreds of metres long, with the highway through it: only where lanes really cut across
  // each other (and CLEAR_M either side) is it the inside of a junction; the rest is road like any other
  const CLEAR_M = 14, xg = new Map(); for (const c of curves) { c.q = sample(c.pts); if (c.q && c.cross) for (const s of c.q.S) { const k = Math.floor(s[0] / 8) * 1e6 + Math.floor(s[1] / 8), a = xg.get(k); if (a) a.push(s); else xg.set(k, [s]); } }
  const cutBy = (s) => { const cx = Math.floor(s[0] / 8), cy = Math.floor(s[1] / 8); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of xg.get((cx + i) * 1e6 + cy + j) || []) if ((o[0] - s[0]) ** 2 + (o[1] - s[1]) ** 2 < 14 && Math.abs(o[2] * s[2] + o[3] * s[3]) < 0.93) return true; return false; };
  for (const c of curves) {
    if (!c.q) continue; const { S, ds } = c.q, n = S.length, put1 = (a, b, cross) => curveLanes.push(add(S.slice(a, b + 1), ds, { curve: c, cross, pf: c.pf, z: c.z }));
    if (!c.cross || c.q.L < 50) { put1(0, n - 1, c.cross); continue; }
    const x = new Uint8Array(n), m = Math.ceil(CLEAR_M / ds); for (let k = 0; k < n; k++) if (cutBy(S[k])) x.fill(1, Math.max(0, k - m), Math.min(n, k + m + 1));
    for (let k = 0; k < n;) { let j = k; while (j < n && !x[j]) j++; if (j > k && (j - k) * ds < 30) x.fill(1, k, j); k = Math.max(j, k + 1); }
    for (let k = 0; k < n - 1;) { let j = k; while (j < n - 1 && x[j + 1] === x[k]) j++; const e = Math.min(n - 1, j + (j < n - 1 ? 1 : 0)); put1(k, e, !!x[k]); if (e >= n - 1) break; k = e; if (x[k] === undefined) break; }
  }
  // which lane carries on into which
  const starts = new Map(), ends = new Map(), key = (x, y) => Math.floor(x / 3) * 1e6 + Math.floor(y / 3);
  const put = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
  for (const l of lanes) { const a = l.S[0], b = l.S[l.S.length - 1]; put(starts, key(a[0], a[1]), l); put(ends, key(b[0], b[1]), l); }
  const meet = (m, q, at) => { const o = [], cx = Math.floor(q[0] / 3), cy = Math.floor(q[1] / 3); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const l of m.get((cx + i) * 1e6 + cy + j) || []) { const p = at ? l.S[l.S.length - 1] : l.S[0]; if ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 < 2.6 && p[2] * q[2] + p[3] * q[3] > 0.8) o.push(l); } return o; };
  for (const l of lanes) { l.next = meet(starts, l.S[l.S.length - 1], false).filter((o) => o !== l); l.prev = meet(ends, l.S[0], true).filter((o) => o !== l); }
  // junction lanes take their zone and country from the roads they join
  for (let pass = 0; pass < 6; pass++) for (const l of curveLanes) { if (l.zone !== undefined) continue; const near2 = l.next.concat(l.prev).filter((o) => o.zone !== undefined); if (!near2.length) continue; l.zone = Math.min(...near2.map((o) => o.zone)); l.country = near2[0].country; l.edges = l.cross ? near2.every((o) => o.edges !== false) : near2.some((o) => o.edges !== false); }
  for (const l of curveLanes) if (l.zone === undefined) { l.zone = 1; l.edges = false; l.bare = true; // only leads round a yard, or onto dirt: not painted
    l.country = C1 || country(l.S[0][0], l.S[0][1]); }

  // ---- what runs beside a point
  const grid = new Map(); for (const l of lanes) for (let i = 0; i < l.S.length; i++) put(grid, Math.floor(l.S[i][0] / G) * 1e6 + Math.floor(l.S[i][1] / G), [l, i]);
  // lanes whose middle passes within r of (x, y): cb(lane, sample, metres to the right of (x, y), same way: cos of the angle)
  const around = (x, y, ux, uy, r, cb) => {
    const cx0 = Math.floor((x - r - 1.5) / G), cx1 = Math.floor((x + r + 1.5) / G), cy0 = Math.floor((y - r - 1.5) / G), cy1 = Math.floor((y + r + 1.5) / G);
    for (let i = cx0; i <= cx1; i++) for (let j = cy0; j <= cy1; j++) for (const [l, k] of grid.get(i * 1e6 + j) || []) {
      const s = l.S[k], dx = s[0] - x, dy = s[1] - y, al = dx * s[2] + dy * s[3]; if (Math.abs(al) > l.ds * 0.5 + 0.15) continue; // this sample's own stretch of the lane
      const px = dx - al * s[2], py = dy - al * s[3], lat = -px * uy + py * ux; if (Math.abs(lat) > r || px * px + py * py > r * r) continue;
      cb(l, k, lat, s[2] * ux + s[3] * uy);
    }
  };
  // for every sample of a lane: the lane to its right going the same way (ok), or why there's none (apart: it leaves /
  // hasn't joined yet; join: the two run into one)
  const OK = 1, APART = 2, JOIN = 3, NONE = 0;
  for (const l of lanes) {
    l.st = new Uint8Array(l.S.length); l.rl = new Float32Array(l.S.length);
    for (let k = 0; k < l.S.length; k++) { const [x, y, ux, uy] = l.S[k]; let ok = 0, jn = 0, ap = 0;
      around(x, y, ux, uy, 9.5, (o, _k, lat, dot) => { if (o === l || dot < 0.94 || o.cross !== l.cross) return; if (lat > 3.9 && lat < 5.0) { if (!ok || Math.abs(lat - W) < Math.abs(ok - W)) ok = lat; } else if (lat > 0.7 && lat <= 3.9) jn = lat; else if (lat >= 5.0) ap = lat; });
      l.st[k] = jn ? JOIN : ok ? OK : ap ? APART : NONE; l.rl[k] = ok; }
  }
  // how far on (fwd) or back a pair of lanes stays side by side, and what ends it. 'cross': a junction with lights or signs
  const memo = new Map();
  const runFrom = (l, fwd, left) => { // from the lane's start (fwd) or end (back)
    const id = l.id * 2 + (fwd ? 1 : 0); if (memo.has(id)) return memo.get(id); memo.set(id, { d: 0, why: 0 });
    const n = l.S.length; let r = null; if (l.cross) r = { d: 0, why: 9 };
    for (let i = 0; i < n && !r; i++) { const k = fwd ? i : n - 1 - i; if (l.st[k] !== OK) r = { d: i * l.ds, why: l.st[k] }; }
    if (!r) { r = left - l.len <= 0 ? { d: l.len, why: 0 } : beyond(l, fwd, left - l.len); r = { d: l.len + r.d, why: r.why }; }
    memo.set(id, r); return r;
  };
  const beyond = (l, fwd, left) => { let b = null; for (const o of fwd ? l.next : l.prev) { const r = runFrom(o, fwd, left); if (r.why === 9) return r; if (!b || r.d > b.d) b = r; } return b || { d: 0, why: 0 }; };
  // how far to the next junction with lights or signs, along a lane
  const xm = new Map(); const toCross = (l, fwd, left) => { const id = l.id * 2 + (fwd ? 1 : 0); if (l.cross) return 0; if (xm.has(id)) return xm.get(id); xm.set(id, 1e9); let b = 1e9; if (left > l.len || true) for (const o of fwd ? l.next : l.prev) { const r = o.cross ? 0 : left > o.len ? o.len + toCross(o, fwd, left - o.len) : 1e9; if (r < b) b = r; } xm.set(id, b); return b; };

  // ---- output: a line of points, cut to the tile and to the bridges
  const out = [], decks = (own.g || []).map(([, , enc, left, right, fl], i) => { const p = smoothLine(dec(enc, X0, Y0)), n = Math.max(1, left + right), q = p.length >= 4 && left >= 0 && right >= 0 ? sample(p) : null; return q && { i, p, q, left, right, both: !!((fl || 0) & 512), lo: left && right ? -left * W - 3 : (-n * W) / 2 - 3, hi: left && right ? right * W + 3 : (n * W) / 2 + 3 }; }).filter(Boolean);
  const dg = new Map(); for (const d of decks) for (const s of d.q.S) put(dg, Math.floor(s[0] / 25) * 1e6 + Math.floor(s[1] / 25), [d, s]);
  const deckAt = (x, y, ux, uy) => { if (!decks.length) return -1; const cx = Math.floor(x / 25), cy = Math.floor(y / 25); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [d, s] of dg.get((cx + i) * 1e6 + cy + j) || []) { const dx = x - s[0], dy = y - s[1]; if (Math.abs(dx * s[2] + dy * s[3]) > 1.2 || Math.abs(s[2] * ux + s[3] * uy) < 0.94) continue; const lat = -dx * s[3] + dy * s[2]; if (lat > d.lo && lat < d.hi) return d.i; } return -1; };
  const enc = (P) => { // straight stretches to their ends (3 cm)
    const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1; const st = [[0, P.length - 1]];
    while (st.length) { const [a, b] = st.pop(), dx = P[b][0] - P[a][0], dy = P[b][1] - P[a][1], L = Math.hypot(dx, dy) || 1; let m = 0.04, mi = -1; for (let i = a + 1; i < b; i++) { const e = Math.abs((P[i][0] - P[a][0]) * dy - (P[i][1] - P[a][1]) * dx) / L; if (e > m) { m = e; mi = i; } } if (mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
    const o = []; let px = 0, py = 0; for (let i = 0; i < P.length; i++) { if (!keep[i]) continue; const x = Math.round((P[i][0] - X0) * 10), y = Math.round((P[i][1] - Y0) * 10); if (o.length && x === px && y === py) continue; o.push(x - px, y - py); px = x; py = y; } return o.length >= 4 ? o : null; };
  const inTile = (p) => p[0] >= X0 - 0.01 && p[0] <= X0 + size + 0.01 && p[1] >= Y0 - 0.01 && p[1] <= Y0 + size + 0.01;
  const raw = []; // the lines as they come; settle() below sorts out where they meet
  // P: [x, y, type, ux, uy] ...; a change of type or bridge starts a new line at the same point
  const emit = (P, zone, cc, min = 1.5, noDeck = false) => {
    let cur = null; const close = () => { if (cur && cur.P.length > 1) { let L = 0; for (let i = 1; i < cur.P.length; i++) L += Math.hypot(cur.P[i][0] - cur.P[i - 1][0], cur.P[i][1] - cur.P[i - 1][1]); if (L >= min || cur.cut) raw.push({ t: cur.t, zone, cc, b: cur.b, P: cur.P.map((q) => [q[0], q[1]]), L }); } cur = null; };
    for (const p of P) {
      if (!p || !p[2]) { close(); continue; }
      const b = noDeck ? -1 : deckAt(p[0], p[1], p[3], p[4]), inn = inTile(p);
      if (cur && (cur.t !== p[2] || cur.b !== b)) { cur.P.push(p); const last = p; close(); if (inn) cur = { t: p[2], b, P: [last] }; continue; }
      if (!inn) { if (cur) { cur.P.push(p); cur.cut = true; } close(); continue; }
      if (cur) cur.P.push(p); else cur = { t: p[2], b, P: [p] };
    }
    close();
  };
  // already painted here, the same way? (lanes that lie on top of each other at a fork)
  const pg = new Map(), painted = (x, y, ux, uy, id) => { const cx = Math.floor(x / 3), cy = Math.floor(y / 3); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of pg.get((cx + i) * 1e6 + cy + j) || []) if (q[4] !== id && Math.abs((q[0] - x) * ux + (q[1] - y) * uy) < 1.05 && Math.abs(q[2] * ux + q[3] * uy) > 0.9 && Math.abs((q[0] - x) * uy - (q[1] - y) * ux) < 1.1) return true; return false; }, paint = (x, y, ux, uy, id) => put(pg, Math.floor(x / 3) * 1e6 + Math.floor(y / 3), [x, y, ux, uy, id]);
  // a line that stops because another one is already there runs on to it, so no gap is left between the two
  const tails = [], touch = (P) => { const o = P.map((p, i) => (!p || !p.dup ? p : (P[i - 1] && !P[i - 1].dup) ? Object.assign([p[0], p[1], P[i - 1][2], p[3], p[4]], { e: 1 }) : (P[i + 1] && !P[i + 1].dup) ? Object.assign([p[0], p[1], P[i + 1][2], p[3], p[4]], { e: 1 }) : null)); return o; };
  const ended = (P, zone, cc) => { const run = (i, s) => { let L = 0; for (; P[i + s]; i += s) L += Math.hypot(P[i + s][0] - P[i][0], P[i + s][1] - P[i][1]); return L; }; for (let i = 0; i < P.length; i++) { const p = P[i]; if (!p || p.e || ((!P[i - 1] || !P[i + 1]) && run(i, 1) + run(i, -1) < 16)) continue; if (!P[i - 1]) tails.push([p[0], p[1], -p[3], -p[4], p[2], zone, cc]); if (!P[i + 1]) tails.push([p[0], p[1], p[3], p[4], p[2], zone, cc]); } return P; };
  const tips = []; // the points of the Vs between a ramp and the road
  const inNear = (p) => p[0] > near[0] && p[0] < near[2] && p[1] > near[1] && p[1] < near[3];

  // ---- centre lines of two-way roads
  let pid = 0;
  for (const r of roads) {
    if (r.dead || r.plain || r.ink & 256 || !r.left || !r.right || !r.c.S.some(inNear)) continue;
    const S = r.c.S, n = S.length, ds = r.c.ds, us = r.country === 'US', two = r.left + r.right === 2, A = r.lanesR[0], B = r.lanesL[0], lh = LEFT_HAND.has(r.country);
    const O = r.off / 2, id = ++pid;
    if (r.off > 0.6) { // a turn lane or a median: a line each side of it
      if (r.off > 5) continue; // a wide median: each side has its own edge line
      const turn = r.gap === 2;
      for (const s of [-1, 1]) for (const [d, t] of turn ? [[O - 0.1, 'TO'], [O - 0.55, 'TI']] : [[O - 0.1, 'EL']]) emit(S.map(([x, y, ux, uy]) => { const px = x - uy * d * s, py = y + ux * d * s; paint(px, py, ux, uy, id); return [px, py, t, ux, uy]; }), r.zone, r.country);
      continue;
    }
    // where passing isn't allowed: near junctions, in bends, on four or more lanes, and in US towns
    const e1 = lh ? toCross(B, true, 400) : toCross(A, true, 400), e0 = lh ? toCross(A, true, 400) : toCross(B, true, 400), lim = r.zone === 2 ? NOPASS_TOWN_M : NOPASS_M, pass = new Uint8Array(n);
    const w = Math.max(1, Math.round(40 / ds));
    if (two && !(us && r.zone === 2)) for (let k = 0; k < n; k++) { const a = S[Math.max(0, k - w)], b = S[Math.min(n - 1, k + w)], span = (Math.min(n - 1, k + w) - Math.max(0, k - w)) * ds, ang = Math.abs(Math.atan2(a[2] * b[3] - a[3] * b[2], a[2] * b[2] + a[3] * b[3])); if ((r.zone === 2 || ang < span / CURVE_R) && k * ds + e0 > lim && (n - 1 - k) * ds + e1 > lim) pass[k] = 1; }
    for (const v of [1, 0]) for (let k = 0; k < n;) { let j = k; while (j < n && pass[j] === pass[k]) j++; if (pass[k] === v && k > 0 && j < n && (j - k) * ds < MIN_ZONE_M) pass.fill(1 - v, k, j); k = j; } // no short bits of either
    if (r.ink & 112) pass.fill(r.ink & 16 ? 1 : 0); // the game says how this road is painted
    const solid = two && !(r.ink & 64) ? 'CS' : 'CD';
    emit(S.map(([x, y, ux, uy], k) => { paint(x, y, ux, uy, id); return [x, y, pass[k] ? 'C' : solid, ux, uy]; }), r.zone, r.country);
  }
  // ---- lane lines: on the right of every lane that has one beside it going the same way
  const order = lanes.filter((l) => !l.cross && !l.bare && l.S.some(inNear)).sort((a, b) => (b.road ? 1e6 : 0) + b.len - (a.road ? 1e6 : 0) - a.len);
  for (const l of order) {
    const n = l.S.length, id = ++pid, us = l.country === 'US', F = new Float32Array(n), Fw = new Uint8Array(n), R = new Float32Array(n), Rw = new Uint8Array(n);
    if (!l.st.includes(OK)) continue;
    { let e = beyond(l, true, 300); let d = e.d, w = e.why; for (let k = n - 1; k >= 0; k--) { if (l.st[k] !== OK) { d = 0; w = l.st[k]; } else d += k === n - 1 ? 0 : l.ds; F[k] = d; Fw[k] = w; } }
    { let e = beyond(l, false, 300); let d = e.d, w = e.why; for (let k = 0; k < n; k++) { if (l.st[k] !== OK) { d = 0; w = l.st[k]; } else d += k === 0 ? 0 : l.ds; R[k] = d; Rw[k] = w; } }
    emit(ended(touch(l.S.map(([x, y, ux, uy], k) => {
      if (l.st[k] !== OK) return null; const h = l.rl[k] / 2, px = x - uy * h, py = y + ux * h; if (painted(px, py, ux, uy, id)) return Object.assign([px, py, 'L', ux, uy], { dup: 1 });
      paint(px, py, ux, uy, id);
      let t = 'L';
      if (Fw[k] === 9 && F[k] < STOP_SOLID_M) t = 'LS'; // up to the stop line
      else if (Fw[k] === APART && F[k] < EXIT_SOLID_M) t = 'LS'; // the exit starts: no more changing
      else if (Rw[k] === APART && R[k] < (us ? MERGE_SOLID_M : EXIT_SOLID_M) && !(Fw[k] === JOIN && F[k] < 60)) t = 'LS'; // just joined
      else if (Fw[k] === APART && F[k] < EXIT_DOTS_M) t = 'X';
      else if (Rw[k] === APART && Fw[k] === JOIN && F[k] + R[k] < 450) t = 'X'; // an entry lane that ends
      return [px, py, t, ux, uy];
    })), l.zone, l.country), l.zone, l.country);
    // between opposite ways inside a junction piece without lights or signs
  }
  for (const l of order) {
    if (l.road) continue; const id = ++pid, side = LEFT_HAND.has(l.country) ? 1 : -1;
    emit(touch(l.S.map(([x, y, ux, uy]) => { let b = 0; around(x, y, ux, uy, 5.6, (o, _k, lat, dot) => { if (o === l || dot > -0.94 || o.cross) return; if (lat * side > 3.4 && (!b || lat * side < b)) b = lat * side; }); if (!b) return null; const h = (side * b) / 2, px = x - uy * h, py = y + ux * h; if (painted(px, py, ux, uy, id)) return Object.assign([px, py, 'CS', ux, uy], { dup: 1 }); paint(px, py, ux, uy, id); return [px, py, 'CS', ux, uy]; })), l.zone, l.country);
  }
  // ---- edge lines: the outline of all the lanes
  const toPath = (r) => r.map(([x, y]) => ({ X: Math.round(x * SC), Y: Math.round(y * SC) }));
  const strip = (S, a, b) => { const L = [], R = []; for (const [x, y, ux, uy] of S) { L.push([x - uy * a, y + ux * a]); R.push([x - uy * b, y + ux * b]); } return L.concat(R.reverse()); };
  const polys = [], H = W / 2 + 0.03;
  for (const r of roads) { if (r.dead || r.plain || !r.c.S.some(inNear)) continue; const O = r.off / 2, n = r.left + r.right;
    if (r.left && r.right) { if (r.off > 1.4) polys.push(strip(r.c.S, -O - r.left * W, -O), strip(r.c.S, O, O + r.right * W)); else polys.push(strip(r.c.S, -O - r.left * W, O + r.right * W)); } else polys.push(strip(r.c.S, (-n * W) / 2, (n * W) / 2)); }
  for (const l of curveLanes) if (l.S.some(inNear)) polys.push(strip(l.S, -H, H));
  // along a road with a turn lane or painted median its own lines are there already (above): the outline only carries on
  // from them through the junction, so the two meet end to end
  const gapped = roads.filter((r) => !r.dead && !r.plain && r.left && r.right && r.off > 1.4 && r.off <= 5 && r.c.S.some(inNear)), gg = new Map(); for (const r of gapped) for (const s of r.c.S) put(gg, Math.floor(s[0] / 8) * 1e6 + Math.floor(s[1] / 8), [s, r]);
  const inGap = (x, y) => { const cx = Math.floor(x / 8), cy = Math.floor(y / 8); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [s, r] of gg.get((cx + i) * 1e6 + cy + j) || []) { const dx = x - s[0], dy = y - s[1]; if (Math.abs(dx * s[2] + dy * s[3]) <= r.c.ds / 2 + 0.3 && Math.abs(-dx * s[3] + dy * s[2]) < r.off / 2 + 0.8) return true; } return false; };
  if (polys.length) {
    const union = (P) => { const c = new ClipperLib.Clipper(); c.AddPaths(P, ClipperLib.PolyType.ptSubject, true); const o = new ClipperLib.Paths(); c.Execute(ClipperLib.ClipType.ctUnion, o, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero); return o; };
    const offset = (P, d) => { const co = new ClipperLib.ClipperOffset(2, 0.05 * SC); co.AddPaths(P, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon); const o = new ClipperLib.Paths(); co.Execute(o, d * SC); return o; };
    let sol = union(polys.map(toPath)); sol = offset(offset(sol, 0.6), -0.6); sol = offset(offset(sol, -0.9), 0.9);
    sol = smoothOutline(sol, 1.6);
    for (const ring of sol) {
      const area = ClipperLib.Clipper.Area(ring) / SC / SC; if (Math.abs(area) < 12) continue;
      const P = ring.map((q) => [q.X / SC, q.Y / SC]), n0 = P.length, Q = [];
      for (let i = 0; i < n0; i++) { const a = P[i], b = P[(i + 1) % n0], m = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]))); for (let j = 0; j < m; j++) Q.push([a[0] + ((b[0] - a[0]) * j) / m, a[1] + ((b[1] - a[1]) * j) / m]); }
      const n = Q.length, T = new Array(n);
      const cand = []; for (let i = 0; i < n; i++) { // a sharp point of the outline: the middle of a turn-back
        const a = Q[(i + n - 7) % n], a2 = Q[(i + n - 4) % n], b = Q[(i + 4) % n], b2 = Q[(i + 7) % n], ax = a2[0] - a[0], ay = a2[1] - a[1], bx = b2[0] - b[0], by = b2[1] - b[1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by); if (!la || !lb) continue; const dot = (ax * bx + ay * by) / la / lb; if (dot > -0.7) continue;
        const tx1 = Q[i][0] - (a[0] + b2[0]) / 2, ty1 = Q[i][1] - (a[1] + b2[1]) / 2, l = Math.hypot(tx1, ty1); if (l > 4) cand.push([i, [Q[i][0], Q[i][1], tx1 / l, ty1 / l, l]]);
      }
      for (let i = 0; i < n; i++) {
        const q = Q[i]; if (!inNear(q) || (gg.size && inGap(q[0], q[1]))) continue; const a = Q[(i + n - 1) % n], b = Q[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L; // clipper: solid on the outline's right here (y down)
        let best = null; around(q[0], q[1], ux, uy, 3.4, (o, k, lat, dot) => { if (Math.abs(dot) < 0.85 || Math.abs(lat) < 1.2) return; const e = Math.abs(Math.abs(lat) - W / 2) + (o.cross ? 0.25 : 0); if (!best || e < best.e) best = { e, o, lat, dot }; });
        if (!best || best.e > 1.3) continue;
        const { o, lat, dot } = best, laneRight = (lat > 0) === (dot > 0); // the lane is to the right of the line, going its way: the line is on the lane's left
        const outer = LEFT_HAND.has(o.country) ? laneRight : !laneRight; let t = outer ? 'ER' : 'EL';
        if (o.edges === false) continue;
        if (o.cross) { if (!outer) t = area < 0 && -area > 60 ? 'EL' : null; else if (area < 0 && -area < 400) t = null; } // inside a junction: only round its corners
        if (!t) continue;
        if (t === 'EL') { let g = false; const s = dot > 0 ? 1 : -1; around(q[0], q[1], ux * s, uy * s, 11, (o2, _k, l2, d2) => { if (o2 !== o && d2 > 0.8 && (LEFT_HAND.has(o.country) ? l2 > 2 : l2 < -2)) g = true; }); if (g) t = 'G'; }
        T[i] = [q[0], q[1], t, ux, uy, o];
      }
      for (const [i, q] of cand) { const a = T[(i + n - 8) % n], b = T[(i + 8) % n]; if (a && b && a[2] !== 'EL' && b[2] !== 'EL') tips.push(q); } // between a ramp and the road: white both sides (not the start of a turn lane)
      // short gaps and flickers along the way closed up, then one line per stretch; it starts where the ring has a break
      let s0 = 0; for (let i = 0; i < n; i++) if (!T[i]) { s0 = i; break; }
      const V = []; for (let i = 0; i <= n; i++) V.push(T[(s0 + i) % n] || null);
      for (let i = 1; i < V.length; i++) if (!V[i]) { let j = i; while (j < V.length && !V[j]) j++; if (j < V.length && V[i - 1] && j - i <= 4) for (let k = i; k < j; k++) { const q = Q[(s0 + k) % n]; V[k] = [q[0], q[1], V[i - 1][2], V[i - 1][3], V[i - 1][4], V[i - 1][5]]; } i = j; }
      for (let i = 0; i < V.length;) { if (!V[i]) { i++; continue; } let j = i; while (j < V.length && V[j] && V[j][2] === V[i][2]) j++; if (j - i < 6 && i > 0 && V[i - 1]) for (let k = i; k < j; k++) V[k][2] = V[i - 1][2]; i = j; }
      for (let i = 0; i < V.length;) { if (!V[i]) { i++; continue; } const z = V[i][5].zone, c = V[i][5].country; let j = i; while (j < V.length && V[j] && V[j][5].zone === z && V[j][5].country === c) j++; emit(V.slice(i, Math.min(V.length, j + 1)).filter(Boolean).map((v) => { const b = deckAt(v[0], v[1], v[3], v[4]); return b >= 0 ? null : v; }), z, c, 5); i = j; }
    }
  }
  // the solid line beside a ramp starts right at the point of its V: one long line from the two edges
  const joined = new Map(); // one line per V: the straightest, nearest one
  for (const [x, y, ux, uy, t, zone, cc] of tails) {
    if (t !== 'LS' && t !== 'X' && t !== 'L') continue;
    for (const q of tips) { const dx = q[0] - x, dy = q[1] - y, al = dx * ux + dy * uy, d = Math.hypot(dx, dy); if (d > 25 || d < 0.5 || al < 0.95 * d || q[2] * ux + q[3] * uy > -0.8) continue; const w = d + Math.sqrt(Math.max(0, d * d - al * al)) * 4, o = joined.get(q); if (!o || w < o.w) joined.set(q, { w, x, y, ux, uy, zone, cc }); }
  }
  for (const [q, o] of joined) { const n0 = raw.length; emit([[o.x, o.y, 'LS', o.ux, o.uy], [q[0], q[1], 'LS', o.ux, o.uy]], o.zone, o.cc, 0.3); for (let i = n0; i < raw.length; i++) raw[i].tip = true; }
  // on a bridge the edges come from the bridge itself: the outline is lost where it crosses another road
  for (const d of decks) {
    const two = d.left && d.right, n = d.left + d.right, mid = d.q.S[d.q.S.length >> 1], cc = C1 || country(mid[0], mid[1]), lh = LEFT_HAND.has(cc), rd = roads.find((r) => !r.dead && r.left === d.left && r.right === d.right && r.c.S.some((s) => (s[0] - mid[0]) ** 2 + (s[1] - mid[1]) ** 2 < 6 && Math.abs(s[2] * mid[2] + s[3] * mid[3]) > 0.98)); if (rd && rd.plain) continue; const O = rd ? rd.off / 2 : 0;
    const zone = own.g[d.i][0] === 0 ? 0 : rd ? rd.zone : 1; if (rd && !rd.edges) continue;
    const sides = d.both ? [[(n * W) / 2, 'ER', 1], [(-n * W) / 2, 'ER', -1]] : two ? [[O + d.right * W, 'ER', 1], [-O - d.left * W, 'ER', -1]].concat(O > 2.5 ? [[O, 'EL', -1], [-O, 'EL', 1]] : []) : [[(n * W) / 2, d.right ? (lh ? 'EL' : 'ER') : lh ? 'ER' : 'EL', 1], [(-n * W) / 2, d.right ? (lh ? 'ER' : 'EL') : lh ? 'EL' : 'ER', -1]];
    for (const [o, t, s] of sides) emit(d.q.S.map(([x, y, ux, uy]) => { const px = x - uy * o, py = y + ux * o; let b = false; around(px, py, ux, uy, 2.9, (l, _k, lat, dot) => { if (lat * s > 0.8 && Math.abs(dot) > 0.94 && l.road !== rd) b = true; }); return b ? null : [px, py, t, ux, uy]; }), zone, cc);
  }
  // ---- stop lines: across the lanes coming up to a junction with lights, or to a stop sign
  for (const r of roads) {
    if (r.dead || r.plain) continue;
    for (const L of [r.lanesR, r.lanesL]) {
      const go = L.filter((l) => l.next.some((o) => o.cross)); if (!go.length) continue; const e = go[0].S[go[0].S.length - 1]; if (!inTile(e)) continue;
      const lit = signs.some((s) => (s.light ? (s.x - e[0]) ** 2 + (s.y - e[1]) ** 2 < 45 * 45 : (s.x - e[0]) ** 2 + (s.y - e[1]) ** 2 < 14 * 14)); if (!lit) continue;
      let a = Infinity, b = -Infinity; for (const l of L) { const q = l.S[l.S.length - 1], lat = -(q[0] - e[0]) * e[3] + (q[1] - e[1]) * e[2]; a = Math.min(a, lat); b = Math.max(b, lat); } a -= W / 2 - 0.25; b += W / 2 - 0.25;
      const x = e[0] - e[2] * 0.6, y = e[1] - e[3] * 0.6, P = [[x - e[3] * a, y + e[2] * a], [x - e[3] * b, y + e[2] * b]], q = enc(P); if (q) out.push(['S', r.zone, r.country, -1, q]);
    }
  }
  // ---- arrows in the lanes that lead up to a junction (2.18.0): where each may go, from the game's own lanes. One near
  // the stop line and more further back while the lane is still the same one, as the rules have it. In the US only lanes
  // you can or must turn from get one; elsewhere every lane of such an approach.
  const us = game === 'ats', seenA = new Set();
  for (const w of turns) {
    let ch = w.chars.replace(/[dD]/g, ''); if (!ch) ch = w.chars; if (us && ch === 'T') continue;
    const ux = Math.cos(w.h), uy = Math.sin(w.h), k0 = `${Math.round(w.x)},${Math.round(w.y)}`; if (seenA.has(k0)) continue; seenA.add(k0);
    let l = null; for (const o of lanes) { if (o.cross || o.bare) continue; const e = o.S[o.S.length - 1]; if ((e[0] - w.x) ** 2 + (e[1] - w.y) ** 2 < 2 && e[2] * ux + e[3] * uy > 0.9 && (!l || o.road)) l = o; }
    if (!l) continue;
    let want = w.lit ? 7 : 12, back = 0, n = 0; const gap = w.lit ? 28 : 60, max = w.lit ? 75 : 135;
    for (let hop = 0; l && hop < 6 && n < 3; hop++) {
      for (let k = l.S.length - 1; k >= 0 && n < 3; k--) { const at0 = back + (l.S.length - 1 - k) * l.ds; if (at0 > max) break; if (at0 < want) continue; if (k < 3 && n) break; const q = l.S[k]; want = at0 + gap; n++;
        if (inTile(q)) out.push([`A${ch}`, l.zone, l.country, deckAt(q[0], q[1], q[2], q[3]), [Math.round((q[0] - X0) * 10), Math.round((q[1] - Y0) * 10), Math.round(Math.atan2(q[3], q[2]) * 180 / Math.PI)]]); }
      back += l.len; const pv = l.prev.filter((o) => !o.cross && !o.bare); l = pv.length === 1 && pv[0].next.length === 1 ? pv[0] : null; // the lane before it, while it only leads here
    }
  }
  for (const l of settle(raw)) { const e = enc(l.P); if (e) out.push([l.t, l.zone, l.cc, l.b, e]); }
  return out.length ? { v: MARKINGS_VERSION, l: out } : null;
}

// Where lines meet: pieces of one line are joined end to end (so its dashes don't start afresh at every road piece), and
// no line runs over or across another. Edge lines stay, then centre lines, then lane lines; of two alike the longer one.
// The other one stops there, and what's left of it is dropped where it's only a scrap.
const RANK = { ER: 0, EL: 0, G: 0, CS: 1, CD: 1, C: 1, TO: 1, TI: 2, LS: 3, L: 4, X: 4 };
export function settle(raw) {
  const len = (P) => { let L = 0; for (let i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return L; };
  const dirOf = (P, end) => { const n = P.length; let a = end ? n - 1 : 0, k = a, L = 0; while (L < 2 && (end ? k > 0 : k < n - 1)) { const j = end ? k - 1 : k + 1; L += Math.hypot(P[j][0] - P[k][0], P[j][1] - P[k][1]); k = j; } const dx = P[a][0] - P[k][0], dy = P[a][1] - P[k][1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; }; // out of the line
  // end to end
  const groups = new Map(); for (const l of raw) { const k = `${l.t}|${l.zone}|${l.cc}|${l.b}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l); }
  // a short bit of line that carries on from nothing (a driveway, a gas station entrance) isn't painted
  const ek = new Map(), ends = (l) => [0, 1].map((e) => [...l.P[e ? l.P.length - 1 : 0], ...dirOf(l.P, e)]); for (const l of raw) for (const q of ends(l)) { const k = Math.floor(q[0] / 4) * 1e6 + Math.floor(q[1] / 4); if (!ek.has(k)) ek.set(k, []); ek.get(k).push([l, q]); }
  const goesOn = (l) => ends(l).some((q) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [o, p] of ek.get((Math.floor(q[0] / 4) + i) * 1e6 + Math.floor(q[1] / 4) + j) || []) if (o !== l && Math.hypot(p[0] - q[0], p[1] - q[1]) < 3.6 && p[2] * q[2] + p[3] * q[3] < -0.9) return true; return false; });
  for (const [k, g] of groups) groups.set(k, g.filter((l) => l.L > 16 || l.tip || goesOn(l)));
  const all = [];
  for (const g of groups.values()) {
    const E = new Map(), key = (q, i = 0, j = 0) => (Math.floor(q[0] / 3.3) + i) * 1e6 + Math.floor(q[1] / 3.3) + j, add = (l) => { for (const e of [0, 1]) { const q = l.P[e ? l.P.length - 1 : 0], k = key(q); if (!E.has(k)) E.set(k, []); E.get(k).push([l, e]); } }, gone = new Set();
    g.sort((a, b) => b.L - a.L); g.forEach(add);
    for (const l of g) {
      if (gone.has(l)) continue;
      for (const end of [1, 0]) for (let guard = 0; guard < 500; guard++) {
        const q = l.P[end ? l.P.length - 1 : 0], d = dirOf(l.P, end); let b = null;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [o, e] of E.get(key(q, i, j)) || []) { if (o === l || gone.has(o)) continue; const p = o.P[e ? o.P.length - 1 : 0], r = Math.hypot(p[0] - q[0], p[1] - q[1]), f = dirOf(o.P, e); if (r > 3.2 || f[0] * d[0] + f[1] * d[1] > -0.95 || (r > 0.3 && Math.abs((p[0] - q[0]) * d[1] - (p[1] - q[1]) * d[0]) > 0.6)) continue; if (!b || r < b.r) b = { r, o, e }; }
        if (!b) break; gone.add(b.o); const R = b.e ? b.o.P.slice().reverse() : b.o.P.slice(); // R starts where l ends
        // drop points that step back over the join
        while (R.length > 2 && (R[0][0] - q[0]) * d[0] + (R[0][1] - q[1]) * d[1] < 0.05) R.shift();
        l.P = end ? l.P.concat(R) : R.reverse().concat(l.P); l.joined = true; const k = key(l.P[end ? l.P.length - 1 : 0]); if (!E.has(k)) E.set(k, []); E.get(k).push([l, end]);
      }
      l.L = len(l.P); all.push(l);
    }
  }
  // who gives way
  all.sort((a, b) => RANK[a.t] - RANK[b.t] || b.L - a.L);
  const grid = new Map(), out = [], cell = (x, y) => Math.floor(x / 2) * 1e6 + Math.floor(y / 2);
  for (const l of all) {
    const S = []; for (let i = 1; i < l.P.length; i++) { const a = l.P[i - 1], b = l.P[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < 0.02) continue; const m = Math.max(1, Math.ceil(d)); for (let k = i === 1 ? 0 : 1; k <= m; k++) S.push([a[0] + ((b[0] - a[0]) * k) / m, a[1] + ((b[1] - a[1]) * k) / m, (b[0] - a[0]) / d, (b[1] - a[1]) / d]); }
    if (S.length < 2) continue; const n = S.length, bad = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const [x, y, ux, uy] = S[i], cx = Math.floor(x / 2), cy = Math.floor(y / 2);
      for (let a = -1; a <= 1 && !bad[i]; a++) for (let b = -1; b <= 1 && !bad[i]; b++) for (const q of grid.get((cx + a) * 1e6 + cy + b) || []) {
        if (q[4] !== l.b || (l.t === 'TI' && q[5] === 'TO')) continue; const dx = q[0] - x, dy = q[1] - y, al = Math.abs(dx * ux + dy * uy), lat = Math.abs(dx * uy - dy * ux), dot = Math.abs(q[2] * ux + q[3] * uy);
        if (dot > 0.95 ? al < 0.6 && lat < (RANK[l.t] > 2 && RANK[q[5]] > 2 ? 2.4 : 1.1) : dx * dx + dy * dy < 0.75) { bad[i] = dot > 0.95 ? 1 : 2; break; }
      } }
    // across another line: it stops a little short of it, both sides
    if (bad.includes(2)) { const b0 = bad.slice(); for (let i = 0; i < n; i++) if (b0[i] === 2) for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) if (!bad[k]) bad[k] = 3; }
    for (let i = 0; i < n;) {
      if (bad[i]) { i++; continue; } let j = i; while (j < n - 1 && !bad[j + 1]) j++;
      const cut = (i > 0) || (j < n - 1), a = i > 0 && bad[i - 1] === 1 ? i - 1 : i, b = j < n - 1 && bad[j + 1] === 1 ? j + 1 : j, L = b - a; // touches the line it gives way to
      if (!cut || L >= 14 || (l.tip && L >= 2)) { const P = S.slice(a, b + 1); out.push({ ...l, P }); for (let k = a; k <= b; k++) { const c = cell(S[k][0], S[k][1]); let v = grid.get(c); if (!v) grid.set(c, (v = [])); v.push([...S[k], l.b, l.t]); } }
      i = j + 1;
    }
  }
  return out;
}

// ---- a whole map folder (run by build-mapdata.mjs, or: node tools/markings.mjs <map folder> [--tiles x_y,...])
export function addMarkings(dir, log = console.log, only = null) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')), L0 = meta.levels[0], size = L0.size, file = (k) => path.join(dir, 'tiles', 'L0', `${k}.json.gz`);
  if (!meta.exactRoads) { log('painted lines: this map is from an older build, left as it is'); return; }
  const have = new Set(L0.tiles.filter((k) => fs.existsSync(file(k)))), cache = new Map();
  const getTile = (x, y) => { const k = `${x}_${y}`; if (!have.has(k)) return null; if (!cache.has(k)) { cache.set(k, JSON.parse(zlib.gunzipSync(fs.readFileSync(file(k))))); if (cache.size > 800) cache.delete(cache.keys().next().value); } return cache.get(k); };
  const keys = (only || [...have]).filter((k) => have.has(k)).sort((a, b) => { const [ax, ay] = a.split('_').map(Number), [bx, by] = b.split('_').map(Number); return ay - by || ax - bx; });
  log(`painted lines: ${keys.length} tiles`); const t0 = Date.now(), out = new Map(); let n = 0;
  for (const k of keys) { const [x, y] = k.split('_').map(Number); try { out.set(k, tileMarkings(getTile, x, y, size, meta.game || 'ats')); } catch (e) { log(`painted lines ${k}: skipped (${e.message})`); } if (++n % 200 === 0) log(`  painted lines: ${n} / ${keys.length} tiles`); }
  for (const [k, m] of out) { const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(file(k)))); if (m) d.m = m; else delete d.m; fs.writeFileSync(file(k), zlib.gzipSync(JSON.stringify(d), { level: 9 })); }
  meta.version = Math.max(meta.version || 0, 18); if (!only) meta.markings = MARKINGS_VERSION; fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
  log(`painted lines: ${keys.length} tiles in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const dir = process.argv[2]; if (!dir) { console.log('usage: node tools/markings.mjs <map folder> [--tiles x_y,x_y,...]'); process.exit(1); }
  const ti = process.argv.indexOf('--tiles'); addMarkings(dir, console.log, ti > 0 ? process.argv[ti + 1].split(',') : null);
}
