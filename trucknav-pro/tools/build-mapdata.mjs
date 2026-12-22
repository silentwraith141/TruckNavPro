#!/usr/bin/env node
// TruckNav Pro map builder.
// Reads the open-source unpacker's output (parser JSON + generator GeoJSON/graph)
// and writes TruckNav Pro's compact files:
//   meta.json          bounds + tile index
//   tiles/L<n>/x_y.json.gz   map drawing tiles (game coordinates)
//   route.bin          compact routing graph
//   places.json        cities, companies, service areas (for search + job routing)
//
// usage: node --max-old-space-size=12000 build-mapdata.mjs --game ats --parsed <dir> --gen <dir> --out <dir>

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { toGame } from './projection.mjs';
import { readFootprints, tileBuildings } from './buildings.mjs';
import { makeBridgeFinder } from './bridges.mjs';
import { roundaboutWays } from './roundabout.mjs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { cutHairpins } from './hairpins.mjs';
import { pickScenery, lookKind } from './scenery.mjs';
import { gameRoads, shiftRight, halfGap, laneShift } from './gameroads.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith('--') ? [...acc, [v.slice(2), a[i + 1]]] : acc), []),
);
const GAME = args.game;
if (!['ats', 'ets2'].includes(GAME) || !args.parsed || !args.gen || !args.out) {
  console.error('usage: build-mapdata.mjs --game ats|ets2 --parsed <dir> --gen <dir> --out <dir>');
  process.exit(1);
}
const MAP = GAME === 'ats' ? 'usa' : 'europe';
const OUT = args.out;
const t0 = Date.now();
const log = (...m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s]`, ...m);
const readJson = (file) => {
  log('reading', path.basename(file));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
const need = (file) => {
  if (!fs.existsSync(file)) { console.error('missing file:', file); process.exit(1); }
  return file;
};

fs.mkdirSync(OUT, { recursive: true });

// ------------------------------------------------------------------ levels
// L0: full detail. L1: regional. L2: country overview.
const LEVELS = [
  { size: 2000, tol: 0, classes: new Set([0, 1, 2, 3]), areas: true, pois: null },
  { size: 16000, tol: 12, classes: new Set([0, 1, 2]), areas: 'big', pois: new Set(['gas', 'service', 'weigh', 'view', 'ferry', 'parking']) },
  { size: 128000, tol: 90, classes: new Set([0, 1]), areas: false, pois: new Set() },
];
// points of interest TruckNav Pro draws (from the unpacker's 'poi' features)
const POI_KIND = { gas_ico: 'gas', service_ico: 'service', weigh_station_ico: 'weigh', parking_ico: 'parking', garage_large_ico: 'garage', dealer_ico: 'dealer' };
function poiKind(p) {
  if (p.poiType === 'facility') return POI_KIND[p.sprite] || null;
  if (p.poiType === 'viewpoint') return 'view';
  if (p.poiType === 'ferry' || p.poiType === 'train') return 'ferry';
  if (p.poiType === 'landmark') return 'landmark';
  return null; // road shields, companies (drawn elsewhere), etc.
}
function addPoi(kind, label, x, y) {
  LEVELS.forEach((lv, li) => {
    if (lv.pois && !lv.pois.has(kind)) return;
    if (li > 0 && DETAIL_POIS.has(kind)) return;
    const tx = Math.floor(x / lv.size), ty = Math.floor(y / lv.size);
    const b = bucket(li, tx, ty);
    const e = [kind, Math.round((x - tx * lv.size) * 2), Math.round((y - ty * lv.size) * 2)];
    if (label) e.push(label);
    b.i.push(e);
  });
}
const ROAD_CLASS = { freeway: 0, divided: 1, local: 2, unknown: 3 }; // train/tram/no_vehicles skipped
// traffic lights and stop signs are only drawn when zoomed in
const DETAIL_POIS = new Set(['light', 'stop']);

const buckets = LEVELS.map(() => new Map()); // key "tx_ty" -> {a:[],p:[],r:[],f:[]}
const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

function bucket(level, tx, ty) {
  const m = buckets[level];
  const k = `${tx}_${ty}`;
  let b = m.get(k);
  if (!b) { b = { a: [], p: [], r: [], f: [], i: [] }; m.set(k, b); }
  return b;
}

function simplify(pts, tol) {
  // pts: flat [x,y,x,y...]; Douglas–Peucker
  const n = pts.length / 2;
  if (tol <= 0 || n <= 2) return pts;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [s, e] = stack.pop();
    const ax = pts[2 * s], ay = pts[2 * s + 1], bx = pts[2 * e], by = pts[2 * e + 1];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let best = -1, bi = -1;
    for (let i = s + 1; i < e; i++) {
      const px = pts[2 * i], py = pts[2 * i + 1];
      let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
      t = Math.max(0, Math.min(1, t));
      const qx = ax + t * dx - px, qy = ay + t * dy - py;
      const d = qx * qx + qy * qy;
      if (d > best) { best = d; bi = i; }
    }
    if (best > t2) { keep[bi] = 1; stack.push([s, bi], [bi, e]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[2 * i], pts[2 * i + 1]);
  return out;
}

function addFeature(kind, props, flat) {
  // flat: game coords [x,y,...]
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < flat.length; i += 2) {
    const x = flat[i], y = flat[i + 1];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (!isFinite(minX)) return;
  if (kind !== 'f' && kind !== 'c' && kind !== 'g') {
    bounds.minX = Math.min(bounds.minX, minX); bounds.maxX = Math.max(bounds.maxX, maxX);
    bounds.minY = Math.min(bounds.minY, minY); bounds.maxY = Math.max(bounds.maxY, maxY);
  }
  LEVELS.forEach((lv, li) => {
    if (kind === 'r' && !lv.classes.has(props.cls)) return;
    if (kind === 'r' && ((props.noL0 && li === 0) || (props.onlyL0 && li > 0))) return;
    if ((kind === 'a' || kind === 'p') && !lv.areas) return;
    if ((kind === 'c' || kind === 'g') && li !== 0) return; // lane curves and bridges: close-up only
    if (lv.areas === 'big' && (kind === 'p' || (kind === 'a' && Math.max(maxX - minX, maxY - minY) < 150))) return; // regional view: towns, parks, yards only (2.18.2: the size rule was dropping road pieces under 150 m too, so smaller roads came out as dashes)
    const tx0 = Math.floor(minX / lv.size), tx1 = Math.floor(maxX / lv.size);
    const ty0 = Math.floor(minY / lv.size), ty1 = Math.floor(maxY / lv.size);
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 64) return; // absurdly large feature for this level
    const pts = simplify(flat, lv.tol);
    if (kind === 'a' || kind === 'p') {
      // drop polygons that are smaller than ~1 px at this level
      if (lv.tol && Math.max(maxX - minX, maxY - minY) < lv.tol) return;
    }
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let ty = ty0; ty <= ty1; ty++) {
        const ox = tx * lv.size, oy = ty * lv.size;
        // relative, delta encoded, rounded to 0.5 m (stored as ints of half-meters)
        const enc = new Array(pts.length);
        let px = 0, py = 0;
        for (let i = 0; i < pts.length; i += 2) {
          const x = Math.round((pts[i] - ox) * 2), y = Math.round((pts[i + 1] - oy) * 2);
          enc[i] = x - px; enc[i + 1] = y - py; px = x; py = y;
        }
        const b = bucket(li, tx, ty);
        if (kind === 'r') b.r.push(li === 0 ? (props.shL >= 0 && props.shR >= 0 ? [props.cls, props.lanes, enc, props.left, props.right, props.flags, props.shL, props.shR, ...(props.off ? [props.off] : [])] : props.off ? [props.cls, props.lanes, enc, props.left, props.right, props.flags, props.shL, props.shR, props.off] : [props.cls, props.lanes, enc, props.left, props.right, props.flags]) : [props.cls, props.lanes, enc]);
        else if (kind === 'a') b.a.push([props.color, props.z, enc]);
        else if (kind === 'p') b.p.push([props.color, props.z, enc]);
        else if (kind === 'c') (b.c ||= []).push([props.cls, props.marks ? 1 : 0, enc, props.pf, props.z0, props.z1]);
        else if (kind === 'g') (b.g ||= []).push([props.cls, props.lanes, enc, props.left, props.right, props.flags, props.shL, props.shR, props.h]);
        else b.f.push([enc]);
      }
    }
  });
}

const proj = (c) => { const g = toGame(GAME, c[0], c[1]); return g; };
const flatten = (coords) => { const o = []; for (const c of coords) { const g = proj(c); o.push(g[0], g[1]); } return o; };

// lane curves through junctions: only when the piece files are there and the heading rule clearly fits the data
// (otherwise the old straight pieces stay, so a surprise in the data can't make the map worse)
const DIRS = [[1, 0, 0, 1], [1, 0, 0, -1], [-1, 0, 0, 1], [-1, 0, 0, -1], [0, 1, 1, 0], [0, 1, -1, 0], [0, -1, 1, 0], [0, -1, -1, 0]];
const dirOf = (k, r) => { const [a, b, c, d] = DIRS[k], cs = Math.cos(r), sn = Math.sin(r); return [a * cs + b * sn, c * cs + d * sn]; };
let PREFAB_CONV = -1;
const HAS_PREFAB_LANES = (() => {
  const df = path.join(args.parsed, `${MAP}-prefabDescriptions.json`);
  if (!fs.existsSync(path.join(args.parsed, `${MAP}-prefabs.json`)) || !fs.existsSync(df)) return false;
  const m = new Map(); for (const d of readJson(df)) m.set(d.token, { navCurves: d.navCurves });
  const [k, agree] = pickDirConvention(m);
  if (agree < 0.6) { log('lane curves: headings unclear, keeping straight junction pieces'); return false; }
  PREFAB_CONV = k; return true;
})();
// pieces of road that belong to a junction / ramp piece, waiting for the lane curves to be built
const PENDING = [];
// lane curve segments in a 16 m grid, to check which pieces the curves really cover
const CG = 16, CURVES = new Map();
function addCurveSegs(pts) {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const seg = [pts[i], pts[i + 1], pts[i + 2], pts[i + 3]];
    const x0 = Math.floor(Math.min(seg[0], seg[2]) / CG), x1 = Math.floor(Math.max(seg[0], seg[2]) / CG);
    const y0 = Math.floor(Math.min(seg[1], seg[3]) / CG), y1 = Math.floor(Math.max(seg[1], seg[3]) / CG);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x * 1e6 + y; let a = CURVES.get(k); if (!a) CURVES.set(k, (a = [])); a.push(seg); }
  }
}
// ux,uy (optional): the road's direction. A curve only counts if it runs beside the point, not just past its end,
// so a gap between two junction pieces' curves keeps the road there drawn (2.12.15).
function nearCurve(x, y, tol, ux = 0, uy = 0) {
  const cx = Math.floor(x / CG), cy = Math.floor(y / CG), t2 = tol * tol;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const a = CURVES.get((cx + i) * 1e6 + cy + j); if (!a) continue;
    for (const [ax, ay, bx, by] of a) {
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      const ex = ax + t * dx - x, ey = ay + t * dy - y; if (ex * ex + ey * ey <= t2 && Math.abs(ex * ux + ey * uy) <= 3) return true;
    }
  }
  return false;
}
// A junction piece is drawn up close by its lane curves only where they really cover it. Where they don't (ramps and
// road changes whose curves are only a few metres long, pieces whose curves are missing), the road itself stays, so
// every ramp and every connection is drawn, even if that means assuming the straight-line shape.
function keepOrHide() {
  let hidden = 0, kept = 0; const keep = [];
  for (const [props, flat] of PENDING) {
    let n = 0, hit = 0, run = 0, gap = 0; const tol = 4 + 2.5 * Math.max(1, props.lanes || 1);
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const ax = flat[i], ay = flat[i + 1], bx = flat[i + 2], by = flat[i + 3], sl = Math.hypot(bx - ax, by - ay) || 1, steps = Math.max(1, Math.ceil(sl / 4));
      for (let s = 0; s < steps; s++) {
        const t = s / steps; n++;
        if (nearCurve(ax + (bx - ax) * t, ay + (by - ay) * t, tol, (bx - ax) / sl, (by - ay) / sl)) { hit++; run = 0; } else gap = Math.max(gap, (++run) * (sl / steps));
      }
    }
    const covered = n > 0 && hit / n >= 0.9 && gap < 6; // a hole of 6 m or more in the curves keeps the road
    const real = !covered && GAME_ROADS && (onGameRoad(flat) || lanesLink(flat, props)); // the generator's rough line where the game has a real road
    if (GAME_ROADS && !covered && !real) keep.push([props, flat]); else { addFeature('r', { ...props, noL0: covered || real }, flat); covered || real ? hidden++ : kept++; }
  }
  // what's left: a short straight stub with a loose end (no lane, road or other line there) leads nowhere (into the middle of a roundabout)
  for (let again = true; again;) { again = false;
    for (let i = keep.length - 1; i >= 0; i--) { const [props, f] = keep[i], n = f.length, chord = Math.hypot(f[n - 2] - f[0], f[n - 1] - f[1]); if (chord > 60) continue;
      const met = (x, y) => nearCurve(x, y, 4) || onGameRoad([x, y, x + 0.1, y]) || keep.some(([, g], j) => j !== i && (Math.hypot(g[0] - x, g[1] - y) < 3 || Math.hypot(g[g.length - 2] - x, g[g.length - 1] - y) < 3));
      if (met(f[0], f[1]) && met(f[n - 2], f[n - 1])) continue; addFeature('r', { ...props, noL0: true }, f); hidden++; keep.splice(i, 1); again = true; } }
  for (const [props, f] of keep) { addFeature('r', props, f); kept++; }
  PENDING.length = 0;
  log(`junction pieces: ${hidden} drawn by their lane curves, ${kept} kept as roads (curves didn't cover them)`);
}
// ------------------------------------------------------------------ bridges
// bridges and overpasses, from road heights and ground heights the unpacker already writes (optional: skipped if missing)
let BRIDGES = null, BRIDGE_PIECES = 0;
function initBridges() {
  const rf = path.join(args.parsed, `${MAP}-roads.json`), nf = path.join(args.parsed, `${MAP}-nodes.json`), ef = path.join(args.parsed, `${MAP}-elevation.json`);
  if (!fs.existsSync(rf) || !fs.existsSync(nf)) { log('bridges: no road files, skipped'); return; }
  try {
    const nodes = new Map(); for (const nd of readJson(nf)) nodes.set(String(nd.uid), { x: nd.x, y: nd.y, z: nd.z, rotation: nd.rotation || 0 });
    const roads = readJson(rf).map((r) => ({ startNodeUid: r.startNodeUid, endNodeUid: r.endNodeUid, hidden: r.hidden, look: r.roadLookToken, ...(r.hidden ? { length: r.length } : {}) }));
    if (SHOW_HIDDEN) sceneryRoads(nodes, roads); else hiddenEnds(nodes, roads);
    const lanes = junctionLanes(nodes); closeRoads(nodes, roads, lanes);
    const elevation = fs.existsSync(ef) ? readJson(ef) : [];
    inlineDecks(nodes, roads);
    BRIDGES = makeBridgeFinder({ roads: roads.concat(DECKS.map((d) => d.piece)), nodes, elevation, lanes, log });
  } catch (e) { log('bridges: skipped (' + e.message + ')'); BRIDGES = null; }
}
// Junction pieces that are just more of the same road (2.18.0): one way in, one way out, straight on (where a lane is
// added or the turn lane changes sides). On an overpass they are bridge too: left out, the deck had a hole in the middle
// and the lines of the highway below ran across it.
const DECKS = [];
function inlineDecks(nodes, roads) {
  const pf = path.join(args.parsed, `${MAP}-prefabs.json`), df = path.join(args.parsed, `${MAP}-prefabDescriptions.json`), lf = path.join(args.parsed, `${MAP}-roadLooks.json`);
  if (!HAS_PREFAB_LANES || !GAME_ROADS || ![pf, df, lf].every((f) => fs.existsSync(f))) return;
  const looks = new Map(readJson(lf).map((l) => [l.token, l])), at = new Map(); for (const r of roads) if (!r.hidden) for (const u of [r.startNodeUid, r.endNodeUid]) at.set(String(u), looks.get(r.look));
  const descs = new Map(readJson(df).filter((d) => d.nodes && d.nodes.length === 2 && (d.navCurves || []).length).map((d) => [d.token, d]));
  for (const p of readJson(pf)) {
    const d = p.hidden ? null : descs.get(p.token), nu = (p.nodeUids || []).length; if (!d || nu !== 2) continue;
    const oi = (p.originNodeIndex || 0) % 2, O = d.nodes[p.originNodeIndex || 0], on = nodes.get(String(p.nodeUids[0])); if (!O || !on) continue;
    const rot = (on.rotation || 0) - (O.rotation || 0), c = Math.cos(rot), s = Math.sin(rot), tp = (x, y) => [c * (x - O.x) - s * (y - O.y) + on.x, s * (x - O.x) + c * (y - O.y) + on.y];
    const u = [0, 1].map((k) => String(p.nodeUids[(k - oi + 2) % 2])), a = nodes.get(u[0]), b = nodes.get(u[1]); if (!a || !b) continue; const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 10 || L > 250) continue;
    const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L; if ([a, b].some((n) => Math.abs(Math.cos(n.rotation) * ux + Math.sin(n.rotation) * uy) < 0.97)) continue; // straight on
    const off0 = tp(d.nodes[1 - (p.originNodeIndex || 0)].x, d.nodes[1 - (p.originNodeIndex || 0)].y), far = nodes.get(String(p.nodeUids[1])); if (!far || Math.hypot(off0[0] - far.x, off0[1] - far.y) > 3) continue;
    const mids = [], ns = []; // the middle of all its lanes, at each end
    for (const nd of d.nodes) { const l = []; for (const i of nd.inputLanes || []) { const q = d.navCurves[i]; if (q && q.start) l.push(tp(q.start.x, q.start.y)); } for (const i of nd.outputLanes || []) { const q = d.navCurves[i]; if (q && q.end) l.push(tp(q.end.x, q.end.y)); } if (!l.length) break; const lat = l.map(([x, y]) => -(x - a.x) * uy + (y - a.y) * ux), lo = Math.min(...lat), hi = Math.max(...lat), q = tp(nd.x, nd.y), al = (q[0] - a.x) * ux + (q[1] - a.y) * uy; mids.push([a.x + ux * al - uy * (lo + hi) / 2, a.y + uy * al + ux * (lo + hi) / 2]); ns.push(Math.round((hi - lo) / 4.5) + 1); }
    if (mids.length < 2) continue; const lk = at.get(u[0]) || at.get(u[1]), sh = lk ? [lk.shoulderSpaceLeft, lk.shoulderSpaceRight].filter((v) => v >= 0) : [];
    DECKS.push({ piece: { startNodeUid: u[0], endNodeUid: u[1] }, line: [a.x, a.y, b.x, b.y], mids, n: Math.max(...ns), sh: sh.length ? Math.max(...sh) : -1 });
  }
}
// Close-up roads from the game's own pieces (2.16.0, see gameroads.mjs). null: no files, the generator's roads stay.
let GAME_ROADS = null;
let ROADGRID = null;
// The junction's own lanes reach both ends of a rough line: they are the road there, and the rough line is only a
// shortcut between its ends (straight through the middle of a roundabout).
let LINKS = null;
function buildLinks(lanes) {
  const par = [], find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }, ids = new Map(), ends = new Map(), G = 16;
  const id = (x, y) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const v = ids.get(`${Math.round(x) + i}_${Math.round(y) + j}`); if (v !== undefined) return v; } const n = par.length; par.push(n); ids.set(`${Math.round(x)}_${Math.round(y)}`, n); const k = Math.floor(x / G) * 1e6 + Math.floor(y / G); let a = ends.get(k); if (!a) ends.set(k, (a = [])); a.push([x, y, n]); return n; };
  for (const { pts: q } of lanes) { const a = find(id(q[0], q[1])), b = find(id(q[q.length - 2], q[q.length - 1])); if (a !== b) par[a] = b; }
  LINKS = (x, y, tol) => { const o = new Set(), cx = Math.floor(x / G), cy = Math.floor(y / G); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of ends.get((cx + i) * 1e6 + cy + j) || []) if ((e[0] - x) ** 2 + (e[1] - y) ** 2 < tol * tol) o.add(find(e[2])); return o; };
}
function lanesLink(flat, props) {
  if (!LINKS) return false; let len = 0; for (let i = 2; i < flat.length; i += 2) len += Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]);
  if (len > 60 && len > 1.02 * Math.hypot(flat[flat.length - 2] - flat[0], flat[flat.length - 1] - flat[1])) return false; // a line with a shape of its own is a real road (a rest area's lanes), a shortcut is straight
  const tol = 16, a = LINKS(flat[0], flat[1], tol), b = LINKS(flat[flat.length - 2], flat[flat.length - 1], tol);
  if (a.size && b.size) return true; // the game's lanes give every way through a junction: with lanes at both its ends, the line is only the generator's shortcut (London: 230 m slabs between two ramps that don't meet)
  return nearCurve(flat[0], flat[1], 8) && nearCurve(flat[flat.length - 2], flat[flat.length - 1], 8);
}
function onGameRoad(flat) { // most of the line runs within 6 m of the game's own roads or a junction's lanes
  const G = 8, key = (x, y) => Math.floor(x / G) * 1e6 + Math.floor(y / G);
  if (!ROADGRID) { ROADGRID = new Map(); for (const { pts, shift } of GAME_ROADS) { const p = shiftRight(pts, shift); for (let i = 0; i < p.length; i += 2) { const k = key(p[i], p[i + 1]); let a = ROADGRID.get(k); if (!a) ROADGRID.set(k, (a = [])); a.push(p[i], p[i + 1]); } } }
  const near = (x, y) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = ROADGRID.get(key(x + i * G, y + j * G)); if (a) for (let k = 0; k < a.length; k += 2) if ((a[k] - x) ** 2 + (a[k + 1] - y) ** 2 < 36) return true; } return nearCurve(x, y, 5); };
  let n = 0, hit = 0;
  for (let i = 0; i + 3 < flat.length; i += 2) { const L = Math.hypot(flat[i + 2] - flat[i], flat[i + 3] - flat[i + 1]), m = Math.max(1, Math.ceil(L / 4)); for (let q = 0; q < m; q++) { const t = q / m; n++; if (near(flat[i] + (flat[i + 2] - flat[i]) * t, flat[i + 1] + (flat[i + 3] - flat[i + 1]) * t)) hit++; } }
  return n > 0 && hit / n >= 0.85;
}
function closeRoads(nodes, roads, lanes) {
  const lf = path.join(args.parsed, `${MAP}-roadLooks.json`); if (!fs.existsSync(lf)) return;
  const looks = new Map(); for (const l of readJson(lf)) looks.set(l.token, l);
  const laneEnds = []; for (const { pts: q } of lanes) laneEnds.push(q[0], q[1], q[q.length - 2], q[q.length - 1]);
  const list = gameRoads({ roads, nodes, looks, laneEnds, log }); if (!list.length) return;
  GAME_ROADS = list; buildLinks(lanes); log(`close-up roads: ${list.length} runs of the game's own road pieces, each with its real lanes, shoulders and centre gap`);
}
// Scenery roads that join a junction (2.15.0). The game hides some roads from its own map: ones you can't drive (behind
// barriers, at the map's edge) that are still there to look at. The map generator leaves them out, so a junction's
// lanes that lead onto one just started from nothing (Mannheim: the southbound highway above the cloverleaf, and the
// ramp on the right). The hidden roads that join a real junction are drawn, up to SCENERY_MAX metres out from it, so the
// highway carries on past the junction as it does in the game. Drawn only: never on a route (they aren't in the graph).
// Shape: the game's own curve between the two road nodes (a Hermite curve along each node's heading, as the lane curves).
const SCENERY_MAX = 600, SCENERY = [];
const SHOW_HIDDEN = false; // 2.16.0: roads you can't drive on stay off the map; junction lanes that only lead to one go too (deadLanes)
// Where the game's hidden roads meet a junction that no road you can drive leaves by: a lane that ends there leads nowhere.
const DEAD = new Set();
function hiddenEnds(nodes, roads) {
  const live = new Set(), dead = new Set(); for (const r of roads) for (const u of [r.startNodeUid, r.endNodeUid]) (r.hidden ? dead : live).add(String(u));
  for (const u of dead) if (!live.has(u) && nodes.has(u)) DEAD.add(u);
}
function sceneryRoads(nodes, roads) {
  const lf = path.join(args.parsed, `${MAP}-roadLooks.json`), pf = path.join(args.parsed, `${MAP}-prefabs.json`);
  if (!fs.existsSync(lf) || !fs.existsSync(pf)) return;
  const looks = new Map(); for (const l of readJson(lf)) looks.set(l.token, l);
  const used = pickScenery({ roads, nodes, looks, prefabs: readJson(pf), max: SCENERY_MAX });
  if (!used.size) return;
  const kind = lookKind;
  for (const i of used) {
    const r = roads[i], a = nodes.get(String(r.startNodeUid)), b = nodes.get(String(r.endNodeUid)), l = looks.get(r.look);
    if (!a || !b) continue;
    const L = r.length || Math.hypot(b.x - a.x, b.y - a.y);
    const pts = hermite([a.x, a.y], [Math.cos(a.rotation) * L, Math.sin(a.rotation) * L], [b.x, b.y], [Math.cos(b.rotation) * L, Math.sin(b.rotation) * L], Math.max(2, Math.ceil(L / 5)));
    const left = (l.lanesLeft || []).length, right = (l.lanesRight || []).length, sh = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : -1);
    SCENERY.push([{ cls: kind(l), lanes: left + right, left, right, flags: 0, shL: sh(l.shoulderSpaceLeft), shR: sh(l.shoulderSpaceRight), off: halfGap(l) * 2 }, simplify(shiftRight(pts, laneShift(left, right)), 0.05)]);
  }
  log(`scenery roads: ${SCENERY.length} hidden roads joined onto junctions drawn (up to ${SCENERY_MAX} m out)`);
}
// Lane curves inside junction pieces with a height for every point (2.15), so a road passing over the middle of a
// junction is found as an overpass (Mannheim: the cloverleaf ramp over the junction below was drawn as one flat blob).
// The pieces don't give lane heights on the map, so each point gets the height of the piece's own road nodes,
// weighted by how close they are (a flat junction: its height; a sloping ramp piece: in between).
function junctionLanes(nodes) {
  if (!HAS_PREFAB_LANES) return [];
  const pf = path.join(args.parsed, `${MAP}-prefabs.json`), df = path.join(args.parsed, `${MAP}-prefabDescriptions.json`);
  const descs = new Map(); for (const d of readJson(df)) descs.set(d.token, d);
  const out = [];
  for (const p of readJson(pf)) {
    if (p.hidden) continue;
    const d = descs.get(p.token); if (!d || !d.nodes || d.nodes.length < 2 || !(d.navCurves || []).length) continue;
    const origin = d.nodes[p.originNodeIndex || 0], on = nodes.get(String((p.nodeUids || [])[0]));
    if (!origin || !on) continue;
    const rot = (on.rotation || 0) - (origin.rotation || 0), c = Math.cos(rot), s = Math.sin(rot);
    const tp = (lx, ly) => { const px = lx - origin.x, py = ly - origin.y; return [c * px - s * py + on.x, s * px + c * py + on.y]; };
    const tv = ([vx, vy]) => [c * vx - s * vy, s * vx + c * vy];
    const nu = (p.nodeUids || []).length, oc = (p.originNodeIndex || 0) % Math.max(1, nu), real = [];
    let off = 0;
    for (let k = 0; k < d.nodes.length && k < nu; k++) {
      const rn = nodes.get(String(p.nodeUids[(k - oc + nu) % nu])); if (!rn || !Number.isFinite(rn.z)) continue;
      const q = tp(d.nodes[k].x, d.nodes[k].y); off = Math.max(off, Math.hypot(q[0] - rn.x, q[1] - rn.y)); real.push(rn);
    }
    if (off > 3 || !real.length) continue; // same placement check as the drawn lane curves
    const zAt = (x, y) => { let w = 0, h = 0; for (const rn of real) { const d2 = (rn.x - x) ** 2 + (rn.y - y) ** 2; if (d2 < 0.25) return rn.z; w += 1 / d2; h += rn.z / d2; } return h / w; };
    for (const cv of d.navCurves) {
      if (!cv.start || !cv.end) continue;
      const p0 = tp(cv.start.x, cv.start.y), p1 = tp(cv.end.x, cv.end.y), L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (L < 0.5) continue;
      const m0 = tv(dirOf(PREFAB_CONV, cv.start.rotation || 0)).map((v) => v * L), m1 = tv(dirOf(PREFAB_CONV, cv.end.rotation || 0)).map((v) => v * L);
      const pts = hermite(p0, m0, p1, m1, Math.max(2, Math.ceil(L / 6))), z = [];
      for (let i = 0; i < pts.length; i += 2) z.push(zAt(pts[i], pts[i + 1]));
      out.push({ pts, z });
    }
  }
  log(`bridges: ${out.length} junction lanes with heights`);
  return out;
}
// ------------------------------------------------------------------ geojson
async function readGeojson() {
  const file = need(path.join(args.gen, `${GAME}.geojson`));
  log('streaming', path.basename(file));
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  let n = 0, used = 0;
  for await (let line of rl) {
    line = line.trim();
    if (!line.startsWith('{"')) continue;
    if (line.endsWith(',')) line = line.slice(0, -1);
    let f;
    try { f = JSON.parse(line); } catch { continue; }
    n++;
    const p = f.properties || {}, g = f.geometry;
    if (!g) continue;
    if (p.type === 'road' && g.type === 'LineString') {
      if (p.hidden) continue;
      const cls = ROAD_CLASS[p.roadType];
      if (cls === undefined) continue;
      const left = p.leftLanes || 0, right = p.rightLanes || 0; // -1: a junction piece whose lanes the generator doesn't know (the app draws no lines on it)
      // flags: 1 = part of an intersection/interchange piece (no lane lines drawn there)
      // pieces inside junctions come as straight lines from the generator: up close they're replaced by the real lane curves (buildPrefabLanes)
      const sh = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : -1); // the road's real shoulders (-1: not known)
      const props = { cls, lanes: left + right, left, right, flags: p.prefab ? 1 : 0, shL: sh(p.shoulderSpaceLeft), shR: sh(p.shoulderSpaceRight) };
      if (p.prefab && HAS_PREFAB_LANES) PENDING.push([props, flatten(g.coordinates)]); // decided once the lane curves are known (keepOrHide)
      else {
        for (const flat of cutHairpins(flatten(g.coordinates))) {
          addFeature('r', GAME_ROADS ? { ...props, noL0: true } : props, flat); // up close: the game's own pieces instead
          if (BRIDGES && !GAME_ROADS) for (const b of BRIDGES.runs(flat)) { addFeature('g', { ...props, h: b.h }, b.pts); BRIDGE_PIECES++; }
        }
      }
      used++;
    } else if ((p.type === 'prefab' || p.type === 'mapArea') && g.type === 'Polygon') {
      const ring = flatten(g.coordinates[0]);
      addFeature(p.type === 'prefab' ? 'p' : 'a', { color: p.color | 0, z: p.zIndex | 0 }, ring);
      used++;
    } else if (p.type === 'poi' && g.type === 'Point' && p.poiType === 'road' && p.sprite) {
      const [x, y] = proj(g.coordinates); // road number signs ("shields"): used to name the road you're on
      PLACES.shields.push([Math.round(x), Math.round(y), p.sprite]);
      used++;
    } else if (p.type === 'poi' && g.type === 'Point') {
      const kind = poiKind(p);
      if (!kind) continue;
      const [x, y] = proj(g.coordinates);
      addPoi(kind, p.poiName || '', x, y);
      used++;
    } else if ((p.type === 'ferry' || p.type === 'train') && g.type === 'LineString') {
      addFeature('f', {}, flatten(g.coordinates));
      used++;
    }
    if (n % 200000 === 0) log(`  ${n} features read, ${used} used`);
  }
  log(`geojson done: ${n} features, ${used} used` + (BRIDGES ? `, ${BRIDGE_PIECES} bridge pieces` : ''));
}

// which country each close-up tile is in (2.17.0, for its painted lines): the plate code, or near a border [code, x, y]
// for the game's own road nodes there (each knows the countries it's between)
function countryMarks(size) {
  const cf = path.join(args.parsed, `${MAP}-countries.json`), nf = path.join(args.parsed, `${MAP}-nodes.json`), out = new Map(); if (!fs.existsSync(cf) || !fs.existsSync(nf)) return out;
  const code = new Map(readJson(cf).map((c) => [c.id, c.code])), at = new Map();
  for (const n of readJson(nf)) { const a = n.forwardCountryId || n.backwardCountryId, b = n.backwardCountryId || a; if (!a || a !== b || !code.has(a)) continue; const x = Math.floor(n.x / size), y = Math.floor(n.y / size), k = `${x}_${y}`; let v = at.get(k); if (!v) at.set(k, (v = [])); v.push([code.get(a), Math.round(n.x - x * size), Math.round(n.y - y * size)]); }
  for (const [k, v] of at) { if (new Set(v.map((e) => e[0])).size === 1) { out.set(k, v[0][0]); continue; } const seen = new Set(); out.set(k, v.filter(([c, x, y]) => { const q = `${c}${Math.floor(x / 60)},${Math.floor(y / 60)}`; if (seen.has(q)) return false; seen.add(q); return true; })); }
  return out;
}
function writeTiles() {
  const index = [];
  LEVELS.forEach((lv, li) => {
    const dir = path.join(OUT, 'tiles', `L${li}`);
    fs.mkdirSync(dir, { recursive: true });
    const keys = [];
    const cc = li === 0 && MAP !== 'usa' ? countryMarks(lv.size) : null;
    for (const [k, b] of buckets[li]) {
      if (cc && cc.has(k)) b.k = cc.get(k);
      b.a.sort((x, y) => x[1] - y[1]);
      b.p.sort((x, y) => x[1] - y[1]);
      b.r.sort((x, y) => y[0] - x[0]); // minor roads first, freeways on top
      fs.writeFileSync(path.join(dir, `${k}.json.gz`), zlib.gzipSync(JSON.stringify(b), { level: 9 }));
      keys.push(k);
    }
    index.push({ size: lv.size, tiles: keys });
    log(`level ${li}: ${keys.length} tiles`);
    buckets[li] = null;
  });
  return index;
}

// ------------------------------------------------------------------ graph
function buildRouting() {
  const nodesArr = readJson(need(path.join(args.parsed, `${MAP}-nodes.json`)));
  const nodePos = new Map();
  for (const nd of nodesArr) nodePos.set(String(nd.uid), [nd.x, nd.y, nd.rotation || 0]);
  log(`${nodePos.size} nodes`);

  const graphJson = readJson(need(path.join(args.gen, `${MAP}-graph.json`)));
  const entries = graphJson.graph;
  const idx = new Map();
  const xs = [], ys = [], rs = [];
  const getIdx = (uid) => {
    uid = String(uid);
    let i = idx.get(uid);
    if (i === undefined) {
      const p = nodePos.get(uid);
      if (!p) return -1;
      i = xs.length; idx.set(uid, i); xs.push(p[0]); ys.push(p[1]); rs.push(p[2]);
    }
    return i;
  };
  for (const [uid] of entries) getIdx(uid);
  // edges per state
  const S = () => xs.length * 2;
  const edgeLists = new Map(); // state -> [[toState, dist, dur, flags]]
  let missing = 0, E = 0;
  for (const [uid, nb] of entries) {
    const i = getIdx(uid);
    if (i < 0) { missing++; continue; }
    for (const dir of ['forward', 'backward']) {
      const list = [];
      for (const n of nb[dir] || []) {
        const j = getIdx(n.nodeUid);
        if (j < 0) { missing++; continue; }
        const toState = j * 2 + (n.direction === 'backward' ? 1 : 0);
        list.push([toState, n.distance || 0, n.duration || 0, (n.isFerry ? 1 : 0) | (n.isOneLaneRoad ? 2 : 0)]);
      }
      if (list.length) { edgeLists.set(i * 2 + (dir === 'backward' ? 1 : 0), list); E += list.length; }
    }
  }
  const N = xs.length, NS = S();
  log(`graph: ${N} nodes, ${E} edges, ${missing} dangling refs skipped`);
  const offsets = new Uint32Array(NS + 1);
  const to = new Uint32Array(E), dist = new Float32Array(E), dur = new Float32Array(E), flags = new Uint8Array(E);
  let e = 0;
  for (let s = 0; s < NS; s++) {
    offsets[s] = e;
    const l = edgeLists.get(s);
    if (l) for (const [t, d, u, f] of l) { to[e] = t; dist[e] = d; dur[e] = u; flags[e] = f; e++; }
  }
  offsets[NS] = e;
  // version 2: node directions (radians) after the edges, so routes can follow the road's real curves
  const header = new Uint32Array([0x52474e56, 2, N, E]); // 'RGNV', version, N, E
  const pad = new Uint8Array((4 - (E % 4)) % 4);
  const parts = [header, new Float32Array(xs), new Float32Array(ys), offsets, to, dist, dur, flags, pad, new Float32Array(rs)];
  const fd = fs.openSync(path.join(OUT, 'route.bin'), 'w');
  for (const p of parts) fs.writeSync(fd, Buffer.from(p.buffer, p.byteOffset, p.byteLength));
  fs.closeSync(fd);
  log('wrote route.bin');

  // service areas (fuel, rest, etc.)
  const services = [];
  for (const [uid, sa] of graphJson.serviceAreas || []) {
    const i = idx.get(String(uid));
    if (i === undefined) continue;
    services.push({ node: i, x: Math.round(xs[i]), y: Math.round(ys[i]), f: sa.facilities || [], d: sa.description || '' });
  }
  return { idx, xs, ys, services };
}

// ------------------------------------------------------------------ places
let PLACES = null;
function buildPlaces(routing) {
  const cities = readJson(need(path.join(args.parsed, `${MAP}-cities.json`)));
  const companies = readJson(need(path.join(args.parsed, `${MAP}-companies.json`)));
  const defsFile = path.join(args.parsed, `${MAP}-companyDefs.json`);
  const defs = fs.existsSync(defsFile) ? readJson(defsFile) : [];
  const countriesFile = path.join(args.parsed, `${MAP}-countries.json`);
  const countries = fs.existsSync(countriesFile) ? readJson(countriesFile) : [];
  const countryCode = new Map(countries.map((c) => [c.token, c.code || c.name]));
  const companyName = new Map(defs.map((d) => [d.token, d.name]));
  const cityByToken = new Map();
  const outCities = cities.map((c) => {
    const o = { t: c.token, n: c.name, s: countryCode.get(c.countryToken) || '', x: Math.round(c.x), y: Math.round(c.y), pop: c.population || 0 };
    cityByToken.set(c.token, o);
    return o;
  });
  const outCompanies = [];
  for (const c of companies) {
    const node = routing.idx.get(String(c.nodeUid));
    if (node === undefined) continue;
    const city = cityByToken.get(c.cityToken);
    outCompanies.push({
      t: c.token, n: companyName.get(c.token) || c.token, city: c.cityToken, cn: city ? city.n : c.cityToken,
      s: city ? city.s : '', x: Math.round(c.x), y: Math.round(c.y), node,
    });
  }
  log(`${outCities.length} cities, ${outCompanies.length} routable companies, ${routing.services.length} service areas`);
  PLACES = { cities: outCities, companies: outCompanies, services: routing.services, shields: [] };
  for (const c of companies) { const o = outCompanies.find((q) => q.t === c.token && q.city === c.cityToken); if (o && c.prefabUid != null) o.pfx = String(c.prefabUid); }
}

// ------------------------------------------------------------------ traffic lights + stop signs
// Intersection pieces ("prefabs") describe their traffic lights and signs in local
// coordinates; place them on the map the same way the unpacker places prefabs.
const LIGHT_TYPES = new Set([0, 1, 2, 3, 4, 7]);
const UNLOAD_TYPES = new Set([2, 19, 20, 21, 23, 25]); // easy, medium, hard, rigid, company unload, long trailer // not barriers or virtual lights
const STOP_SIGN_MODELS = new Set(['107']);       // US stop sign
function buildTraffic(routing) {
  const pf = path.join(args.parsed, `${MAP}-prefabs.json`), df = path.join(args.parsed, `${MAP}-prefabDescriptions.json`);
  if (!fs.existsSync(pf) || !fs.existsSync(df)) { log('no prefab files: skipping traffic lights'); return; }
  const nodes = new Map();
  for (const nd of readJson(need(path.join(args.parsed, `${MAP}-nodes.json`)))) nodes.set(String(nd.uid), nd);
  const descs = new Map();
  for (const d of readJson(df)) descs.set(d.token, d);
  const prefabs = readJson(pf);
  let lights = 0, stops = 0, spots = 0; let yards = 0;
  const companiesByPrefab = new Map(); for (const c of PLACES.companies) if (c.pfx) companiesByPrefab.set(c.pfx, c);
  const seen = new Set();
  const place = (kind, x, y) => {
    const k = `${kind}${Math.round(x / 6)}_${Math.round(y / 6)}`; if (seen.has(k)) return;
    seen.add(k); addPoi(kind, '', x, y);
  };
  for (const p of prefabs) {
    if (p.hidden) continue;
    const d = descs.get(p.token); if (!d || !d.nodes || !d.nodes.length) continue;
    const origin = d.nodes[p.originNodeIndex || 0], on = nodes.get(String((p.nodeUids || [])[0]));
    if (!origin || !on) continue;
    const rot = (on.rotation || 0) - (origin.rotation || 0), c = Math.cos(rot), s = Math.sin(rot);
    const tx = (lx, ly) => { const px = lx - origin.x, py = ly - origin.y; return [c * px - s * py + on.x, s * px + c * py + on.y]; };
    if (p.showSemaphores && (d.navCurves || []).some((cv) => cv.semaphoreId != null)) {
      const sem = (d.semaphores || []).filter((m) => LIGHT_TYPES.has(m.type));
      if (sem.length) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const m of sem) { x0 = Math.min(x0, m.x); x1 = Math.max(x1, m.x); y0 = Math.min(y0, m.y); y1 = Math.max(y1, m.y); }
        const [x, y] = tx((x0 + x1) / 2, (y0 + y1) / 2); place('light', x, y); lights++;
      }
    }
    for (const sg of d.signs || []) if (STOP_SIGN_MODELS.has(String(sg.model))) { const [x, y] = tx(sg.x, sg.y); place('stop', x, y); stops++; }
    // delivery (unload) spots of company pieces, for the parking assist
    const comp = companiesByPrefab.get(String(p.uid));
    if (comp) { // the company's yard: its outline, parking spots and gates, so the map can zoom to show all of it
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const add = (lx, ly) => { const [x, y] = tx(lx, ly); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
      for (const m of d.mapPoints || []) if (m.type === 'polygon' || m.type === 'road') add(m.x, m.y);
      for (const sp of d.spawnPoints || []) add(sp.x, sp.y);
      for (const nd of d.nodes) add(nd.x, nd.y);
      if (isFinite(x0) && x1 - x0 < 2000 && y1 - y0 < 2000) comp.box = [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)];
      const yd = yardGraph(d, tx); if (yd) { comp.yard = yd; yards++; }
    }
    if (comp) for (const sp of d.spawnPoints || []) if (UNLOAD_TYPES.has(sp.type)) {
      const [x, y] = tx(sp.x, sp.y);
      (comp.spots ||= []).push([Math.round(x * 10) / 10, Math.round(y * 10) / 10, sp.rotation != null ? Math.round((sp.rotation + rot) * 1000) / 1000 : null, sp.type]);
      spots++;
    }
  }
  log(`${lights} traffic lights, ${stops} stop signs, ${spots} delivery spots, ${yards} company yards with driveways`);
  buildPrefabLanes(prefabs, descs, nodes, routing);
  buildLanes(prefabs, descs, routing);
}

// ------------------------------------------------------------------ company yards (map format 11)
// The driveways the map draws inside a company piece (its "road" map points, each linked to its neighbours), so routes
// can go from the trailer through the yard to the gate, and from the gate to the drop-off, around the buildings.
// { p: [x, y, ...] points, e: [a, b, ...] links, x: [points at the yard's gates] } in map coordinates.
function yardGraph(d, tx) {
  const mp = d.mapPoints || [], idx = new Map(), p = [], e = [], gates = [];
  mp.forEach((m, i) => { if (m.type !== 'road') return; const [x, y] = tx(m.x, m.y); idx.set(i, p.length / 2); p.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10); });
  if (p.length < 4) return null;
  const seen = new Set();
  mp.forEach((m, i) => {
    if (m.type !== 'road') return; const a = idx.get(i);
    for (const nb of m.neighbors || []) { const b = idx.get(nb); if (b === undefined || b === a) continue; const k = a < b ? `${a}_${b}` : `${b}_${a}`; if (!seen.has(k)) { seen.add(k); e.push(a, b); } }
    if (m.navNode && Object.entries(m.navNode).some(([k, v]) => v && /^node\d$/.test(k))) gates.push(a);
  });
  if (!e.length) return null;
  if (!gates.length) for (const nd of d.nodes || []) { // no gate flags: the driveway point closest to each of the piece's road connections
    const [nx, ny] = tx(nd.x, nd.y); let best = -1, bd = 40;
    for (let k = 0; k < p.length / 2; k++) { const dd = Math.hypot(p[2 * k] - nx, p[2 * k + 1] - ny); if (dd < bd) { bd = dd; best = k; } }
    if (best >= 0 && !gates.includes(best)) gates.push(best);
  }
  return { p, e, x: gates };
}

// ------------------------------------------------------------------ lanes through junction pieces
// Every way through a junction / interchange / ramp piece is a lane curve in the game (navCurves, in the piece's own
// coordinates, each with a heading at both ends). Drawn as real curved lanes instead of straight lines.
// Which way "rotation" points isn't documented, so it's worked out from the data: the right convention is the
// one where the headings agree with the direction from the start of each curve to its end.
function pickDirConvention(descs) {
  const score = new Array(DIRS.length).fill(0); let n = 0;
  for (const d of descs.values()) for (const cv of d.navCurves || []) {
    if (!cv.start || !cv.end) continue;
    const dx = cv.end.x - cv.start.x, dy = cv.end.y - cv.start.y, L = Math.hypot(dx, dy); if (L < 5) continue;
    for (let k = 0; k < DIRS.length; k++) {
      const [ax, ay] = dirOf(k, cv.start.rotation || 0), [bx, by] = dirOf(k, cv.end.rotation || 0);
      score[k] += ((ax + bx) * dx + (ay + by) * dy) / L;
    }
    if (++n > 200000) break;
  }
  let best = 0; for (let k = 1; k < DIRS.length; k++) if (score[k] > score[best]) best = k;
  const agree = n ? score[best] / (2 * n) : 0;
  log(`lane curves: heading convention ${best} (agreement ${agree.toFixed(2)} over ${n} curves)`);
  return [best, agree];
}
function hermite(p0, m0, p1, m1, steps) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    out.push(h00 * p0[0] + h10 * m0[0] + h01 * p1[0] + h11 * m1[0], h00 * p0[1] + h10 * m0[1] + h01 * p1[1] + h11 * m1[1]);
  }
  return out;
}
// the lanes of one junction that only lead to (or come from) a road you can't drive on: those that end at such a road,
// then those that only led to them. ends: [[start, end] or null, ...]
function deadLanes(ends, uids, nodes) {
  const out = new Set(), dead = uids.filter((u) => DEAD.has(u)); if (!dead.length) return out;
  const near = (list, [x, y]) => list.some((u) => { const n = nodes.get(u); if (!n) return false; const c = Math.cos(n.rotation || 0), s = Math.sin(n.rotation || 0), dx = x - n.x, dy = y - n.y; return Math.abs(dx * c + dy * s) < 1 && Math.abs(-dx * s + dy * c) < 16; }); // across the road's end
  const other = uids.filter((u) => !DEAD.has(u)), same = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 < 0.25;
  ends.forEach((e, i) => { if (e && ((near(dead, e[0]) && !near(other, e[0])) || (near(dead, e[1]) && !near(other, e[1])))) out.add(i); });
  for (let again = out.size > 0; again;) { again = false;
    ends.forEach((e, i) => { if (!e || out.has(i)) return;
      const on = ends.some((q, j) => q && !out.has(j) && j !== i && same(q[0], e[1])) || near(other, e[1]), from = ends.some((q, j) => q && !out.has(j) && j !== i && same(q[1], e[0])) || near(other, e[0]);
      const lostOn = ends.some((q, j) => q && out.has(j) && same(q[0], e[1])), lostFrom = ends.some((q, j) => q && out.has(j) && same(q[1], e[0]));
      if ((!on && lostOn) || (!from && lostFrom)) { out.add(i); again = true; } }); }
  return out;
}
let PF_N = 0;
function buildPrefabLanes(prefabs, descs, nodes, routing) {
  if (!HAS_PREFAB_LANES) return;
  const conv = PREFAB_CONV;
  let curves = 0, skewed = 0, rbs = 0;
  const wayCache = new Map(); let arrows = 0;
  const RB = {}, rbCache = new Map(); // roundabouts (2.12.11): "entry_exit" node pair -> [exit number, x, y, x, y, ...] around the ring
  for (const p of prefabs) {
    if (p.hidden) continue;
    const d = descs.get(p.token); if (!d || !d.nodes || d.nodes.length < 2 || !(d.navCurves || []).length) continue; // dead ends (company yards) stay as drawn
    const origin = d.nodes[p.originNodeIndex || 0], on = nodes.get(String((p.nodeUids || [])[0]));
    if (!origin || !on) continue;
    const rot = (on.rotation || 0) - (origin.rotation || 0), c = Math.cos(rot), s = Math.sin(rot);
    const tp = (lx, ly) => { const px = lx - origin.x, py = ly - origin.y; return [c * px - s * py + on.x, s * px + c * py + on.y]; };
    const tv = ([vx, vy]) => [c * vx - s * vy, s * vx + c * vy];
    // check the placement: every node of the piece must land on the real road node, else its curves would be drawn skewed
    let off = 0;
    const nu = (p.nodeUids || []).length, oc = (p.originNodeIndex || 0) % Math.max(1, nu);
    for (let k = 0; k < d.nodes.length && k < nu; k++) { // description node k <-> nodeUids[k - origin]
      const rn = nodes.get(String(p.nodeUids[(k - oc + nu) % nu])); if (!rn) continue;
      const q = tp(d.nodes[k].x, d.nodes[k].y); off = Math.max(off, Math.hypot(q[0] - rn.x, q[1] - rn.y));
    }
    if (off > 3) { skewed++; continue; } // its road pieces stay drawn instead (keepOrHide)
    // a lane through a crossroads gets no lane lines (they'd criss-cross); ramps and merges do
    const crossing = d.navCurves.length > 2 && (d.semaphores || []).length + (d.signs || []).length > 0 && d.nodes.length >= 3;
    PF_N++; const dropped = deadLanes(d.navCurves.map((cv) => (cv.start && cv.end ? [tp(cv.start.x, cv.start.y), tp(cv.end.x, cv.end.y)] : null)), (p.nodeUids || []).map(String), nodes);
    for (let ci = 0; ci < d.navCurves.length; ci++) {
      const cv = d.navCurves[ci]; if (dropped.has(ci)) continue;
      if (!cv.start || !cv.end) continue;
      const p0 = tp(cv.start.x, cv.start.y), p1 = tp(cv.end.x, cv.end.y), L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (L < 0.5) continue;
      const m0 = tv(dirOf(conv, cv.start.rotation || 0)).map((v) => v * L), m1 = tv(dirOf(conv, cv.end.rotation || 0)).map((v) => v * L);
      const pts = hermite(p0, m0, p1, m1, Math.max(2, Math.min(24, Math.round(L / 6))));
      addFeature('c', { cls: 1, marks: !crossing, pf: PF_N, z0: Math.round((cv.start.z || 0) * 2) / 2, z1: Math.round((cv.end.z || 0) * 2) / 2 }, pts); // pf: which junction, z: height in it (lanes passing over each other don't meet)
      addCurveSegs(pts);
      curves++;
    }
    // where each lane coming up to the junction may go (2.18.0), for the arrows painted on the road: only where the lanes
    // of one way in don't all go the same way. tile.w = [x, y (half metres), heading, directions as in lane guidance]
    let wi = wayCache.get(p.token); if (!wi) wayCache.set(p.token, (wi = lanesOf(d)));
    for (const L of wi) {
      if (L.length < 2 || L.every((l) => l.chars === L[0].chars)) continue;
      for (const l of L) {
        const cv = d.navCurves[l.c0]; if (!cv || !cv.start || !l.chars || dropped.has(l.c0)) continue;
        const [x, y] = tp(cv.start.x, cv.start.y), h = tv(dirOf(conv, cv.start.rotation || 0)), S0 = LEVELS[0].size, tx = Math.floor(x / S0), ty = Math.floor(y / S0), b = buckets[0].get(`${tx}_${ty}`);
        if (b) { (b.w ||= []).push([Math.round((x - tx * S0) * 2), Math.round((y - ty * S0) * 2), Math.round(Math.atan2(h[1], h[0]) * 180 / Math.PI), l.chars, crossing ? 1 : 0]); arrows++; }
      }
    }
    let ways = rbCache.get(p.token); if (!ways) rbCache.set(p.token, (ways = roundaboutWays(d)));
    if (ways.length && routing && p.nodeUids && p.nodeUids.length) {
      const cu = (p.originNodeIndex || 0) % p.nodeUids.length;
      const uids = cu ? p.nodeUids.slice(-cu).concat(p.nodeUids.slice(0, -cu)) : p.nodeUids; // description node k <-> uids[k]
      for (const w of ways) {
        const a = routing.idx.get(String(uids[w.k])), b = routing.idx.get(String(uids[w.j])); if (a === undefined || b === undefined) continue;
        const line = [];
        for (const ci of w.chain) {
          const cv = d.navCurves[ci]; if (!cv || !cv.start || !cv.end) continue;
          const p0 = tp(cv.start.x, cv.start.y), p1 = tp(cv.end.x, cv.end.y), L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (L < 0.5) continue;
          const m0 = tv(dirOf(conv, cv.start.rotation || 0)).map((v) => v * L), m1 = tv(dirOf(conv, cv.end.rotation || 0)).map((v) => v * L);
          const pts = hermite(p0, m0, p1, m1, Math.max(2, Math.min(12, Math.round(L / 4))));
          for (let q = line.length ? 2 : 0; q < pts.length; q += 2) line.push(Math.round(pts[q] * 10) / 10, Math.round(pts[q + 1] * 10) / 10);
        }
        if (line.length >= 4) { RB[`${a}_${b}`] = [w.exitNo, ...line]; rbs++; }
      }
    }
  }
  fs.rmSync(path.join(OUT, 'ferries.json'), { force: true }); // made anew from this build's game files when the map loads
  fs.writeFileSync(path.join(OUT, 'rb.json.gz'), zlib.gzipSync(JSON.stringify(RB), { level: 9 }));
  log(`${rbs} ways round roundabouts`);
  log(`${arrows} lanes with a direction of their own at junctions`);
  log(`${curves} lane curves through junctions and interchanges` + (skewed ? ` (${skewed} pieces whose curves didn't line up with the roads are drawn as roads instead)` : ''));
}

// ------------------------------------------------------------------ lane guidance
// For every way through an intersection piece that has more than one lane coming in:
// which lanes there are (and where each can go), and which of them lead where you're going.
// Stored per pair of road nodes (entry -> exit), as in the routing graph.
// Branch letters: T straight; a b c d = slight, normal, sharp right, U-turn right; A B C D = the same to the left.
function branchChar(rad) {
  let d = (rad * 180) / Math.PI; while (d > 180) d -= 360; while (d < -180) d += 360;
  const a = Math.abs(d), right = d > 0;
  const c = a <= 12 ? 'T' : a <= 70 ? 'a' : a <= 110 ? 'b' : a <= 160 ? 'c' : 'd';
  return c === 'T' ? c : right ? c : c.toUpperCase();
}
// a junction piece's ways in: for each of its road nodes the lanes coming in, left to right, each with where it can go
function lanesOf(d) {
    const endOf = new Map(); d.nodes.forEach((nd, k) => (nd.outputLanes || []).forEach((c) => endOf.set(c, k)));
    const curves = d.navCurves || [];
    // lanes left to right as the driver sees them (a few pieces list them the other way round)
    const leftToRight = (lanes) => {
      let hx = 0, hy = 0;
      for (const c0 of lanes) { const cv = curves[c0]; if (!cv || !cv.start || !cv.end) continue; const dx = cv.end.x - cv.start.x, dy = cv.end.y - cv.start.y, L = Math.hypot(dx, dy) || 1; hx += dx / L; hy += dy / L; }
      if (!hx && !hy) return lanes;
      const lat = (c0) => { const cv = curves[c0]; return cv && cv.start ? cv.start.x * -hy + cv.start.y * hx : 0; }; // + = right of travel
      return lanes.slice().sort((a, b) => lat(a) - lat(b));
    };
    return d.nodes.map((nd) => leftToRight(nd.inputLanes || []).map((c0) => {
      const ends = new Map(), seen = new Set();
      const walk = (c, depth) => {
        if (seen.has(c) || depth > 40 || !curves[c]) return; seen.add(c);
        if (endOf.has(c)) { const ch = branchChar((curves[c].end.rotation || 0) - (curves[c0].start.rotation || 0)); if (!ends.has(endOf.get(c))) ends.set(endOf.get(c), ch); return; }
        for (const nx of curves[c].nextLines || []) walk(nx, depth + 1);
      };
      walk(c0, 0);
      return { c0, chars: [...new Set(ends.values())].sort().join(''), ends };
    }));
  }
function buildLanes(prefabs, descs, routing) {
  const out = {}; let n = 0;
  const laneCache = new Map(); // token -> per input node: [{chars, ends:Map(endNode->char)}]
  for (const p of prefabs) {
    if (p.hidden) continue;
    const d = descs.get(p.token); if (!d || !d.nodes || d.nodes.length < 2 || !p.nodeUids) continue;
    let info = laneCache.get(p.token); if (!info) laneCache.set(p.token, (info = lanesOf(d)));
    const c = (p.originNodeIndex || 0) % p.nodeUids.length;
    const uids = c ? p.nodeUids.slice(-c).concat(p.nodeUids.slice(0, -c)) : p.nodeUids; // description node k <-> uids[k]
    info.forEach((lanes, k) => {
      if (lanes.length < 2) return;
      const a = routing.idx.get(String(uids[k])); if (a === undefined) return;
      const targets = new Set(); lanes.forEach((l) => l.ends.forEach((_, j) => targets.add(j)));
      for (const j of targets) {
        if (j === k) continue;
        const b = routing.idx.get(String(uids[j])); if (b === undefined) continue;
        out[`${a}_${b}`] = lanes.map((l) => (l.ends.has(j) ? `${l.chars}>${l.ends.get(j)}` : l.chars)).join('|');
        n++;
      }
    });
  }
  fs.writeFileSync(path.join(OUT, 'lanes.json.gz'), zlib.gzipSync(JSON.stringify(out), { level: 9 }));
  log(`lane guidance for ${n} ways through intersections`);
}

// ------------------------------------------------------------------ exit signs
// Signs that give an exit number ("EXIT 358", with the places and road shields on the same sign), so directions can
// say "Take exit 358 toward Fairview" like the game's own GPS. Stored as [x, y, number, direction, toward, [shields]].
function buildExits() {
  const file = path.join(args.parsed, `${MAP}-signs.json`);
  if (!fs.existsSync(file)) { log('no sign file: exits without numbers'); return; }
  const strip = (t) => String(t).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  const SUFFIX = /^(street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|parkway|pkwy|way|lane|ln|highway|hwy|freeway|fwy|expressway|expy|place|pl|court|ct|center|centre|city|airport|park|beach|junction|springs|falls|valley)\b/i;
  const out = [], seen = new Map();
  for (const sg of readJson(file)) {
    const items = sg.textItems || []; if (!items.length) continue;
    let no = null, dir = ''; const lines = [], shields = [];
    for (const it of items) {
      if (typeof it !== 'string') continue;
      if (it.startsWith('/')) { const m = it.match(/\/def\/sign\/atlas\/([a-z]{2}_\d{1,4}[a-z]?)(?:_\d+)?\.sii$/i); if (m && !shields.includes(m[1].toLowerCase())) shields.push(m[1].toLowerCase()); continue; }
      const t = strip(it); if (!t) continue;
      const ex = t.match(/^EXIT\s+(\d{1,4}\s?[A-Z]?(?:-[A-Z])?)\b/i);
      if (ex) { if (!no) no = ex[1].replace(/\s+/g, '').toUpperCase(); continue; }
      if (/^(north|south|east|west)$/i.test(t)) { if (!dir) dir = t[0].toUpperCase() + t.slice(1).toLowerCase(); continue; }
      if (/mile|[½¼¾]|^\d+(\.\d+)?$|^(next|only|exit|left|right|lane|to|jct|junction)$/i.test(t) || t.length > 40) continue;
      lines.push(t);
    }
    // a street word on its own line ("Avenue") belongs with the name next to it ("Hampden Avenue")
    for (let i = 0; i < lines.length; i++) {
      if (!(new RegExp(SUFFIX.source + '$', 'i').test(lines[i]) || /^[a-z]/.test(lines[i])) || lines.length < 2) continue;
      if (i > 0) { lines[i - 1] += ' ' + lines[i]; lines.splice(i, 1); i--; } else { lines[1] = lines[1] + ' ' + lines[0]; lines.splice(0, 1); i--; }
    }
    if (!no) continue;
    const toward = lines.filter((l) => /[a-z]/i.test(l)).slice(0, 2).join(', ');
    const x = Math.round(sg.x), y = Math.round(sg.y), key = `${no}|${toward}|${Math.round(x / 40)}|${Math.round(y / 40)}`;
    if (seen.has(key)) continue; seen.set(key, 1);
    out.push([x, y, no, dir, toward, shields.slice(0, 3)]);
  }
  PLACES.exits = out;
  log(`${out.length} exit signs with numbers`);
}

// ------------------------------------------------------------------ main
const routing = buildRouting();
buildPlaces(routing);
initBridges();
await readGeojson();
for (const [props, flat] of SCENERY) addFeature('r', props, flat); // scenery roads joined onto junctions (2.15.0)
for (const { props, pts, shift } of GAME_ROADS || []) {
  addFeature('r', { ...props, onlyL0: true }, simplify(shiftRight(pts, shift), 0.05));
  if (BRIDGES) for (const b of BRIDGES.runs(simplify(pts, 0.05))) { addFeature('g', { ...props, h: b.h }, shiftRight(b.pts, shift)); BRIDGE_PIECES++; }
}
for (const d of BRIDGES ? DECKS : []) { // flags 512: lanes both ways in one deck, white edges both sides
  const [[ax, ay], [bx, by]] = d.mids, [x0, y0, x1, y1] = d.line, L2 = (x1 - x0) ** 2 + (y1 - y0) ** 2, on = (x, y) => { const t = Math.max(0, Math.min(1, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / L2)); return [ax + (bx - ax) * t, ay + (by - ay) * t]; };
  for (const b of BRIDGES.runs(d.line)) { const p = b.pts; addFeature('g', { cls: 1, lanes: d.n, left: 0, right: d.n, flags: 512, shL: d.sh, shR: d.sh, h: b.h }, [...on(p[0], p[1]), ...on(p[p.length - 2], p[p.length - 1])]); BRIDGE_PIECES++; }
}
BRIDGES = null;
{ // buildings (when the unpacker's footprints step has run)
  const fp = path.join(args.gen, `${GAME}-footprints.geojson`);
  if (fs.existsSync(fp)) {
    const list = await readFootprints(fp, GAME);
    let n = 0;
    for (const [k, arr] of tileBuildings(list, LEVELS[0].size)) {
      const [tx, ty] = k.split('_').map(Number); const b = bucket(0, tx, ty); b.b = arr; n += arr.length;
    }
    log(`${n} buildings`);
  } else log('no building footprints (optional)');
}
buildTraffic(routing);
keepOrHide();
buildExits();
for (const c of PLACES.companies) delete c.pfx;
log(`${PLACES.shields.length} road signs` + (PLACES.shields.length ? ` (e.g. ${[...new Set(PLACES.shields.slice(0, 400).map((s) => s[2]))].slice(0, 8).join(', ')})` : ''));
fs.writeFileSync(path.join(OUT, 'places.json'), JSON.stringify(PLACES));
const tileIndex = writeTiles();
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({
  game: GAME, version: 18, appVersion: (() => { try { return JSON.parse(fs.readFileSync(new URL('../version.json', import.meta.url), 'utf8')).version; } catch { return ''; } })(), builtAt: new Date().toISOString(),
  bounds: Object.fromEntries(Object.entries(bounds).map(([k, v]) => [k, Math.round(v)])),
  levels: tileIndex, farview: 1, ...(GAME_ROADS ? { exactRoads: 1 } : {}), // exactRoads: lanes sit where the game has them, centre gaps are the game's own
}));
// road surfaces (map format 14, 2.13.0): all the asphalt round each tile as one shape with its edge lines, plus each
// two-way road's centre gap (turn lane / median), worked out from the finished tiles (see surfaces.mjs)
// Each of these reads the finished map from disk, so each runs as its own program (2.17.0): this one still holds the
// whole game map in memory, and for all of Europe the two together ran a PC with 8 GB out of it.
//   surfaces: the asphalt; markings: painted lines (map format 17) by each country's rules (web/markings.json);
//   dryland: land under towns that sit on the background's water
for (const step of ['surfaces', 'markings', 'dryland']) {
  const r = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(new URL(`./${step}.mjs`, import.meta.url)), OUT], { stdio: 'inherit' });
  if (r.status !== 0) { log(`${step}: stopped early (${r.error ? r.error.message : 'code ' + r.status})`); if (step === 'surfaces') process.exit(1); }
}
log('done ->', OUT);
