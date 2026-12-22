// Leftover road lines (2.20.0). Up close the roads come from the game's own pieces (gameroads.mjs, 2.16.0), and the map
// generator's rougher lines are dropped where the game has a road. That check looked for a road within 6 m of the line.
// The generator draws some two-way roads as two one-way lines, one down the middle of each side, 7 m from the road's own
// middle: those stayed, lying on the road's pavement. They painted lines and arrows on top of the real ones, and the
// route could follow the one on the oncoming side (Kavala). Found here in the finished tiles and taken out: a generator
// line (flag 1), one way, that runs on such a road's pavement and on a junction's own lanes for the rest, usually with a twin
// for the other side. A line that has ground of its own (a ramp, a side road) stays.
export function dec(enc, ox, oy) { const p = []; let x = 0, y = 0; for (let i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; p.push(ox + x / 2, oy + y / 2); } return p; }
const lineKey = (p) => p.map((v) => v.toFixed(1)).join(',');
export function findLeftovers(getTile, keys, size) {
  const G = 16, cell = (x, y) => Math.floor(x / G) * 1e6 + Math.floor(y / G), gone = new Map(); // tile -> Set of line keys
  const grids = new Map();
  const gridOf = (tx, ty) => { // the two-way roads of one tile, every 6 m: place, direction, half the pavement's width
    const k = `${tx}_${ty}`; if (grids.has(k)) return grids.get(k); const g = new Map(), t = getTile(tx, ty);
    for (const e of (t && t.r) || []) { if (e[5] & 1) continue; const two = e[3] > 0 && e[4] > 0, p = dec(e[2], tx * size, ty * size), half = ((e[3] + e[4]) * 4.5 + (e[8] || 0)) / 2;
      for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L = Math.hypot(dx, dy); if (L < 0.1) continue; const m = Math.ceil(L / 6); for (let q = 0; q <= m; q++) { const x = p[i] + (dx * q) / m, y = p[i + 1] + (dy * q) / m, c = cell(x, y); let a = g.get(c); if (!a) g.set(c, (a = [])); a.push([x, y, dx / L, dy / L, half, two]); } } }
    for (const e of (t && t.c) || []) { const p = dec(e[2], tx * size, ty * size); for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L = Math.hypot(dx, dy), m = Math.max(1, Math.ceil(L / 6)); for (let q = 0; q <= m; q++) { const x = p[i] + (dx * q) / m, y = p[i + 1] + (dy * q) / m, c = cell(x, y); let a = g.get(c); if (!a) g.set(c, (a = [])); a.push([x, y]); } } } // junction lanes: only where they are
    grids.set(k, g); if (grids.size > 60) grids.delete(grids.keys().next().value); return g; };
  const inside = (x, y, ux, uy, w) => { const g = gridOf(Math.floor(x / size), Math.floor(y / size)), c = cell(x, y); let lane = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [X, Y, U, V, half, two] of g.get(c + i * 1e6 + j) || []) { if (half === undefined) { if ((x - X) ** 2 + (y - Y) ** 2 < (w + 3.5) ** 2) lane = 1; continue; } if (Math.abs(ux * U + uy * V) < 0.97) continue; const al = (x - X) * U + (y - Y) * V, lat = Math.abs((x - X) * V - (y - Y) * U); if (Math.abs(al) < 5 && lat + w <= half + 2) { if (two) return 2; lane = 1; } } return lane; };
  const found = new Map(); // line -> what it is and the tiles it's in
  for (const k of keys) {
    const [tx, ty] = k.split('_').map(Number), t = getTile(tx, ty);
    for (const e of (t && t.r) || []) {
      if (!(e[5] & 1) || !((e[3] > 0 && e[4] === 0) || (e[4] > 0 && e[3] === 0))) continue; const p = dec(e[2], tx * size, ty * size), key = lineKey(p); if (found.has(key)) { found.get(key).tiles.push(k); continue; }
      const w = (e[3] + e[4]) * 2.25; let n = 0, hit = 0, own = 0, len = 0;
      for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L = Math.hypot(dx, dy); if (L < 0.1) continue; len += L; const m = Math.ceil(L / 5); for (let q = 0; q < m; q++) { n++; const v = inside(p[i] + (dx * (q + 0.5)) / m, p[i + 1] + (dy * (q + 0.5)) / m, dx / L, dy / L, w); if (v === 2) hit++; else if (!v) own++; } }
      if (len > 40) found.set(key, { key, p, len, on: hit / n, own: own / n, l: e[3], r: e[4], tiles: [k], x: p[0], y: p[1] });
    }
  }
  const all = [...found.values()], end = (a) => [a.p[a.p.length - 2], a.p[a.p.length - 1]], far = (x, y, u, v) => Math.hypot(x - u, y - v);
  for (const a of all) {
    // its twin for the other side: as many lanes, starting and ending beside it
    a.twin = all.find((b) => b !== a && b.l === a.r && b.r === a.l && Math.abs(b.len - a.len) < 25 + 0.05 * a.len && far(a.x, a.y, b.x, b.y) < 22 && far(...end(a), ...end(b)) < 30);
    // both or neither: a pair with real ground of its own somewhere stays whole
    if (a.twin ? Math.min(a.on, a.twin.on) >= 0.3 && Math.max(a.own, a.twin.own) <= 0.2 : a.on >= 0.6 && a.own <= 0.05) for (const k of a.tiles) { if (!gone.has(k)) gone.set(k, new Map()); gone.get(k).set(a.key, a); }
  }
  findLeftovers.all = all;
  return gone;
}
// takes them out of the tiles (read(k) / write(k, tile)); returns the tiles whose drawing they were part of
export function dropLeftovers(getTile, keys, size, write, log = () => {}) {
  const gone = findLeftovers(getTile, keys, size), touched = new Set(), lines = new Set();
  for (const [k, m] of gone) { const [tx, ty] = k.split('_').map(Number), t = getTile(tx, ty); t.r = t.r.filter((e) => { const q = lineKey(dec(e[2], tx * size, ty * size)), out = m.has(q) && e[5] & 1; if (out) lines.add(q); return !out; }); write(k, t);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) touched.add(`${tx + i}_${ty + j}`); }
  if (lines.size) log(`leftover road lines: ${lines.size} taken out, in ${gone.size} tiles`); return touched;
}
