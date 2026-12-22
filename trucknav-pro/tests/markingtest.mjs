// Painted lines (tools/markings.mjs) on made-up roads, and each country's rules (web/markings.json)
import fs from 'node:fs';
import { tileMarkings, settle } from '../tools/markings.mjs';
import { paintOf } from '../tools/gameroads.mjs';
let bad = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };
const enc = (p) => { const o = []; let a = 0, b = 0; for (const [x, y] of p) { const X = Math.round(x * 2), Y = Math.round(y * 2); o.push(X - a, Y - b); a = X; b = Y; } return o; };
const dec = (e) => { const o = []; let x = 0, y = 0; for (let i = 0; i < e.length; i += 2) { x += e[i]; y += e[i + 1]; o.push([x / 10, y / 10]); } return o; };
const run = (t, game = 'ats') => { const m = tileMarkings((x, y) => (x || y ? null : t), 0, 0, 2000, game); return m ? m.l.map(([type, zone, cc, br, e]) => ({ type, zone, cc, br, p: dec(e) })) : []; };
const at = (L, type, y, x = null) => L.some((l) => l.type === type && l.p.some((q, i) => i && Math.min(q[1], l.p[i - 1][1]) - 0.4 <= y && Math.max(q[1], l.p[i - 1][1]) + 0.4 >= y && (x === null || (Math.min(q[0], l.p[i - 1][0]) <= x && Math.max(q[0], l.p[i - 1][0]) >= x))));
const len = (L, type) => L.filter((l) => l.type === type).reduce((s, l) => s + l.p.reduce((a, q, i) => a + (i ? Math.hypot(q[0] - l.p[i - 1][0], q[1] - l.p[i - 1][1]) : 0), 0), 0);
const line = (y, x0 = 200, x1 = 1000) => enc([[x0, y], [x1, y]]);

{ // one side of a divided highway, 2 lanes, wide right shoulder (US-63 north of Columbia)
  const L = run({ r: [[1, 2, line(500), 0, 2, 0, 0.5, 3.2]] });
  ok(at(L, 'L', 500, 600), 'one lane line, in the middle of the two lanes');
  ok(at(L, 'EL', 495.5, 600), 'the median edge line at the left of the lanes'); ok(at(L, 'ER', 504.5, 600), 'the white edge line where the lanes end, not where the shoulder does');
  ok(!L.some((l) => l.p.some((q) => q[1] > 505.2)), 'nothing painted on the shoulder: it is not a third lane');
}
{ const L = run({ r: [[2, 2, line(500), 1, 1, 0, 1, 1]] }); ok(at(L, 'C', 500, 600) && !at(L, 'CS', 500, 600), 'straight country road: a centre line you may cross'); }
{ const p = []; for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI / 2; p.push([500 + 200 * Math.sin(a), 500 - 200 * Math.cos(a)]); } const L = run({ r: [[2, 2, enc(p), 1, 1, 0, 1, 1]] }); ok(len(L, 'CS') > 250 && len(L, 'C') < 5, 'a tight bend: no passing'); }
{ const L = run({ r: [[1, 4, line(500), 2, 2, 2, 1, 1, 4.5]] }); ok(len(L, 'TO') > 1500 && len(L, 'TI') > 1500, 'a turn lane: a solid and a broken line on each side'); ok(!L.some((l) => /^C/.test(l.type)), 'and no centre line down the middle of it'); }
{ const L = run({ r: [[2, 2, line(500), 1, 1, 8, 1, 1]] }); ok(!L.length, 'a dirt road: nothing'); }
{ // a ramp joins on the right and becomes a third lane
  const main = [[1, 2, line(500, 100, 500), 0, 2, 0, 0.5, 3]], after = [[1, 3, enc([[600, 502.25], [1200, 502.25]]), 0, 3, 0, 0.5, 3]], c = [];
  for (const y of [497.75, 502.25]) c.push([1, 1, enc([[500, y], [550, y], [600, y]]), 1, 0, 0]);
  const ramp = []; for (let i = 0; i <= 20; i++) { const t = i / 20; ramp.push([400 + 200 * t, 506.75 + 30 * (1 - t) ** 2]); } c.push([1, 1, enc(ramp), 1, 0, 0]);
  const L = run({ r: [...main, ...after], c });
  ok(at(L, 'LS', 504.5, 620), 'just after the merge the new lane has a solid line'); ok(at(L, 'L', 504.5, 900), 'further on a broken one');
  ok(at(L, 'L', 500, 550) && at(L, 'L', 500, 300), 'the highway\'s own lane line runs straight through');
}
{ // crossroads with a light: lines stop, stop lines across the lanes coming in
  const c = [[1, 0, enc([[490, 502.25], [510, 502.25]]), 1, 0, 0], [1, 0, enc([[510, 497.75], [490, 497.75]]), 1, 0, 0], [1, 0, enc([[497.75, 490], [497.75, 510]]), 1, 0, 0], [1, 0, enc([[502.25, 510], [502.25, 490]]), 1, 0, 0]];
  const turn = (x0, y0, x1, y1, cx, cy) => { const p = []; for (let i = 0; i <= 8; i++) { const t = i / 8; p.push([(1 - t) ** 2 * x0 + 2 * t * (1 - t) * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * t * (1 - t) * cy + t * t * y1]); } c.push([1, 0, enc(p), 1, 0, 0]); };
  for (const [ax, ay, w] of [[490, 502.25, 'h'], [510, 497.75, 'h'], [497.75, 490, 'v'], [502.25, 510, 'v']]) for (const [bx, by] of w === 'h' ? [[497.75, 510], [502.25, 490]] : [[510, 502.25], [490, 497.75]]) turn(ax, ay, bx, by, w === 'h' ? bx : ax, w === 'h' ? ay : by);
  const r = [[2, 2, line(500, 100, 490), 1, 1, 0, 1, 1], [2, 2, line(500, 510, 900), 1, 1, 0, 1, 1], [2, 2, enc([[500, 100], [500, 490]]), 1, 1, 0, 1, 1], [2, 2, enc([[500, 510], [500, 900]]), 1, 1, 0, 1, 1]];
  const L = run({ r, c, i: [['light', 1000, 1000, '']] }); ok(L.filter((l) => l.type === 'S').length === 4, 'four stop lines'); ok(!L.some((l) => /^[CL]/.test(l.type) && l.p.some((q) => Math.abs(q[0] - 500) < 7 && Math.abs(q[1] - 500) < 7)), 'no lines inside'); ok(at(L, 'CS', 500, 450) && at(L, 'C', 500, 250), 'no passing near it, passing allowed further off');
}
{ // arrows: a left-turn lane and a lane straight on or right, up to a light
  const c = [[1, 0, enc([[900, 497.75], [915, 490]]), 1, 0, 0], [1, 0, enc([[900, 502.25], [930, 502.25]]), 1, 0, 0]], w = [[1800, 995.5, 0, 'B', 1], [1800, 1004.5, 0, 'Tb', 1]], r = [[1, 2, line(500, 300, 900), 0, 2, 0, 1, 1]];
  const arrows = (game, k) => tileMarkings((x, y) => (x || y ? null : { r, c, w, k }), 0, 0, 2000, game).l.filter((l) => l[0][0] === 'A'), U = arrows('ats');
  ok(U.some((a) => a[0] === 'AB' && Math.abs(a[4][1] / 10 - 497.75) < 0.2) && U.some((a) => a[0] === 'ATb' && Math.abs(a[4][1] / 10 - 502.25) < 0.2), 'arrows in the middle of each turn lane, by where it goes'); ok(U.every((a) => a[4][2] === 0 && a[4][0] / 10 < 895), 'pointing along the lane, before the junction'); ok(U.length === 6, 'three each, further and further back');
  w.push([1800, 1004.5, 0, 'T', 1]); w.splice(1, 1); ok(!arrows('ats').some((a) => a[0] === 'AT') && arrows('ets2', 'D').some((a) => a[0] === 'AT'), 'a lane that only goes straight on: an arrow in Europe, none in the US');
}
{ // lines give way to each other
  const L = (t, P, o = {}) => ({ t, zone: 1, cc: 'US', b: -1, P, L: Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), ...o });
  let R = settle([L('L', [[0, 0], [100, 0]]), L('L', [[101, 0.1], [200, 0]])]); ok(R.length === 1, 'pieces of one line end to end become one, so its dashes run on');
  R = settle([L('CS', [[0, 0], [100, 0]]), L('L', [[50, -50], [50, 50]])]); ok(R.filter((l) => l.t === 'CS').length === 1 && R.filter((l) => l.t === 'L').length === 2 && R.filter((l) => l.t === 'L').every((l) => l.P.every((q) => Math.abs(q[1]) > 0.8)), 'a lane line stops either side of a centre line it would cross');
  R = settle([L('LS', [[0, 0], [100, 0]]), L('LS', [[10, 1.2], [60, 1.2]])]); ok(R.length === 1, 'the same line twice, side by side: one stays');
}
{ const L = run({ k: [['D', 100, 500], ['F', 1900, 500]], r: [[0, 2, line(500, 100, 500), 0, 2, 0, 1, 3], [0, 2, line(500, 1500, 1900), 0, 2, 0, 1, 3]] }, 'ets2'); ok(L.some((l) => l.cc === 'D') && L.some((l) => l.cc === 'F'), 'each side of a border by its own country\'s rules'); }
ok(paintOf({ name: 'Road broken no outer lanes', lanesLeft: ['traffic_lane.road.local'], lanesRight: ['traffic_lane.road.local'] }) === 144 && paintOf({ name: 'ger road 1 tmpl', lanesLeft: ['traffic_lane.road.local'], lanesRight: [] }) === 0, 'how the game paints a road is read from its name');
{ const R = JSON.parse(fs.readFileSync(new URL('../web/markings.json', import.meta.url), 'utf8'));
  ok(Object.entries(R).every(([k, v]) => k[0] === '_' || v.src), 'every country says where its numbers come from'); ok(R.US.centreColour === 'y' && R.N.centreColour === 'y' && R.EU.centreColour === 'w', 'yellow centre lines in the US and Norway, white elsewhere');
  ok(Math.abs(R.US.lane.mw[0] / 0.3048 - 10) < 0.05 && Math.abs(R.US.lane.mw[1] / 0.3048 - 30) < 0.05, 'US lane lines: 10 ft, 30 ft gap'); }
console.log(bad ? `${bad} FAILED` : 'all painted-line tests passed'); if (bad) process.exitCode = 1;
