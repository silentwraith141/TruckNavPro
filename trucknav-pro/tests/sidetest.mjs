import { arrivalSide } from '../server/nav.mjs';
// a road heading north (y decreases going north in game coordinates), 200 m long, 5 m steps
const mk = (post = []) => { const xs = [], ys = [], cumD = []; for (let i = 0; i <= 40; i++) { xs.push(0); ys.push(-i * 5); }
  for (const [x, y] of post) { xs.push(x); ys.push(y); }
  for (let i = 0; i < xs.length; i++) cumD.push(i ? cumD[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]) : 0);
  return { xs, ys, cumD, yard: post.length ? { pre: 0, post: post.length } : null }; };
const cases = [
  ['place to the east (right)', mk(), { x: 80, y: -200 }, 'right'],
  ['place to the west (left)', mk(), { x: -80, y: -190 }, 'left'],
  ['place straight ahead', mk(), { x: 2, y: -320 }, ''],
  ['place behind', mk(), { x: 0, y: 0 }, ''],
  ['place on the road end', mk(), { x: 0, y: -203 }, ''],
  ['no place known', mk(), null, ''],
  ['yard driveway turns right', mk([[10, -200], [20, -200], [30, -200], [40, -205]]), null, 'right'],
  ['yard driveway turns left', mk([[-10, -202], [-20, -204], [-30, -206]]), { x: 99, y: 0 }, 'left'],
];
let bad = 0; for (const [name, r, p, want] of cases) { const got = arrivalSide(r, p); if (got !== want) bad++; console.log(`${got === want ? 'ok  ' : 'FAIL'} ${name}: ${JSON.stringify(got)}`); }
console.log(bad ? `${bad} failed` : 'all passed');
