// Rerouting and the game's route (2.13.8): a wrong turn into a street is noticed, the game's new route (its own
// reroute, or a stop added in game) is taken up, and the game's route keeps its order when it has a stop in it.
import { trackProgress, offRoute, routeFollows } from '../server/nav.mjs';
import { decodeItems } from '../server/gameroute.mjs';

let fails = 0;
const check = (ok, text) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) fails++; };

// a route from a list of curve points (every ~1 m), road points every `every` metres (same shape the app builds)
function mk(curve, every = 50) {
  const arc = [0]; for (let k = 1; k < curve.length; k++) arc.push(arc[k - 1] + Math.hypot(curve[k][0] - curve[k - 1][0], curve[k][1] - curve[k - 1][1]));
  const nodeK = []; for (let k = 0; k < curve.length; k++) if (k === 0 || k === curve.length - 1 || arc[k] - arc[nodeK[nodeK.length - 1]] >= every) nodeK.push(k);
  const n = nodeK.length, xs = new Float64Array(n), ys = new Float64Array(n), cumD = new Float64Array(n), cumT = new Float64Array(n);
  nodeK.forEach((k, i) => { xs[i] = curve[k][0]; ys[i] = curve[k][1]; cumD[i] = arc[k]; cumT[i] = arc[k] / 15; });
  const c = [], s = [], t = []; for (let i = 0; i < n - 1; i++) for (let k = nodeK[i] + 1; k < nodeK[i + 1]; k += 2) { c.push(curve[k][0], curve[k][1]); s.push(i); t.push((arc[k] - cumD[i]) / (cumD[i + 1] - cumD[i])); }
  return { xs, ys, cumD, cumT, totalD: cumD[n - 1], totalT: cumT[n - 1], draw: { c, s, t }, maneuvers: [{ type: 'arrive', d: cumD[n - 1], i: n - 1 }], progressIdx: 0, offCount: 0 };
}
const line = (pts) => { const out = []; for (let q = 0; q < pts.length - 1; q++) { const [ax, ay] = pts[q], [bx, by] = pts[q + 1], L = Math.hypot(bx - ax, by - ay); for (let k = 0; k < L; k++) out.push([ax + (bx - ax) * k / L, ay + (by - ay) * k / L]); } out.push(pts[pts.length - 1]); return out; };

// drive a path (points every metre) at `v` m/s with the server's 0.2 s tick; returns metres driven past `from` when the
// reroute fires (old rule: more than 35 m off for 5 ticks; new rule: offRoute(), 5 ticks clearly off or 8 heading away)
function drive(route, path, v, from, rule) {
  const r = { ...route, trackAlong: null, trackIdx: 0 }; let count = 0;
  const step = Math.max(1, Math.round(v * 0.2));
  for (let q = 0; q < path.length - 1; q += step) {
    const [x, y] = path[q], [nx, ny] = path[Math.min(path.length - 1, q + step)], L = Math.hypot(nx - x, ny - y) || 1, hx = (nx - x) / L, hy = (ny - y) / L;
    const p = trackProgress(r, x, y);
    const how = rule === 'old' ? (p.offset > 35 ? 2 : 0) : offRoute(p, hx, hy, v);
    if (how) { count += p.offset > 80 ? 2 : 1; if (count >= (how === 2 ? 5 : 8)) return q - from; } else count = 0;
  }
  return null;
}

console.log('1. Town: the route goes straight on, you turn right into a side street at 300 m');
{ const route = mk(line([[0, 0], [800, 0]])), path = [...line([[0, 0], [300, 0]]), ...line([[300, 1], [300, 200]])];
  const o = drive(route, path, 9, 300, 'old'), n = drive(route, path, 9, 300, 'new');
  console.log(`  old: rerouted after ${o ?? 'never'} m down the side street, new: after ${n ?? 'never'} m`);
  check(n != null && n < 40, 'noticed within 40 m of the turn'); }

console.log('2. Town grid: wrong turn at 300 m, then along the next street over, 30 m from the route (blocks are short in game towns)');
{ const route = mk(line([[0, 0], [800, 0]])), path = [...line([[0, 0], [300, 0]]), ...line([[300, 1], [300, 30]]), ...line([[301, 30], [800, 30]])];
  const o = drive(route, path, 9, 300, 'old'), n = drive(route, path, 9, 300, 'new');
  console.log(`  old: rerouted after ${o ?? 'never'} m, new: after ${n ?? 'never'} m`);
  check(o == null, 'the old rule never rerouted here (what you saw)'); check(n != null && n < 35, 'the new rule reroutes in the cross street'); }

console.log('3. No false reroutes: driving the route itself');
{ // a right turn at a junction (12 m radius), the truck cutting the corner by 3 m
  const pts = line([[0, 0], [288, 0]]); for (let a = 2; a <= 90; a += 2) { const r = a * Math.PI / 180; pts.push([288 + 12 * Math.sin(r), 12 - 12 * Math.cos(r)]); } pts.push(...line([[300, 13], [300, 300]]));
  const route = mk(pts); const cut = pts.map(([x, y]) => (x > 285 && y < 15 ? [x - 2, y + 2] : [x, y]));
  check(drive(route, cut, 6, 0, 'new') == null, 'a town corner taken a bit tight: no reroute');
  const R = 400, cur = []; for (let a = 0; a <= 120; a += 0.15) { const r = a * Math.PI / 180; cur.push([R * Math.sin(r), -R + R * Math.cos(r)]); }
  check(drive(mk(cur, 250), cur.map(([x, y]) => [x, y + 6]), 25, 0, 'new') == null, 'a long highway curve, 6 m off centre: no reroute');
  check(drive(mk(line([[0, 0], [400, 0]])), line([[0, 0], [400, 0]]), 0.5, 0, 'new') == null, 'creeping along at walking pace: no reroute'); }

console.log('4. Is the game\'s new route the same as ours?');
{ const route = mk(line([[0, 0], [3000, 0]])); trackProgress(route, 500, 0);
  const same = []; for (let x = 0; x <= 3000; x += 50) same.push({ x, y: 0 });
  check(routeFollows(route, same.filter((p) => p.x >= 500), 500), 'the game re-sends the same route: keep ours (no new prompts)');
  const viaFuel = [...same.filter((p) => p.x >= 500 && p.x <= 1500), { x: 1520, y: 40 }, { x: 1560, y: 80 }, { x: 1600, y: 40 }, ...same.filter((p) => p.x >= 1650)];
  check(!routeFollows(route, viaFuel, 500), 'a fuel stop added in game, 1 km ahead: take the game\'s new route');
  const far = [...same.filter((p) => p.x >= 500 && p.x <= 2600), { x: 2650, y: 60 }, { x: 3000, y: 0 }];
  check(!routeFollows(route, far, 500), 'a stop near the end of the route: also noticed');
  const back = [{ x: 520, y: 0 }, { x: 520, y: 60 }, { x: 400, y: 60 }, { x: 400, y: 0 }, ...same.filter((p) => p.x >= 400)];
  check(!routeFollows(route, back, 500), 'the game\'s reroute (around the block) is not ours'); }

console.log('5. The game\'s route keeps its order when it has a stop in it');
{ const pts = []; for (let x = 0; x <= 1000; x += 100) pts.push([x, 0, 1000 - x]); for (let y = 100; y <= 1000; y += 100) pts.push([1000, y, 1000 - y]); // distance counts to the stop, then to the end
  const buf = Buffer.alloc(pts.length * 24); pts.forEach(([x, y, d], i) => { buf.writeBigUInt64LE(BigInt(i + 1), i * 24); buf.writeFloatLE(x, i * 24 + 8); buf.writeFloatLE(0, i * 24 + 12); buf.writeFloatLE(y, i * 24 + 16); buf.writeFloatLE(d, i * 24 + 20); });
  const items = decodeItems(buf.toString('base64'), pts.length);
  const inOrder = items.every((it, i) => it.x === pts[i][0] && it.y === pts[i][1]);
  check(inOrder, 'truck -> stop -> destination, in order');
  const rev = Buffer.alloc(buf.length); for (let i = 0; i < pts.length; i++) buf.copy(rev, (pts.length - 1 - i) * 24, i * 24, i * 24 + 24);
  const items2 = decodeItems(rev.toString('base64'), pts.length);
  check(items2[0].x === 0 && items2[0].y === 0 && items2[items2.length - 1].y === 1000, 'listed from the end: turned round'); }

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exitCode = fails ? 1 : 0;
