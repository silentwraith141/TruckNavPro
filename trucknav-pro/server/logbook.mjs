// Log book (2.19.0): what a driver's daily log shows, written by itself from what the game sends. Every game minute is
// one of four duties: off duty, sleeper berth, driving, on duty (not driving); plus the day's remarks (picked up,
// delivered, fuel, fines, ferries, sleep). Kept in <home>/logbook.json, one book per game profile (a book is told apart
// by its clock and odometer: the game sends no profile name).
//
//   driving        the truck moves (a stop of less than 10 game minutes, a red light, stays driving)
//   on duty        stopped with the engine running: loading, fuel, hooking up
//   off duty       stopped with the engine off
//   sleeper berth  the clock jumped and you're rested: slept, or slept on a ferry
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const OFF = 0, SLEEP = 1, DRIVE = 2, DUTY = 3;
const DAY = 1440, KEEP_DAYS = 120, SHORT_STOP = 10, SHORT_MOVE = 4;
const r2 = (v) => Math.round(v * 100) / 100;

export function createLogbook({ home, log = () => {}, place = () => '', save = true }) {
  const file = path.join(home, 'logbook.json');
  let data = { v: 1, books: [] }, dirty = false, savedAt = 0, prev = null;
  if (save) try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d && Array.isArray(d.books)) data = d; } catch { /* first time */ }
  const isNew = !data.books.length;
  const current = {}; // game -> its book

  function persist(force) {
    if (!save || !dirty || (!force && Date.now() - savedAt < 30000)) return;
    dirty = false; savedAt = Date.now();
    try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(data)); fs.renameSync(file + '.tmp', file); } catch (e) { log('log book: could not save', e.message); }
  }
  // the book this truck writes in: the last one of the game while the clock runs on, else the one it fits, else a new one
  function bookFor(game, t, odo) {
    const fits = (b) => t - b.t > -DAY && t - b.t < 5 * DAY && Math.abs(odo - b.odo) < 1500;
    let b = current[game]; if (b && fits(b)) return b;
    b = data.books.filter((q) => q.game === game && fits(q)).sort((a, c) => Math.abs(t - a.t) - Math.abs(t - c.t))[0];
    if (!b) { b = { game, t, odo, segs: [], ev: [] }; data.books.push(b); }
    return (current[game] = b);
  }
  // an older save was loaded: what was written after its time didn't happen
  function rewind(b, t) {
    b.segs = b.segs.filter((s) => s[0] < t); const l = b.segs[b.segs.length - 1];
    if (l && l[1] > t) { l[3] = r2(l[3] * (t - l[0]) / (l[1] - l[0] || 1)); l[1] = t; }
    b.ev = b.ev.filter((e) => e.t <= t);
  }
  function add(b, t0, t1, s, km, at) {
    const S = b.segs, l = S[S.length - 1];
    if (l && l[2] === s && t0 - l[1] <= 1) { l[1] = t1; l[3] = r2(l[3] + km); l[4] = at; return; }
    // a short stop on the road is still driving; moving the truck a little in a yard is still on duty
    if (l && S.length > 1 && t0 - l[1] <= 1) {
      const p = S[S.length - 2], len = l[1] - l[0];
      if (p[2] === s && p[1] >= l[0] - 1 && ((s === DRIVE && l[2] !== SLEEP && len < SHORT_STOP) || (s === DUTY && l[2] === DRIVE && len < SHORT_MOVE))) { S.pop(); p[1] = t1; p[3] = r2(p[3] + l[3] + km); p[4] = at; return; }
    }
    S.push([t0, t1, s, r2(km), at]);
  }
  const jobKey = (r) => (r.onJob && r.compDstId ? `${r.cargo}|${r.citySrcId}|${r.compSrcId}|${r.cityDstId}|${r.compDstId}` : '');

  // one line from the telemetry reader; at = when it was sent (real time, ms)
  function onRaw(game, r, at = Date.now()) {
    if (!game || !r || !r.connected || !r.sdk || !(r.time > 0) || !(r.odometer > 0)) { if (r && 'time' in r) prev = null; return; }
    const b = bookFor(game, r.time, r.odometer), fresh = !(prev && prev.b === b) && !b.segs.length && !b.ev.length; // the very first line: nothing to count from yet
    if (!prev || prev.b !== b) prev = null;
    const last = prev ? prev.r : null, dt = r.time - b.t, ev = (k, o = {}) => { b.ev.push({ t: r.time, k, p: place(game, r.x, r.y), at, ...o }); dirty = true; };
    if (dt < 0) { rewind(b, r.time); dirty = true; prev = null; }
    const gp = Array.isArray(r.gp) && r.gp.length >= 14 ? r.gp : null, was = prev && gp && last.gp && last.gp.length >= 14 ? last.gp : null;
    const flip = (i) => !!(was && gp[i] !== was[i]); // the plugin turns a flag over with every event
    if (flip(4) || flip(5)) b.crossing = r.time;
    if (dt > 0 && !fresh) {
      const km = Math.max(0, r.odometer - b.odo), moving = Math.abs(r.speed || 0) > 0.8 || km > dt * 0.3;
      if (dt <= 15) add(b, b.t, r.time, moving ? DRIVE : r.rpm > 50 ? DUTY : OFF, Math.min(km, dt * 3), at);
      else { // the clock jumped
        const rested = (r.restStop || 0) > (b.rest || 0) + 1 || (!(r.restStop > 0) && dt > 360 && dt < 720), sea = b.crossing && b.t - b.crossing < 15;
        if (km > 5 && !sea) add(b, b.t, r.time, DRIVE, km, at); // driven while TruckNav Pro was closed
        else { add(b, b.t, r.time, rested ? SLEEP : OFF, 0, at); if (rested && !sea && dt >= 60) b.ev.push({ t: b.t, k: 'sleep', p: place(game, r.x, r.y), at, min: dt }); }
      }
      dirty = true;
    }
    if (dt || fresh) b.odo = r.odometer; b.t = r.time; data.last = game; b.rest = r.restStop || 0;
    if (r.truck) b.truck = [r.brand, r.truck].filter(Boolean).join(' ');

    // remarks
    const key = jobKey(r);
    if (flip(1)) { const j = b.job || {}; ev('delivered', { c: j.c || (last && last.cargo) || '', p: j.dc || (last && last.cityDst) || place(game, r.x, r.y), co: j.dco || '', a: Math.round(gp[8]) || 0, km: j.odo ? Math.round(r.odometer - j.odo) : 0 }); b.job = null; }
    else if (flip(0)) { ev('cancelled', { c: (b.job || {}).c || '', a: Math.round(gp[7]) || 0 }); b.job = null; }
    if (key && r.cargoLoaded !== false && (!b.job || b.job.key !== key)) {
      b.job = { key, c: r.cargo || '', dc: r.cityDst || '', dco: r.compDst || '', odo: r.odometer };
      ev('pickup', { c: r.cargo || '', p: r.citySrc || place(game, r.x, r.y), co: r.compSrc || '', dc: r.cityDst || '', dco: r.compDst || '', m: Math.round(r.cargoMass || 0) });
    }
    if (flip(2) && gp[9] > 0) ev('fined', { a: Math.round(gp[9]), o: r.fineOffence || '' });
    if (flip(4)) ev('ferry', { a: Math.round(gp[11]) || 0 });
    if (flip(5)) ev('train', { a: Math.round(gp[12]) || 0 });
    // fuel: the tank fills while you stand still (one remark for the whole stop)
    if (last && dt <= 15 && Math.abs(r.speed || 0) < 0.5 && r.fuel > last.fuel + 0.05 && last.fuel > 0 && r.truck === last.truck) {
      const e = b.ev[b.ev.length - 1], l = r.fuel - last.fuel;
      if (e && e.k === 'fuel' && r.time - e.t < 60) e.l = r2(e.l + l); else ev('fuel', { l: r2(l) });
      dirty = true;
    }
    const old = r.time - KEEP_DAYS * DAY; if (b.segs.length && b.segs[0][1] < old) { b.segs = b.segs.filter((s) => s[1] >= old); b.ev = b.ev.filter((e) => e.t >= old); }
    prev = { b, r: { gp: gp && gp.slice(), fuel: r.fuel, truck: r.truck, cargo: r.cargo, cityDst: r.cityDst } };
    persist();
  }

  // one page: a game day, cut to midnight-midnight
  function page(b, day) {
    const d0 = day * DAY, d1 = d0 + DAY, segs = [], total = [0, 0, 0, 0]; let km = 0, real = 0;
    for (const [t0, t1, s, k, at] of b.segs) {
      if (t1 <= d0 || t0 >= d1) continue;
      const a = Math.max(t0, d0), z = Math.min(t1, d1); segs.push([a - d0, z - d0, s]); total[s] += z - a; km += k * (z - a) / (t1 - t0 || 1); real = Math.max(real, at || 0);
    }
    const ev = b.ev.filter((e) => e.t >= d0 && e.t < d1 && !(e.k === 'fuel' && e.l < 2)).sort((a, c) => a.t - c.t).map(({ t, ...e }) => ({ t: t - d0, ...e }));
    return { day, segs, total, km: Math.round(km), ev, real };
  }
  function get(game, want) {
    if (!game) game = data.last; const of = data.books.filter((b) => b.game === game), b = current[game] || of[of.length - 1] || null;
    if (!b || !b.segs.length) return { game, empty: true };
    const days = new Set(); for (const [t0, t1] of b.segs) for (let d = Math.floor(t0 / DAY); d <= Math.floor((t1 - 0.01) / DAY); d++) days.add(d);
    const list = [...days].sort((a, c) => a - c), today = list[list.length - 1];
    const day = want == null || !Number.isFinite(want) ? today : list.reduce((m, d) => (Math.abs(d - want) < Math.abs(m - want) ? d : m), today), i = list.indexOf(day);
    const week = []; for (let d = day - 6; d <= day; d++) { const p = days.has(d) ? page(b, d) : null; week.push({ day: d, drive: p ? p.total[DRIVE] : 0, km: p ? p.km : 0, jobs: p ? p.ev.filter((e) => e.k === 'delivered').length : 0 }); }
    return { game, truck: b.truck || '', now: day === Math.floor(b.t / DAY) ? b.t - day * DAY : null, today: day === today, prev: i > 0 ? list[i - 1] : null, next: i < list.length - 1 ? list[i + 1] : null, rest: b.rest || 0, week, ...page(b, day) };
  }

  // the first time: write it from the saved drives, so it doesn't start empty
  async function fromDrives(files) {
    if (!isNew || !files.length) return 0;
    let n = 0;
    for (const f of files) {
      try {
        const m = path.basename(f).match(/(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)/), t0 = m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : fs.statSync(f).mtimeMs;
        const text = zlib.gunzipSync(fs.readFileSync(f), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('utf8'); prev = null; let k = 0;
        for (const l of text.split('\n')) {
          const i = l.indexOf('\t'); if (i < 0 || !l.includes('"odometer"')) continue;
          if (++k % 4000 === 0) await new Promise((ok) => setImmediate(ok)); // the app keeps running meanwhile
          let r; try { r = JSON.parse(l.slice(i + 1)); } catch { continue; }
          onRaw(r.game === 1 ? 'ets2' : r.game === 2 ? 'ats' : null, r, t0 + Number(l.slice(0, i)));
        }
        n++;
      } catch (e) { log('log book: could not read', path.basename(f), e.message); }
    }
    prev = null; persist(true); if (n) log(`log book: started from ${n} saved drive${n > 1 ? 's' : ''}`);
    return n;
  }
  // made-up days for the simulator and the test version
  function sample(game, t) {
    const d = Math.floor(t / DAY) * DAY, eu = game === 'ets2', b = bookFor(game, t, 184220); b.truck = eu ? 'Scania S 730' : 'Kenworth W900'; b.rest = 380;
    for (let k = 6; k >= 0; k--) { const o = d - k * DAY, v = (k * 37) % 60;
      for (const [a, z, s, km] of [[0, 385, SLEEP, 0], [385, 420, DUTY, 0], [420, 640 + v, DRIVE, 310 + v], [640 + v, 690, DUTY, 0], [690, 720, OFF, 0], [720, 950 - 2 * v, DRIVE, 330 - 2 * v], [950 - 2 * v, 985, DUTY, 0], [985, 1115, DRIVE, 160], [1115, 1440, SLEEP, 0]]) { if (o + a >= t) break; b.segs.push([o + a, Math.min(t, o + z), s, km, Date.now() - k * 864e5]); }
      const [p, q] = eu ? ['Lyon', 'Milano'] : ['Columbia', 'St. Louis'], E = [[400, 'pickup', { p, c: 'Olives', dc: q, m: 18200 }], [655, 'fuel', { p: eu ? 'Torino' : 'Kingdom City', l: 420 }], [965, 'delivered', { p: q, c: 'Olives', a: 12044, km: 640 }], [1115, 'sleep', { p: q, min: 325 }]];
      for (const [a, kd, x] of E) if (o + a < t) b.ev.push({ t: o + a, k: kd, at: Date.now() - k * 864e5, ...x }); }
    b.t = t; data.last = game;
  }
  return { onRaw, get, fromDrives, sample, save: () => persist(true), get data() { return data; } };
}
