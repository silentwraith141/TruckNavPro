// Cuts a circle (center lon/lat, radius in real-world miles) out of a built TruckNav Pro map
// (meta.json, places.json, route.bin, tiles/) for the browser test version.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { toGame } from './projection.mjs';
import { tileBuildings } from './buildings.mjs';

export function regionCircle(game, lon, lat, miles) { const [cx, cy] = toGame(game, lon, lat), R = (miles * 1609.34) / (game === 'ets2' ? 19 : 20); return { cx, cy, R, inside: (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= R * R }; }

export function cutRegion(src, out, { lon, lat, miles, buildings = null }) {
  const meta = JSON.parse(fs.readFileSync(path.join(src, 'meta.json'), 'utf8'));
  const game = meta.game, scale = game === 'ets2' ? 19 : 20;
  const [cx, cy] = toGame(game, lon, lat), R = (miles * 1609.34) / scale, R2 = R * R;
  const inside = (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= R2;
  fs.mkdirSync(out, { recursive: true });

  // routing graph: nodes in the circle, edges between them
  const buf = fs.readFileSync(path.join(src, 'route.bin')), ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const h = new Uint32Array(ab, 0, 4), N = h[2], E = h[3]; let o = 16;
  const take = (T, n) => { const a = new T(ab, o, n); o += n * T.BYTES_PER_ELEMENT; return a; };
  const X = take(Float32Array, N), Y = take(Float32Array, N), off = take(Uint32Array, 2 * N + 1), to = take(Uint32Array, E), dist = take(Float32Array, E), dur = take(Float32Array, E), flags = new Uint8Array(ab, o, E);
  const ver = h[1], ROT = ver >= 2 ? new Float32Array(ab, o + E + ((4 - (E % 4)) % 4), N) : null;
  const map = new Int32Array(N).fill(-1); let n = 0;
  for (let i = 0; i < N; i++) if (inside(X[i], Y[i])) map[i] = n++;
  const nx = new Float32Array(n), ny = new Float32Array(n), nr = new Float32Array(n);
  for (let i = 0; i < N; i++) if (map[i] >= 0) { nx[map[i]] = X[i]; ny[map[i]] = Y[i]; if (ROT) nr[map[i]] = ROT[i]; }
  const states = []; for (let i = 0; i < N; i++) if (map[i] >= 0) states.push(i);
  const fo = new Uint32Array(2 * n + 1), to2 = [], d2 = [], t2 = [], f2 = [];
  for (const i of states) { const j = map[i]; for (const s of [0, 1]) { fo[2 * j + s] = to2.length; for (let e = off[2 * i + s]; e < off[2 * i + s + 1]; e++) { const t = map[to[e] >> 1]; if (t < 0) continue; to2.push(t * 2 + (to[e] & 1)); d2.push(dist[e]); t2.push(dur[e]); f2.push(flags[e]); } } }
  fo[2 * n] = to2.length;
  const parts = [new Uint32Array([0x52474e56, ROT ? 2 : 1, n, to2.length]), nx, ny, fo, new Uint32Array(to2), new Float32Array(d2), new Float32Array(t2), new Uint8Array(f2), ...(ROT ? [new Uint8Array((4 - (to2.length % 4)) % 4), nr] : [])];
  fs.writeFileSync(path.join(out, 'route.bin'), Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength))));

  // lane guidance for the kept nodes
  const lf = path.join(src, 'lanes.json.gz');
  if (fs.existsSync(lf)) {
    const all = JSON.parse(zlib.gunzipSync(fs.readFileSync(lf)).toString('utf8')), keep = {};
    for (const [k, v] of Object.entries(all)) { const [a, b] = k.split('_').map(Number); if (map[a] >= 0 && map[b] >= 0) keep[`${map[a]}_${map[b]}`] = v; }
    fs.writeFileSync(path.join(out, 'lanes.json.gz'), zlib.gzipSync(JSON.stringify(keep)));
  }
  // places
  const pl = JSON.parse(fs.readFileSync(path.join(src, 'places.json'), 'utf8'));
  const cities = pl.cities.filter((c) => inside(c.x, c.y));
  const companies = pl.companies.filter((c) => map[c.node] >= 0).map((c) => ({ ...c, node: map[c.node] }));
  const services = (pl.services || []).filter((c) => map[c.node] >= 0).map((c) => ({ ...c, node: map[c.node] }));
  const shields = (pl.shields || []).filter((q) => inside(q[0], q[1]));
  fs.writeFileSync(path.join(out, 'places.json'), JSON.stringify({ cities, companies, services, shields }));

  // tiles touching the circle
  const levels = meta.levels.map((lv, li) => {
    const keep = lv.tiles.filter((k) => { const [tx, ty] = k.split('_').map(Number); const qx = Math.max(tx * lv.size, Math.min(cx, (tx + 1) * lv.size)), qy = Math.max(ty * lv.size, Math.min(cy, (ty + 1) * lv.size)); return (qx - cx) ** 2 + (qy - cy) ** 2 <= R2; });
    const dir = path.join(out, 'tiles', `L${li}`); fs.mkdirSync(dir, { recursive: true });
    for (const k of keep) fs.copyFileSync(path.join(src, 'tiles', `L${li}`, `${k}.json.gz`), path.join(dir, `${k}.json.gz`));
    return { size: lv.size, tiles: keep };
  });
  if (buildings && buildings.length) { // buildings from the unpacker's footprints step
    const dir = path.join(out, 'tiles', 'L0');
    for (const [k, arr] of tileBuildings(buildings, levels[0].size)) {
      const f = path.join(dir, `${k}.json.gz`);
      const t = fs.existsSync(f) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(f))) : { a: [], p: [], r: [], f: [], i: [] };
      t.b = arr; fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(t)));
      if (!levels[0].tiles.includes(k)) levels[0].tiles.push(k);
    }
    console.log(`region: ${buildings.length} buildings`);
  }
  fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify({ ...meta, bounds: { minX: Math.round(cx - R), minY: Math.round(cy - R), maxX: Math.round(cx + R), maxY: Math.round(cy + R) }, levels, region: { lon, lat, miles } }));

  // where to start, and handy places for the Demo controls
  const start = cities.slice().sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0];
  const near = (kind) => {
    let best = null;
    for (const k of levels[0].tiles) {
      const [tx, ty] = k.split('_').map(Number), t = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(out, 'tiles/L0', `${k}.json.gz`))));
      if (kind === 'freeway') { for (const r of t.r || []) if (r[0] === 0) { let x = 0, y = 0; for (let i = 0; i < r[2].length; i += 2) { x += r[2][i]; y += r[2][i + 1]; const gx = tx * 2000 + x / 2, gy = ty * 2000 + y / 2, d = Math.hypot(gx - cx, gy - cy); if (!best || d < best.d) best = { d, x: gx, y: gy }; } } }
      else for (const p of t.i || []) if (p[0] === kind) { const gx = tx * 2000 + p[1] / 2, gy = ty * 2000 + p[2] / 2, d = Math.hypot(gx - cx, gy - cy); if (!best || d < best.d) best = { d, x: gx, y: gy }; }
    }
    return best;
  };
  const fw = near('freeway'), li = near('light'), st = near('stop');
  const view = { water: [cx, cy, 6], west: [cx, cy, 160] };
  if (fw) view.lanes = [fw.x, fw.y, 0.5]; if (li) view.lights = [li.x, li.y, 0.9]; if (st) view.stops = [st.x, st.y, 0.4];
  console.log(`region: ${n} road nodes, ${cities.length} cities, ${companies.length} companies, start ${start ? start.n : '?'}`);
  return { args: start ? ['--simstart', start.t] : [], view, region: { lon, lat, miles } };
}
