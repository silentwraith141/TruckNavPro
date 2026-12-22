// The zoomed-out map (2.18.2): its roads are really drawn, every state line is there, and the towns are on the right side of it.
import { toGame } from '../tools/projection.mjs';
import fs from 'node:fs'; import zlib from 'node:zlib';
let bad = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };
const src = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
{ // the app's own tile reader, on a regional tile with one road of each class
  const i = src.indexOf('function decodeTile('), j = src.indexOf('\n}\n', i) + 2, S = { meta: { levels: [{ size: 2000 }, { size: 16000 }, { size: 128000 }] } };
  class Path2D { constructor() { this.n = 0; } moveTo() { this.n++; } lineTo() { this.n++; } closePath() {} addPath() {} arc() {} }
  const t = new Function('S', 'SET', 'Path2D', 'detailedRoads', src.slice(i, j) + '; return decodeTile;')(S, {}, Path2D, () => false)(1, '0_0', { r: [0, 1, 2, 3].map((c) => [c, 2, [100, 100, 500, 0, 0, 500]]) });
  ok(t.roads.every((p) => p.n === 3), 'roads of every class are on the zoomed-out map');
}
const lines = (g) => { // the border lines as they ship, both zoom levels
  const dir = new URL(`../nature/${g}/`, import.meta.url), ix = JSON.parse(fs.readFileSync(new URL('index.json', dir), 'utf8'));
  return ix.levels.map((lv, n) => lv.tiles.flatMap((k) => { const [tx, ty] = k.split('_').map(Number), d = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`N${n}/${k}.json.gz`, dir)))); return (d.b || []).map(([, e]) => { const o = []; let x = tx * lv.size, y = ty * lv.size; for (let i = 0; i < e.length; i += 2) { x += e[i]; y += e[i + 1]; o.push([x, y]); } return o; }); }));
};
const crossed = (ls, a, b) => { let n = 0; for (const l of ls) for (let i = 1; i < l.length; i++) { const [p, q] = [l[i - 1], l[i]], s = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]); if (s(a, b, p) > 0 !== s(a, b, q) > 0 && s(p, q, a) > 0 !== s(p, q, b) > 0) n++; } return n; };
const T = { ats: [['Reno NV', [-103200, -17100], 'Truckee CA', [-106400, -17000], 1], ['Reno NV', [-103200, -17100], 'Carson City NV', [-102500, -12000], 0]], ets2: [['Strasbourg F', [-11400, 10500], 'Stuttgart D', [-6500, 9200], 1], ['Strasbourg F', [-11400, 10500], 'Metz F', [-16200, 7000], 0], ['Vienna A', [20600, 13200], 'Graz A', [18700, 20700], 0]] };
for (const g of ['ats', 'ets2']) { const L = lines(g); for (const [n1, a, n2, b, want] of T[g]) for (const z of [0, 1]) ok(crossed(L[z], a, b) % 2 === want, `${n1} - ${n2}: ${want ? 'a line in between' : 'no line in between'} (${z ? 'far' : 'near'})`); }
{ // no state left without its lines, also where the game has no roads yet: from each state's middle to its neighbour's
  const L = lines('ats'), P = { MN: [-94.5, 46], WI: [-90, 44.5], IA: [-93.5, 42], IL: [-89.2, 40], IN: [-86.2, 40], KY: [-85.5, 37.5], TN: [-86.4, 35.8], OH: [-82.8, 40.3], NEO: [-81.2, 41.2], NWP: [-79.5, 41.4], PA: [-77.8, 40.9], NY: [-75.5, 43], VT: [-72.7, 44], NC: [-79.4, 35.5], SC: [-80.9, 34], GA: [-83.4, 32.7], AL: [-86.8, 32.8], MS: [-89.7, 32.7], FL: [-82, 29.5], WV: [-80.7, 38.7], MO: [-92.5, 38.4], NV: [-116.7, 39.3], CA: [-119.5, 36.5], ON: [-91, 50.5], MB: [-98, 52] };
  const none = []; for (const p of 'MN-WI MN-IA WI-IL IA-IL IL-IN IN-OH IN-KY KY-TN TN-AL MS-AL AL-GA GA-FL GA-SC SC-NC OH-WV NEO-NWP PA-NY NY-VT MO-IL NV-CA MN-ON MB-ON'.split(' ')) { const [a, b] = p.split('-').map((k) => toGame('ats', ...P[k])); for (const z of [0, 1]) if (crossed(L[z], a, b) % 2 !== 1) none.push(p + (z ? ' far' : ' near')); }
  ok(!none.length, `every state has its lines, the eastern ones too${none.length ? ': not ' + none.join(', ') : ''}`);
}
console.log(bad ? `${bad} FAILED` : 'all zoomed-out tests passed'); if (bad) process.exitCode = 1;
