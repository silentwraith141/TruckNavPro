// Driving to a pickup (2.18.3, from a drive to Golden Meadows in Columbia): the directions and the blue line stay until
// you're there, the game's new route after a missed turn isn't mistaken for the old one, and a lane's outline that folds
// over itself leaves no hole in the road.
import { stillDrivingTo, gameTurnedRound, gameShorter, drivenBack } from '../server/nav.mjs';
import { folded, tileSurface } from '../tools/surfaces.mjs';
let bad = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };
const route = { xs: [16600, 16904, 16900], ys: [-1560, -1600, -1653], totalD: 360, legs: [{ d: 360, end: 2 }] }, pk = { x: 16876, y: -1735 }, at = (along) => ({ along, remainD: 360 - along });
ok(stillDrivingTo(route, at(90), false, pk, false), '270 m before the entrance: directions stay');
ok(stillDrivingTo(route, at(300), false, pk, false), 'in the last turn: directions stay');
ok(!stillDrivingTo(route, at(330), false, pk, false), 'at the gate: hook up your trailer');
ok(!stillDrivingTo(route, at(200), false, pk, true), 'in the yard already: hook up your trailer');
ok(!stillDrivingTo({ ...route, xs: [16600, 20000, 25000], legs: [{ d: 9000, end: 2 }] }, { along: 0, remainD: 9000 }, false, pk, false), "a route that only goes to the delivery doesn't count");
const back = [[16950, -1605], [16921, -1599], [16904, -1614], [16902, -1636], [16900, -1653]].map(([x, y]) => ({ x, y }));
ok(gameTurnedRound(back, { x: 16955, y: -1603 }, 58), 'the game planned back to the turn you passed: a new route');
ok(!gameTurnedRound(back.slice(2), { x: 16903, y: -1610 }, 50), "the game's route sent again: the same one");
ok(gameShorter(back, { x: 16955, y: -1603 }, 420) && !gameShorter(back, { x: 16955, y: -1603 }, 130), 'ours has a detour the game\'s has not: a new route; about as long: the same one');
{ // out of a yard and the wrong way along the route (Columbia, 2.20.0)
  const r = {}, go = (along, hx, offset = 1) => drivenBack(r, { along, offset, dir: [1, 0] }, hx, 0);
  ok(go(500, 1) === 0 && go(430, -1) === 70 && go(380, -1) === 120, 'driving it backwards is counted'); ok(go(390, 1) === 0, 'facing along it again: fine'); ok(go(600, 1) === 0 && go(595, -1) === 5, 'further on: counted from there');
}
const q = [[0, -5], [10, -5], [10, 5], [0, 5]];
ok(!folded(q) && folded([[0, -5], [-8, -5], [10, 5], [0, 5]].map(([x, y], i) => (i === 1 ? [-30, y] : [x, y]))), 'a folded outline is recognised');
{ // the real spot: the road pieces round the turn into Golden Meadows (map tile 8_-1)
  const T = {"r":[[2,2,[1808,771,-8,-77],1,1,8],[1,5,[1732,809,50,-6],2,3,0,1.2,1.2]],"c":[[1,1,[1703,835,10,-1,11,-2,11,-1],26711,0,0],[1,1,[1727,805,-11,1,-11,1,-11,2,-11,1,-11,1],26711,0,0],[1,1,[1727,805,-3,0,-3,1],26711,0,0],[1,1,[1732,804,-3,1,-2,0],26711,0,0],[1,1,[1721,806,-11,-1,-11,-2,-12,-1,-11,0],26711,0,0],[1,1,[1726,796,-13,1,-12,2,-13,1,-12,2],26711,0,0],[1,1,[1675,838,14,-2,14,-1],26711,0,0],[1,1,[1707,819,12,-3,12,-2],26711,0,0],[1,1,[1731,796,-3,0,-2,0],26711,0,0],[1,1,[1680,828,14,-4,13,-5],26711,0,0],[1,1,[1680,828,14,-1,13,-2,13,-1,14,-2],26711,0,0],[1,1,[1731,814,1,0,1,-1],26711,0,0],[1,0,[1828,785,-10,1,-11,1,-11,1],26715,0,0],[1,0,[1832,784,-4,0,-3,0],26715,0,0],[1,0,[1832,784,-2,0,-2,1],26715,0,0],[1,0,[1808,823,11,-1,10,-1],26715,0,0],[1,0,[1804,783,-5,10,-9,5],26715,0,0],[1,0,[1817,803,10,6,10,2],26715,0,0],[1,0,[1825,784,-8,-3,-4,-6],26715,0,0],[1,0,[1833,793,-5,1,-6,0],26715,0,0],[1,0,[1805,781,5,12,7,10],26715,0,0],[1,0,[1787,825,11,-1,10,-1],26715,0,0],[1,0,[1840,783,-4,1,-4,0],26715,0,0],[1,0,[1787,816,6,0,6,-1],26715,0,0],[1,0,[1782,808,2,0,2,-1],26715,0,0],[1,0,[1804,782,-3,4,-5,2],26715,0,0],[1,0,[1841,792,-4,1,-4,0],26715,0,0],[1,0,[1799,815,13,-1,13,-2,12,-1],26715,0,0],[1,0,[1822,794,-10,1,-11,2,-11,1],26715,0,0],[1,0,[1812,786,1,-6,0,-5],26715,0,0],[1,0,[1796,788,-8,1,-8,1],26715,0,0],[1,0,[1804,774,1,4,-1,4],26715,0,0],[1,0,[1804,774,1,4,0,3],26715,0,0],[1,0,[1804,774,0,5,0,4],26715,0,0],[1,0,[1813,775,0,-2,0,-2],26715,0,0],[1,0,[1801,804,8,-7,3,-11],26715,0,0],[1,0,[1783,817,2,0,2,-1],26715,0,0],[1,0,[1790,798,-4,0,-5,1],26715,0,0],[1,0,[1829,821,7,-1,8,-1],26715,0,0],[1,0,[1786,807,8,0,7,-3],26715,0,0],[1,0,[1784,826,2,0,1,-1],26715,0,0],[1,0,[1837,811,3,-1,3,0],26715,0,0],[1,0,[1804,773,0,1,0,0],26715,0,0],[1,1,[1845,783,-3,0,-2,0],26729,0,0],[1,1,[1895,786,-10,1,-11,2,-11,1,-11,1,-11,1],26729,0,0],[1,1,[1890,787,-11,-1,-12,-2,-11,-1,-11,0],26729,0,0],[1,1,[1894,777,-12,2,-12,1,-13,1,-12,2],26729,0,0],[1,1,[1844,819,14,-2,14,-1],26729,0,0],[1,1,[1843,810,3,0,3,-1],26729,0,0],[1,1,[1849,809,14,-4,13,-5],26729,0,0],[1,1,[1849,809,14,-1,13,-2,13,-1,13,-2],26729,0,0]]};
  const s = tileSurface((x, y) => (x === 0 && y === 0 ? T : null), 0, 0, 2000), pt = [884, 398]; let inside = false;
  for (const f of s.f) { const P = []; let x = 0, y = 0; for (let i = 0; i < f.length; i += 2) { x += f[i]; y += f[i + 1]; P.push([x / 10, y / 10]); } for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > pt[1] !== P[j][1] > pt[1] && pt[0] < ((P[j][0] - P[i][0]) * (pt[1] - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) inside = !inside; }
  ok(inside, 'the highway is whole beside the turn');
}
console.log(bad ? `${bad} FAILED` : 'all pickup tests passed'); if (bad) process.exitCode = 1;
