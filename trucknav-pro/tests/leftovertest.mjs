// Leftover road lines (2.20.0): the map generator's one-way pair lying on a game road goes, a ramp beside it stays.
import { findLeftovers, dropLeftovers } from '../tools/leftovers.mjs';
let fails = 0; const check = (ok, t) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${t}`); if (!ok) fails++; };
const enc = (pts) => { const o = []; let X = 0, Y = 0; for (const [x, y] of pts) { const a = Math.round(x * 2), b = Math.round(y * 2); o.push(a - X, b - Y); X = a; Y = b; } return o; };
// a road: [class, ?, line, lanes left, lanes right, flags (1 = the generator's), ...]
const road = (pts, l, r, f) => [0, 0, enc(pts), l, r, f, 0, 0, 10];
const game = road([[100, 500], [900, 500]], 2, 2, 0);
const near = road([[150, 507], [850, 507]], 0, 1, 1), far = road([[150, 493], [850, 493]], 1, 0, 1);       // one down each side
const ramp = road([[300, 507], [500, 512], [700, 620]], 0, 1, 1);                                            // leaves the road
const beside = road([[150, 560], [850, 560]], 0, 1, 1);                                                      // a street of its own
const make = () => ({ '0_0': { r: [game, near, far, ramp, beside] } });
let T = make(); const get = (x, y) => T[`${x}_${y}`] || null;
const gone = findLeftovers(get, ['0_0'], 1000);
check(gone.get('0_0') && gone.get('0_0').size === 2, 'the pair on the pavement is found, and nothing else');
const touched = dropLeftovers(get, ['0_0'], 1000, (k, t) => { T[k] = t; });
check(T['0_0'].r.length === 3 && T['0_0'].r.includes(game) && T['0_0'].r.includes(ramp) && T['0_0'].r.includes(beside), 'taken out: the game road, the ramp and the street stay');
check(touched.has('0_0') && touched.has('1_1'), 'the tiles around are redrawn too');
check(findLeftovers(get, ['0_0'], 1000).size === 0, 'a second look finds nothing');
T = { '0_0': { r: [near, far] } };
check(findLeftovers(get, ['0_0'], 1000).size === 0, 'without a game road under them the lines are the road: they stay');
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
