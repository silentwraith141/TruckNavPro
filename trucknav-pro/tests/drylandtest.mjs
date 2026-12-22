// Land under towns that sit on the background water (tools/dryland.mjs)
import { dryLand } from '../tools/dryland.mjs';
let bad = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };
const inside = (R, x, y) => { let n = 0; for (const r of R) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i].Y > y) !== (r[j].Y > y) && x < ((r[j].X - r[i].X) * (y - r[i].Y)) / (r[j].Y - r[i].Y) + r[i].X) n++; return n % 2 === 1; };
const lake = [[{ X: 0, Y: 0 }, { X: 5000, Y: 0 }, { X: 5000, Y: 5000 }, { X: 0, Y: 5000 }]], houses = [], streets = [], bridge = [];
for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) houses.push(1000 + i * 50, 1000 + j * 50); for (let x = 950; x < 1300; x += 25) streets.push(x, 1125); for (let x = 2500; x < 4500; x += 25) bridge.push(x, 3000);
{ const R = dryLand(houses, streets.concat(bridge), lake); ok(inside(R, 1125, 1125), 'a town in the lake stands on land'); ok(!inside(R, 3500, 3000), 'a bridge across it keeps the water round it'); ok(!inside(R, 2000, 2000), 'open water stays water'); }
{ const R = dryLand([], streets, lake, [1000, 1125, 1200, 1125]); ok(inside(R, 1100, 1125), 'streets with junctions count as a town without any houses'); }
ok(!dryLand(houses, streets, []).length, 'nothing to do on dry land'); ok(!dryLand([10, 10], [10, 10], lake).length, 'one lone house is not a town');
console.log(bad ? `${bad} FAILED` : 'all dry-land tests passed'); if (bad) process.exitCode = 1;
