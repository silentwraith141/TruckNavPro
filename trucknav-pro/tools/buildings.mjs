// Building footprints from the map unpacker's "footprints" step (<game>-footprints.geojson):
// one box per building model the map designers placed, with its height in metres.
import fs from 'node:fs';
import readline from 'node:readline';
import { toGame } from './projection.mjs';

export async function readFootprints(file, game, keep = () => true) {
  const out = [];
  if (!file || !fs.existsSync(file)) return out;
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (let line of rl) {
    line = line.trim(); if (!line.startsWith('{"')) continue;
    if (line.endsWith(',')) line = line.slice(0, -1);
    let f; try { f = JSON.parse(line); } catch { continue; }
    const g = f.geometry; if (!g || g.type !== 'Polygon') continue;
    const ring = []; for (const c of g.coordinates[0].slice(0, -1)) { const p = toGame(game, c[0], c[1]); ring.push(p[0], p[1]); }
    if (ring.length < 6) continue;
    let cx = 0, cy = 0; for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cy += ring[i + 1]; } cx /= ring.length / 2; cy /= ring.length / 2;
    const h = Math.max(2, Math.min(300, Number((f.properties || {}).height) || 6));
    // skip tiny props (signs, bins) and huge boxes (terrain pieces, whole yards)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); }
    const w = x1 - x0, d = y1 - y0;
    if (Math.min(w, d) < 2.5 || Math.max(w, d) > 400 || h < 3) continue;
    if (!keep(cx, cy)) continue;
    out.push({ h: Math.round(h), ring, cx, cy });
  }
  return out;
}
// add buildings to full-detail tiles (2000 m): tile.b = [[height, delta-encoded half-metre ring], ...]
export function tileBuildings(buildings, size = 2000) {
  const tiles = new Map();
  for (const b of buildings) {
    const tx = Math.floor(b.cx / size), ty = Math.floor(b.cy / size), ox = tx * size, oy = ty * size, k = `${tx}_${ty}`;
    const enc = []; let px = 0, py = 0;
    for (let i = 0; i < b.ring.length; i += 2) { const x = Math.round((b.ring[i] - ox) * 2), y = Math.round((b.ring[i + 1] - oy) * 2); enc.push(x - px, y - py); px = x; py = y; }
    if (!tiles.has(k)) tiles.set(k, []);
    tiles.get(k).push([b.h, enc]);
  }
  return tiles;
}
