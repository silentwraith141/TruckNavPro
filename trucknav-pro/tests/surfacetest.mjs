// Road surfaces: overpasses and roundabouts (tools/surfaces.mjs rules 16 and 17, 2.16.0)
import { tileSurface } from '../tools/surfaces.mjs';
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const enc = (p) => { const o = []; let x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { const a = Math.round(p[i] * 2), b = Math.round(p[i + 1] * 2); o.push(a - x, b - y); x = a; y = b; } return o; };
const rings = (s) => s.f.map((r) => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([x / 10, y / 10]); } return o; });
const inside = (s, X, Y) => { let c = false; for (const r of rings(s)) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > Y) !== (r[j][1] > Y) && X < ((r[j][0] - r[i][0]) * (Y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const road = (p, l, r) => [1, l + r, enc(p), l, r, 0, 1.2, 1.2], tile = (d) => (x, y) => (x === 0 && y === 0 ? d : null);
{ // a road over another: square corners; the same two roads without a bridge: rounded, as a crossroads
  const a = [300, 1000, 1700, 1000], b = [1000, 300, 1000, 1700], r = [road(a, 1, 1), road(b, 1, 1)];
  const flat = tileSurface(tile({ r }), 0, 0, 2000), over = tileSurface(tile({ r, g: [[1, 2, enc([1000, 970, 1000, 1030]), 1, 1, 0, 1.2, 1.2, 10]] }), 0, 0, 2000), X = 1000 + 5.7 + 0.6;
  ok(inside(flat, X, X), 'two roads crossing on the level: the corner is rounded'); ok(!inside(over, X, X), 'one on a bridge: the corner stays square'); ok(inside(over, 1000, 1000) && inside(over, 990, 1000) && inside(over, 1000, 990), 'and both roads are still there'); }
{ // a small roundabout: lanes circling one way keep their island; the same ring with lanes both ways doesn't count as one
  const ring = (R, rev) => { const c = []; for (let k = 0; k < 8; k++) { const p = []; for (let i = 0; i <= 6; i++) { const t = ((k + i / 6) / 8) * 2 * Math.PI; p.push(1000 + R * Math.cos(t), 1000 + R * Math.sin(t)); } if (rev && k % 2) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); c.push([1, 0, enc(q)]); } else c.push([1, 0, enc(p)]); } return c; };
  const s = tileSurface(tile({ r: [], c: ring(8) }), 0, 0, 2000), z = tileSurface(tile({ r: [], c: ring(8, true) }), 0, 0, 2000);
  ok(s && !inside(s, 1000, 1000) && inside(s, 1008, 1000), 'a small roundabout keeps its island'); ok(z && inside(z, 1000, 1000), 'a small gap between lanes going different ways is filled'); }
console.log(bad ? `${bad} FAILED` : 'all road surface checks passed'); process.exit(bad ? 1 : 0);
