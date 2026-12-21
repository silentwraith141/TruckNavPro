// One-way roads moved sideways to line up with junction lanes (tools/surfaces.mjs rule 15, 2.15.0), and the app
// (web/app.js) moving them the same way.
import fs from 'node:fs';
import { shiftLine } from '../tools/surfaces.mjs';
let fail = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fail++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;
// a road drawn east (+x); "right of travel" is +y here (the map's y grows south, as the game's)
const east = [0, 0, 50, 0, 100, 0];
let p = shiftLine(east, 2, 2);
ok(p.every((v, i) => (i % 2 ? near(v, 2) : near(v, east[i]))), 'same shift at both ends: the whole road moves 2 m to the right');
p = shiftLine(east, -2, -2);
ok(near(p[1], -2) && near(p[5], -2), 'a minus shift moves it to the left');
p = shiftLine(east, 0, 2);
ok(near(p[1], 0) && near(p[3], 1) && near(p[5], 2), 'different ends: changes evenly along the road (0, 1, 2 m)');
p = shiftLine([100, 0, 50, 0, 0, 0], 2, 2);
ok(near(p[1], -2), 'drawn the other way: right of travel is the other side');
ok(shiftLine(east, 0, 0) === east, 'no shift: the road is left exactly as it was');
// the app has its own copy (the browser can't load tools/); it must give the same answer
const src = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const m = src.match(/function shiftLine\(pts, s0, s1\) \{[\s\S]*?\n\}/);
ok(!!m, 'the app moves roads sideways too');
if (m) {
  const appShift = new Function(m[0] + '; return shiftLine;')();
  const line = [0, 0, 30, 10, 70, 15, 120, 60];
  const a = appShift(line, 1.5, -0.7), b = shiftLine(line, 1.5, -0.7);
  ok(a.every((v, i) => near(v, b[i])), 'the app and the map builder move a bent road the same way');
}
// the app reads the two shifts from the right place in the map data (fields 9 and 10)
ok(/\[cls, ln, enc, left, right, flags, shL, shR, off, s0, s1\] of data\.r/.test(src), 'the app reads the shifts from map surfaces 8');
console.log(fail ? `${fail} lane line-up check(s) FAILED` : 'all lane line-up checks passed');
process.exit(fail ? 1 : 0);
