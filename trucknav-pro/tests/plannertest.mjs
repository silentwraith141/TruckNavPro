// Sleep planner (2.13.8): the warning follows the game's rest timer after you sleep, picks a truck stop further along
// when you have more time, and doesn't change in towns (where the game's own time scale drops to 3).
import fs from 'node:fs'; import vm from 'node:vm';
const src = fs.readFileSync(new URL('../web/extras.js', import.meta.url), 'utf8');
const ctx = { SET: { sleepPlan: true, fuelPlan: false, weighAlerts: false }, setTimeout: () => 0, setInterval: () => 0, console, document: { addEventListener() {}, visibilityState: 'visible' }, navigator: {} };
ctx.window = ctx; ctx.distStr = (m) => `${Math.round(m / 100) / 10} km`; ctx.hmStr = (s) => `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`;
let curScale = 20; ctx.gameScale = () => curScale; // the app's helper: the game's current time scale
vm.createContext(ctx); vm.runInContext(src, ctx);
const W = ctx.Extras.plannerWarnings;
let fails = 0; const check = (ok, text) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) fails++; };

// a 16.6-hour trip (game time) with a truck stop every 40 minutes of driving (real seconds × 20 = game seconds)
const remainT = 59800 / 20, rest = []; for (let k = 1; k <= 24; k++) rest.push({ x: k, y: 0, dist: k * 30000, t: (k * 40 * 60) / 20, name: `Stop ${k}` });
const n = { remainT, remainD: 1100000, arrived: false };
const run = (restStop, scale) => (curScale = scale, W({ game: 'ats', scale, distScale: 20, trip: { restStop } }, n, { rest: rest.slice(0, 40) }));
console.log('1. Before sleeping (7h 17m left on the rest timer)');
const a = run(437, 20).find((w) => w.id === 'sleepplan'); console.log(`  ${a && a.text}`);
console.log('2. After sleeping (13h 59m): still not enough for the whole trip, so another stop, further along');
const b = run(839, 20).find((w) => w.id === 'sleepplan'); console.log(`  ${b && b.text}`);
check(a && b && a.text !== b.text, 'the warning changes after you sleep');
check(b && b.act && b.act.target.label === 'Stop 20', 'it offers the furthest truck stop you can still reach (stop 20, not stop 6)');
console.log('3. In a town (the game time scale is 3 there)');
const c = run(839, 3).find((w) => w.id === 'sleepplan');
check(c && c.text === b.text, 'same warning in town as on the highway');
console.log('4. Enough rest left for the whole trip');
check(!run(1100, 20).some((w) => w.id === 'sleepplan'), 'no warning');
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exitCode = fails ? 1 : 0;
