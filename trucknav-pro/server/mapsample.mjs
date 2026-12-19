// "Save map sample" (2.12.14): the map around the truck (6 x 6 km) as one file for a bug report, so a problem with
// roads, junctions or routing can be looked at on the real map. It's a small TruckNav Pro map folder: the tiles, the
// road graph re-numbered for just this area, lane guidance, roundabouts and places, packed as JSON (gzip).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export function mapSample(md, dir, x, y, extra = {}) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  const L0 = meta.levels[0].size, tx = Math.floor(x / L0), ty = Math.floor(y / L0);
  const box = [(tx - 1) * L0, (ty - 1) * L0, (tx + 2) * L0, (ty + 2) * L0];
  const inBox = (px, py, pad = 0) => px >= box[0] - pad && px <= box[2] + pad && py >= box[1] - pad && py <= box[3] + pad;
  const files = {};
  const add = (name, buf) => { files[name] = Buffer.from(buf).toString('base64'); };

  // tiles of every level that cover the area
  meta.levels = meta.levels.map((lv, li) => {
    const keep = (lv.tiles || []).filter((k) => { const [a, b] = k.split('_').map(Number); return a * lv.size < box[2] && (a + 1) * lv.size > box[0] && b * lv.size < box[3] && (b + 1) * lv.size > box[1]; });
    for (const k of keep) { const f = path.join(dir, 'tiles', `L${li}`, `${k}.json.gz`); if (fs.existsSync(f)) add(`tiles/L${li}/${k}.json.gz`, fs.readFileSync(f)); }
    return { ...lv, tiles: keep };
  });
  meta.sample = { box, x: Math.round(x), y: Math.round(y), ...extra };
  add('meta.json', JSON.stringify(meta));

  // the road graph inside the area (+300 m), re-numbered
  const idx = new Map(), xs = [], ys = [], rs = [];
  for (let i = 0; i < md.N; i++) if (inBox(md.x[i], md.y[i], 300)) { idx.set(i, xs.length); xs.push(md.x[i]); ys.push(md.y[i]); rs.push(md.rot ? md.rot[i] : 0); }
  const N = xs.length, off = new Uint32Array(2 * N + 1), to = [], dist = [], dur = [], flags = [];
  // edges in state order of the new numbering, only to nodes in the area
  const order = [...idx.entries()].sort((a, b) => a[1] - b[1]);
  let e = 0;
  for (const [i, ni] of order) for (let d = 0; d < 2; d++) {
    off[ni * 2 + d] = e;
    const s = i * 2 + d;
    for (let k = md.off[s]; k < md.off[s + 1]; k++) {
      const j = md.to[k] >> 1; if (!idx.has(j)) continue;
      to.push(idx.get(j) * 2 + (md.to[k] & 1)); dist.push(md.dist[k]); dur.push(md.dur[k]); flags.push(md.flags[k]); e++;
    }
  }
  off[2 * N] = e;
  const E = to.length, pad = new Uint8Array((4 - (E % 4)) % 4);
  const parts = [new Uint32Array([0x52474e56, 2, N, E]), new Float32Array(xs), new Float32Array(ys), off, new Uint32Array(to), new Float32Array(dist), new Float32Array(dur), new Uint8Array(flags), pad, new Float32Array(rs)];
  add('route.bin', Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength))));

  // places in the area; node numbers re-mapped (a place whose road node is outside is left out)
  const places = {};
  for (const [k, v] of Object.entries(md.places)) {
    if (!Array.isArray(v)) { places[k] = v; continue; }
    places[k] = v.filter((p) => {
      const px = Array.isArray(p) ? p[0] : p && p.x, py = Array.isArray(p) ? p[1] : p && p.y;
      if (px == null || !inBox(px, py, 300)) return false;
      if (p && !Array.isArray(p) && p.node != null && !idx.has(p.node)) return false;
      return true;
    }).map((p) => (p && !Array.isArray(p) && p.node != null ? { ...p, node: idx.get(p.node) } : p));
  }
  add('places.json', JSON.stringify(places));
  // lane guidance and roundabouts between nodes in the area
  const remap = (m) => { const o = {}; if (m) for (const [k, v] of m) { const [a, b] = k.split('_').map(Number); if (idx.has(a) && idx.has(b)) o[`${idx.get(a)}_${idx.get(b)}`] = v; } return o; };
  add('lanes.json.gz', zlib.gzipSync(JSON.stringify(remap(md.lanes))));
  add('rb.json.gz', zlib.gzipSync(JSON.stringify(remap(md.rb))));
  return zlib.gzipSync(JSON.stringify({ app: 'TruckNav Pro map sample', v: 1, game: meta.game, files }), { level: 9 });
}
