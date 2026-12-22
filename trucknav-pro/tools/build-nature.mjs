#!/usr/bin/env node
// Builds TruckNav Pro's "nature" layer: oceans, lakes, rivers, national parks,
// forested mountain ranges, deserts and wetlands from Natural Earth (public domain,
// naturalearthdata.com), moved into each game's coordinates with the same map
// projection SCS uses. The result ships with the app (nature/<game>/...), so it
// doesn't depend on anyone's game files.
//
// usage: node tools/build-nature.mjs <dir with Natural Earth .geojson files> [outDir]
//        node tools/build-nature.mjs --borders [outDir]   only renew the state lines and country borders

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { toGame } from './projection.mjs';

const BORDERS_ONLY = process.argv[2] === '--borders';
const SRC = process.argv[2];
const OUT = process.argv[3] || path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'nature');
if (!SRC) { console.error('usage: build-nature.mjs <natural-earth-geojson-dir> [outDir]'); process.exit(1); }
const read = (f) => JSON.parse(fs.readFileSync(path.join(SRC, f + '.geojson'), 'utf8')).features;

// kinds (drawn in this order, water last)
const K = { desert: 1, forest: 2, wetland: 3, park: 4, dry: 5, water: 0 };
const ORDER = { 5: 0, 1: 1, 2: 2, 3: 3, 4: 4, 0: 9 }; // drawing order
const DRY = /^(GREAT BASIN|COLORADO PLATEAU|COLUMBIA PLAT\.|Llano Estacado|Edwards Plateau)$/;
const FOREST_PLATEAU = /^(Ozark Plateau|Superior Upland)$/;
const GAMES = {
  ats: { lon: [-170, -55], lat: [12, 62], lakes: ['ne_10m_lakes', 'ne_10m_lakes_north_america'], rivers: ['ne_10m_rivers_lake_centerlines', 'ne_10m_rivers_north_america'] },
  ets2: { lon: [-45, 65], lat: [25, 78], lakes: ['ne_10m_lakes', 'ne_10m_lakes_europe'], rivers: ['ne_10m_rivers_lake_centerlines', 'ne_10m_rivers_europe'] },
};
// N0: used when zoomed in (all detail); N1: country overview
const LEVELS = [{ size: 16000, tol: 4 }, { size: 128000, tol: 70 }];

const t0 = Date.now();
const log = (...m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s]`, ...m);

// ------------------------------------------------------------------ geometry
function simplify(pts, tol, closed) {
  const n = pts.length / 2;
  if (tol <= 0 || n <= (closed ? 4 : 2)) return pts;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]], t2 = tol * tol;
  while (stack.length) {
    const [s, e] = stack.pop();
    const ax = pts[2 * s], ay = pts[2 * s + 1], bx = pts[2 * e], by = pts[2 * e + 1];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let best = -1, bi = -1;
    for (let i = s + 1; i < e; i++) {
      const px = pts[2 * i], py = pts[2 * i + 1];
      let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
      const qx = ax + t * dx - px, qy = ay + t * dy - py, d = qx * qx + qy * qy;
      if (d > best) { best = d; bi = i; }
    }
    if (best > t2) { keep[bi] = 1; stack.push([s, bi], [bi, e]); }
  }
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(pts[2 * i], pts[2 * i + 1]);
  return o;
}
const area = (r) => { let a = 0; for (let i = 0, n = r.length; i < n; i += 2) { const j = (i + 2) % n; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return a / 2; };
const bbox = (r) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i < r.length; i += 2) { if (r[i] < a) a = r[i]; if (r[i] > c) c = r[i]; if (r[i + 1] < b) b = r[i + 1]; if (r[i + 1] > d) d = r[i + 1]; } return [a, b, c, d]; };

// Sutherland–Hodgman against an axis-aligned rectangle (fill only, so the
// zero-width "bridges" it can leave along the edge are invisible).
function clipRing(r, x0, y0, x1, y1) {
  let pts = r;
  const edges = [[(x) => x[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
    [(x) => x[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [(x) => x[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
    [(x) => x[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]]];
  for (const [inside, cut] of edges) {
    const out = [], n = pts.length / 2; if (!n) break;
    for (let i = 0; i < n; i++) {
      const a = [pts[2 * ((i + n - 1) % n)], pts[2 * ((i + n - 1) % n) + 1]], b = [pts[2 * i], pts[2 * i + 1]];
      const ia = inside(a), ib = inside(b);
      if (ib) { if (!ia) out.push(...cut(a, b)); out.push(b[0], b[1]); } else if (ia) out.push(...cut(a, b));
    }
    pts = out;
  }
  return pts.length >= 6 ? pts : null;
}
// Liang–Barsky per segment; returns polyline pieces inside the rectangle
function clipLine(l, x0, y0, x1, y1) {
  const pieces = []; let cur = null;
  for (let i = 0; i + 3 < l.length; i += 2) {
    let ax = l[i], ay = l[i + 1], bx = l[i + 2], by = l[i + 3], t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay; let ok = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / p; if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (!ok) { cur = null; continue; }
    const sx = ax + dx * t0, sy = ay + dy * t0, ex = ax + dx * t1, ey = ay + dy * t1;
    if (!cur || t0 > 0) { cur = [sx, sy]; pieces.push(cur); }
    cur.push(ex, ey);
    if (t1 < 1) cur = null;
  }
  return pieces.filter((p) => p.length >= 4);
}

// ------------------------------------------------------------------ build one game
function build(game) {
  const G = GAMES[game];
  const inBox = (c) => c[0] >= G.lon[0] && c[0] <= G.lon[1] && c[1] >= G.lat[0] && c[1] <= G.lat[1];
  const proj = (ring) => { const o = []; for (const c of ring) { const g = toGame(game, c[0], c[1]); o.push(g[0], g[1]); } return o; };
  const polys = []; // {kind, rings:[flat...]}
  const lines = []; // {w, pts}
  const polysOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
  const linesOf = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
  // clamp lon/lat into the game's box first (huge ocean polygons)
  const clampRing = (ring) => {
    const flat = ring.flatMap((c) => c);
    const c = clipRing(flat, G.lon[0], G.lat[0], G.lon[1], G.lat[1]); if (!c) return null;
    // the box edges become curves after projecting: add points along long edges
    const o = [];
    for (let i = 0; i < c.length; i += 2) {
      const j = (i + 2) % c.length, d = Math.max(Math.abs(c[j] - c[i]), Math.abs(c[j + 1] - c[i + 1])), n = Math.ceil(d / 0.25);
      for (let k = 0; k < n; k++) o.push(c[i] + (c[j] - c[i]) * k / n, c[i + 1] + (c[j + 1] - c[i + 1]) * k / n);
    }
    return o;
  };
  const addPoly = (kind, f) => {
    for (const p of polysOf(f.geometry || {})) {
      if (!p[0].some(inBox)) {
        // may still cover the box (oceans): test the box clip
        const b = bbox(p[0].flat()); if (b[2] < G.lon[0] || b[0] > G.lon[1] || b[3] < G.lat[0] || b[1] > G.lat[1]) continue;
      }
      const rings = [];
      p.forEach((ring, i) => {
        const c = clampRing(ring); if (!c) return;
        const pairs = []; for (let k = 0; k < c.length; k += 2) pairs.push([c[k], c[k + 1]]);
        const g = proj(pairs), a = area(g);
        if (Math.abs(a) < 400) return; // < 20x20 m in game
        // normalise winding: outer rings positive, holes negative (nonzero fill)
        if ((i === 0) !== (a > 0)) { const r = []; for (let k = g.length - 2; k >= 0; k -= 2) r.push(g[k], g[k + 1]); rings.push(r); } else rings.push(g);
      });
      if (rings.length && area(rings[0]) > 0) polys.push({ kind, rings });
    }
  };

  log(game, 'water');
  for (const f of read('ne_10m_ocean')) addPoly(K.water, f);
  for (const name of G.lakes) for (const f of read(name)) addPoly(K.water, f);
  log(game, 'land cover');
  for (const f of read('ne_10m_geography_regions_polys')) {
    const c = f.properties.FEATURECLA;
    const n = f.properties.NAME || '';
    const kind = c === 'Desert' ? K.desert : c === 'Range/mtn' || FOREST_PLATEAU.test(n) ? K.forest : (c === 'Wetlands' || c === 'Delta') ? K.wetland : DRY.test(n) ? K.dry : null;
    if (kind != null) addPoly(kind, f);
  }
  if (game === 'ats') for (const f of read('ne_10m_parks_and_protected_lands_area')) addPoly(K.park, f);
  log(game, 'rivers');
  for (const name of G.rivers) for (const f of read(name)) {
    const pr = f.properties; if (/Lake Centerline/.test(pr.featurecla || '')) continue;
    if (name === 'ne_10m_rivers_lake_centerlines' && /(North America|Europe)/.test(pr.note || '')) continue;
    const w = Math.max(0.15, Number(pr.strokeweig) || 0.2); // 0.15 .. ~2
    for (const l of linesOf(f.geometry || {})) {
      if (!l.some(inBox)) continue;
      lines.push({ w: Math.round(w * 20), intermittent: /Intermittent/.test(pr.featurecla || ''), pts: proj(l) });
    }
  }
  // borders: state / province lines (US, Canada, Mexico for ATS) and country borders, for the zoomed-out map
  const borders = fitted(game);
  log(game, `${polys.length} areas, ${lines.length} rivers, ${borders.length} border lines`);

  // desert/forest polygons are hand-drawn regions: keep them soft, drop tiny ones
  const outDir = path.join(OUT, game);
  fs.rmSync(outDir, { recursive: true, force: true });
  const index = [];
  LEVELS.forEach((lv, li) => {
    const tiles = new Map();
    const tile = (tx, ty) => { const k = `${tx}_${ty}`; let t = tiles.get(k); if (!t) tiles.set(k, (t = { p: [], l: [], b: [] })); return t; };
    const enc = (pts, ox, oy) => { const o = new Array(pts.length); let px = 0, py = 0; for (let i = 0; i < pts.length; i += 2) { const x = Math.round(pts[i] - ox), y = Math.round(pts[i + 1] - oy); o[i] = x - px; o[i + 1] = y - py; px = x; py = y; } return o; };
    for (const pg of polys) {
      const rings = pg.rings.map((r) => simplify(r, lv.tol, true)).filter((r) => r.length >= 6);
      if (!rings.length) continue;
      const [a, b, c, d] = bbox(rings[0]);
      if (lv.tol && Math.max(c - a, d - b) < lv.tol * 2) continue;
      for (let tx = Math.floor(a / lv.size); tx <= Math.floor(c / lv.size); tx++) for (let ty = Math.floor(b / lv.size); ty <= Math.floor(d / lv.size); ty++) {
        const ov = lv.size * 0.002, x0 = tx * lv.size - ov, y0 = ty * lv.size - ov, x1 = (tx + 1) * lv.size + ov, y1 = (ty + 1) * lv.size + ov;
        const parts = [];
        for (const r of rings) { const [ra, rb, rc, rd] = bbox(r); if (rc < x0 || ra > x1 || rd < y0 || rb > y1) continue; const c2 = clipRing(r, x0, y0, x1, y1); if (c2 && Math.abs(area(c2)) > 1) parts.push(enc(c2, tx * lv.size, ty * lv.size)); }
        if (parts.length && area(clipRing(rings[0], x0, y0, x1, y1) || [0, 0, 0, 0, 0, 0]) > 0) tile(tx, ty).p.push([pg.kind, ...parts]);
      }
    }
    for (const ln of lines) {
      if (li === 1 && ln.w < 5) continue; // overview: big rivers only
      const pts = simplify(ln.pts, lv.tol, false);
      const [a, b, c, d] = bbox(pts);
      for (let tx = Math.floor(a / lv.size); tx <= Math.floor(c / lv.size); tx++) for (let ty = Math.floor(b / lv.size); ty <= Math.floor(d / lv.size); ty++) {
        for (const piece of clipLine(pts, tx * lv.size, ty * lv.size, (tx + 1) * lv.size, (ty + 1) * lv.size)) tile(tx, ty).l.push([ln.w | (ln.intermittent ? 128 : 0), enc(piece, tx * lv.size, ty * lv.size)]);
      }
    }
    for (const bd of borders) borderTiles(bd, lv, (tx, ty) => tile(tx, ty).b);
    const dir = path.join(outDir, `N${li}`); fs.mkdirSync(dir, { recursive: true });
    let bytes = 0; const keys = [];
    for (const [k, t] of tiles) {
      t.p.sort((x, y) => ORDER[x[0]] - ORDER[y[0]]); // land cover first, water (0) last
      const buf = zlib.gzipSync(JSON.stringify(t), { level: 9 }); bytes += buf.length;
      fs.writeFileSync(path.join(dir, `${k}.json.gz`), buf); keys.push(k);
    }
    index.push({ size: lv.size, tiles: keys });
    log(game, `N${li}: ${keys.length} tiles, ${(bytes / 1048576).toFixed(2)} MB`);
  });
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({ version: 2, source: 'Natural Earth (public domain)', levels: index }));
}

// the state lines and country borders (2.18.2): the real outlines, moved to where the game has them (tools/borders/fit.py)
function fitted(game) {
  return JSON.parse(fs.readFileSync(new URL(`./borders/${game}.json`, import.meta.url), 'utf8')).lines.map(([kind, , , e]) => { const pts = []; let x = 0, y = 0; for (let i = 0; i < e.length; i += 2) { x += e[i]; y += e[i + 1]; pts.push(x, y); } return { kind, pts }; });
}
function encodeLine(pts, ox, oy) { const o = new Array(pts.length); let px = 0, py = 0; for (let i = 0; i < pts.length; i += 2) { const x = Math.round(pts[i] - ox), y = Math.round(pts[i + 1] - oy); o[i] = x - px; o[i + 1] = y - py; px = x; py = y; } return o; }
function borderTiles(bd, lv, listOf) {
  const pts = simplify(bd.pts, lv.tol, false), [a, b, c, d] = bbox(pts);
  for (let tx = Math.floor(a / lv.size); tx <= Math.floor(c / lv.size); tx++) for (let ty = Math.floor(b / lv.size); ty <= Math.floor(d / lv.size); ty++) {
    for (const piece of clipLine(pts, tx * lv.size, ty * lv.size, (tx + 1) * lv.size, (ty + 1) * lv.size)) listOf(tx, ty).push([bd.kind, encodeLine(piece, tx * lv.size, ty * lv.size)]);
  }
}
// "--borders": only swaps the border lines in the layer that's there (no Natural Earth files needed)
function bordersOnly(game) {
  const outDir = path.join(OUT, game), ix = JSON.parse(fs.readFileSync(path.join(outDir, 'index.json'), 'utf8')), borders = fitted(game);
  LEVELS.forEach((lv, li) => {
    const dir = path.join(outDir, `N${li}`), lists = new Map(), keys = new Set(ix.levels[li].tiles); let n = 0;
    for (const bd of borders) borderTiles(bd, lv, (tx, ty) => { const k = `${tx}_${ty}`; if (!lists.has(k)) lists.set(k, []); return lists.get(k); });
    for (const k of new Set([...keys, ...lists.keys()])) {
      const f = path.join(dir, `${k}.json.gz`), t = keys.has(k) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(f))) : { p: [], l: [], b: [] }, b = lists.get(k) || []; if (JSON.stringify(t.b || []) === JSON.stringify(b)) continue;
      t.b = b; n++; if (!keys.has(k)) { keys.add(k); ix.levels[li].tiles.push(k); } fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(t), { level: 9 }));
    }
    log(game, `N${li}: border lines renewed in ${n} tiles`);
  });
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(ix));
}

for (const g of Object.keys(GAMES)) (BORDERS_ONLY ? bordersOnly : build)(g);
log('done ->', OUT);
