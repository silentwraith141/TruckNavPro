// Company finances for the dashboard card.
// The telemetry plugin reports your own money events as they happen (delivery paid, fine, toll, ferry, train, cancelled
// job, litres of fuel). TruckNav Pro keeps a ledger of them per game. The bank balance and what your hired drivers earn
// and cost aren't in the telemetry: they come from your saves (server/savefile.mjs, 2.19.0), and the balance also straight
// from the running game when the GPS plugin finds it. Without either: from a balance you type in once.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { readSaveFile } from './savefile.mjs';

const KINDS = {
  delivered: { label: 'Delivery', sign: 1 },
  cancelled: { label: 'Cancelled job', sign: -1 },
  fined: { label: 'Fine', sign: -1 },
  toll: { label: 'Toll', sign: -1 },
  ferry: { label: 'Ferry', sign: -1 },
  train: { label: 'Train', sign: -1 },
  fuel: { label: 'Fuel', sign: -1 },
  other: { label: 'Other', sign: 1 }, // the difference between two saves that nothing else explains: repairs, purchases, loans
};
const DAY = 1440; // game minutes

export function createFinance({ home, log, sim, place = (t) => t, testDirs = null }) {
  const file = (g) => path.join(home, `finances-${g}.json`);
  const books = {}; // game -> { entries, manual: {balance, t} | null }
  const saves = {}; // game -> { balance, mtime, note }
  let prev = null, version = 0, cache = null, cacheKey = '';
  const simStart = Date.now();

  function book(g) {
    if (books[g]) return books[g];
    let b = { entries: [], manual: null };
    try { b = { ...b, ...JSON.parse(fs.readFileSync(file(g), 'utf8')) }; } catch {}
    // up to 2.18 the litres of fuel were taken for its price
    if (!b.v) { for (const e of b.entries) if (e.k === 'fuel' && !e.l) { e.l = -e.a; e.a = -Math.round(e.l * price(g, b)); } b.v = 2; }
    if (sim && !b.entries.length) { b.entries = sampleHistory(); b.hired = 3; b.crew = {}; for (let k = -6; k < 1; k++) b.crew[k] = { r: 5200 + ((k * k * 311) % 2600), c: 2900 + ((k * k * 173) % 900), n: 2 + (k & 1) }; b.trips = [{ d: 0, r: 4180, c: 1950, f: 'Denver', t: 'Omaha', at: Date.now() - 90000 }, { d: 0, r: 1020, c: 1640, f: 'Wichita', t: 'Tulsa', at: Date.now() - 30000 }]; }
    return (books[g] = b);
  }
  const price = (g, b) => b.fuelPrice || (g === 'ets2' ? 1.6 : 1); // per litre; your own average once a save was read
  function persist(g) {
    if (sim) return;
    try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(file(g), JSON.stringify(books[g])); } catch (e) { log('finances: could not save', e.message); }
  }
  function add(g, k, amount, gameTime, note, more = {}) {
    if (!(amount > 0)) return;
    const b = book(g);
    b.entries.push({ t: Date.now(), gt: gameTime || 0, k, a: Math.round(amount * KINDS[k].sign), n: note || '', ...more });
    if (b.entries.length > 3000) { const n = b.entries.length - 3000; b.entries.splice(0, n); if (b.save) b.save.cut = Math.max(0, b.save.cut - n); }
    version++; persist(g);
    log(`finances: ${KINDS[k].label} ${KINDS[k].sign > 0 ? '+' : '-'}${Math.round(amount)}`);
  }

  // raw telemetry: gp = [cancelled, delivered, fined, toll, ferry, train, fuelPaid, penalty, revenue, fine, toll, ferry, train, fuelAmount]
  function onRaw(game, r) {
    const gp = r && r.gp; if (!game || !Array.isArray(gp) || gp.length < 14) { prev = null; return; }
    if (prev && prev.game === game) {
      const rise = (i) => gp[i] !== prev.gp[i]; // the plugin turns a flag over with every event, it doesn't put it back: counting only the way up missed every second delivery, fine and toll (2.19.0)
      const gt = r.time;
      if (rise(0)) add(game, 'cancelled', gp[7], gt);
      if (rise(1)) add(game, 'delivered', gp[8], gt, r.compDst ? `${r.compDst}` : '');
      if (rise(2)) add(game, 'fined', gp[9], gt, r.fineOffence || '');
      if (rise(3)) add(game, 'toll', gp[10], gt);
      if (rise(4)) add(game, 'ferry', gp[11], gt);
      if (rise(5)) add(game, 'train', gp[12], gt);
      if (rise(6) && gp[13] > 1) add(game, 'fuel', gp[13] * price(game, book(game)), gt, '', { l: Math.round(gp[13]) }); // it gives litres, not money
    }
    prev = { game, gp: gp.slice() };
  }
  // simulator: a delivery when the simulated job ends
  function simDelivered(game, amount, gameTime, note) { add(game, 'delivered', amount, gameTime, note); }

  function setBalance(game, value) {
    const b = book(game);
    b.manual = value == null || value === '' ? null : { balance: Math.round(Number(value)), t: Date.now() };
    version++; persist(game);
  }

  // Windows' real Documents folder (it can be moved, e.g. into OneDrive), asked once from the registry
  let docsCache = null;
  function realDocs() {
    if (docsCache) return docsCache;
    docsCache = [];
    if (process.platform !== 'win32') return docsCache;
    try {
      for (const key of ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders']) {
        const out = spawnSync('reg', ['query', key, '/v', 'Personal'], { encoding: 'utf8', windowsHide: true }).stdout || '';
        const m = out.match(/Personal\s+REG_(?:EXPAND_)?SZ\s+(.+)/);
        if (m) docsCache.push(m[1].trim().replace(/%([^%]+)%/g, (_, v) => process.env[v] || ''));
      }
    } catch {}
    return docsCache;
  }
  // ---- bank balance from the newest save, when the game writes readable (text) saves
  function profileDirs(game) {
    const name = game === 'ets2' ? 'Euro Truck Simulator 2' : 'American Truck Simulator';
    const docs = new Set([...realDocs(), path.join(os.homedir(), 'Documents'), path.join(os.homedir(), 'OneDrive', 'Documents')]);
    if (process.env.OneDrive) docs.add(path.join(process.env.OneDrive, 'Documents'));
    if (process.env.USERPROFILE) docs.add(path.join(process.env.USERPROFILE, 'Documents'));
    const out = [];
    for (const d of docs) for (const p of ['profiles', 'steam_profiles']) { const dir = path.join(d, name, p); if (fs.existsSync(dir)) out.push(dir); }
    return out;
  }
  // Steam Cloud profiles keep their saves in Steam's own folder, not in Documents (2.19.0)
  let steamCache = null;
  function steamDirs(game) {
    if (!steamCache) {
      steamCache = [];
      if (process.platform === 'win32') {
        const roots = new Set(['C:\\Program Files (x86)\\Steam']); try { const m = (spawnSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true }).stdout || '').match(/SteamPath\s+REG_SZ\s+(.+)/); if (m) roots.add(path.normalize(m[1].trim())); } catch {}
        for (const r of roots) try { for (const u of fs.readdirSync(path.join(r, 'userdata'))) steamCache.push(path.join(r, 'userdata', u)); } catch {}
      }
    }
    return steamCache.map((d) => path.join(d, game === 'ets2' ? '227300' : '270880', 'remote', 'profiles')).filter((d) => fs.existsSync(d));
  }
  // the newest save of all profiles, read once it's completely written
  let reading = false;
  function scanSave(game) {
    let best = null;
    for (const dir of testDirs || [...profileDirs(game), ...steamDirs(game)]) {
      let profs = []; try { profs = fs.readdirSync(dir); } catch { continue; }
      for (const pr of profs) {
        const sd = path.join(dir, pr, 'save');
        let slots = []; try { slots = fs.readdirSync(sd); } catch { continue; }
        for (const s of slots) {
          const f = path.join(sd, s, 'game.sii');
          try { const st = fs.statSync(f); if (!best || st.mtimeMs > best.mtime) best = { f, mtime: st.mtimeMs, prof: pr }; } catch {}
        }
      }
    }
    if (!best) { if (!saves[game]) saves[game] = { note: 'nosave' }; return null; }
    const cur = saves[game];
    if (reading || (cur && cur.file === best.f && cur.mtime === best.mtime) || Date.now() - best.mtime < 1500) return null;
    reading = true;
    return readSaveFile(best.f).then((d) => {
      saves[game] = { note: 'ok', file: best.f, mtime: best.mtime }; onSave(game, best.prof, best.mtime, d);
      log(`finances: bank balance ${d.money} and ${d.drivers.length} hired driver${d.drivers.length === 1 ? '' : 's'} from the ${path.basename(path.dirname(best.f))} save`);
    }).catch((e) => { const again = cur && cur.file === best.f && cur.tries > 1; saves[game] = { ...(cur || {}), note: cur && cur.note === 'ok' ? 'ok' : 'unreadable', file: again ? best.f : null, mtime: again ? best.mtime : 0, tries: ((cur && cur.tries) || 0) + 1 }; log('finances: could not read the save:', e.message); }).finally(() => { reading = false; version++; });
  }

  // A save says how much money there really was, and lists every hired driver's trips of the last days. Between two
  // saves of the same game: the difference = what we saw (jobs, fines, ...) + the drivers' new trips + the rest (repairs,
  // purchases, loans), so everything ends up in the books, also what happened while TruckNav Pro wasn't running.
  const jobId = (d, q) => `${d.id}|${q.d}|${q.r}|${q.c}|${q.km}|${q.f}|${q.t}`;
  function onSave(game, prof, mtime, d) {
    const b = book(game), was = b.save && b.save.prof === prof ? b.save : null; if (d.fuelPrice > 0) b.fuelPrice = d.fuelPrice;
    const count = {}, all = []; for (const dr of d.drivers) for (const q of dr.jobs) { const id = jobId(dr, q); count[id] = (count[id] || 0) + 1; all.push({ id: dr.id, home: dr.home, ...q, isNew: count[id] > ((was && was.seen[id]) || 0) }); }
    if (!was) { b.crew = {}; b.trips = []; }
    // per game day: what the drivers earned and cost. The game forgets old trips, so a day keeps the fullest list seen
    const per = {}; for (const q of all) { const o = (per[q.d] ||= { r: 0, c: 0, n: 0 }); o.r += q.r; o.c += q.c; o.n++; }
    for (const [k, o] of Object.entries(per)) if (!b.crew[k] || o.n >= b.crew[k].n || !was || d.time < was.gt) b.crew[k] = o; for (const k of Object.keys(b.crew)) if (+k < d.time / DAY - 60 || +k > d.time / DAY + 1) delete b.crew[k];
    b.trips = [...(b.trips || []), ...all.filter((q) => q.isNew).sort((a, c) => a.d - c.d).map(({ isNew, ...q }) => ({ ...q, at: mtime }))].slice(-60);
    // which of our own entries are in it? By time; within a few seconds of the save, whichever adds up best
    const E = b.entries, crewNew = all.filter((q) => q.isNew).reduce((s, q) => s + q.r - q.c, 0); let cut = 0; while (cut < E.length && E[cut].t <= mtime) cut++;
    if (was && d.time >= was.gt) {
      const from = Math.min(was.cut ?? 0, E.length), diff = d.money - was.money - crewNew; let best = null;
      for (let c = from; c <= E.length; c++) { if (c !== cut && Math.abs((E[c] || E[c - 1] || { t: 0 }).t - mtime) > 20000 && Math.abs((E[c - 1] || { t: 0 }).t - mtime) > 20000) continue; const known = E.slice(from, c).reduce((s, e) => s + e.a, 0), rest = diff - known; if (!best || Math.abs(rest) < Math.abs(best.rest)) best = { c, rest }; }
      if (best) {
        cut = best.c; let rest = Math.round(best.rest); const fuel = E.slice(from, cut).filter((e) => e.k === 'fuel');
        // the game only tells the litres: a small difference is the price at this station
        if (rest && fuel.length === 1 && Math.abs(rest) < -fuel[0].a * 0.6) { fuel[0].a += rest; rest = 0; }
        if (Math.abs(rest) >= 1) { E.splice(cut, 0, { t: mtime, gt: d.time, k: 'other', a: rest, n: '' }); cut++; }
      }
    }
    b.save = { prof, mtime, money: d.money, gt: d.time, cut, seen: count }; b.hired = d.drivers.length;
    // is the balance read from the running game the same? Then it can be trusted
    const L = live[game]; if (L && L.last.length) { const near = L.last.filter((q) => Math.abs(q.at - mtime) < 30000), at = [...L.last].reverse().find((q) => q.at <= mtime); if (at && !near.length) near.push(at); if (near.length) { const good = near.some((q) => q.v === d.money); if (good !== L.ok) log(good ? 'finances: the live balance matches the save' : `finances: the live balance (${near[near.length - 1].v}) is not the save's (${d.money}): not used`); L.ok = good; } }
    version++; persist(game);
  }

  // the balance from the running game (rignav_gps.dll looks it up by name), null when it can't be found
  const live = {}; // game -> { v, last: [{ v, at }], ok: true | false | null (not compared with a save yet), moves: [] }
  function onLive(game, v) {
    if (!game) return; const L = (live[game] ||= { v: null, last: [], ok: null, moves: [] });
    if (v == null || !Number.isFinite(v)) { L.v = null; version++; return; } if (v === L.v) return;
    const now = Date.now(); if (L.v == null) log(`finances: live balance found: ${v}`);
    L.v = v; L.last.push({ v, at: now }); if (L.last.length > 200) L.last.shift(); version++;
  }

  let scanGame = null;
  if (process.platform === 'win32' && !sim && !testDirs) setInterval(() => { if (scanGame) scanSave(scanGame); }, 10000); // a new save is picked up within 10 s

  function summary(game, gameTime) {
    if (!game) return null;
    scanGame = game;
    if (process.platform === 'win32' && !sim && !saves[game]) scanSave(game);
    const day = Math.floor((gameTime || 0) / DAY);
    const key = `${game}|${version}|${day}`;
    if (cache && cacheKey === key) return cache;
    const b = book(game), sv = saves[game] || {}, L = live[game];
    const since = (t0) => b.entries.filter((e) => e.t > t0).reduce((s, e) => s + e.a, 0);
    let balance = null, src = null, pending = 0;
    const saved = b.save ? b.save.money + b.entries.slice(b.save.cut).reduce((s, e) => s + e.a, 0) : null;
    if (saved != null) { balance = saved; src = 'save'; }
    else if (b.manual) { balance = b.manual.balance + since(b.manual.t); src = 'manual'; }
    else if (sim) { balance = 15796 + since(simStart); src = 'sample'; }
    if (L && L.v != null && L.ok !== false) { if (saved != null) pending = Math.round(L.v - saved); balance = L.v; src = 'live'; } // pending: came or went since the save, not known from what yet
    // last 7 game days (entries without game time count by real time: today)
    const days = Array.from({ length: 7 }, (_, i) => ({ day: day - 6 + i, income: 0, expenses: 0 }));
    let deliveries = 0; const crew = { income: 0, costs: 0, trips: 0 };
    for (const e of b.entries) {
      const d = e.gt ? Math.floor(e.gt / DAY) : day; const slot = days[d - (day - 6)];
      if (!slot) continue;
      if (e.a > 0) slot.income += e.a; else slot.expenses -= e.a;
      if (e.k === 'delivered') deliveries++;
    }
    for (const d of days) { const c = b.crew && b.crew[d.day]; if (c) { d.income += c.r; d.expenses += c.c; crew.income += c.r; crew.costs += c.c; crew.trips += c.n; } }
    if (pending > 0) days[6].income += pending; else days[6].expenses -= pending;
    const income = days.reduce((s, d) => s + d.income, 0), expenses = days.reduce((s, d) => s + d.expenses, 0);
    const byKind = {}; for (const e of b.entries) { const d = e.gt ? Math.floor(e.gt / DAY) : day; if (d > day - 7 && e.a < 0) byKind[e.k] = (byKind[e.k] || 0) - e.a; }
    if (crew.costs) byKind.crew = crew.costs; if (pending < 0) byKind.other = (byKind.other || 0) - pending;
    const own = b.entries.slice(-12).map((e) => ({ k: e.k, label: KINDS[e.k].label, a: e.a, n: e.n, gt: e.gt, t: e.t }));
    const trips = (b.trips || []).slice(-12).map((q) => ({ k: 'crew', label: 'Hired driver', a: Math.round(q.r - q.c), n: [q.f, q.t].filter(Boolean).map(place).join(' → '), gt: (q.d + 1) * DAY - 1, t: q.at }));
    cache = {
      balance, src, pending, saveAt: b.save ? b.save.mtime : null, saveNote: sv.note || (process.platform === 'win32' ? 'nosave' : 'nowin'), sample: !!sim, hired: b.hired || 0, crew: { ...crew, net: crew.income - crew.costs },
      week: { income, expenses, net: income - expenses, deliveries, byKind },
      days: days.map((d) => ({ income: d.income, expenses: d.expenses, wd: ((d.day % 7) + 7) % 7 })),
      recent: [...own, ...trips].sort((x, y) => x.t - y.t).slice(-14).reverse(),
      tracked: b.entries.length,
    };
    cacheKey = key;
    return cache;
  }
  return { onRaw, onLive, onSave, scanSave, summary, setBalance, simDelivered };
}

// believable made-up week for the simulator / test version
function sampleHistory() {
  const now = Date.now(), base = 8 * 60 + 600 - 6 * DAY;
  const rows = [
    [0, 'delivered', 14210, 'Wallbert'], [0, 'fuel', 612], [1, 'delivered', 9860, 'Gallon Oil'], [1, 'toll', 18], [2, 'delivered', 17379, 'Plaster & Co.'],
    [2, 'fined', 250, 'speeding'], [3, 'fuel', 698], [3, 'delivered', 12044, 'Tree-ET Lumber'], [4, 'delivered', 8120, 'NBFC Haulage'], [4, 'ferry', 140],
    [5, 'delivered', 11985, 'Wallbert'], [5, 'fuel', 655], [6, 'delivered', 6410, 'Gallon Oil'],
  ];
  return rows.map(([d, k, a, n], i) => ({ t: now - (rows.length - i) * 60000, gt: base + d * DAY + 120 + i * 37, k, a: KINDS[k].sign * a, n: n || '' }));
}
