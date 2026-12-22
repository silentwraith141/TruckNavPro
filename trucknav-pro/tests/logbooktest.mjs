// The log book (2.19.0): duties from the game's clock, speed and engine; sleep, ferries, loading an older save; the
// day's page. And the problem report: a zip any program opens, with the last 2 minutes and the route from before them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createLogbook, OFF, SLEEP, DRIVE, DUTY } from '../server/logbook.mjs';
import { createReports } from '../server/report.mjs';
import { createFinance } from '../server/finance.mjs';
let bad = 0; const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tnp-log-')), base = { connected: true, sdk: true, time: 10 * 1440 + 480, odometer: 1000, speed: 0, rpm: 0, restStop: 600, fuel: 300, brand: 'Scania', truck: 'S', x: 0, y: 0, gp: Array(14).fill(0) };
const make = (o = {}) => { const L = createLogbook({ home, place: () => 'Lyon', save: false, ...o }); let r = { ...base }; L.onRaw('ets2', r, 1);
  return { L, go: (min, c = {}) => { for (let i = 0; i < min; i++) { r = { ...r, ...c, time: r.time + 1, restStop: (c.restStop ?? r.restStop) - 1, odometer: r.odometer + (Math.abs(c.speed ?? 0) > 1 ? 1.2 : 0) }; L.onRaw('ets2', r, 1); } }, set: (c) => { r = { ...r, ...c }; L.onRaw('ets2', r, 1); }, get r() { return r; }, page: (d) => L.get('ets2', d) }; };
const road = { speed: 22, rpm: 1200 }, idle = { speed: 0, rpm: 600 }, off = { speed: 0, rpm: 0 };
{ const t = make(); t.go(30, idle); t.go(100, road); t.go(5, idle); t.go(60, road); t.go(20, idle); t.go(40, off); const p = t.page();
  ok(p.segs.map((s) => s[2]).join() === [DUTY, DRIVE, DUTY, OFF].join(), 'engine on: on duty; a red light stays driving; engine off: off duty');
  ok(p.total[DRIVE] === 165 && p.total[DUTY] === 50 && p.total[OFF] === 40, `the hours add up (${p.total})`); ok(p.km === 192, `the distance (${p.km} km)`); ok(p.truck === 'Scania S' && p.day === 10, 'the truck and the day'); }
{ const t = make(); t.go(60, idle); t.go(2, { speed: 2, rpm: 700 }); t.go(20, idle); ok(t.page().segs.length === 1, 'moving about in a yard stays on duty'); }
{ const t = make(); t.go(600, road); t.set({ ...off }); t.set({ time: t.r.time + 480, restStop: 660 }); const p = t.page(10), q = t.page(11);
  ok(p.total[SLEEP] === 360 && q.total[SLEEP] === 120, `sleep over midnight: on both days (${p.total[SLEEP]} + ${q.total[SLEEP]} min)`); ok(p.ev.some((e) => e.k === 'sleep' && e.min === 480), 'and one remark'); ok(q.today && q.prev === 10 && p.next === 11, 'turning the page'); }
{ const t = make(); t.go(10, idle); const gp = t.r.gp.slice(); gp[4] = 1; gp[11] = 1521; t.set({ gp }); t.set({ time: t.r.time + 690, restStop: 660, x: 5000 }); const p = t.page();
  ok(p.total[SLEEP] === 690 && p.ev.filter((e) => e.k === 'ferry' && e.a === 1521).length === 1 && !p.ev.some((e) => e.k === 'sleep'), 'a ferry you sleep on: in the sleeper, one remark'); }
{ const job = { onJob: true, cargoLoaded: true, cargo: 'Olives', cityDst: 'Milano', cityDstId: 'mi', compDst: 'X', compDstId: 'x', citySrc: 'Lyon', citySrcId: 'ly', compSrc: 'Y', compSrcId: 'y', cargoMass: 18000 }, none = { onJob: false, cargo: '', compDstId: '', cityDst: '' };
  const t = make(); t.go(5, idle); t.set(job); t.go(50, road); let gp = t.r.gp.slice(); gp[1] = 1; gp[8] = 5000; t.set({ ...none, gp }); t.go(5, idle); t.set({ ...job, cargo: 'Cheese' }); t.go(50, road); gp = gp.slice(); gp[1] = 0; gp[8] = 7000; t.set({ ...none, gp }); const e = t.page().ev;
  ok(e.map((q) => q.k).join() === 'pickup,delivered,pickup,delivered', 'two deliveries in a row: both are written'); ok(e[1].a === 5000 && e[3].a === 7000 && e[3].c === 'Cheese' && e[1].km === 60, 'with cargo, pay and distance');
  t.go(3, idle); for (let i = 0; i < 20; i++) t.set({ fuel: t.r.fuel + 20 }); ok(t.page().ev.filter((q) => q.k === 'fuel').length === 1 && t.page().ev.pop().l === 400, 'filling up: one remark for the whole stop'); }
{ const t = make(); t.go(100, road); t.set({ time: t.r.time - 60, odometer: t.r.odometer - 72, ...idle }); t.go(10, idle); const p = t.page(); ok(p.total[DRIVE] === 40 && p.total[DUTY] === 10, 'an older save loaded: what came after it is gone'); t.set({ time: 200 * 1440, odometer: 90000 }); t.go(5, idle); ok(t.L.data.books.length === 2, 'another profile gets its own book'); }
{ const F = createFinance({ home, log() {} }), gp = Array(14).fill(0); F.onRaw('ats', { gp: gp.slice(), time: 1500 }); for (const [f, a] of [[1, 5000], [0, 7000], [1, 100]]) { gp[1] = f; gp[8] = a; F.onRaw('ats', { gp: gp.slice(), time: 1500 }); } ok(F.summary('ats', 1500).week.deliveries === 3, 'the company panel counts every delivery, not every second one'); }
{ const R = createReports({ home, log() {} }), t0 = 1e6; R.line('{"groute":"old"}', t0); for (let s = 0; s < 300; s++) R.line(`{"sdk":true,"s":${s}}`, t0 + s * 1000);
  const r = R.save({ shot: `data:image/jpeg;base64,${Buffer.from('jpg').toString('base64')}`, info: 'versions', map: null }), z = () => { const b = fs.readFileSync(R.path(r.name)), out = {}; let p = 0; while (b.readUInt32LE(p) === 0x04034b50) { const m = b.readUInt16LE(p + 8), n = b.readUInt32LE(p + 18), l = b.readUInt16LE(p + 26), d = b.subarray(p + 30 + l, p + 30 + l + n); out[b.toString('utf8', p + 30, p + 30 + l)] = m ? zlib.inflateRawSync(d) : d; p += 30 + l + n; } return out; };
  const L = zlib.gunzipSync(z()['drive.ndjson.gz']).toString().trim().split('\n'); ok(r.ok && r.seconds === 120 && L.length === 123, `a report: the last 2 minutes (${r.seconds} s)`); ok(L[1].endsWith('{"groute":"old"}'), 'and the route from before them');
  R.say(r.name, 'Blue line'); ok(z()['what.txt'].toString() === 'Blue line' && z()['screen.jpg'].toString() === 'jpg', 'what it was about is added'); ok(!R.path('../x.zip') && !R.say('other', 'x'), 'only its own files'); }
fs.rmSync(home, { recursive: true, force: true });
if (bad) { console.log(`${bad} FAILED`); process.exit(1); } console.log('all log book tests passed');
