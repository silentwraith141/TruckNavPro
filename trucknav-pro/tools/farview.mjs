// The roads of the regional map (tiles/L1) again, from the unpacker's own output (2.18.3): maps built before 2.18.2 left
// out every road piece under 150 m there, so smaller roads came out as dashes. Half a minute, no rebuild. The same roads
// as build-mapdata.mjs puts there. node tools/farview.mjs <map folder> [<game>.geojson]
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { toGame } from './projection.mjs';
import { cutHairpins } from './hairpins.mjs';
const CLASS = { freeway: 0, divided: 1, local: 2 };
function simplify(p, tol) { // Douglas-Peucker, as in build-mapdata.mjs
  const n = p.length / 2; if (n <= 2) return p; const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]];
  while (st.length) { const [s, e] = st.pop(), ax = p[2 * s], ay = p[2 * s + 1], dx = p[2 * e] - ax, dy = p[2 * e + 1] - ay, L = dx * dx + dy * dy; let b = -1, bi = -1;
    for (let i = s + 1; i < e; i++) { const t = L ? Math.max(0, Math.min(1, ((p[2 * i] - ax) * dx + (p[2 * i + 1] - ay) * dy) / L)) : 0, d = (ax + t * dx - p[2 * i]) ** 2 + (ay + t * dy - p[2 * i + 1]) ** 2; if (d > b) { b = d; bi = i; } }
    if (b > tol * tol) { keep[bi] = 1; st.push([s, bi], [bi, e]); } }
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(p[2 * i], p[2 * i + 1]); return o;
}
export async function redrawFar(dir, geojson = null, log = console.log) {
  const mf = path.join(dir, 'meta.json'), meta = JSON.parse(fs.readFileSync(mf, 'utf8')), game = meta.game, lv = meta.levels[1];
  if (meta.farview >= 1 || !lv) return false;
  const file = geojson || path.join(dir, '..', '..', 'work', game, 'gen', `${game}.geojson`);
  if (!fs.existsSync(file)) { log('regional roads: left as they are (the unpacked map files are gone); a map rebuild fills their gaps'); return false; }
  const size = lv.size, tiles = new Map(); let n = 0;
  for await (let line of readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity })) {
    line = line.trim(); if (!line.startsWith('{"')) continue; if (line.endsWith(',')) line = line.slice(0, -1);
    let f; try { f = JSON.parse(line); } catch { continue; } const p = f.properties || {}, g = f.geometry;
    if (!g || p.type !== 'road' || g.type !== 'LineString' || p.hidden) continue; const cls = CLASS[p.roadType]; if (cls === undefined) continue;
    const flat = []; for (const c of g.coordinates) { const q = toGame(game, c[0], c[1]); flat.push(q[0], q[1]); }
    for (const part of p.prefab ? [flat] : cutHairpins(flat)) {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i < part.length; i += 2) { a = Math.min(a, part[i]); c = Math.max(c, part[i]); b = Math.min(b, part[i + 1]); d = Math.max(d, part[i + 1]); } if (!isFinite(a)) continue;
      const pts = simplify(part, 12), x0 = Math.floor(a / size), x1 = Math.floor(c / size), y0 = Math.floor(b / size), y1 = Math.floor(d / size); if ((x1 - x0 + 1) * (y1 - y0 + 1) > 64) continue; n++;
      for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) { const e = []; let px = 0, py = 0; for (let i = 0; i < pts.length; i += 2) { const x = Math.round((pts[i] - tx * size) * 2), y = Math.round((pts[i + 1] - ty * size) * 2); e.push(x - px, y - py); px = x; py = y; }
        const k = `${tx}_${ty}`; if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push([cls, (p.leftLanes || 0) + (p.rightLanes || 0), e]); }
    }
  }
  if (!n) return false; // an empty or broken file: keep what's there
  const have = new Set(lv.tiles);
  for (const [k, r] of tiles) { const f = path.join(dir, 'tiles', 'L1', `${k}.json.gz`), t = have.has(k) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(f))) : { a: [], p: [], r: [], f: [], i: [] };
    t.r = r.sort((x, y) => y[0] - x[0]); fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(t), { level: 9 })); if (!have.has(k)) { have.add(k); lv.tiles.push(k); } }
  meta.farview = 1; fs.writeFileSync(mf, JSON.stringify(meta)); log(`regional roads: ${n} pieces in ${tiles.size} tiles`); return true;
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) await redrawFar(process.argv[2], process.argv[3] || null);
