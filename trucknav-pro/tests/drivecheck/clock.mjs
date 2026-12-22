// Loaded before the server by tests/drivecheck.mjs: the clock runs as fast as the PC can work (a 2-hour drive takes a
// few minutes), and after every update of the app its state is looked at. Only for the check, never in the app itself.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null; };
const APP = arg('app'), DATA = arg('data'), OUT = arg('out');

// ---------------------------------------------------------------- a clock of our own
const RealDate = Date, T0 = RealDate.UTC(2026, 0, 1); let now = T0, n = 0; const q = new Map(), real = { t: setTimeout, im: setImmediate };
globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } };
const timer = (fn, ms, every, a) => { const id = ++n; q.set(id, { at: now + Math.max(1, ms || 0), fn, every: every ? Math.max(1, ms || 0) : 0, a, id }); return { id, unref() { return this; }, ref() { return this; }, [Symbol.toPrimitive]: () => id }; };
globalThis.setTimeout = (fn, ms, ...a) => timer(fn, ms, false, a); globalThis.setInterval = (fn, ms, ...a) => timer(fn, ms, true, a);
globalThis.clearTimeout = globalThis.clearInterval = (t) => { if (t) q.delete(t.id ?? t); };
let started = false;
function turn() {
  for (let k = 0; k < 40 && q.size; k++) { let b = null; for (const t of q.values()) if (!b || t.at < b.at || (t.at === b.at && t.id < b.id)) b = t; now = Math.max(now, b.at); if (b.every) { b.at = now + b.every; } else q.delete(b.id); try { b.fn(...b.a); } catch (e) { R.errors.push(String(e.stack || e).slice(0, 300)); } }
  real.im(turn); // let files be read in between
}

// ---------------------------------------------------------------- what is counted
const R = { minutes: 0, reroutes: 0, noLine: 0, stuck: 0, wrongSide: 0, farStart: 0, gap: 0, points: 0, hitch: 0, delivered: 0, arrived: 0, errors: [], where: [] };
const note = (what, t) => { const l = R.where[R.where.length - 1]; if (l && l.what === what && now - l._ < 30000) { l._ = now; l.s = Math.round((now - T0) / 1000 - l.at); return; } if (R.where.length < 60) R.where.push({ what, at: Math.round((now - T0) / 1000), s: 0, x: Math.round(t.x), y: Math.round(t.y), _: now }); };

// the app's own page code, without a page: enough of it to work out the blue line
function page() {
  const any = () => { const f = function () {}; return new Proxy(f, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? function* () {} : k === 'length' ? 0 : k in t && k !== 'name' ? t[k] : (t[k] = any())), set: (t, k, v) => { t[k] = v; return true; }, apply: () => any(), construct: () => any(), has: () => true }); };
  class Path2D { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} addPath() {} quadraticCurveTo() {} bezierCurveTo() {} ellipse() {} }
  const ctx = { console, Math, JSON, Object, Array, Map, Set, Number, String, Promise, structuredClone, Path2D, performance: { now: () => now - T0 }, Date: globalThis.Date, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {}, requestAnimationFrame: () => 0, fetch: () => new Promise(() => {}), localStorage: { getItem: () => null, setItem() {} }, document: any(), navigator: { userAgent: '', language: 'en' }, location: { search: '', href: 'http://x/', hash: '' }, innerWidth: 1180, innerHeight: 820, devicePixelRatio: 1, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => any(), Image: any(), EventSource: any(), SpeechSynthesisUtterance: any(), speechSynthesis: any(), ResizeObserver: any(), URLSearchParams, URL, icon: () => '', ICONS: {}, W900: any(), Hitch: any(), Park: any(), Element: any(), HTMLElement: any() };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  const src = fs.readFileSync(path.join(APP, 'web', 'app.js'), 'utf8').replace(/\r?\napplySettings\(\); resize\(\); updateDrive\(\);[^\n]*/, '\n');
  vm.runInContext(src + '\n;globalThis.__app = { S, SET, P, decodeTile, laneCompute, laneOut, straightJogs, ferryLegs };', ctx, { filename: 'app.js' }); return ctx.__app;
}
let A = null, game = '', rid = 0, sizes = null; const have = new Set();
function lineCheck(nav, tele) { // is the blue line on your side of the road, in one piece, and does it start at the truck?
  if (!A) { A = page(); for (const p of Object.values(A.SET.profiles)) p.detailedRoads = true; }
  const S = A.S; if (game !== tele.game) { game = tele.game; S.game = game; S.meta = JSON.parse(fs.readFileSync(path.join(DATA, game, 'meta.json'), 'utf8')); S.tiles = new Map(); have.clear(); sizes = S.meta.levels[0].size; }
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const k = `${Math.floor(tele.x / sizes) + i}_${Math.floor(tele.y / sizes) + j}`; if (have.has(k)) continue; have.add(k); const f = path.join(DATA, game, 'tiles', 'L0', `${k}.json.gz`); if (fs.existsSync(f)) S.tiles.set(`0/${k}`, { data: A.decodeTile(0, k, JSON.parse(zlib.gunzipSync(fs.readFileSync(f)))), used: 0 }); }
  const r = nav.route, p = nav.progress; if (rid !== r.id || !S.route) { rid = r.id; S.route = { id: r.id, n: r.xs.length, xs: r.xs, ys: r.ys, draw: r.draw || null, ways: r.ways || null, maneuvers: r.maneuvers }; if (r.draw && !r.draw.s) S.route.draw = null; }
  S.truck = { x: tele.x, y: tele.y }; const L = A.laneCompute(S.route, p.idx), D = L && A.laneOut(L, 1); if (!D || !D.s.length) return;
  const fl = A.ferryLegs(S.route); let px = null, py = null, went = 0;
  for (let i = 0; i < D.s.length; i++) {
    const x = D.c[2 * i], y = D.c[2 * i + 1]; if (px === null && D.s[i] < p.idx) continue; if (px === null) { px = x; py = y; continue; }
    const dx = x - px, dy = y - py, l = Math.hypot(dx, dy); if (l < 0.5) continue; went += l; if (went > 160) break;
    if (l > 60 && !fl.some((m) => Math.abs(D.s[i] - m.i) <= 3)) { R.gap++; note('gap in the line', tele); }
    if (went > 12) { // the two-way road the route runs along: which side of its middle is the line?
      const rs = S.route, k0 = Math.min(rs.n - 2, D.s[i]), rx = rs.xs[k0] + (rs.xs[k0 + 1] - rs.xs[k0]) * D.t[i], ry = rs.ys[k0] + (rs.ys[k0 + 1] - rs.ys[k0]) * D.t[i];
      const t = S.tiles.get(`0/${Math.floor(x / sizes)}_${Math.floor(y / sizes)}`); let b = null, bd = 14;
      if (t) for (const q of t.data.detail) { if (!q.left || !q.right || q.guess) continue; const u = q.pts, X = x - t.data.ox, Y = y - t.data.oy; for (let k = 0; k + 3 < u.length; k += 2) { const ex = u[k + 2] - u[k], ey = u[k + 3] - u[k + 1], L2 = ex * ex + ey * ey || 1, f = ((X - u[k]) * ex + (Y - u[k + 1]) * ey) / L2; if (f < 0 || f > 1) continue; const el = Math.sqrt(L2), c = (ex * dx + ey * dy) / (el * l); if (Math.abs(c) < 0.97) continue; const off = ((X - u[k]) * -ey + (Y - u[k + 1]) * ex) / el * Math.sign(c); const mid = Math.abs(((rx - t.data.ox - u[k]) * -ey + (ry - t.data.oy - u[k + 1]) * ex) / el); if (mid < 3 && Math.abs(off) < bd) { bd = Math.abs(off); b = { q, off }; } } }
      if (b) { R.points++; if ((t.data.lh ? b.off > 1.5 : b.off < -1.5)) { R.wrongSide++; note('line on the oncoming side', tele); } }
    }
    px = x; py = y;
  }
}
let last = {}, at = 0, moved = 0, lx = 0, ly = 0;
globalThis.__driveCheck = ({ nav, tele, logbook }) => {
  if (!started) { started = true; last.id = null; }
  if (!tele.sdk || !(tele.time > 0)) return;
  const p = nav.progress, r = nav.route, dt = Math.min(1, (now - at) / 1000); at = now; R.minutes += dt / 60; moved = tele.speed > 3 && !tele.paused;
  if (nav.lastReroute && nav.lastReroute !== last.re) { if (last.re !== undefined) { R.reroutes++; note('rerouted', tele); } } last.re = nav.lastReroute;
  if (tele.job && moved && !r) { R.noLine += dt; note('no route', tele); }
  if (nav.arrived && !last.arr) R.arrived++; last.arr = nav.arrived; const h = !!(tele.hitch && tele.hitch.on !== false); if (h && !last.h) R.hitch++; last.h = h;
  if (r && p && !nav.arrived && moved) { // a turn that stays "next" though you're past it
    const m = r.maneuvers.find((q) => q.d > p.along - 30), key = m && `${m.type}${m.i}${r.id}`, d = m ? Math.hypot(tele.x - m.x, tele.y - m.y) : 0;
    if (key !== last.key) { last.key = key; last.min = d; last.for = 0; } else { last.min = Math.min(last.min, d); if (m && m.type !== 'arrive' && last.min < 25 && d > last.min + 60) { R.stuck += dt; note('turn already behind you', tele); } }
  }
  if (r && p && moved && p.offset < 8 && !nav.inYard && !nav.arrived && now - (last.ln || 0) > 2000 && Math.hypot(tele.x - lx, tele.y - ly) > 15) { last.ln = now; lx = tele.x; ly = tele.y; try { lineCheck(nav, tele); } catch (e) { if (R.errors.length < 5) R.errors.push(String(e.stack).slice(0, 400)); } }
  last.book = logbook;
};
const say = console.log; console.log = (...m) => {
  const s = m.join(' '); if (process.env.DRIVE_LOG) say(s); if (/replay: finished/.test(s)) {
    for (const b of (last.book ? last.book.data.books : [])) R.delivered += b.ev.filter((e) => e.k === 'delivered').length;
    R.where.forEach((w) => delete w._); for (const k of ['minutes', 'noLine', 'stuck']) R[k] = Math.round(R[k] * 10) / 10; fs.writeFileSync(OUT, JSON.stringify(R)); process.exit(0);
  }
};
process.on('uncaughtException', (e) => { R.errors.push(String(e.stack || e).slice(0, 400)); });
real.im(turn);
