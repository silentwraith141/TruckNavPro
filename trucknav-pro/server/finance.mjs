// Company finances for the dashboard card.
// The telemetry plugin reports money events as they happen (delivery paid, fine, toll, ferry, train,
// cancelled job, fuel paid). TruckNav Pro keeps a ledger of them per game. The bank balance itself is
// not in the telemetry: it comes from your last save when the game writes readable saves
// (g_save_format "2"), or from a balance you type in once; events since then are added on top.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const KINDS = {
  delivered: { label: 'Delivery', sign: 1 },
  cancelled: { label: 'Cancelled job', sign: -1 },
  fined: { label: 'Fine', sign: -1 },
  toll: { label: 'Toll', sign: -1 },
  ferry: { label: 'Ferry', sign: -1 },
  train: { label: 'Train', sign: -1 },
  fuel: { label: 'Fuel', sign: -1 },
};
const DAY = 1440; // game minutes

export function createFinance({ home, log, sim }) {
  const file = (g) => path.join(home, `finances-${g}.json`);
  const books = {}; // game -> { entries, manual: {balance, t} | null }
  const saves = {}; // game -> { balance, mtime, note }
  let prev = null, version = 0, cache = null, cacheKey = '';
  const simStart = Date.now();

  function book(g) {
    if (books[g]) return books[g];
    let b = { entries: [], manual: null };
    try { b = { ...b, ...JSON.parse(fs.readFileSync(file(g), 'utf8')) }; } catch {}
    if (sim && !b.entries.length) b.entries = sampleHistory();
    return (books[g] = b);
  }
  function persist(g) {
    if (sim) return;
    try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(file(g), JSON.stringify(books[g])); } catch (e) { log('finances: could not save', e.message); }
  }
  function add(g, k, amount, gameTime, note) {
    if (!(amount > 0)) return;
    const b = book(g);
    b.entries.push({ t: Date.now(), gt: gameTime || 0, k, a: Math.round(amount * KINDS[k].sign), n: note || '' });
    if (b.entries.length > 3000) b.entries.splice(0, b.entries.length - 3000);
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
      if (rise(6)) add(game, 'fuel', gp[13], gt);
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
  // Turn on readable saves (config.cfg: uset g_save_format "2"). Only while the game is closed: it rewrites config.cfg on exit.
  function makeSavesReadable(game) {
    const name = game === 'ets2' ? 'Euro Truck Simulator 2' : 'American Truck Simulator';
    const roots = new Set([...realDocs(), path.join(os.homedir(), 'Documents'), path.join(os.homedir(), 'OneDrive', 'Documents'), process.env.OneDrive && path.join(process.env.OneDrive, 'Documents'), process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'Documents')].filter(Boolean));
    const files = [...new Set([...roots].map((d) => path.join(d, name, 'config.cfg')).concat(profileDirs(game).map((d) => path.join(path.dirname(d), 'config.cfg'))))].filter((f) => fs.existsSync(f));
    if (!files.length) return { ok: false, error: `Couldn't find ${name}'s config.cfg in your Documents folder. Start the game once, close it, and try again.` };
    for (const f of files) {
      let txt = fs.readFileSync(f, 'latin1');
      if (/^\s*uset\s+g_save_format\s+"2"/m.test(txt)) continue;
      try { fs.copyFileSync(f, f + '.trucknav-backup'); } catch {}
      txt = /^\s*uset\s+g_save_format\s+"\d*"/m.test(txt) ? txt.replace(/^(\s*uset\s+g_save_format\s+)"\d*"/m, '$1"2"') : txt.replace(/\s*$/, '\r\nuset g_save_format "2"\r\n');
      fs.writeFileSync(f, txt, 'latin1');
      log(`finances: readable saves turned on in ${f}`);
    }
    return { ok: true, files };
  }
  function scanSave(game) {
    let best = null;
    for (const dir of profileDirs(game)) {
      let profs = []; try { profs = fs.readdirSync(dir); } catch { continue; }
      for (const pr of profs) {
        const sd = path.join(dir, pr, 'save');
        let slots = []; try { slots = fs.readdirSync(sd); } catch { continue; }
        for (const s of slots) {
          const f = path.join(sd, s, 'game.sii');
          try { const st = fs.statSync(f); if (!best || st.mtimeMs > best.mtime) best = { f, mtime: st.mtimeMs, size: st.size }; } catch {}
        }
      }
    }
    if (!best) { saves[game] = { note: 'nosave' }; return; }
    const cur = saves[game];
    if (cur && cur.file === best.f && cur.mtime === best.mtime) return;
    try {
      const fd = fs.openSync(best.f, 'r'); const head = Buffer.alloc(8); fs.readSync(fd, head, 0, 8, 0); fs.closeSync(fd);
      if (head.toString('latin1').startsWith('SiiNunit')) {
        const txt = fs.readFileSync(best.f, 'latin1');
        const m = txt.match(/\bmoney_account:\s*(-?\d+)/);
        saves[game] = m ? { balance: Number(m[1]), mtime: best.mtime, file: best.f, note: 'ok' } : { note: 'nomoney', mtime: best.mtime, file: best.f };
      } else saves[game] = { note: 'encrypted', mtime: best.mtime, file: best.f };
      version++;
      if (saves[game].note === 'ok') log(`finances: bank balance ${saves[game].balance} from ${path.basename(path.dirname(best.f))} save`);
    } catch { saves[game] = { note: 'unreadable' }; }
  }
  let scanGame = null;
  if (process.platform === 'win32' && !sim) setInterval(() => { if (scanGame) scanSave(scanGame); }, 10000); // a new save is picked up within 10 s

  function summary(game, gameTime) {
    if (!game) return null;
    scanGame = game;
    if (process.platform === 'win32' && !sim && !saves[game]) scanSave(game);
    const day = Math.floor((gameTime || 0) / DAY);
    const key = `${game}|${version}|${day}`;
    if (cache && cacheKey === key) return cache;
    const b = book(game), sv = saves[game] || {};
    const since = (t0) => b.entries.filter((e) => e.t > t0).reduce((s, e) => s + e.a, 0);
    let balance = null, src = null;
    if (sv.note === 'ok') { balance = sv.balance + since(sv.mtime); src = 'save'; }
    else if (b.manual) { balance = b.manual.balance + since(b.manual.t); src = 'manual'; }
    else if (sim) { balance = 15796 + since(simStart); src = 'sample'; }
    // last 7 game days (entries without game time count by real time: today)
    const days = Array.from({ length: 7 }, (_, i) => ({ day: day - 6 + i, income: 0, expenses: 0 }));
    let deliveries = 0;
    for (const e of b.entries) {
      const d = e.gt ? Math.floor(e.gt / DAY) : day; const slot = days[d - (day - 6)];
      if (!slot) continue;
      if (e.a > 0) slot.income += e.a; else slot.expenses -= e.a;
      if (e.k === 'delivered') deliveries++;
    }
    const income = days.reduce((s, d) => s + d.income, 0), expenses = days.reduce((s, d) => s + d.expenses, 0);
    const byKind = {}; for (const e of b.entries) { const d = e.gt ? Math.floor(e.gt / DAY) : day; if (d > day - 7 && e.a < 0) byKind[e.k] = (byKind[e.k] || 0) - e.a; }
    cache = {
      balance, src, saveNote: sv.note || (process.platform === 'win32' ? 'nosave' : 'nowin'), sample: !!sim,
      week: { income, expenses, net: income - expenses, deliveries, byKind },
      days: days.map((d) => ({ income: d.income, expenses: d.expenses, wd: ((d.day % 7) + 7) % 7 })),
      recent: b.entries.slice(-12).reverse().map((e) => ({ k: e.k, label: KINDS[e.k].label, a: e.a, n: e.n, gt: e.gt, t: e.t })),
      tracked: b.entries.length,
    };
    cacheKey = key;
    return cache;
  }
  return { onRaw, summary, setBalance, simDelivered, makeSavesReadable };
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
