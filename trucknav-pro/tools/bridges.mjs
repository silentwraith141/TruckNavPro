// Finds bridges and overpasses from heights that are already in the unpacker's output:
//  - every road point's height (the parser's nodes: x, y = map position, z = height in metres)
//  - ground heights (the parser's "elevation" points: terrain, buildings, fences and trees; road points removed)
// A stretch of road counts as a bridge when
//  - it passes over another road, or over the lanes inside a junction piece, that is clearly lower (an overpass), or
//  - the ground all around it is clearly lower and nothing nearby is at road height (a bridge over water or a valley).
// Used by build-mapdata.mjs; tested by tests/bridges.test.mjs.

const STEP = 10;        // road sample spacing (m)
const CELL = 32;        // grid size for lookups (m)
const OVER_R = 8;       // another road this close (m) ...
const OVER_DH = 4.5;    // ... and at least this much lower (m) = we pass over it
const OVER_ANGLE = 0.94; // |cos| below this = the other road really crosses (not a parallel lane)
const GCELL = 16;       // ground is summed up per 16 m square (lowest, highest, how many points)...
const GROUND_R = 2;     // ... and the squares up to 2 away (about 40 m) are looked at
const GROUND_HIGH = 3;  // any ground point higher than road height minus this = not a bridge (hillside, cut)
const GROUND_LOW = 6;   // ground points at least this much lower count as "under the bridge"
const GROUND_MIN = 3;   // how many low ground points are needed
const GROW = 2;         // a bridge stretch grows by this many samples each way (covers the road underneath)
const MATCH_R = 14;     // a drawn road line finds its road samples within this distance (divided roads are offset)
const MIN_RUN = 12;     // shortest bridge piece drawn (m)

const key = (cx, cy) => cx * 65536 + cy;

// grid of road points kept in typed arrays: cell -> [start, end) in a sorted index
function makeGrid(xs, ys, n) {
  const cells = new Float64Array(n), order = new Uint32Array(n);
  for (let i = 0; i < n; i++) { cells[i] = key(Math.floor(xs[i] / CELL), Math.floor(ys[i] / CELL)); order[i] = i; }
  order.sort((a, b) => cells[a] - cells[b]);
  const span = new Map();
  for (let j = 0; j < n;) { const k = cells[order[j]]; let e = j; while (e < n && cells[order[e]] === k) e++; span.set(k, [j, e]); j = e; }
  return {
    near(x, y, r, fn) {
      const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL), y0 = Math.floor((y - r) / CELL), y1 = Math.floor((y + r) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
        const s = span.get(key(cx, cy)); if (!s) continue;
        for (let j = s[0]; j < s[1]; j++) fn(order[j]);
      }
    },
    has(cx, cy) { return span.has(key(cx, cy)); },
  };
}

// roads: [{ startNodeUid, endNodeUid, hidden }], nodes: Map(uid string -> { x, y, z, rotation }), elevation: [[x, y, z]]
// lanes (2.15): lane curves inside junction pieces, [{ pts: [x, y, x, y, ...], z: [height per point] }]. A road passing
// over the middle of a junction (no road ends there) is only found with these: the old check only saw roads.
// They are only ever the thing underneath; they are never drawn as bridges themselves.
export function makeBridgeFinder({ roads, nodes, elevation, lanes = [], log = () => {} }) {
  // ---- road samples along each road piece (same curve shape as the unpacker draws)
  const X = [], Y = [], H = [], DX = [], DY = [], ITEM = [];
  let item = 0;
  for (const r of roads) {
    if (r.hidden) continue;
    const a = nodes.get(String(r.startNodeUid)), b = nodes.get(String(r.endNodeUid));
    if (!a || !b || !Number.isFinite(a.z) || !Number.isFinite(b.z)) continue;
    item++;
    const d = Math.hypot(b.x - a.x, b.y - a.y); if (d < 0.5) continue;
    const steps = Math.max(1, Math.ceil(d / STEP));
    const m0x = Math.cos(a.rotation || 0) * d, m0y = Math.sin(a.rotation || 0) * d, m1x = Math.cos(b.rotation || 0) * d, m1y = Math.sin(b.rotation || 0) * d;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      const x = h00 * a.x + h10 * m0x + h01 * b.x + h11 * m1x, y = h00 * a.y + h10 * m0y + h01 * b.y + h11 * m1y;
      // direction = derivative of the curve
      const d00 = 6 * t2 - 6 * t, d10 = 3 * t2 - 4 * t + 1, d01 = -6 * t2 + 6 * t, d11 = 3 * t2 - 2 * t;
      let dx = d00 * a.x + d10 * m0x + d01 * b.x + d11 * m1x, dy = d00 * a.y + d10 * m0y + d01 * b.y + d11 * m1y;
      const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
      X.push(x); Y.push(y); H.push(a.z + (b.z - a.z) * t); DX.push(dx); DY.push(dy); ITEM.push(item);
    }
  }
  const nRoad = X.length; // samples from here on are junction lanes
  for (const ln of lanes) {
    const p = ln.pts, z = ln.z; if (!p || p.length < 4) continue;
    item++;
    for (let i = 0; i + 1 < p.length; i += 2) {
      const k = i / 2, j = i + 2 < p.length ? i : i - 2; // direction from this segment (last point: the one before)
      let dx = p[j + 2] - p[j], dy = p[j + 3] - p[j + 1]; const L = Math.hypot(dx, dy); if (!L || !Number.isFinite(z[k])) continue;
      dx /= L; dy /= L;
      X.push(p[i]); Y.push(p[i + 1]); H.push(z[k]); DX.push(dx); DY.push(dy); ITEM.push(item);
    }
  }
  const n = X.length;
  const xs = Float64Array.from(X), ys = Float64Array.from(Y), hs = Float32Array.from(H), dxs = Float32Array.from(DX), dys = Float32Array.from(DY), items = Uint32Array.from(ITEM);
  X.length = Y.length = H.length = DX.length = DY.length = ITEM.length = 0;
  const roadGrid = makeGrid(xs, ys, n);

  // ---- ground points: the elevation list without the road/prefab points in it
  const roadKeys = new Set(); for (const nd of nodes.values()) roadKeys.add(`${Math.round(nd.x)}_${Math.round(nd.y)}_${Math.round(nd.z)}`);
  const ground = new Map(); let gn = 0; // square -> [points, lowest, highest]
  for (const p of elevation || []) {
    if (roadKeys.has(`${p[0]}_${p[1]}_${p[2]}`)) continue;
    const k = key(Math.floor(p[0] / GCELL), Math.floor(p[1] / GCELL)), c = ground.get(k); gn++;
    if (c) { c[0]++; if (p[2] < c[1]) c[1] = p[2]; if (p[2] > c[2]) c[2] = p[2]; } else ground.set(k, [1, p[2], p[2]]);
  }
  roadKeys.clear();

  // ---- which samples are on a bridge
  const flag = new Uint8Array(n); // 1 = over a road, 2 = over low ground
  let over = 0, high = 0;
  for (let i = 0; i < nRoad; i++) {
    const x = xs[i], y = ys[i], h = hs[i];
    let isOver = false;
    roadGrid.near(x, y, OVER_R, (j) => {
      if (isOver || items[j] === items[i]) return;
      if (h - hs[j] < OVER_DH) return;
      if (Math.abs(dxs[i] * dxs[j] + dys[i] * dys[j]) > OVER_ANGLE) return;
      if ((xs[j] - x) ** 2 + (ys[j] - y) ** 2 <= OVER_R * OVER_R) isOver = true;
    });
    if (isOver) { flag[i] = 1; over++; continue; }
    if (!gn) continue;
    let low = 0, blocked = false;
    const cx = Math.floor(x / GCELL), cy = Math.floor(y / GCELL);
    for (let i = -GROUND_R; i <= GROUND_R && !blocked; i++) for (let j = -GROUND_R; j <= GROUND_R; j++) {
      if (i * i + j * j > GROUND_R * GROUND_R + 1) continue; // roughly round
      const c = ground.get(key(cx + i, cy + j)); if (!c) continue;
      if (c[2] > h - GROUND_HIGH) { blocked = true; break; }
      if (c[2] <= h - GROUND_LOW) low += c[0]; else if (c[1] <= h - GROUND_LOW) low++;
    }
    if (!blocked && low >= GROUND_MIN) { flag[i] = 2; high++; }
  }
  // grow each bridge stretch a little along its own road (samples of one road piece are in order)
  const grown = flag.slice();
  for (let i = 0; i < nRoad; i++) if (flag[i]) for (let k = -GROW; k <= GROW; k++) { const j = i + k; if (j >= 0 && j < n && items[j] === items[i] && !grown[j]) grown[j] = flag[i]; }
  // cells that hold bridge samples: road lines away from them are skipped quickly
  const hot = new Set(); let total = 0;
  for (let i = 0; i < n; i++) if (grown[i]) { total++; hot.add(key(Math.floor(xs[i] / CELL), Math.floor(ys[i] / CELL))); }
  const stats = { samples: nRoad, laneSamples: n - nRoad, ground: gn, over, high, bridgeSamples: total };
  log(`bridges: ${nRoad} road samples, ${n - nRoad} junction lane samples, ${gn} ground points, ${over} over roads, ${high} over low ground`);

  // nearest road sample running the same way as the drawn line (either direction)
  function match(x, y, ux, uy) {
    let best = -1, bd = MATCH_R * MATCH_R;
    roadGrid.near(x, y, MATCH_R, (j) => {
      if (j >= nRoad) return; // junction lanes: never the drawn road itself
      if (Math.abs(ux * dxs[j] + uy * dys[j]) < 0.9) return;
      const d = (xs[j] - x) ** 2 + (ys[j] - y) ** 2; if (d < bd) { bd = d; best = j; }
    });
    return best;
  }
  const nearHot = (x, y) => { const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (hot.has(key(cx + i, cy + j))) return true; return false; };

  // flat: [x, y, x, y, ...] of one drawn road line -> bridge pieces [{ pts, h }]
  function runs(flat) {
    if (!total || flat.length < 4) return [];
    let any = false; for (let i = 0; i < flat.length && !any; i += 2) if (nearHot(flat[i], flat[i + 1])) any = true;
    if (!any) {
      // long straight pieces: check along them too
      for (let i = 0; i + 3 < flat.length && !any; i += 2) { const L = Math.hypot(flat[i + 2] - flat[i], flat[i + 3] - flat[i + 1]); for (let s = CELL; s < L && !any; s += CELL) { const t = s / L; any = nearHot(flat[i] + (flat[i + 2] - flat[i]) * t, flat[i + 1] + (flat[i + 3] - flat[i + 1]) * t); } }
      if (!any) return [];
    }
    // walk the line every ~4 m
    const P = []; // [x, y, bridge?, h]
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const ax = flat[i], ay = flat[i + 1], bx = flat[i + 2], by = flat[i + 3], L = Math.hypot(bx - ax, by - ay);
      if (!L) continue;
      const ux = (bx - ax) / L, uy = (by - ay) / L, steps = Math.max(1, Math.ceil(L / 4));
      for (let s = 0; s < steps; s++) { const t = s / steps, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, j = match(x, y, ux, uy); P.push([x, y, j >= 0 && grown[j] ? 1 : 0, j >= 0 ? hs[j] : 0]); }
      if (i + 4 >= flat.length - 1) { const j = match(bx, by, ux, uy); P.push([bx, by, j >= 0 && grown[j] ? 1 : 0, j >= 0 ? hs[j] : 0]); }
    }
    const out = [];
    for (let i = 0; i < P.length;) {
      if (!P[i][2]) { i++; continue; }
      let e = i; while (e + 1 < P.length && P[e + 1][2]) e++;
      const a = Math.max(0, i - 1), b = Math.min(P.length - 1, e + 1); // reach just past both ends so the piece covers the joint
      const pts = []; let len = 0, hMax = -Infinity;
      for (let k = a; k <= b; k++) { pts.push(P[k][0], P[k][1]); if (k > a) len += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]); if (P[k][2]) hMax = Math.max(hMax, P[k][3]); }
      if (len >= MIN_RUN) out.push({ pts, h: Math.round(hMax) });
      i = e + 1;
    }
    return out;
  }
  return { runs, stats };
}
