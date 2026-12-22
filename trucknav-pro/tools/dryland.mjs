// Dry land (2.17.0): the water in the background is the real world's coast and lakes, laid over the game's map, so where
// the game's towns don't sit exactly where the real ones do their streets and houses stood in the sea (New Orleans,
// Seattle). Where the game has a town, there is land: its buildings and the streets between them, grown outwards and
// rounded off, are taken out of the water. Only in towns: a road crossing water on its own (a bridge, a causeway)
// keeps the water round it.
// Output: dry.json.gz = { v: 1, p: [ring, ...] } metres, each ring [x, y, dx, dy, ...]; drawn over the water by the app.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const ClipperLib = createRequire(import.meta.url)('./vendor/clipper.cjs');
const HOUSE_M = 55, STREET_M = 40, JOIN_M = 110, BLOCK = 250, TOWN = 4, CELL = 80, MIN_M2 = 2500;
const { Clipper, ClipperOffset, Paths, PolyType, ClipType, PolyFillType, JoinType, EndType } = ClipperLib;
const run = (type, A, B) => { const c = new Clipper(); c.AddPaths(A, PolyType.ptSubject, true); if (B) c.AddPaths(B, PolyType.ptClip, true); const o = new Paths(); c.Execute(type, o, PolyFillType.pftNonZero, PolyFillType.pftNonZero); return o; };
const grow = (P, d) => { const co = new ClipperOffset(2, 1); co.AddPaths(P, JoinType.jtRound, EndType.etClosedPolygon); const o = new Paths(); co.Execute(o, d); return o; };
// houses: [x, y, ...] middles; streets: [x, y, ...] points along roads and junction lanes; water: [ring of {X, Y}] -> rings of land
export function dryLand(houses, streets, water, corners = []) {
  if ((!houses.length && !corners.length) || !water.length) return [];
  const g = new Map(), key = (x, y) => Math.floor(x / CELL) * 1e6 + Math.floor(y / CELL); for (let i = 0; i < houses.length; i += 2) { const k = key(houses[i], houses[i + 1]); g.set(k, (g.get(k) || 0) + 1); }
  const town = (x, y) => { let n = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += g.get(key(x + i * CELL, y + j * CELL)) || 0; return n >= TOWN || block(x, y); };
  // corners: street junctions with lights or signs. Two or more within a few blocks: a town, houses or not
  const cg = new Map(), had = new Set(), ck = (x, y) => Math.floor(x / BLOCK) * 1e6 + Math.floor(y / BLOCK); for (let i = 0; i < corners.length; i += 2) { const o = `${Math.round(corners[i] / 60)},${Math.round(corners[i + 1] / 60)}`; if (had.has(o)) continue; had.add(o); const k = ck(corners[i], corners[i + 1]); cg.set(k, (cg.get(k) || 0) + 1); }
  const block = (x, y) => { let n = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += cg.get(ck(x + i * BLOCK, y + j * BLOCK)) || 0; return n >= 2; };
  const oct = (x, y, r) => Array.from({ length: 10 }, (_, i) => ({ X: Math.round(x + r * Math.cos((i / 5) * Math.PI)), Y: Math.round(y + r * Math.sin((i / 5) * Math.PI)) })), P = [], seen = new Set();
  const put = (x, y, r) => { const k = `${Math.round(x / 20)},${Math.round(y / 20)},${r}`; if (!seen.has(k)) { seen.add(k); P.push(oct(x, y, r)); } };
  for (let i = 0; i < houses.length; i += 2) if (town(houses[i], houses[i + 1])) put(houses[i], houses[i + 1], HOUSE_M);
  for (let i = 0; i < streets.length; i += 2) if (town(streets[i], streets[i + 1])) put(streets[i], streets[i + 1], STREET_M);
  if (!P.length) return [];
  const land = grow(grow(run(ClipType.ctUnion, P), JOIN_M), -JOIN_M).filter((r) => { const a = Clipper.Area(r); return a > 0 || -a > 150000; }); // ponds inside a town under 15 ha: filled
  // a little past the shore, so no thread of water is left between the town and the real coast
  const wet = run(ClipType.ctIntersection, land, water); if (!wet.length) return [];
  return Clipper.CleanPolygons(grow(wet, 6), 2).filter((r) => r.length > 2 && Math.abs(Clipper.Area(r)) > MIN_M2);
}
export function addDryLand(dir, natureDir, log = console.log) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')), L0 = meta.levels[0], size = L0.size, nd = path.join(natureDir, meta.game), idx = path.join(nd, 'index.json'), dst = path.join(dir, 'dry.json.gz');
  if (!fs.existsSync(idx)) return; const N = JSON.parse(fs.readFileSync(idx, 'utf8')).levels[0], have = new Set(N.tiles), S = N.size, gz = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)));
  const groups = new Map(); for (const k of L0.tiles) { const [x, y] = k.split('_').map(Number), b = `${Math.floor((x * size) / S)}_${Math.floor((y * size) / S)}`; if (!have.has(b)) continue; if (!groups.has(b)) groups.set(b, []); groups.get(b).push(k); }
  const out = []; let m2 = 0;
  for (const [b, keys] of groups) {
    const [bx, by] = b.split('_').map(Number), water = [];
    for (const [kind, ...rings] of gz(path.join(nd, 'N0', `${b}.json.gz`)).p || []) { if (kind !== 0) continue; for (const e of rings) { let x = bx * S, y = by * S; const r = []; for (let i = 0; i < e.length; i += 2) { x += e[i]; y += e[i + 1]; r.push({ X: Math.round(x), Y: Math.round(y) }); } if (r.length > 2) water.push(r); } }
    if (!water.length) continue;
    const houses = [], streets = [], corners = [];
    for (const k of keys) {
      const f = path.join(dir, 'tiles', 'L0', `${k}.json.gz`); if (!fs.existsSync(f)) continue; const d = gz(f), [tx, ty] = k.split('_').map(Number), ox = tx * size, oy = ty * size;
      for (const [, e] of d.b || []) { let x = 0, y = 0, sx = 0, sy = 0; for (let i = 0; i < e.length; i += 2) { x += e[i]; y += e[i + 1]; sx += x; sy += y; } houses.push(ox + sx / e.length, oy + sy / e.length); }
      for (const [, marks, e] of d.c || []) if (!marks) { let x = 0, y = 0; for (let i = 0; i < e.length; i += 2) { x += e[i]; y += e[i + 1]; } corners.push(ox + (e[0] + x) / 4, oy + (e[1] + y) / 4); } // the middle of each lane through a junction
      for (const e of [...(d.r || []).map((r) => r[2]), ...(d.c || []).map((c) => c[2])]) { let x = ox + e[0] / 2, y = oy + e[1] / 2; streets.push(x, y); for (let i = 2; i < e.length; i += 2) { const dx = e[i] / 2, dy = e[i + 1] / 2, n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 25)); for (let q = 1; q <= n; q++) streets.push(x + (dx * q) / n, y + (dy * q) / n); x += dx; y += dy; } }
    }
    for (const r of dryLand(houses, streets, water, corners)) { m2 += Clipper.Area(r); const o = []; let px = 0, py = 0; for (const q of r) { o.push(q.X - px, q.Y - py); px = q.X; py = q.Y; } out.push(o); }
  }
  fs.writeFileSync(dst, zlib.gzipSync(JSON.stringify({ v: 1, p: out }), { level: 9 }));
  log(`dry land: ${out.length} pieces under towns (${(m2 / 1e6).toFixed(1)} km2)`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) { const dir = process.argv[2]; if (!dir) { console.log('usage: node tools/dryland.mjs <map folder>'); process.exit(1); } addDryLand(dir, path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'nature')); }
