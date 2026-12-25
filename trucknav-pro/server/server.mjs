#!/usr/bin/env node
// TruckNav Pro server: reads live truck telemetry, plans routes (with stops and
// route modes), and serves the tablet app.
//   node server.mjs            (real game, Windows)
//   node server.mjs --sim      (simulated truck for testing)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MapData } from './mapdata.mjs';
import { Router } from './router.mjs';
import { buildRoute, trackProgress, crossingsAhead, spliceEnds, arrivalSide, offRoute, routeFollows, stillDrivingTo, gameTurnedRound, gameShorter, drivenBack } from './nav.mjs';
import { yardAt, lotAt, yardPath, yardOutside, yardBox, gateInside } from './yard.mjs';
import { mapSample } from './mapsample.mjs';
import { decodeItems, buildGameRoute, labelForPoint } from './gameroute.mjs';
import { createHitch, frontTrailer, updateHitch, dismissHitch } from './hitch.mjs';
import { createPark, updatePark, dismissPark, pickParkSpot, calibFrom, prefTypeFrom, nearestSpot } from './park.mjs';
import { createMedia } from './media.mjs';
import { createFinance } from './finance.mjs';
import { createControls } from './controls.mjs';
import { createSleepAnywhere } from './sleepanywhere.mjs';
import { createLogbook } from './logbook.mjs';
import { gaugeMsg, LAMPS } from './gauges.mjs';
import { createReports } from './report.mjs';
import { createRecorder, createLogStore, replay as replayDrive } from './recorder.mjs';
import { createLearner, bucketOf, BUCKETS } from './learn.mjs';
import { migrate as migrateStorage, DATA as STORE_DATA, HOME as STORE_HOME } from '../tools/storage.mjs';
const hitch = createHitch();

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i < 0 ? def : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const PORT = Number(opt('port', 8091));
const VERSION_INFO = (() => { try { return JSON.parse(fs.readFileSync(path.join(HERE, '..', 'version.json'), 'utf8')); } catch { return {}; } })();
const APP_VERSION = VERSION_INFO.version || '?';
// your own copy (2.13.8): personal/edition.json marks it, never published (see .gitignore)
const EDITION = (() => { try { return JSON.parse(fs.readFileSync(path.join(HERE, '..', 'personal', 'edition.json'), 'utf8')).edition || ''; } catch { return ''; } })();
const UPDATE_REPO = VERSION_INFO.repo || 'silentwraith141/TruckNavPro'; // where new versions are published (GitHub Releases)

// ---- "Update available": asks GitHub for the newest release, at most every 6 hours, only while the app asks for it
const newerThan = (a, b) => { const pa = String(a).replace(/^v/, '').split('.').map(Number), pb = String(b).replace(/^v/, '').split('.').map(Number); for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); } return false; };
let updateCache = null;
async function getJson(url) {
  const headers = { 'User-Agent': `TruckNavPro/${APP_VERSION}`, Accept: 'application/vnd.github+json' };
  try { const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } catch (e1) {
    const https = await import('node:https'); // some PCs block fetch's IPv6 first try: plain https over IPv4
    return await new Promise((ok, bad) => { const q = https.get(url, { headers, family: 4, timeout: 8000 }, (res) => { let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => { if (res.statusCode !== 200) return bad(new Error('HTTP ' + res.statusCode)); try { ok(JSON.parse(b)); } catch (e) { bad(e); } }); }); q.on('error', bad); q.on('timeout', () => q.destroy(new Error('timed out'))); });
  }
}
async function checkUpdate(force) {
  if (!force && updateCache && Date.now() - updateCache.at < 6 * 3600e3) return updateCache.v;
  let v;
  try {
    const r = await getJson(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`);
    const latest = String(r.tag_name || '').replace(/^v/, '');
    const asset = (r.assets || []).find((a) => /\.zip$/i.test(a.name));
    // a zip attached to the release, else GitHub's own "Source code (zip)" of that release (2.13.5): the repository is the
    // whole app, and Setup's Update takes that zip as it is
    const src = r.tag_name ? `https://github.com/${UPDATE_REPO}/archive/refs/tags/${encodeURIComponent(r.tag_name)}.zip` : null;
    v = { current: APP_VERSION, latest, newer: !!latest && newerThan(latest, APP_VERSION), url: r.html_url, zip: asset ? asset.browser_download_url : src, title: r.name || '' };
  } catch (e) { v = { current: APP_VERSION, error: e.message }; }
  updateCache = { at: Date.now(), v };
  if (v.newer) log(`update available: ${v.latest} (you have ${APP_VERSION})`);
  return v;
}
if (!opt('data', null)) migrateStorage((m) => console.log(new Date().toLocaleTimeString(), m)); // older versions kept maps inside the app folder
const DATA = path.resolve(opt('data', STORE_DATA));
const WEB = path.resolve(HERE, '..', 'web');
const NATURE = path.resolve(HERE, '..', 'nature');
const SIM = !!opt('sim', false);
const REPLAY = opt('replay', null); // play a recorded drive instead of reading the game (for testing)
const LOG_RING = []; // the last lines printed, for "Copy diagnostics"
// the log is also saved to a file per session (not for the simulator or a replay, which are tests)
const LOGS = SIM || REPLAY || opt('data', null) ? null : createLogStore({ home: STORE_HOME });
const log = (...m) => {
  const line = [new Date().toLocaleTimeString(), ...m].map((x) => (typeof x === 'string' ? x : x instanceof Error ? x.message : JSON.stringify(x))).join(' ');
  LOG_RING.push(line); if (LOG_RING.length > 300) LOG_RING.shift();
  if (LOGS) LOGS.write(line);
  console.log(line);
};
const recorder = createRecorder({ home: STORE_HOME, log });
const TEST_HOME = path.join(os.tmpdir(), 'tnp-test');
const reports = createReports({ home: opt('home', null) || (SIM || REPLAY ? TEST_HOME : STORE_HOME), log });
const logbook = createLogbook({ home: opt('home', null) || STORE_HOME, log, save: !SIM && (!REPLAY || !!opt('home', null)), place: placeName });
// the nearest city by name, for the log book's remarks
const cityLists = {};
function placeName(game, x, y) {
  if (!cityLists[game]) { try { cityLists[game] = JSON.parse(fs.readFileSync(path.join(DATA, game, 'places.json'), 'utf8')).cities.map((c) => [c.n, c.x, c.y]); } catch { cityLists[game] = []; } } // not the whole map: the other game's isn't loaded
  let b = '', bd = 9000; for (const [n, cx, cy] of cityLists[game]) { const d = Math.hypot(cx - x, cy - y); if (d < bd) { bd = d; b = n; } } return b;
}
const learner = createLearner({ home: SIM || REPLAY ? path.join(os.tmpdir(), 'tnp-learn-test') : STORE_HOME, log });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) { try { process.on(sig, () => { recorder.close('app closing'); learner.save(); logbook.save(); setTimeout(() => process.exit(0), 300); }); } catch { /* not on this OS */ } }

// ------------------------------------------------------------------ map data
const available = fs.existsSync(DATA) ? fs.readdirSync(DATA).filter((g) => fs.existsSync(path.join(DATA, g, 'meta.json'))) : [];
if (!available.length) { console.error(`No map data found in ${DATA}. Run 2-build-map.bat first (see README).`); process.exit(1); }
const maps = {};
function getMap(game) {
  if (!available.includes(game)) return null;
  if (!maps[game]) {
    log(`loading ${game} map data...`);
    const md = new MapData(path.join(DATA, game));
    maps[game] = { md, router: new Router(md) };
    log(`${game}: ${md.N} road nodes, ${md.places.companies.length} companies`);
  }
  return maps[game];
}

// ------------------------------------------------------------------ telemetry
const tele = {
  connected: false, sdk: false, game: null, x: 0, y: 0, hx: 0, hy: -1, heading: 0, speed: 0, limit: 0, scale: 0, time: 0, paused: false,
  job: null, trip: null, updated: 0,
};

function applyRaw(r) {
  tele.connected = !!r.connected;
  if (!r.connected) { tele.sdk = false; return; }
  tele.sdk = !!r.sdk;
  tele.paused = !!r.paused;
  tele.game = r.game === 1 ? 'ets2' : r.game === 2 ? 'ats' : null;
  tele.x = r.x; tele.y = r.y;
  const bearing = (((1 - (r.h % 1)) * 360) % 360 + 360) % 360; // clockwise from north
  setHeading(bearing);
  tele.speed = Math.abs(r.speed || 0);
  tele.limit = r.limit || 0;
  tele.scale = r.scale || 0;
  tele.time = r.time || 0;
  tele.job = r.onJob && r.compDstId ? {
    compId: r.compDstId, cityId: r.cityDstId, comp: r.compDst, city: r.cityDst, cargo: r.cargo,
    srcComp: r.compSrc, srcCity: r.citySrc, srcCompId: r.compSrcId || '', srcCityId: r.citySrcId || '', mass: r.cargoMass || 0, damage: r.cargoDmg || 0, income: Number(r.income || 0),
    due: r.timeDue > 0 && r.timeDue < 4e9 ? r.timeDue : 0, /* 4294967295 = no deadline */ special: !!r.special,
  } : null;
  tele.gameNav = { dist: r.navDist > 0 ? r.navDist : 0, time: r.navTime > 0 ? r.navTime : 0 };
  tele.trip = {
    fuel: r.fuel || 0, fuelCap: r.fuelCap || 0, fuelAvg: r.fuelAvg || 0, fuelRange: r.fuelRange || 0, odometer: r.odometer || 0,
    cruise: r.cruise || 0, restStop: r.restStop ?? null, brand: r.brand || '', truck: r.truck || '',
    wear: { engine: r.wEngine || 0, transmission: r.wTrans || 0, cabin: r.wCabin || 0, chassis: r.wChassis || 0, wheels: r.wWheels || 0 },
  };
  const n = (v, d = 1) => (Number.isFinite(v) ? +v.toFixed(d) : 0);
  tele.gauges = { rpm: n(r.rpm, 0), rpmMax: n(r.rpmMax, 0), gear: r.gear | 0, gears: r.gears | 0, air: n(r.airP), airWarn: n(r.airWarn), airEmerg: n(r.airEmerg),
    brakeT: n(r.brakeT), adblue: n(r.adblue), adblueCap: n(r.adblueCap), oilP: n(r.oilP), oilPWarn: n(r.oilPWarn), oilT: n(r.oilT), waterT: n(r.waterT),
    waterWarn: n(r.waterWarn), volts: n(r.volts, 2), voltsWarn: n(r.voltsWarn, 2), fuelWarn: n(r.fuelWarnF, 2) };
  tele.updated = Date.now();
}
function setHeading(b) { tele.heading = (b + 360) % 360; tele.hx = Math.sin(b * Math.PI / 180); tele.hy = -Math.cos(b * Math.PI / 180); }

let logReady = true; // false while the log book is being written from the saved drives
// play a recorded drive (server.mjs --replay <file> [--replay-speed 4] [--replay-loop])
function startReplay() {
  const file = path.resolve(String(REPLAY));
  if (!fs.existsSync(file)) { log('replay: file not found', file); return; }
  replayDrive(file, { speed: Number(opt('replay-speed', 1)) || 1, loop: !!opt('replay-loop', false), log,
    onLine: (line) => { reports.line(line); try { onTeleLine(JSON.parse(line)); } catch { /* bad line */ } } });
}
function startTelemetry() {
  if (process.platform !== 'win32') { log('telemetry: not on Windows - use --sim to test'); return; }
  const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'telemetry.ps1')], { windowsHide: true });
  let buf = '';
  const st = teleState;
  ps.stdout.setEncoding('utf8');
  ps.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        const r = JSON.parse(line);
        if (r.groute || 'gnext' in r || r.connected) reports.line(line);
        if (!REPLAY) recorder.write(line, !!(r.groute || r.gnext || (r.connected && r.sdk)));
        if (onTeleLine(r, st)) continue;
      } catch { /* partial line */ }
    }
  });
  ps.stderr.on('data', (d) => log('telemetry error:', String(d).trim()));
  ps.on('exit', (c) => { log(`telemetry reader exited (${c}), restarting in 3s`); setTimeout(startTelemetry, 3000); });
}
// one line from the telemetry reader (or from a recorded drive)
const teleState = { warned: false, revLogged: false };
function onTeleLine(r, st = teleState) {
        if (r.groute) { onGameRoute(r.groute); return true; }
        if ('gnext' in r) { onAdvisor(r.gnext); return true; }
        if ('gmoney' in r) { finance.onLive(tele.game, r.gmoney); return true; }
        applyRaw(r); sendGauges(r);
        finance.onRaw(tele.game, r);
        if (logReady) logbook.onRaw(tele.game, r);
        tele.hitch = r.connected ? updateHitch(hitch, r, log) : null;
        tele.park = r.connected ? updatePark(park, r, tele.job, jobCompany(), parkOpts()) : null;
        if (park.lock !== park.loggedLock) { park.loggedLock = park.lock; if (park.lock) log(`parking assist: aiming for the ${({ 2: 'easy', 19: 'medium', 20: 'hard' })[park.lock[3]] || 'kind ' + park.lock[3]} spot at ${Math.round(park.lock[0])}, ${Math.round(park.lock[1])}`); }
        updateFlags(r.connected ? r.tr : null, r.connected ? r.cargoLoaded : undefined);
        if (!r.connected && !st.warned) { log('waiting for the game (telemetry plugin shared memory not found yet)...'); st.warned = true; }
        if (r.connected && st.warned) { log('telemetry connected'); st.warned = false; }
        if (r.connected && r.sdk && !st.revLogged) {
          st.revLogged = true;
          log(`telemetry plugin revision ${r.rev}, game ${r.game === 1 ? 'ETS2' : r.game === 2 ? 'ATS' : 'unknown'}`);
          if (r.rev && r.rev < 10) log('WARNING: this telemetry plugin is older than TruckNav Pro expects - install the latest scs-telemetry.dll (see README)');
        }
        return false;
}

// ------------------------------------------------------------------ simulator (testing)
const sim = { on: SIM, speedFactor: Number(opt('simspeed', 1)), offroad: 0, jobAt: Date.now() + 3000, job: opt('simjob', null), start: opt('simstart', null), paused: false };
function simInit() {
  const game = available.includes(opt('simgame', '')) ? opt('simgame') : available[0];
  const { md } = getMap(game);
  const c = (sim.start && md.places.cities.find((q) => q.t === sim.start)) || md.places.cities.slice().sort((a, b) => b.pop - a.pop)[0];
  const i = md.nearest(c.x, c.y);
  Object.assign(tele, { connected: true, sdk: true, game, x: md.x[i], y: md.y[i], speed: 0, scale: game === 'ats' ? 20 : 19, time: 8 * 60 + 600 });
  tele.trip = { fuel: 512, fuelCap: 760, fuelAvg: 0.38, fuelRange: 1340, odometer: 184220, cruise: 0, restStop: 6 * 60 + 20,
    brand: game === 'ats' ? 'Kenworth' : 'Scania', truck: game === 'ats' ? 'W900' : 'S 730', wear: { engine: 0.04, transmission: 0.03, cabin: 0.07, chassis: 0.05, wheels: 0.11 } };
  const j = md.to[md.off[2 * i]] >> 1;
  setHeading(Math.atan2(md.x[j] - md.x[i], -(md.y[j] - md.y[i])) * 180 / Math.PI);
  log(`simulator: truck placed in ${c.n}`);
}
function simStartJob(c, cargo = 'Excavator') {
  const { md } = getMap(tele.game);
  const src = md.places.cities.slice().sort((a, b) => Math.hypot(a.x - tele.x, a.y - tele.y) - Math.hypot(b.x - tele.x, b.y - tele.y))[0];
  const srcComp = md.places.companies.find((q) => q.city === src.t) || c;
  tele.job = { compId: c.t, cityId: c.city, comp: c.n, city: c.cn, cargo, srcComp: srcComp.n, srcCity: src.n, srcCompId: srcComp.t, srcCityId: srcComp.city, mass: 18200, damage: 0.012, income: 18420, due: Math.round(tele.time + 9 * 60 + 5), special: false };
  log(`simulator: job accepted -> ${c.n}, ${c.cn}`);
}
function simStep(dt) {
  tele.updated = Date.now();
  if (sim.park) return; // parking scenario moves the truck itself
  tele.time += dt * tele.scale / 60;
  { // simulator instruments: a believable 18-speed at highway speed
    const v = Math.abs(tele.speed), gear = v < 0.3 ? 0 : Math.min(18, 1 + Math.floor(v / 1.55)), g = tele.gauges || {};
    const rpm = v < 0.3 ? 650 : Math.min(2050, 1050 + ((v / 1.55) % 1) * 650 + (gear > 14 ? 200 : 0));
    tele.gauges = { rpm: Math.round((g.rpm || 650) * 0.7 + rpm * 0.3), rpmMax: 2500, gear, gears: 18, air: 118 + Math.sin(tele.time / 3) * 4, airWarn: 70, airEmerg: 50,
      brakeT: 38 + v * 0.6, adblue: 61, adblueCap: 80, oilP: 30 + rpm / 60, oilPWarn: 10, oilT: 92, waterT: 86, waterWarn: 105, volts: 27.8, voltsWarn: 22, fuelWarn: 0.15 };
  }
  const t = tele.trip;
  if (t && t.restStop != null) t.restStop -= dt * tele.scale / 60;
  if (!tele.job && sim.jobAt && Date.now() > sim.jobAt && sim.job !== 'none') {
    sim.jobAt = 0;
    const { md } = getMap(tele.game);
    let c = sim.job && md.companyByKey.get(sim.job);
    if (!c) c = md.places.companies.slice().sort((a, b) => Math.hypot(b.x - tele.x, b.y - tele.y) - Math.hypot(a.x - tele.x, a.y - tele.y))[0];
    simStartJob(c);
  }
  if (sim.paused) { tele.speed = 0; return; }
  if (sim.offroad > 0) {
    sim.offroad -= dt; tele.speed = 18;
    tele.x += tele.hx * tele.speed * dt * sim.speedFactor; tele.y += tele.hy * tele.speed * dt * sim.speedFactor;
    return;
  }
  const r = nav.route;
  if (!r || nav.arrived) { tele.speed = 0; tele.limit = 0; return; }
  const p = nav.progress;
  const { cumD, cumT, xs, ys } = r;
  const k = r.progressIdx;
  const segV = (cumD[k + 1] - cumD[k]) / ((cumT[k + 1] - cumT[k]) || 1);
  const v = Math.max(8, Math.min(30, segV || 15));
  const step = v * dt * sim.speedFactor;
  const along = (p ? p.along : 0) + step;
  let i = r.progressIdx; while (i < xs.length - 2 && cumD[i + 1] < along) i++;
  const f = Math.min(1, (along - cumD[i]) / ((cumD[i + 1] - cumD[i]) || 1));
  tele.x = xs[i] + (xs[i + 1] - xs[i]) * f; tele.y = ys[i] + (ys[i + 1] - ys[i]) * f;
  setHeading(Math.atan2(xs[i + 1] - xs[i], -(ys[i + 1] - ys[i])) * 180 / Math.PI);
  tele.speed = v;
  tele.limit = v > 22 ? (tele.game === 'ats' ? 29.06 : 25) : (tele.game === 'ats' ? 15.65 : 13.9);
  if (t) { const km = step / 1000; t.fuel = Math.max(0, t.fuel - km * t.fuelAvg); t.odometer += km; t.fuelRange = t.fuel / t.fuelAvg; }
}

// ------------------------------------------------------------------ navigation state
// target = final destination; stops = waypoints visited first, in order.
// The game world is compressed; the game's GPS and job screens show distances scaled up by the map scale.
// Road lengths from the map are in-world meters, so the app multiplies them by distScale to match the game.
const distScale = { ats: 20, ets2: 19 };
const nav = { route: null, target: null, stops: [], label: '', source: null, mode: 'best', progress: null, arrived: false, arrivedAt: 0, jobKey: null, lastReroute: 0, error: null };

// ------------------------------------------------------------------ in-game GPS route (rignav_gps.dll)
// status: -1 plugin never seen, 0 starting, 1 no route set, 2 route, 3 game version not supported, 4 not driving
const groute = { status: -1, seq: -1, items: null, builtSeq: -1, dismissedSeq: -1, lastBuild: 0, error: null, matched: 0, total: 0 };
const GPS_STATUS = { 0: 'starting', 1: 'ready - no route set in game', 2: 'route received', 3: 'game version not supported yet', 4: 'waiting for you to drive' };
function onGameRoute(g) {
  if (g.st !== groute.status) log(`in-game GPS plugin: ${GPS_STATUS[g.st] || g.st}`);
  groute.status = g.st;
  if (g.st === 2 && g.n > 1 && g.b64) {
    groute.items = decodeItems(g.b64, g.n);
    groute.seq = `${g.seq}:${g.n}:${groute.items.length}`;
  } else groute.items = null;
}

// The route advisor's numbers from the GPS plugin (2.13.8): [to the end: game metres, game seconds, to the next pin:
// metres, seconds], or null. A pin you set on the in-game map is where the distance to the end is total - next.
function onAdvisor(a) { groute.adv = Array.isArray(a) && a.length === 4 && a[0] > 0 ? { td: a[0], tt: a[1], nd: a[2], nt: a[3] } : null; }
// distance (game metres) from the next pin to the end of the route, or null when no pin is set
const pinToEnd = () => { const a = groute.adv; return a && a.nd < a.td - 300 ? a.td - a.nd : null; };
const samePin = (a, b) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 800);
// put the pin on the route as a stop: the road point whose distance to the end matches, then the nearest route point
function addGamePin(md, route, items) {
  const pe = pinToEnd(); groute.pinUsed = pe;
  if (pe == null || !items.length) return;
  let k = 0; for (let i = 1; i < items.length; i++) if (Math.abs(items[i].d - pe) < Math.abs(items[k].d - pe)) k = i;
  const px = items[k].x, py = items[k].y; let bi = -1, bd = Infinity;
  for (let i = 1; i < route.xs.length - 1; i++) { const d = Math.hypot(route.xs[i] - px, route.ys[i] - py); if (d < bd) { bd = d; bi = i; } }
  if (bi < 0 || bd > 80) return;
  const pl = labelForPoint(md, null, px, py).label || 'Pin', [short, ...rest] = pl.split(', ');
  const pinLeg = { end: bi, label: pl, short, sub: rest.join(', ') || 'Pin', target: { kind: 'point', x: route.xs[bi], y: route.ys[bi], label: pl }, pin: true,
    d: route.cumD[bi], t: route.cumT[bi], x: Math.round(route.xs[bi]), y: Math.round(route.ys[bi]) };
  route.legs = [pinLeg, ...(route.legs || []).slice(-1)];
  route.maneuvers.push({ i: bi, d: route.cumD[bi], type: 'stop', mod: '', label: short, x: Math.round(route.xs[bi]), y: Math.round(route.ys[bi]), angle: 0 });
  route.maneuvers.sort((a, b) => a.d - b.d);
}

function route0SameDest(a, b) { // same destination (within 60 m)? then arriving again isn't news
  const da = a.legs && a.legs[a.legs.length - 1], db = b.legs && b.legs[b.legs.length - 1];
  return !!(da && db && Math.hypot((da.x ?? 0) - (db.x ?? 0), (da.y ?? 0) - (db.y ?? 0)) < 60);
}
// the game's route points from the truck on (every few, up to 400 checks) all lie on our route
function gameRouteSameWay(route, items, along) {
  let k0 = 0, bd = Infinity;
  for (let i = 0; i < items.length; i++) { const d = Math.hypot(items[i].x - tele.x, items[i].y - tele.y); if (d < bd) { bd = d; k0 = i; } }
  // only points that are on our map's roads too (our route was built from those; a game point we have no road for is skipped)
  const m = getMap(tele.game), md = m && m.md;
  const rest = items.slice(k0).filter((it) => !md || md.near(it.x, it.y, 4).length), step = Math.max(1, Math.ceil(rest.length / 400));
  const pts = rest.filter((_, i) => i % step === 0 || i === rest.length - 1);
  return routeFollows(route, pts, along);
}
function applyGameRoute() {
  if (!groute.items) {
    if (nav.source === 'game') { log('in-game route cleared'); clearRoute(); nav.jobKey = null; }
    return;
  }
  if (groute.seq === groute.builtSeq || groute.seq === groute.dismissedSeq) return;
  if (nav.source === 'manual') return; // a destination or stops you set in TruckNav Pro win until you end them
  if (Date.now() - groute.lastBuild < 1500) return;
  const m = getMap(tele.game);
  if (!m || !tele.sdk) return;
  if (!(tele.x || tele.y)) return; // 2.13.9: wait for where the truck is (just after starting, the game hasn't said yet)
  { // the game re-sends its route as you drive: keep ours when it still goes to the same place and we're on it (no new route, no repeated prompts)
    const last = groute.items[groute.items.length - 1];
    // 2.13.8: and only when it still goes the same way. Before, the same end point was enough, so a stop added in game
    // (fuel, rest, repair) and the game's own reroute after a wrong turn were thrown away while you were near our line.
    if (nav.source === 'game' && nav.route && groute.builtDest && last && Math.hypot(last.x - groute.builtDest.x, last.y - groute.builtDest.y) < 60 && !(nav.route.offCount > 0) && nav.progress && nav.progress.offset < 40 && !offRoute(nav.progress, tele.hx, tele.hy, tele.speed) && !gameTurnedRound(groute.items, tele, nav.progress.remainD) && !gameShorter(groute.items, tele, nav.progress.remainD) && Date.now() - (nav.progressAt || 0) < 3000 && gameRouteSameWay(nav.route, groute.items, nav.progress.along) && samePin(pinToEnd(), groute.pinUsed)) { groute.builtSeq = groute.keptSeq = groute.seq; return; } // kept ours (keptSeq: if you turn out to be leaving it, the game's newer one is there to take at once)
  }
  groute.lastBuild = Date.now(); groute.builtSeq = groute.seq; groute.keptSeq = null;
  const t0 = Date.now();
  const res = buildGameRoute(m.md, m.router, groute.items, (it) => labelForPoint(m.md, tele.job, it.x, it.y), { x: tele.x, y: tele.y, hx: tele.hx, hy: tele.hy, lot: !!truckYard(m.md, true) });
  groute.matched = res.matched || 0; groute.total = res.total || 0;
  if (res.error) {
    if (groute.error !== res.error) log('in-game route not usable:', res.error);
    groute.error = res.error;
    if (!nav.route && tele.job) setDestination({ kind: 'company', key: `${tele.job.compId}@${tele.job.cityId}` }, 'job'); // plan it ourselves
    return;
  }
  groute.error = null;
  { const last = groute.items[groute.items.length - 1]; groute.builtDest = last ? { x: last.x, y: last.y } : null; }
  const wasOff = nav.source === 'game' && nav.route && nav.route.offCount > 0, prevSig = routeSig(nav.route);
  const keepArrived = nav.arrived && nav.route && nav.route.dest && route0SameDest(nav.route, res.route);
  const route = res.route;
  addGamePin(m.md, route, groute.items);
  addYards(m.md, route); markArrival(route);
  Object.assign(nav, { route, target: route.legs[0].target, stops: [], label: route.dest.label, source: 'game', arrived: keepArrived, error: null, progress: null });
  if (wasOff && routeSig(route) !== prevSig) nav.rerouted = Date.now();
  nav.progress = trackProgress(route, tele.x, tele.y);
  log(`following in-game route -> ${route.dest.label}: ${(route.totalD / 1000).toFixed(1)} km, ${route.maneuvers.length - 1} maneuvers${res.rough ? ' (line only)' : ''}, ${res.matched}/${res.total} points matched, ${Date.now() - t0} ms`);
  broadcastRoute();
}

// a route's shape in a few numbers: the same road points and length = the same route
const routeSig = (r) => (r && r.xs && r.xs.length ? `${r.xs.length}:${Math.round(r.totalD)}:${Math.round(r.xs[r.xs.length - 1])}:${Math.round(r.ys[r.ys.length - 1])}` : '');
// the game's current route, built again and taken if the truck is on it (2.13.8); false if there is none or you're off it
function retakeGameRoute() {
  if (!groute.items || nav.source === 'manual' || !tele.sdk) return false;
  const near = groute.items.some((it) => Math.hypot(it.x - tele.x, it.y - tele.y) < 300);
  if (!near) return false;
  Object.assign(groute, { builtSeq: -1, dismissedSeq: -1, lastBuild: 0 });
  const was = nav.route; applyGameRoute();
  return nav.route !== was && nav.source === 'game' && !!nav.progress && nav.progress.offset < 35;
}

function resolveTarget(md, t) {
  if (t.kind === 'company') {
    const c = md.companyByKey.get(t.key);
    if (!c) return { error: `Company not on the map: ${t.key}` };
    return { targets: new Set([c.node]), label: `${c.n}, ${c.cn}`, short: c.n, sub: c.cn, x: c.x, y: c.y };
  }
  if (t.kind === 'city') {
    const c = md.places.cities.find((q) => q.t === t.key);
    if (!c) return { error: 'Unknown city' };
    const near = md.near(c.x, c.y, 700).slice(0, 6).map((n) => n[0]);
    if (!near.length) { const i = md.nearest(c.x, c.y); if (i >= 0) near.push(i); }
    return { targets: new Set(near), label: `${c.n}${c.s ? ', ' + c.s : ''}`, short: c.n, sub: c.s || 'City', x: c.x, y: c.y };
  }
  if (t.kind === 'nearest') {
    const icon = { fuel: 'gas_ico', gas: 'gas_ico', rest: 'parking_ico', parking: 'parking_ico', service: 'service_ico' }[t.key] || t.key;
    const nodes = md.places.services.filter((s) => s.f.includes(icon)).map((s) => s.node);
    if (!nodes.length) return { error: 'None found on this map' };
    const label = { gas_ico: 'Gas station', parking_ico: 'Parking rest', service_ico: 'Service area' }[icon] || 'Nearest';
    return { targets: new Set(nodes), label, short: label, sub: 'Nearest', dijkstra: true };
  }
  if (t.kind === 'point') {
    const yc = t.pickup && yardsOn ? yardAt(md, t.x, t.y, 5) : null; // the trailer in a company yard: go to the yard's gate
    if (yc && yc.node != null) return { targets: new Set([yc.node]), label: t.label || yc.n, short: t.label || yc.n, sub: t.sub || 'Pickup', x: t.x, y: t.y };
    const i = md.nearest(t.x, t.y);
    if (i < 0) return { error: 'No road near that point' };
    return { targets: new Set([i]), label: t.label || 'Dropped pin', short: t.label || 'Dropped pin', sub: t.sub || 'Map point', x: t.x, y: t.y };
  }
  return { error: 'Bad destination' };
}

// Plans truck -> stops... -> target. Returns {route} or {error}.
function planChain(md, router, targets, mode) {
  let starts = router.startStates(tele.x, tele.y, tele.hx, tele.hy);
  let fromYard = null, atGate = false;
  { // in a company yard: leave by its gate (the yard's driveways lead there, added by addYards). 2.13.7: also with routes
    // through yards switched off, so the line starts at the gate and shows which way to turn as you pull out
    const c = truckYard(md, true);
    if (c && c.node != null && Math.hypot(md.x[c.node] - tele.x, md.y[c.node] - tele.y) > 25) {
      const g = [0, 1].map((d) => c.node * 2 + d).filter((s) => md.off[s] !== md.off[s + 1]).map((s) => [s, 0]);
      if (g.length) { starts = g; atGate = true; fromYard = gateInside(c, md); }
    }
  }
  if (!starts.length) return { error: 'Could not find your road on the map' };
  const piece = atGate ? null : router.pieceUnder(tele.x, tele.y, tele.hx, tele.hy); // 2.13.8: include the road under you
  const all = [];
  const legs = [];
  for (const t of targets) {
    const res = resolveTarget(md, t);
    if (res.error) return res;
    let found = router.search(starts, res.targets, { dijkstra: res.dijkstra, mode });
    if (!found && !all.length) { const loose = router.startStates(tele.x, tele.y, tele.hx, tele.hy, true); if (loose.length) { found = router.search(loose, res.targets, { dijkstra: res.dijkstra, mode }); if (found) log('route: no way on from the road you are on, starting from a road nearby'); } } // e.g. a dead end ahead
    if (!found) return { error: `No route to ${res.short}` };
    const st = all.length ? found.states.slice(1) : router.withPiece(found.states, piece);
    all.push(...st);
    // a "nearest" search found one specific place: remember it so reroutes go to the same one
    const resolved = t.kind === 'nearest' ? { kind: 'point', x: md.x[found.target], y: md.y[found.target], label: res.label, sub: 'Nearest' } : t;
    legs.push({ end: all.length - 1, label: res.label, short: res.short, sub: res.sub, target: resolved, place: Number.isFinite(res.x) && Number.isFinite(res.y) ? { x: res.x, y: res.y } : null });
    starts = [[found.states[found.states.length - 1], 0]];
  }
  if (all.length < 2) return { error: 'You are already there' };
  const route = buildRoute(md, router, all, { label: legs[legs.length - 1].label, startFrom: fromYard });
  // stop markers between legs
  for (const lg of legs.slice(0, -1)) {
    const i = lg.end;
    route.maneuvers.push({ i, d: route.cumD[i], type: 'stop', mod: '', label: lg.short, x: Math.round(route.xs[i]), y: Math.round(route.ys[i]), angle: 0 });
  }
  route.maneuvers.sort((a, b) => a.d - b.d);
  route.legs = legs.map((lg) => ({ ...lg, d: route.cumD[lg.end], t: route.cumT[lg.end], x: Math.round(route.xs[lg.end]), y: Math.round(route.ys[lg.end]) }));
  addYards(md, route); markArrival(route);
  return { route, legs };
}

function replan(source, why) {
  const m = getMap(tele.game);
  if (!m) return { error: tele.game ? `No map data built for ${tele.game.toUpperCase()}` : 'Waiting for the game' };
  if (!tele.sdk) return { error: 'Truck position unknown (is the game running?)' };
  if (!nav.target) { clearRoute(); return { ok: true }; }
  const t0 = Date.now();
  const r = planChain(m.md, m.router, [...nav.stops, nav.target], nav.mode);
  if (r.error) return r;
  // keep the resolved nearest-places so a reroute doesn't jump to a different one
  r.legs.forEach((lg, i) => { if (i < nav.stops.length) nav.stops[i] = lg.target; else nav.target = lg.target; });
  Object.assign(nav, { route: r.route, label: r.route.dest.label, source, arrived: false, error: null });
  nav.progress = trackProgress(r.route, tele.x, tele.y);
  log(`route${why ? ' (' + why + ')' : ''} -> ${nav.label}${nav.stops.length ? ` via ${nav.stops.length} stop(s)` : ''} [${nav.mode}]: ${(r.route.totalD / 1000).toFixed(1)} km, ${Date.now() - t0} ms`);
  broadcastRoute();
  return { ok: true };
}

function setDestination(target, source) {
  const prev = { target: nav.target, stops: nav.stops, source: nav.source };
  if (source === 'job') nav.pickupFor = pick.key;
  nav.target = target; nav.stops = source === 'job' ? jobPickupStops() : nav.stops;
  let r = replan(source);
  if (r.error && nav.stops.some((x) => x && x.pickup)) { nav.stops = []; r = replan(source); } // trailer spot not reachable: go to the delivery
  if (r.error) Object.assign(nav, prev);
  return r;
}

// a job whose trailer isn't hooked yet: drive to the trailer first (like the game's own route), then to the delivery
// Through company yards (2.12.5, maps built with 2.12.5 or newer): a route that starts with the truck in a yard first
// follows the yard's driveways out to the gate, and a route to the job's delivery ends along the driveways at the
// drop-off spot, so the line goes around the buildings. Settings → Navigation → Routes through company yards.
let yardsOn = true;
// the yard the truck is in (inside it and slow, so driving past a yard on the road doesn't count)
// in a company yard: slow, inside its area, and not on a road (2.12.14: stopped on the street next to a yard doesn't count)
const truckYard = (md, any = false) => { if ((!yardsOn && !any) || Math.abs(tele.speed) >= 10) return null; const c = (any ? lotAt : yardAt)(md, tele.x, tele.y, 5); if (!c) return null; const m = getMap(tele.game); if (!md._compNodes) md._compNodes = new Set(md.places.companies.map((q) => q.node).filter((n) => n != null)); return m && m.router && m.router.roadUnder(tele.x, tele.y, 0, 0, 10, md._compNodes) ? null : c; }; // the way into a yard isn't a street
// In a company yard (2.13.6): no spoken directions and no rerouting until you've driven out, like the game's own GPS.
// Inside a yard's area and not on a road (stopped on the street next to a yard doesn't count); once in, you're out again
// when you're 10 m clear of it. Works whether or not routes through yards are switched on.
// no road of the map within 30 m, for half a minute at most
function offTheMap() {
  const m = getMap(tele.game); if (!m || !m.router || m.router.roadUnder(tele.x, tele.y, 0, 0, 30)) { offTheMap.from = null; return false; }
  // 2.20.0: for as long as you're in there, not for 30 seconds. Parked in a big lot (Los Angeles, 140 m from the street) the
  // time ran out, and circling to the exit planned a new way every few seconds. Only well away from where it began (a road
  // the map doesn't have) does it count as leaving the route.
  offTheMap.from = offTheMap.from || [tele.x, tele.y]; return Math.hypot(tele.x - offTheMap.from[0], tele.y - offTheMap.from[1]) < 500;
}
function yardQuiet() {
  const m = getMap(tele.game), md = m && m.md;
  let q = false, c = null;
  if (md && md.places && tele.sdk) {
    c = lotAt(md, tele.x, tele.y, yardQuiet.was ? 10 : 0);
    if (c) {
      if (!md._compNodes) md._compNodes = new Set(md.places.companies.map((x) => x.node).filter((x) => x != null));
      q = !(m.router && m.router.roadUnder(tele.x, tele.y, 0, 0, 10, md._compNodes));
    }
  }
  if (q !== !!yardQuiet.was) log(q ? `in a company yard (${c && c.n}): directions wait until you've left it` : 'left the yard: directions on');
  yardQuiet.was = q;
  return q;
}
// the arrival prompt knows which side of the road the destination is on (2.13.2)
function markArrival(route) {
  try {
    const lg = route.legs && route.legs[route.legs.length - 1], t = lg ? (lg.place || lg.target) : null;
    const a = route.maneuvers.find((mv) => mv.type === 'arrive'); if (a) a.side = arrivalSide(route, t);
  } catch (e) { log('arrival side:', e.message); }
}
function addYards(md, route) {
  if (!yardsOn || !route || route.xs.length < 2) return;
  if (md._hasYards === undefined) md._hasYards = md.places.companies.some((c) => c.yard);
  if (!md._hasYards) return;
  const n = route.xs.length;
  let pre = null, post = null;
  const cs = truckYard(md);
  if (cs && Math.hypot(route.xs[0] - tele.x, route.ys[0] - tele.y) > 25) pre = yardPath(cs, tele.x, tele.y, route.xs[0], route.ys[0], { gateB: true });
  const dp = pick.done && tele.flags && tele.flags.drop; // the drop-off: the spot itself when it's known, else the company
  if (dp && Math.hypot(route.xs[n - 1] - dp.x, route.ys[n - 1] - dp.y) < 800) {
    const ce = yardAt(md, dp.x, dp.y, 5);
    if (ce && dp.exact && Math.hypot(route.xs[n - 1] - dp.x, route.ys[n - 1] - dp.y) > 25) post = yardPath(ce, route.xs[n - 1], route.ys[n - 1], dp.x, dp.y, { gateA: true });
  }
  if (!pre && !post) return;
  const k = spliceEnds(route, pre, post), N = route.xs.length;
  (route.legs || []).forEach((lg, i, all) => { lg.end = i === all.length - 1 ? N - 1 : lg.end + k; Object.assign(lg, { d: route.cumD[lg.end], t: route.cumT[lg.end], x: Math.round(route.xs[lg.end]), y: Math.round(route.ys[lg.end]) }); });
  log(`route through the yard: ${pre ? `${pre.length} points out of ${cs.n}` : ''}${pre && post ? ', ' : ''}${post ? `${post.length} points in to the drop-off` : ''}`);
}
// Does this route go to the job's delivery? (the game's own route, or one you set: the job card's arrival, drive time and
// progress bar use it). The end can be the drop-off spot inside a big yard, so the company's yard counts too (2.12.7).
function routeToJob(r) {
  if (r.dest && r.dest.job) return true;
  const c = pick.done || !(tele.flags && tele.flags.pickup) ? jobCompany() : null; if (!c) return false;
  const n = r.xs.length, x = r.xs[n - 1], y = r.ys[n - 1], b = c.box;
  return Math.hypot(x - c.x, y - c.y) < 1000 || !!(b && x > b[0] - 300 && x < b[2] + 300 && y > b[1] - 300 && y < b[3] + 300);
}
// at the pickup with the trailer not hooked yet: the trailer's name (the app shows "hook up your trailer" instead of
// directions to the delivery), else null
function hookWaitLabel() {
  const pk = tele.job && !pick.done && tele.flags && tele.flags.pickup;
  if (!pk || (nav.source !== 'job' && nav.source !== 'game') || Math.hypot(pk.x - tele.x, pk.y - tele.y) >= 250) return null;
  if (stillDrivingTo(nav.route, nav.progress, nav.arrived, pk, !!yardInfo.was)) return null;
  // the way to the trailer along the yard's driveways (maps built with 2.12.5 or newer)
  const m = getMap(tele.game), key = `${Math.round(tele.x / 3)},${Math.round(tele.y / 3)},${Math.round(pk.x)},${Math.round(pk.y)}`;
  if (hookWaitLabel.key !== key) {
    hookWaitLabel.key = key; hookWaitLabel.path = null;
    const c = yardsOn && m ? yardAt(m.md, pk.x, pk.y, 5) : null, pts = c ? yardPath(c, tele.x, tele.y, pk.x, pk.y, { gateA: yardAt(m.md, tele.x, tele.y, 0) !== c }) : null;
    if (pts && pts.length > 1) hookWaitLabel.path = pts.flatMap(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  }
  return { label: pk.label || 'Pickup', path: hookWaitLabel.path };
}
function jobPickupStops() {
  const pk = tele.job && !pick.done && tele.flags && tele.flags.pickup;
  if (!pk || Math.hypot(pk.x - tele.x, pk.y - tele.y) < 250) return []; // already there: hitch assist takes over
  return [{ kind: 'point', x: pk.x, y: pk.y, label: `Trailer pickup · ${pk.label || ''}`.replace(/ · $/, ''), sub: pk.city || 'Pickup', pickup: true }];
}
function clearRoute() {
  if (nav.source === 'game') groute.dismissedSeq = groute.builtSeq; // don't bring the same game route straight back
  if (nav.source === 'manual') groute.builtSeq = -1; // let the game's route take over again
  Object.assign(nav, { route: null, target: null, stops: [], label: '', source: null, progress: null, arrived: false });
  broadcastRoute();
}

// alternatives for the Routes sheet
function routeModes() {
  const m = getMap(tele.game);
  if (!m || !nav.target || !tele.sdk) return [];
  return ['best', 'shortest', 'scenic'].map((mode) => {
    const r = planChain(m.md, m.router, [...nav.stops, nav.target], mode);
    return r.error ? { mode, error: r.error } : { mode, d: Math.round(r.route.totalD), t: Math.round(r.route.totalT), ferryMin: crossingsAhead(r.route, null).reduce((q, f) => q + f.min, 0) };
  });
}

// destination company of the current job (with its delivery spots)
function jobCompany() { if (!tele.job || !tele.game) return null; const m = getMap(tele.game); return m ? m.md.companyByKey.get(`${tele.job.compId}@${tele.job.cityId}`) || null : null; }
// job flags on the map, like the game: green at the trailer pickup until you hook it, red at the drop-off
const pick = { key: null, done: false };
function updateFlags(trailers, cargoLoaded) {
  const j = tele.job;
  if (!j || !tele.game) { pick.key = null; tele.flags = null; return; }
  const key = `${j.srcCompId}@${j.srcCityId}>${j.compId}@${j.cityId}`;
  if (key !== pick.key) {
    pick.key = key; pick.done = false;
    const f0 = frontTrailer(Array.isArray(trailers) ? trailers : []);
    log(`job: ${j.srcComp || j.srcCompId} (${j.srcCity || j.srcCityId}) -> ${j.comp} (${j.city}), cargo loaded: ${cargoLoaded}, trailer units: ${(trailers || []).length}, front ${f0 ? (f0[0] ? 'hooked' : `waiting ${Math.round(Math.hypot(f0[1] - tele.x, f0[3] - tele.y))} m away`) : 'not reported'}`);
  }
  const tr = Array.isArray(trailers) ? trailers : [];
  // picked up = the front trailer is hooked to the truck (slot 0; the other slots are hooked to each other), and the
  // cargo is on it (freight-market trailers come loaded; your own trailer still has to be loaded at the pickup)
  const front = frontTrailer(tr);
  if (front && front[0] && cargoLoaded !== false && !pick.done) { pick.done = true; log(`job trailer counts as hooked (${tr.length} trailer slot(s) reported)`); } // quick jobs start hooked
  const m = getMap(tele.game), md = m && m.md;
  const place = (c, label, city) => (c ? { x: c.x, y: c.y, label: c.n || label, city: c.cn || city } : null);
  let pickup = null;
  if (!pick.done) {
    const c = md ? md.companyByKey.get(`${j.srcCompId}@${j.srcCityId}`) : null;
    const free = front && !front[0] ? front : null;         // the waiting trailer itself, when the game reports it
    pickup = free ? { x: free[1], y: free[3], label: (c && c.n) || j.srcComp, city: (c && c.cn) || j.srcCity, exact: true } : place(c, j.srcComp, j.srcCity);
  }
  // red flag on the actual drop-off: the spot parking assist locked onto, else the spot at the game's route end,
  // else the game's route end itself when it's at the company, else the company
  const comp = jobCompany(); let drop = place(comp, j.comp, j.city);
  if (drop) {
    // the game's own GPS route ends at the spot it gave you, whether you follow that route or ours (2.12.13)
    const gl = groute.items && groute.items[groute.items.length - 1], last = gl && Math.hypot(gl.x - comp.x, gl.y - comp.y) < 400 ? gl : null;
    const locked = park.lock && park.jobKey && park.jobKey.startsWith(`${j.compId}@${j.cityId}|`) ? park.lock : null;
    const hinted = !locked && last ? nearestSpot(comp, last.x, last.y, 40) : null;
    const pt = locked ? [locked[0], locked[1]] : hinted ? [hinted.s[0], hinted.s[1]] : last && Math.hypot(last.x - comp.x, last.y - comp.y) < 400 ? [last.x, last.y] : null;
    if (pt) drop = { ...drop, x: pt[0], y: pt[1], exact: true };
  }
  tele.flags = { pickup, drop };
}
// The yard you're pulling into: the job's pickup (until the trailer is hooked) or its delivery company. When the truck
// is in or next to the yard and slow, the app zooms so the whole yard fills the map, with the trailer's flag on it.
function yardInfo() {
  const j = tele.job; if (!j || !tele.game || !tele.sdk) return null;
  const m = getMap(tele.game); if (!m) return null;
  const kind = pick.done ? 'drop' : 'pickup';
  const c = m.md.companyByKey.get(kind === 'pickup' ? `${j.srcCompId}@${j.srcCityId}` : `${j.compId}@${j.cityId}`);
  if (!c) return null;
  let box = yardBox(c);
  if (!box) { // maps built before 2.11: the delivery spots and the company point, with some room
    const pts = [[c.x, c.y], ...(c.spots || []).map((sp) => [sp[0], sp[1]])];
    box = [Math.min(...pts.map((p) => p[0])) - 40, Math.min(...pts.map((p) => p[1])) - 40, Math.max(...pts.map((p) => p[0])) + 40, Math.max(...pts.map((p) => p[1])) + 40];
  }
  const fl = tele.flags && tele.flags[kind];
  if (fl && fl.exact) { box[0] = Math.min(box[0], fl.x - 15); box[1] = Math.min(box[1], fl.y - 15); box[2] = Math.max(box[2], fl.x + 15); box[3] = Math.max(box[3], fl.y + 15); }
  const out = c.yard || c.spots ? yardOutside(c, tele.x, tele.y) : Math.max(box[0] - tele.x, tele.x - box[2], box[1] - tele.y, tele.y - box[3], 0); // metres outside the yard (2.13.7: its real outline)
  // only once you've pulled in (2.12.13): the truck inside the yard itself, not just close by; it lets go once you're
  // back out on the road
  const inside = out < (yardInfo.was ? 15 : 2) && tele.speed < (yardInfo.was ? 16 : 13);
  if (inside && !yardInfo.was) { log(`pulling into the ${kind === 'pickup' ? 'pickup' : 'delivery'} yard: ${c.n}`); yardInfo.label = `${kind === 'pickup' ? 'pickup' : 'delivery'} yard: ${c.n}`; }
  if (!inside && yardInfo.was) log(`left the ${yardInfo.label || 'yard'}`);
  yardInfo.was = inside;
  return inside ? { kind, box, name: c.n } : null;
}
const park = createPark();
// what the game accepts as "parked": learned from each delivery (offset of the trailer point from the spot), kept per game
const parkCalibFile = path.join(REPLAY ? TEST_HOME : STORE_HOME, 'park-calibration.json');
let parkSamples = {}; try { parkSamples = JSON.parse(fs.readFileSync(parkCalibFile, 'utf8')); } catch {}
function parkOpts() {
  const g = tele.game || 'ats', gl = groute.items && groute.items[groute.items.length - 1], jc = tele.job ? jobCompany() : null;
  const last = gl && jc && Math.hypot(gl.x - jc.x, gl.y - jc.y) < 400 ? gl : null; // the game's route end, when it's at this job's company
  return {
    hint: last ? [last.x, last.y] : null,
    calib: calibFrom(parkSamples[g] || []),
    prefType: prefTypeFrom(parkSamples[g] || []),
    onSample: (smp) => {
      (parkSamples[g] = parkSamples[g] || []).push({ ...smp, at: Date.now() }); parkSamples[g] = parkSamples[g].slice(-20);
      try { fs.writeFileSync(parkCalibFile, JSON.stringify(parkSamples)); } catch {}
      const c = calibFrom(parkSamples[g]); log(`parking: learned where the game accepts the trailer (${c.n} deliveries): ${c.along} m along, ${c.lateral} m across; spot kind ${smp.type ?? '?'} (${({ 2: 'easy', 19: 'medium', 20: 'hard' })[smp.type] || 'other'})`);
    },
  };
}
// simulator: back the trailer into the nearest delivery spot of the job's company, then finish the job
function simParkRaw() {
  const P = sim.park; if (!P) return null;
  P.t += 0.2;
  const f = Math.min(1, P.t / P.secs), e = 1 - (1 - f) ** 2, T = Math.PI * 2;
  const s = P.spot, phi = s[2] ?? 0, ux = Math.cos(phi), uy = Math.sin(phi);
  // trailer placement point (at its rear axles, like a real trailer; the kingpin is 12.4 m ahead of it): from 24 m in front
  // of the spot (and 6 m to the side) back onto the spot point, straightening out
  const ox = s[0] + ux * 24 * (1 - e) - uy * 6 * (1 - e) ** 1.5, oy = s[1] + uy * 24 * (1 - e) + ux * 6 * (1 - e) ** 1.5;
  const ang = phi + (22 * (1 - e) * Math.PI) / 180;
  const th = ((Math.atan2(-Math.cos(ang), -Math.sin(ang)) / T) % 1 + 1) % 1;
  const W = (h, lx, lz) => [lx * Math.cos(h * T) + lz * Math.sin(h * T), -lx * Math.sin(h * T) + lz * Math.cos(h * T)];
  const KZ = -12.4, kp = W(th, 0, KZ), kx = ox + kp[0], ky = oy + kp[1];
  const tAng = ang + (34 * (1 - e) * Math.cos(f * Math.PI * 1.6) * Math.PI) / 180, // the truck swings to steer the trailer in
    tth = ((Math.atan2(-Math.cos(tAng), -Math.sin(tAng)) / T) % 1 + 1) % 1;
  const nose = W(tth, 0, -3.2); tele.x = kx + nose[0]; tele.y = ky + nose[1]; setHeading((1 - tth) * 360); tele.speed = f < 1 ? -1.2 : 0;
  if (f >= 1 && P.t > P.secs + 3 && tele.job) { finance.simDelivered(tele.game, tele.job.income, tele.time, tele.job.comp); tele.job = null; log('simulator: delivered'); }
  if (P.t > P.secs + 8) sim.park = null;
  return { connected: true, sdk: true, paused: false, x: tele.x, y: tele.y, ty: 10, h: tth, speed: tele.speed, hook: [0, 1.1, 3.2],
    tr: [[1, ox, 10.05, oy, th, 0, 1.2, KZ, 0]] };
}
function simHitchRaw() {
  const H = sim.hitch; if (!H) return null;
  H.t += 0.2;
  const f = Math.min(1, H.t / H.secs), T = Math.PI * 2;
  const hT = ((1 - tele.heading / 360) % 1 + 1) % 1; // back to the game's heading units
  const W = (h, lx, lz) => [lx * Math.cos(h * T) + lz * Math.sin(h * T), -lx * Math.sin(h * T) + lz * Math.cos(h * T)];
  const lat = H.lat * (1 - f) ** 1.5, back = Math.max(0, H.back * (1 - f) - 0.0), ang = H.ang * (1 - f);
  const hook = [0, 1.1, 1.0], [fx, fz] = W(hT, hook[0], hook[2]);
  const [kx, kz] = W(hT, lat, back), trH = hT + ang / 360, [ox, oz] = W(trH, 0, -5.2);
  const attached = f >= 1;
  if (attached && H.t > H.secs + 6) sim.hitch = null;
  return { connected: true, sdk: true, paused: false, x: tele.x, y: tele.y, ty: 10, h: hT, speed: attached ? 0 : -1, hook,
    tr: [[attached ? 1 : 0, tele.x + fx + kx - ox, 10.05, tele.y + fz + kz - oz, trH, 0, 1.2, -5.2, 0]] };
}

function tick() {
  if (sim.on) simStep(0.2);
  if (sim.on) { const r = simHitchRaw(); tele.hitch = r ? updateHitch(hitch, r, log) : null; const q = simParkRaw(); tele.park = updatePark(park, q, tele.job, jobCompany(), parkOpts()); updateFlags(r ? r.tr : sim.park ? [[1]] : []); }
  // job auto-routing
  applyGameRoute();
  const key = tele.job ? `${tele.job.compId}@${tele.job.cityId}` : null;
  if (key !== nav.jobKey) {
    nav.jobKey = key;
    // when the game's own GPS route is available we follow that instead
    if (key && groute.items && nav.source !== 'manual') { /* the game's route covers the job */ }
    else if (key) {
      const r = setDestination({ kind: 'company', key }, 'job');
      if (r.error) { nav.error = r.error; log('job route failed:', r.error); }
    } else if (nav.source === 'job') clearRoute();
  }
  // the job's pickup only became known after the route was planned: add the trailer leg (once per job)
  if (nav.source === 'job' && !pick.done && pick.key && nav.pickupFor !== pick.key && !nav.stops.length) {
    nav.pickupFor = pick.key;
    const st = jobPickupStops();
    if (st.length) { const prev = nav.stops; nav.stops = st; const r = replan('job', 'trailer pickup'); if (r.error) { nav.stops = prev; replan('job'); } }
  }
  // the job's trailer is hooked: drop the pickup leg and head straight for the delivery
  if (nav.source === 'job' && pick.done && (nav.stops.some((x) => x && x.pickup) || (nav.route && (nav.route.legs || []).some((lg) => !lg.done && /^Trailer pickup/.test(lg.label || ''))) || (nav.route && (nav.route.legs || []).length > 1 && /^Trailer pickup/.test(nav.route.legs[0].label || '')))) {
    nav.stops = nav.stops.filter((x) => !(x && x.pickup)); log('trailer hooked: routing to the delivery');
    const r = replan('job', 'trailer hooked'); if (r.error) nav.error = r.error;
  }
  if (nav.route && tele.sdk) {
    nav.progress = trackProgress(nav.route, tele.x, tele.y); nav.progressAt = Date.now();
    nav.inYard = yardQuiet();
    { const pr = nav.progress, rt = nav.route; // learn how long each kind of road really takes you
      if (pr && rt.speed) learner.tick({ game: tele.game, along: pr.along, routeId: rt.id, assumed: rt.speed[Math.min(rt.speed.length - 1, pr.idx + 1)], truckSpeed: tele.speed, paused: tele.paused, onRoute: pr.offset < 30 }); }
    const p = nav.progress;
    // passed a stop (yours, or a pin set in the game)? mark it (the route stays the same)
    if (p && nav.route.legs && (nav.stops.length || nav.source === 'game')) {
      const passed = nav.route.legs.filter((lg, i) => i < nav.route.legs.length - 1 && !lg.done && p.along >= lg.d - 45);
      for (const lg of passed) { lg.done = true; if (nav.stops.length) nav.stops.shift(); nav.stopReached = { label: lg.short, at: Date.now() }; log(`reached stop: ${lg.short}`); }
    }
    // a pin set, moved or removed in the game (2.13.8): build the game's route again with it
    if (nav.source === 'game' && groute.items && !samePin(pinToEnd(), groute.pinUsed) && Date.now() - groute.lastBuild > 3000) {
      log(pinToEnd() == null ? 'in-game pin: none now' : `in-game pin: ${Math.round(pinToEnd() / 1000)} km before the end`);
      groute.pinUsed = pinToEnd(); Object.assign(groute, { builtSeq: -1, lastBuild: 0 }); applyGameRoute();
    }
    const gn = tele.gameNav;
    if (p && gn && gn.dist > 0 && (nav.source === 'job' || nav.source === 'game') && p.remainD > 2000 && p.offset < 30 && tele.game) {
      const k = gn.dist / p.remainD;
      if (k > 8 && k < 32) distScale[tele.game] = distScale[tele.game] * 0.95 + k * 0.05;
    }
    const nEnd = nav.route.xs.length - 1, nearEnd = Math.hypot(tele.x - nav.route.xs[nEnd], tele.y - nav.route.ys[nEnd]) < 60;
    if (p && !nav.arrived && p.remainD < 45 && nearEnd) {
      nav.arrived = true; nav.arrivedAt = Date.now(); log('arrived');
      if (sim.on && tele.job && nav.source === 'job') finance.simDelivered(tele.game, tele.job.income, tele.time, tele.job.comp); // the simulator pays on arrival
    }
    const back = tele.speed > 2 && nav.route && drivenBack(nav.route, p, tele.hx, tele.hy) > 80; // the wrong way along it
    if (nav.arrived && Date.now() - nav.arrivedAt > 20000) clearRoute();
    // off the route (2.13.4): the distance is now measured to the road's real curve, so a tighter limit is safe and a
    // bend no longer looks like leaving the route; well clear of it, it counts twice as fast
    else if (nav.inYard) nav.route.offCount = 0; // in a yard: reroute (if still needed) once you've left it
    // 2.13.8: paused (the game's map, a menu, alt-tab) the game keeps reporting the last speed, so standing still counted
    // as driving off the route and it rerouted (and said "Route updated") every minute: wait until you drive again
    else if (tele.paused) { /* nothing */ }
    // 2.18.3: on ground the map has no road for (a lot, a pier, the way out of a yard): planning from there sent you to the
    // nearest road pointing your way, across the water if need be, and then back, every few seconds. Wait for a road.
    else if (p && p.offset < 400 && offTheMap()) nav.route.offCount = 0;
    // 2.13.8: also when you're still close to the line but driving across it or against it (the first part of a wrong
    // street in town), so a wrong turn is noticed before you've gone a block
    else if (p && !nav.arrived && (offRoute(p, tele.hx, tele.hy, tele.speed) || back)) {
      const how = offRoute(p, tele.hx, tele.hy, tele.speed) || 1;
      nav.route.offCount += p.offset > 80 ? 2 : 1;
      // following the game's route: the game replans by itself (and its new route is now taken up), so we step in only
      // if it hasn't after about 4 s. Heading away while still close needs a little longer than being clearly off.
      // (2.18.3) it had replanned already, and we took that for the same route: a second or so is enough then
      const wait = nav.source === 'game' ? (groute.keptSeq != null && groute.keptSeq === groute.seq ? 4 : 20) : how === 2 ? 5 : 8;
      // 2.13.8: rerouting again and again without getting back on (turning round in a truck stop's lot, where there's no
      // road to start from) waits longer each time: 4 s, 8 s, 16 s ... up to a minute, instead of every 4 s
      const gap = Math.min(60000, 4000 * 2 ** (nav.rerouteStreak || 0));
      if (nav.route.offCount >= wait && Date.now() - nav.lastReroute > gap) {
        nav.rerouteStreak = Date.now() - nav.lastReroute < gap + 15000 ? (nav.rerouteStreak || 0) + 1 : 0;
        nav.lastReroute = Date.now();
        // 2.13.8: you may be following the game's route (to a pin or a stop you set in game) while ours went elsewhere:
        // take the game's route again first, and plan our own only if you're not on that either
        // "Route updated" only when the route really changed (2.13.8), not when the same route is planned again
        const before = routeSig(nav.route);
        if (!back && retakeGameRoute()) { // (backwards on the game's route: taking it again wouldn't help)
          log('off route - back on the in-game route'); if (routeSig(nav.route) !== before) nav.rerouted = Date.now(); }
        else {
          if (nav.source === 'game') nav.source = 'job'; // plan to the same end point ourselves
          log('off route - rerouting');
          const r = replan(nav.source, 'reroute');
          if (r.error) { nav.error = r.error; if (nav.route) nav.route.offCount = 0; } else if (routeSig(nav.route) !== before) nav.rerouted = Date.now();
        }
      }
    } else if (nav.route) { nav.route.offCount = 0; if (Date.now() - nav.lastReroute > 15000) nav.rerouteStreak = 0; }
  }
  if (REPLAY && globalThis.__driveCheck) globalThis.__driveCheck({ nav, tele, logbook }); // tests/drivecheck.mjs
  broadcastState();
}

// ------------------------------------------------------------------ places ahead (fuel, truck parking, weigh stations)
// On a route: the stops within 250 m of it, by distance along the route. Free roaming: weigh stations just in front.
const AHEAD_KINDS = { gas: 'gas_ico', rest: 'parking_ico', weigh: 'weigh_station_ico' };
function servicesGrid(md) {
  if (md._svcGrid) return md._svcGrid;
  const g = new Map(), C = 500;
  for (const sv of md.places.services || []) { const k = `${Math.floor(sv.x / C)}_${Math.floor(sv.y / C)}`; if (!g.has(k)) g.set(k, []); g.get(k).push(sv); }
  return (md._svcGrid = { g, C });
}
function routeServices(r) {
  if (r._svc) return r._svc;
  const m = getMap(tele.game); if (!m) return [];
  const { g, C } = servicesGrid(m.md), best = new Map();
  for (let i = 0; i < r.xs.length; i++) {
    const cx = Math.floor(r.xs[i] / C), cy = Math.floor(r.ys[i] / C);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const sv of g.get(`${cx + dx}_${cy + dy}`) || []) {
      const d = Math.hypot(sv.x - r.xs[i], sv.y - r.ys[i]);
      if (d < 250 && (!best.has(sv) || d < best.get(sv).d)) best.set(sv, { d, along: r.cumD[i], t: r.cumT[i] });
    }
  }
  return (r._svc = [...best.entries()].map(([sv, b]) => ({ f: sv.f, x: sv.x, y: sv.y, along: b.along, t: b.t, name: sv.d || '' })).sort((a, b) => a.along - b.along));
}
function aheadMsg() {
  if (!tele.sdk) return null;
  const r = nav.route, p = nav.progress, out = {};
  if (r && p && p.offset < 60) {
    const tNow = r.totalT - p.remainT;
    // 2.13.8: the planners pick the furthest stop you can still reach, so they need more than the next few (with only 6,
    // the sleep planner kept showing the same truck stop after you'd slept)
    for (const [k, ic] of Object.entries(AHEAD_KINDS)) out[k] = routeServices(r).filter((sv) => sv.f.includes(ic) && sv.along > p.along + 20).slice(0, k === 'weigh' ? 6 : 40)
      .map((sv) => ({ x: sv.x, y: sv.y, dist: Math.round(sv.along - p.along), t: Math.round(sv.t - tNow), name: sv.name }));
    return out;
  }
  const m = getMap(tele.game); if (!m) return null; // free roam: weigh stations within 3 km in front of the truck
  out.weigh = (m.md.places.services || []).filter((sv) => sv.f.includes(AHEAD_KINDS.weigh)).map((sv) => {
    const dx = sv.x - tele.x, dy = sv.y - tele.y, d = Math.hypot(dx, dy);
    return d < 3000 && d > 15 && (dx * tele.hx + dy * tele.hy) / d > 0.6 ? { x: sv.x, y: sv.y, dist: Math.round(d), t: null, name: sv.d || '', free: true } : null;
  }).filter(Boolean).sort((a, b) => a.dist - b.dist).slice(0, 2);
  return out;
}

// ------------------------------------------------------------------ live stream (SSE)
const clients = new Set();
// open TruckNav Pro screens (iPad, PC window, browser tabs) and which one speaks the directions, so they don't all talk
const screens = new Map(); // cid -> { cid, did, label, at, active }
const voiceFile = path.join(STORE_HOME, 'voice-screen.json');
let voiceDid = null; try { voiceDid = JSON.parse(fs.readFileSync(voiceFile, 'utf8')).did || null; } catch {}
function voiceScreen() {
  const list = [...screens.values()]; if (!list.length) return null;
  // 2.20.0: a window that can't talk (never tapped, or a second one still on its start screen) only when there's no other
  const pick = (arr) => arr.sort((a, b) => ((b.ready !== false) - (a.ready !== false)) || (b.active - a.active) || (b.at - a.at))[0];
  const chosen = voiceDid ? list.filter((s) => s.did === voiceDid) : [];
  return (chosen.length ? pick(chosen) : pick(list)).cid; // the chosen device (its last used window), else the screen used last
}
// remaining time corrected by what was learned about your driving on each kind of road
function learnedRemain(r, p) {
  const base = p ? p.remainT : r.totalT;
  if (!r.speed || !tele.game) return base;
  if (!r.suf) { // remaining expected time per kind of road, from each point on
    const n = r.cumT.length; r.suf = Array.from({ length: BUCKETS }, () => new Float64Array(n));
    for (let i = n - 2; i >= 0; i--) { const b = bucketOf(r.speed[i + 1]); for (let k = 0; k < BUCKETS; k++) r.suf[k][i] = r.suf[k][i + 1] + (k === b ? r.cumT[i + 1] - r.cumT[i] : 0); }
  }
  const i = p ? Math.max(0, Math.min(r.cumT.length - 1, p.idx)) : 0;
  let tot = 0, adj = 0; for (let k = 0; k < BUCKETS; k++) { tot += r.suf[k][i]; adj += r.suf[k][i] * learner.factor(tele.game, k); }
  return tot > 0 ? base * (adj / tot) : base;
}
function stateMsg() {
  const p = nav.progress, r = nav.route;
  let legs = null; const sea = r ? crossingsAhead(r, p) : [];
  if (r && r.legs) {
    const along = p ? p.along : 0, tAlong = p ? r.totalT - p.remainT : 0;
    legs = r.legs.map((lg) => ({ label: lg.short, sub: lg.sub, pin: !!lg.pin, done: !!lg.done || along >= lg.d - 45, remainD: Math.max(0, Math.round(lg.d - along)), remainT: Math.max(0, Math.round(lg.t - tAlong)), ferryMin: sea.reduce((q, f) => q + (f.d < lg.d ? f.min : 0), 0) }));
  }
  return {
    t: {
      ok: tele.sdk, connected: tele.connected, game: tele.game, x: +tele.x.toFixed(1), y: +tele.y.toFixed(1), heading: +tele.heading.toFixed(1),
      speed: +tele.speed.toFixed(2), limit: tele.limit, scale: tele.scale, time: tele.time, paused: tele.paused, job: tele.job, trip: tele.trip, gauges: tele.gauges || null, gameNav: tele.gameNav || null, distScale: +(distScale[tele.game] || 20).toFixed(2),
    },
    nav: r ? {
      id: r.id, label: nav.label, source: nav.source, mode: nav.mode, jobRoute: nav.source === 'job' || ((nav.source === 'game' || nav.source === 'manual') && routeToJob(r)), arrived: nav.arrived, rerouted: nav.rerouted && Date.now() - nav.rerouted < 4000,
      stopReached: nav.stopReached && Date.now() - nav.stopReached.at < 6000 ? nav.stopReached.label : null,
      inYard: !!nav.inYard,
      remainD: p ? Math.round(p.remainD) : Math.round(r.totalD), remainT: p ? Math.round(p.remainT) : Math.round(r.totalT), totalD: Math.round(r.totalD),
      remainTL: Math.round(learnedRemain(r, p)), ferries: sea.length ? sea : null, ferryMin: sea.reduce((q, f) => q + f.min, 0),
      hookWait: hookWaitLabel(),
      idx: p ? p.idx : 0, offset: p ? Math.round(p.offset) : 0, next: p ? p.next : null, then: p ? p.then : null, onRoad: p && p.prev ? p.prev.road : null, legs,
    } : null,
    error: nav.error, ver: APP_VERSION,
    maps: available,
    gps: { status: groute.status, error: groute.error, matched: groute.matched, total: groute.total, available: !!groute.items },
    hitch: tele.hitch || null,
    park: tele.park || null,
    flags: tele.flags || null,
    voice: voiceScreen(),
    yard: yardInfo(),
    ahead: aheadMsg(),
    media: { ...media.state, artKey: media.artKey, hasArt: !!(media.art || media.artFor) },
    money: tele.sdk ? finance.summary(tele.game, tele.time) : null,
    learned: tele.game ? learner.summary(tele.game) : null,
    sim: sim.on,
  };
}
// the gauge cluster page: its own small stream, a message for every line from the reader
const gaugeClients = new Set(), gaugeWindows = new Set(); let gaugeLast = null; // windows: the ones open on this PC (/gauges?pc)
function gaugeNav() {
  const p = nav.progress, m = nav.route && !nav.arrived && p && p.next; if (!m) return null;
  return { type: m.type, mod: m.mod || '', angle: m.angle || 0, exitNo: m.exitNo || 0, road: m.road || (m.type === 'arrive' ? nav.label : m.label) || '', m: Math.round(m.dist), left: Math.round(p.remainD), min: Math.round(learnedRemain(nav.route, p) / 60), scale: distScale[tele.game] || 20 };
}
function sendGauges(r) { gaugeLast = r; gaugesWithGame(r); if (!gaugeClients.size) return; const m = gaugeMsg(r, gaugeNav()); for (const c of gaugeClients) c.write(`data: ${JSON.stringify(m)}\n\n`); }
// 2.21.1: "Open with the game" (Settings, General): the gauges open once when the game starts and close after it
const helperCfg = () => { try { return JSON.parse(fs.readFileSync(path.join(STORE_HOME, 'settings.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } };
const gaugeGame = { on: false, gone: 0 };
function gaugesWithGame(r) {
  if (SIM || REPLAY) return;
  if (r.connected && r.sdk) {
    gaugeGame.gone = 0; if (gaugeGame.on) return;
    gaugeGame.on = true; if (helperCfg().gauges) setTimeout(() => { if (gaugeGame.on) showGauges(); }, 6000); // a window from before a restart comes back by itself first
  } else if (gaugeGame.on) {
    if (!gaugeGame.gone) gaugeGame.gone = Date.now();
    else if (Date.now() - gaugeGame.gone > 40000) { gaugeGame.on = false; gaugeGame.gone = 0; if (helperCfg().gauges) for (const c of gaugeWindows) c.write('data: {"close":true}\n\n'); }
  }
}
function showGauges() { // full screen on this PC's second screen
  if (gaugeWindows.size) return 'open';
  if (process.platform !== 'win32') return 'no';
  const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'open-gauges.ps1'), '-Port', String(PORT)], { windowsHide: true, stdio: 'ignore' });
  p.on('error', (e) => log('gauges:', e.message)); p.on('exit', (c) => { if (c) log(`gauges: could not be opened (${c})`); });
  log('opening the gauges on the second screen'); return 'opening';
}
function simGauges() { // the simulator has no reader: the same line, made from what it drives
  const g = tele.gauges || {}, t = tele.trip || {}, bit = (k) => 1 << LAMPS.indexOf(k);
  const night = tele.time % 1440 > 1200 || tele.time % 1440 < 360, mv = nav.progress && nav.progress.next, near = mv && mv.dist < 12 && Date.now() % 800 < 400;
  sendGauges({ connected: true, sdk: tele.sdk, game: tele.game === 'ets2' ? 1 : 2, paused: tele.paused, time: Math.round(tele.time), speed: tele.speed, limit: tele.limit, cruise: t.cruise, rpm: g.rpm, rpmMax: g.rpmMax, gear: g.gear,
    airP: g.air, airWarn: g.airWarn, airEmerg: g.airEmerg, oilP: g.oilP, oilPWarn: g.oilPWarn, oilT: g.oilT, waterT: g.waterT, waterWarn: g.waterWarn, volts: g.volts, voltsWarn: g.voltsWarn, fuel: t.fuel, fuelCap: t.fuelCap, fuelWarnF: 0.15, fuelRange: t.fuelRange, odometer: t.odometer, restStop: t.restStop,
    lamps: bit('electric') | bit('engine') | (night ? bit('parkLights') | bit('low') : 0) | (tele.speed < 0.3 ? bit('park') : 0) | (near && /left/.test(mv.mod || '') ? bit('bulbL') : 0) | (near && /right/.test(mv.mod || '') ? bit('bulbR') : 0) });
}
const send = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
function broadcastState() { const m = stateMsg(); for (const c of clients) send(c, 'state', m); }
function routeMsg() { return nav.route ? { id: nav.route.id, label: nav.label, source: nav.source, coords: nav.route.coords, draw: nav.route.draw, ways: nav.route.ways || null, road0: nav.route.road0 || null, totalT: Math.round(nav.route.totalT), maneuvers: nav.route.maneuvers.map((m) => ({ ...m, t: Math.round(nav.route.cumT[m.i] || 0) })), legs: nav.route.legs.map(({ x, y, short }) => ({ x, y, label: short })) } : { id: null }; }
function broadcastRoute() { const m = routeMsg(); for (const c of clients) send(c, 'route', m); }

// ------------------------------------------------------------------ search
function search(q) {
  const m = getMap(tele.game || available[0]);
  if (!m) return [];
  const { md } = m;
  q = q.trim().toLowerCase();
  const out = [];
  const d = (x, y) => (tele.sdk ? Math.round(Math.hypot(x - tele.x, y - tele.y)) : null);
  if (/^(fuel|gas|diesel)/.test(q)) out.push({ kind: 'nearest', key: 'gas', title: 'Nearest gas station', sub: 'By driving time', score: 100 });
  if (/^(rest|park|sleep)/.test(q)) out.push({ kind: 'nearest', key: 'parking', title: 'Nearest parking rest', sub: 'By driving time', score: 100 });
  if (/^(serv|repair)/.test(q)) out.push({ kind: 'nearest', key: 'service', title: 'Nearest service area', sub: 'By driving time', score: 100 });
  if (!q) return out;
  const words = q.split(/\s+/);
  const match = (text) => {
    text = text.toLowerCase();
    let s = 0;
    for (const w of words) { const i = text.indexOf(w); if (i < 0) return 0; s += i === 0 || text[i - 1] === ' ' ? 3 : 1; }
    return s;
  };
  for (const c of md.places.cities) {
    const s = match(`${c.n} ${c.s}`);
    if (s) out.push({ kind: 'city', key: c.t, title: c.n, sub: `City${c.s ? ' · ' + c.s : ''}`, dist: d(c.x, c.y), score: s + 1 });
  }
  for (const c of md.places.companies) {
    const s = match(`${c.n} ${c.cn} ${c.t}`);
    if (s) out.push({ kind: 'company', key: `${c.t}@${c.city}`, title: c.n, sub: `${c.cn}${c.s ? ', ' + c.s : ''}`, dist: d(c.x, c.y), score: s });
  }
  out.sort((a, b) => b.score - a.score || (a.dist ?? 0) - (b.dist ?? 0));
  return out.slice(0, 30);
}

// ------------------------------------------------------------------ http
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
function serveFile(res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
    const gz = file.endsWith('.json.gz');
    res.writeHead(200, {
      'Content-Type': gz ? 'application/json' : MIME[path.extname(file)] || 'application/octet-stream',
      ...(gz ? { 'Content-Encoding': 'gzip', 'Cache-Control': 'max-age=86400' } : { 'Cache-Control': 'no-cache' }),
    });
    fs.createReadStream(file).pipe(res);
  });
}
const readBody = (req) => new Promise((ok) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });
const json = (res, code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };

// versions, status, settings the app sent and the recent log, as one text
function diagnosticsText(b, req) {
  const meta = available.map((g) => { try { const m = JSON.parse(fs.readFileSync(path.join(DATA, g, 'meta.json'), 'utf8')); return `${g} v${m.version} ${m.built || m.date || ''}`.trim(); } catch { return g; } }).join(', ');
  const lines = [
    `TruckNav Pro ${APP_VERSION}  (${new Date().toISOString()})`,
    `PC: ${os.type()} ${os.release()} ${os.arch()}, Node ${process.version}, ${Math.round(os.totalmem() / 1e9)} GB RAM`,
    `Game: ${tele.game || 'none'}  connected: ${!!tele.connected}  telemetry: ${!!tele.sdk}  gps plugin: ${tele.gameNav ? 'route seen' : 'no route yet'}`,
    `Maps: ${meta || 'none'}  data folder: ${opt('data', null) ? 'custom' : 'default'}`,
    `Route: ${nav && nav.route ? `${Math.round(nav.route.totalD || 0)} m, ${nav.source}` : 'none'}  music: ${media && media.state ? (media.state.app || 'none') : 'off'}`,
    `Browser: ${b.ua || req.headers['user-agent'] || '?'}`,
    `Settings: ${b.settings ? JSON.stringify(b.settings) : '(not sent)'}`,
    `Drive recorder: ${recorder.on ? 'on' : 'off'}${recorder.current ? `, recording ${recorder.current}` : ''}, ${recorder.list().length} saved drive(s)  saved log: ${LOGS ? LOGS.current : 'off'}`,
    ...(nav && nav.route ? (() => { // the route's prompts and where you are on it (2.12.11), to track down wrong prompts
      const r = nav.route, pr = nav.progress, last = tele.x != null ? { x: tele.x, y: tele.y } : null;
      return ['', '--- route ---',
        `source ${nav.source}  to ${nav.label || '?'}  ${Math.round(r.totalD)} m, ${r.xs.length} points${r.yard ? `, yard in ${r.yard.pre} / out ${r.yard.post} points` : ''}`,
        `you: ${pr ? `${Math.round(pr.along)} m along, ${Math.round(pr.offset)} m off, point ${pr.idx}` : '?'}${last && last.x != null ? `  at ${Math.round(last.x)}, ${Math.round(last.y)}` : ''}`,
        `start ${Math.round(r.xs[0])}, ${Math.round(r.ys[0])}  end ${Math.round(r.xs[r.xs.length - 1])}, ${Math.round(r.ys[r.xs.length - 1])}`,
        ...r.maneuvers.map((m) => `  ${Math.round(m.d)} m  ${m.type}${m.mod ? ' ' + m.mod : ''}${m.exitNo ? ' exit ' + m.exitNo : ''}${m.angle != null ? ` (${m.angle}°)` : ''}${m.road ? ' ' + m.road : ''}  at ${m.x}, ${m.y}`)];
    })() : []),
    '', '--- recent log ---', ...LOG_RING.slice(-150),
  ];
  return lines.join('\n');
}
// the map around the truck as one file ("Save map sample", and with a problem report)
function mapSampleNow() {
  const m = tele.game && getMap(tele.game); if (!m || tele.x == null) return null;
  return mapSample(m.md, path.join(DATA, tele.game), tele.x, tele.y, { app: APP_VERSION, h: tele.hx != null ? [tele.hx, tele.hy] : null, route: nav.route ? { source: nav.source, label: nav.label, coords: nav.route.coords, maneuvers: nav.route.maneuvers } : null, at: new Date().toISOString() });
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  try {
    if (p === '/api/ping') return json(res, 200, { app: 'TruckNav Pro', version: APP_VERSION, edition: EDITION, pid: process.pid });
    if (p === '/api/update') return json(res, 200, await checkUpdate(url.searchParams.get('force') === '1'));
    if (p === '/api/update/open' && req.method === 'POST') { // the download, asked for on an iPad: in the PC's browser
      const z = updateCache && updateCache.v && updateCache.v.zip; if (!z || !z.startsWith(`https://github.com/${UPDATE_REPO}/`)) return json(res, 404, { error: 'no update' });
      if (process.platform !== 'win32' || SIM) return json(res, 501, { error: 'not on this system' });
      spawn('explorer.exe', [z], { detached: true, stdio: 'ignore' }).unref(); log('update: the download was opened on this PC'); return json(res, 200, { ok: true });
    }
    if (p === '/api/port') { // a ferry icon on the map: where the boats go, what they cost, how long they take
      const m = getMap(url.searchParams.get('game') || tele.game), port = m && m.md.portNear(+url.searchParams.get('x'), +url.searchParams.get('y'));
      return json(res, 200, port || { to: [] });
    }
    if (p === '/api/config') { // the language picked in TruckNav Pro Setup (the app's default until you choose one in Settings)
      let lang = ''; try { lang = JSON.parse(fs.readFileSync(path.join(STORE_HOME, 'settings.json'), 'utf8').replace(/^\uFEFF/, '')).lang || ''; } catch {} // BOM: PowerShell 5.1 saves it with one (2.14.5)
      return json(res, 200, { lang });
    }
    if (p === '/api/yards' && req.method === 'POST') { const b = await readBody(req); const on = b.on !== false; if (on !== yardsOn) { yardsOn = on; log(`routes through company yards: ${on ? 'on' : 'off'}`); if (nav.route && (nav.source === 'job' || nav.source === 'manual')) replan(nav.source, 'yard setting'); else if (nav.source === 'game') { groute.builtSeq = -1; applyGameRoute(); } } return json(res, 200, { on: yardsOn }); }
    if (p === '/api/sleepanywhere' && req.method === 'GET') return json(res, 200, await sleepAny.state());
    if (p === '/api/sleepanywhere' && req.method === 'POST') { const b = await readBody(req); return json(res, 200, await sleepAny.set(!!b.on)); }
    if (p === '/api/controls' && req.method === 'GET') return json(res, 200, controls.state());
    if (p === '/api/controls' && req.method === 'POST') { const b = await readBody(req); controls.setEnabled(!!b.on); return json(res, 200, controls.state()); }
    if (p === '/api/controls/learn' && req.method === 'POST') { const b = await readBody(req); const r = await controls.learn(b.action); return json(res, r.error ? 400 : 200, { ...r, state: controls.state() }); }
    if (p === '/api/controls/clear' && req.method === 'POST') { const b = await readBody(req); controls.clear(b.action); return json(res, 200, controls.state()); }
    if (p === '/api/learned' && req.method === 'DELETE') { learner.reset(tele.game || null); return json(res, 200, { ok: true }); } // forget learned driving speeds
    if (p === '/api/screens') { // which screen speaks: GET the list, POST { did } to choose (null = the screen used last), POST { active: cid } on a tap
      if (req.method === 'POST') {
        const b = await readBody(req);
        if (b.active && screens.has(b.active)) screens.get(b.active).active = Date.now();
        if (b.state && screens.has(b.state)) { const s = screens.get(b.state), ok = !!b.ready; if (s.ready !== ok) { if (!ok) log(`${s.label}: the voice waits for a tap on the screen`); else if (s.ready === false) log(`${s.label}: the voice is ready`); s.ready = ok; } }
        if ('did' in b) { voiceDid = b.did || null; try { fs.mkdirSync(STORE_HOME, { recursive: true }); fs.writeFileSync(voiceFile, JSON.stringify({ did: voiceDid })); } catch {} log(`directions spoken on: ${voiceDid ? ([...screens.values()].find((s) => s.did === voiceDid) || {}).label || 'chosen screen' : 'the screen used last'}`); }
        broadcastState();
      }
      const seen = new Set();
      return json(res, 200, { did: voiceDid, voice: voiceScreen(), screens: [...screens.values()].filter((s) => (seen.has(s.did) ? false : seen.add(s.did))).map(({ cid, did, label }) => ({ cid, did, label })) });
    }
    if (p === '/api/recorder') { // drive recorder switch and the saved drives and logs
      if (req.method === 'POST') { const b = await readBody(req); if (typeof b.on === 'boolean') recorder.setOn(b.on); }
      return json(res, 200, { on: recorder.on, recording: recorder.current, drives: recorder.list(), logs: LOGS ? LOGS.list() : [], reports: reports.list(), log: LOGS ? LOGS.current : null });
    }
    if (p === '/api/logbook') return json(res, 200, { ...logbook.get(tele.game, url.searchParams.has('day') ? Number(url.searchParams.get('day')) : null), live: !!tele.sdk });
    if (p === '/api/report' && req.method === 'POST') { // "Report a problem": save it, then { name, what } says what it was about
      const b = await readBody(req); if (b.name) return json(res, 200, { ok: reports.say(b.name, b.what) });
      let map = null; try { map = mapSampleNow(); } catch { /* no map here */ }
      try { return json(res, 200, reports.save({ shot: b.shot, screen: b.screen, info: diagnosticsText(b, req), map })); } catch (e) { log('problem report: could not save', e.message); return json(res, 500, { error: e.message }); }
    }
    if (p.startsWith('/api/recordings/') || p.startsWith('/api/logs/') || p.startsWith('/api/reports/')) { // download one saved drive or log
      const name = decodeURIComponent(p.split('/').pop());
      const file = p.startsWith('/api/logs/') ? (LOGS && LOGS.path(name)) : p.startsWith('/api/reports/') ? reports.path(name) : recorder.path(name);
      if (!file) return json(res, 404, { error: 'not found' });
      res.writeHead(200, { 'Content-Type': file.endsWith('.zip') ? 'application/zip' : file.endsWith('.gz') ? 'application/gzip' : 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
      return fs.createReadStream(file).pipe(res);
    }
    if (p === '/api/diagnostics') { // one text to paste into a bug report: versions, status, settings the app sent, recent log
      const b = req.method === 'POST' ? await readBody(req) : {};
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(diagnosticsText(b, req));
    }
    if (p === '/api/mapsample') { // "Save map sample": the map around the truck, for a bug report (2.12.14)
      const m = tele.game && getMap(tele.game); if (!m || tele.x == null) return json(res, 400, { error: 'No map or no truck position yet' });
      const buf = mapSampleNow();
      log(`map sample saved for a bug report (${Math.round(buf.length / 1024)} KB)`);
      res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="trucknav-map-sample-${tele.game}.json.gz"`, 'Cache-Control': 'no-store' }); return res.end(buf);
    }
    if (p === '/api/quit' && req.method === 'POST') { // a newer TruckNav Pro starting up asks this one to make room (this PC only)
      const ra = req.socket.remoteAddress || '';
      if (!/^(::1|127\.|::ffff:127\.)/.test(ra)) return json(res, 403, { error: 'only from this PC' });
      json(res, 200, { ok: true }); log('another TruckNav Pro is starting: closing this one'); recorder.close('app closing'); learner.save(); logbook.save(); setTimeout(() => process.exit(0), 300); return;
    }
    if (p === '/api/gauges') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`retry: 2000\n\ndata: ${JSON.stringify(gaugeMsg(gaugeLast, gaugeNav()))}\n\n`);
      gaugeClients.add(res); if (url.searchParams.has('pc')) gaugeWindows.add(res);
      req.on('close', () => { gaugeClients.delete(res); gaugeWindows.delete(res); }); return;
    }
    if (p === '/api/gauges/open' && req.method === 'POST') return json(res, 200, { state: showGauges() });
    if (p === '/api/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      clients.add(res);
      { const cid = String(url.searchParams.get('cid') || '').slice(0, 40), did = String(url.searchParams.get('did') || '').slice(0, 40);
        if (cid) { if (!screens.has(cid)) log(`screen connected: ${String(url.searchParams.get('label') || 'Screen').slice(0, 60)}`); screens.set(cid, { cid, did, label: String(url.searchParams.get('label') || 'Screen').slice(0, 60), at: Date.now(), active: 0, ready: false, res }); req.on('close', () => { if (screens.get(cid) && screens.get(cid).res === res) screens.delete(cid); }); } }
      send(res, 'route', routeMsg());
      send(res, 'state', stateMsg());
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/api/money/balance' && req.method === 'POST') { const b = await readBody(req); finance.setBalance(tele.game, b.balance); broadcastState(); return json(res, 200, { ok: true }); }
    if (p === '/api/search') return json(res, 200, search(url.searchParams.get('q') || ''));
    if (p === '/api/route' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.kind === 'job') {
        if (!tele.job) return json(res, 400, { error: 'No active job' });
        const r = setDestination({ kind: 'company', key: `${tele.job.compId}@${tele.job.cityId}` }, 'job');
        return json(res, r.error ? 400 : 200, r);
      }
      const r = setDestination(b, 'manual');
      return json(res, r.error ? 400 : 200, r);
    }
    if (p === '/api/media/art') {
      const img = media.artFor ? media.artFor() : media.art;
      if (!img) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': media.artType, 'Cache-Control': 'max-age=3600' }); return res.end(img);
    }
    if (p === '/api/media/source' && req.method === 'POST') { // which music app to follow: auto | spotify | apple | youtube
      const b = await readBody(req); const src = String(b.src || ''); // a kind, or 'id:<app id>' from the app buttons on the card
      const v = ['auto', 'spotify', 'apple', 'youtube'].includes(src) || /^id:[^\r\n]{1,300}$/.test(src) ? src : 'auto';
      if (media.setSource) media.setSource(v); return json(res, 200, { ok: true, src: v });
    }
    if (p === '/api/media/cmd' && req.method === 'POST') {
      const b = await readBody(req);
      return json(res, 200, { ok: media.command(b.cmd) });
    }
    if (p === '/api/pc') { // background helper settings (start TruckNav Pro / MOZA Pit House / SimHub with the game)
      const file = path.join(STORE_HOME, 'settings.json');
      let cfg = { trucknav: false, moza: false, mozaPath: '', mozaClose: true, simhub: false, simhubPath: '', simhubClose: true, watcher: false, gauges: false };
      try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) }; } catch {}
      if (req.method === 'POST') {
        const b = await readBody(req);
        if (!cfg.watcher && Object.keys(b).some((k) => k !== 'gauges')) return json(res, 400, { error: 'Run enable-autostart.bat or enable-moza.bat on the PC once first (Windows needs to give permission there).' });
        if (b.moza === true && !cfg.mozaPath) return json(res, 400, { error: 'Run enable-moza.bat on the PC once so TruckNav Pro can find MOZA Pit House.' });
        if (b.simhub === true && !cfg.simhubPath) return json(res, 400, { error: 'Run enable-simhub.bat on the PC once so TruckNav Pro can find SimHub.' });
        for (const k of ['trucknav', 'moza', 'mozaClose', 'simhub', 'simhubClose', 'gauges']) if (typeof b[k] === 'boolean') cfg[k] = b[k];
        if (!cfg.trucknav && !cfg.moza) { cfg.moza = false; }
        fs.mkdirSync(STORE_HOME, { recursive: true }); fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
        log(`helper settings: TruckNav Pro ${cfg.trucknav ? 'on' : 'off'}, MOZA Pit House ${cfg.moza ? 'on' : 'off'}, SimHub ${cfg.simhub ? 'on' : 'off'}, gauges ${cfg.gauges ? 'on' : 'off'}`);
      }
      return json(res, 200, { trucknav: !!cfg.trucknav, moza: !!cfg.moza, mozaFound: !!cfg.mozaPath, mozaClose: cfg.mozaClose !== false, simhub: !!cfg.simhub, simhubFound: !!cfg.simhubPath, gauges: !!cfg.gauges, watcher: !!cfg.watcher, win: process.platform === 'win32' });
    }
    if (p === '/api/gameroute/use' && req.method === 'POST') { // "Set destination" on the in-game route card: follow the game's route again
      if (!groute.items) return json(res, 400, { error: groute.status === -1 ? 'GPS plugin not installed' : 'The game has no route right now' });
      if (nav.source === 'manual') { nav.source = null; nav.route = null; }
      Object.assign(groute, { dismissedSeq: -1, builtSeq: -1, lastBuild: 0 });
      applyGameRoute();
      return json(res, nav.source === 'game' ? 200 : 400, nav.source === 'game' ? { ok: true, label: nav.label } : { error: groute.error || 'Could not use the game route' });
    }
    if (p === '/api/park/spot' && req.method === 'POST') { const b = await readBody(req); pickParkSpot(park, b.i); return json(res, 200, { ok: true }); }
    if (p === '/api/park/close' && req.method === 'POST') { dismissPark(park); tele.park = null; broadcastState(); return json(res, 200, { ok: true }); }
    if (p === '/api/hitch/close' && req.method === 'POST') { dismissHitch(hitch); tele.hitch = null; broadcastState(); return json(res, 200, { ok: true }); }
    if (p === '/api/route' && req.method === 'DELETE') { clearRoute(); return json(res, 200, { ok: true }); }
    if (p === '/api/stops' && req.method === 'POST') {
      const b = await readBody(req);
      const before = { stops: nav.stops.slice(), target: nav.target, source: nav.source };
      if (b.op === 'add') {
        if (!nav.target) return json(res, 200, setDestination(b.target, 'manual'));
        nav.stops.push(b.target);
      } else if (b.op === 'remove') {
        if (b.index >= nav.stops.length) { // removing the destination: last stop becomes the destination
          if (!nav.stops.length) { clearRoute(); return json(res, 200, { ok: true }); }
          nav.target = nav.stops.pop();
        } else nav.stops.splice(b.index, 1);
      } else if (b.op === 'clear') nav.stops = [];
      const r = replan(!nav.source || nav.source === 'game' ? 'manual' : nav.source, 'stops changed');
      if (r.error) { Object.assign(nav, before); replan(nav.source, 'restore'); }
      return json(res, r.error ? 400 : 200, r);
    }
    if (p === '/api/modes') return json(res, 200, { current: nav.mode, modes: routeModes() });
    if (p === '/api/mode' && req.method === 'POST') {
      const b = await readBody(req);
      if (!['best', 'shortest', 'scenic'].includes(b.mode)) return json(res, 400, { error: 'Bad mode' });
      // 2.13.8: each screen sends its saved route type when it connects. That used to replan every time, which turned
      // the game's route into one of ours to the job's end and then ignored the game's route for good: a pin or stop
      // set on the in-game map was never followed. Now nothing changes unless the type does, and the game's own route
      // stays the game's (its route type is the game's to choose).
      const changed = nav.mode !== b.mode; nav.mode = b.mode;
      if (!changed || !nav.target || nav.source === 'game') return json(res, 200, { ok: true, game: nav.source === 'game' });
      const r = replan(nav.source, 'mode');
      return json(res, r.error ? 400 : 200, r);
    }
    if (p === '/api/meta') {
      const game = url.searchParams.get('game');
      const m = getMap(game);
      if (!m) return json(res, 404, { error: 'no data' });
      return json(res, 200, { ...m.md.meta, cities: m.md.places.cities.map(({ n, x, y, pop }) => ({ n, x, y, pop })) });
    }
    if (p.startsWith('/api/sim/') && sim.on) {
      if (p === '/api/sim/hitch') { // reverse under a trailer: start offset (m), angle (deg), seconds to finish
        sim.hitch = { lat: Number(url.searchParams.get('lat') ?? 0.6), back: Number(url.searchParams.get('back') ?? 20), ang: Number(url.searchParams.get('ang') ?? 8), secs: Number(url.searchParams.get('secs') ?? 20), t: 0, done: false };
        return json(res, 200, { ok: true });
      }
      if (p === '/api/sim/offroute') { sim.offroad = Number(url.searchParams.get('s') || 6); return json(res, 200, { ok: true }); }
      if (p === '/api/sim/speed') { sim.speedFactor = Number(url.searchParams.get('f') || 1); return json(res, 200, { ok: true }); }
      if (p === '/api/sim/pause') { sim.paused = url.searchParams.get('on') === '1'; return json(res, 200, { ok: true }); }
      if (p === '/api/sim/job') {
        const { md } = getMap(tele.game);
        const c = md.companyByKey.get(url.searchParams.get('key') || '');
        if (!c) return json(res, 400, { error: 'unknown company' });
        simStartJob(c, url.searchParams.get('cargo') || 'Excavator');
        return json(res, 200, { ok: true });
      }
      if (p === '/api/sim/fuel') { if (tele.trip) { tele.trip.fuel = Number(url.searchParams.get('l') || 60); tele.trip.fuelRange = tele.trip.fuel / tele.trip.fuelAvg; } return json(res, 200, { ok: true }); }
      if (p === '/api/sim/gameroute') { tele.gameNav = { dist: Number(url.searchParams.get('m') || 0), time: Number(url.searchParams.get('s') || 0) }; return json(res, 200, { ok: true }); }
      if (p === '/api/sim/gpsplugin') { // pretend the GPS plugin shared the game's route
        if (url.searchParams.get('clear')) { onGameRoute({ st: 1, n: 0 }); return json(res, 200, { ok: true }); }
        if (url.searchParams.get('status')) { onGameRoute({ st: Number(url.searchParams.get('status')), n: 0 }); return json(res, 200, { ok: true }); }
        const m = getMap(tele.game); const key = url.searchParams.get('to');
        const c = (key && m.md.companyByKey.get(key)) || m.md.places.companies[Math.floor(Math.random() * m.md.places.companies.length)];
        const found = m.router.search(m.router.startStates(tele.x, tele.y, tele.hx, tele.hy), new Set([c.node]));
        if (!found) return json(res, 400, { error: 'no path' });
        const r = buildRoute(m.md, m.router, found.states, { label: '' });
        const n = r.xs.length, buf = Buffer.alloc(n * 24);
        for (let i = 0; i < n; i++) {
          const nd = r.nodes[i];
          buf.writeBigUInt64LE(BigInt(i + 1), i * 24);
          buf.writeFloatLE(m.md.x[nd], i * 24 + 8); buf.writeFloatLE(3, i * 24 + 12);
          buf.writeFloatLE(m.md.y[nd], i * 24 + 16); buf.writeFloatLE(r.totalD - r.cumD[i], i * 24 + 20);
        }
        sim.gseq = (sim.gseq || 0) + 2;
        onGameRoute({ st: 2, seq: sim.gseq, n, b64: buf.toString('base64') });
        return json(res, 200, { ok: true, to: `${c.n}, ${c.cn}`, key: `${c.t}@${c.city}`, n });
      }
      if (p === '/api/sim/park') { // back into the job's delivery spot
        const c = jobCompany(); if (!c || !(c.spots || []).length) return json(res, 400, { error: 'no delivery spots for this job' });
        sim.park = { t: 0, secs: Number(url.searchParams.get('secs') || 22), spot: c.spots[0] }; sim.paused = false;
        return json(res, 200, { ok: true });
      }
      if (p === '/api/sim/pay') { finance.simDelivered(tele.game, Number(url.searchParams.get('a') || 10000), tele.time, tele.job ? tele.job.comp : 'Test delivery'); broadcastState(); return json(res, 200, { ok: true }); }
      if (p === '/api/sim/press') { const k = url.searchParams.get('key'); controls.simPress(k ? { key: +k, name: 'F' + (k - 111) } : { dev: 'sim:box:Button Box', name: 'Button Box', b: Number(url.searchParams.get('b') || 1) }); return json(res, 200, { ok: true }); }
      if (p === '/api/sim/rest') { if (tele.trip) tele.trip.restStop = Number(url.searchParams.get('m') || 40); return json(res, 200, { ok: true }); }
    }
    if (p.startsWith('/nature/')) { // real-world water and land cover (ships with the app)
      const m = p.match(/^\/nature\/(ats|ets2)\/(?:N(\d)\/(-?\d+_-?\d+)\.json|index\.json)$/);
      if (!m) { res.writeHead(404); return res.end(); }
      return serveFile(res, m[2] === undefined ? path.join(NATURE, m[1], 'index.json') : path.join(NATURE, m[1], `N${m[2]}`, `${m[3]}.json.gz`));
    }
    if (/^\/dry\/(ats|ets2)\.json$/.test(p)) return serveFile(res, path.join(DATA, p.slice(5, -5), 'dry.json.gz')); // land under towns on the background's water (2.17.0)
    if (p.startsWith('/tiles/')) {
      const m = p.match(/^\/tiles\/(ats|ets2)\/L(\d)\/(-?\d+_-?\d+)\.json$/);
      if (!m) { res.writeHead(404); return res.end(); }
      return serveFile(res, path.join(DATA, m[1], 'tiles', `L${m[2]}`, `${m[3]}.json.gz`));
    }
    const f = path.normalize(path.join(WEB, p === '/' ? 'index.html' : p === '/gauges' ? 'cluster.html' : p));
    if (!f.startsWith(WEB)) { res.writeHead(403); return res.end(); }
    return serveFile(res, f);
  } catch (e) {
    log('error', e);
    json(res, 500, { error: String(e.message || e) });
  }
});

// "Open TruckNav Pro in a window on this PC" (Setup option): opens the window launcher Setup made
function openWindowOnPC() {
  if (process.platform !== 'win32' || SIM || REPLAY) return;
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(STORE_HOME, 'settings.json'), 'utf8').replace(/^\uFEFF/, '')); } catch {}
  const skip = path.join(STORE_HOME, 'skip-browser-once');
  if (fs.existsSync(skip)) { // restarted by an update: the window is already open. Only a fresh note counts (2.14.4): an old one
    let fresh = false; try { fresh = Date.now() - fs.statSync(skip).mtimeMs < 120000; fs.unlinkSync(skip); } catch {} // left behind kept the window shut
    if (fresh) return;
  }
  if (!cfg.openBrowser) return;
  // 2.20.0: a window from before a restart comes back by itself within 2 seconds, and Setup opens one after an update. With
  // ours on top there were two, one behind the other, and the hidden one could be the one that talks: look first
  setTimeout(() => { if ([...screens.values()].some((s) => /^PC/.test(s.label))) { log('the TruckNav Pro window is already open'); return; } showWindow(); }, 3500);
}
function showWindow() {
  if (process.platform !== 'win32') return;
  const lnk = path.join(STORE_HOME, 'TruckNav Pro window.lnk');
  // explorer.exe opens it as you (not as administrator), even when the helper started TruckNav Pro
  if (fs.existsSync(lnk)) spawn('explorer.exe', [lnk], { detached: true, stdio: 'ignore' }).unref();
  else spawn('explorer.exe', [`http://localhost:${PORT}/`], { detached: true, stdio: 'ignore' }).unref();
  log('opened the TruckNav Pro window on this PC');
}

const media = createMedia({ here: HERE, sim: SIM, log });
// button box / wheel / keyboard: screen actions go to every open screen, music runs here once
const controls = createControls({ home: STORE_HOME, here: HERE, sim: SIM, log,
  onAction: (action) => { for (const c of clients) send(c, 'ctl', { action }); },
  onMusic: (cmd) => media.command(cmd) });
const cityOf = (t) => { const m = tele.game && maps[tele.game]; const c = m && m.md.places.cities.find((q) => q.t === t); return c ? c.n : t.replace(/_/g, ' ').replace(/\b\w/g, (q) => q.toUpperCase()); };
const finance = createFinance({ home: REPLAY ? opt('home', TEST_HOME) : STORE_HOME, /* a played-back drive isn't money earned */ log, sim: SIM, place: cityOf });
const sleepAny = createSleepAnywhere({ home: STORE_HOME, here: HERE, log });
media.changed = () => broadcastState();

// If the port is taken: another TruckNav Pro (same version -> say so and stop; older -> ask it to close, or end it, then
// take over), or some other program (say which port and stop). Never crash with a raw error.
let listenTries = 0;
server.on('error', async (e) => {
  if (e.code !== 'EADDRINUSE') { log(`could not start: ${e.message}`); process.exit(1); }
  listenTries++;
  const other = await fetch(`http://127.0.0.1:${PORT}/api/ping`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).catch(() => null)
    || await fetch(`http://127.0.0.1:${PORT}/`, { signal: AbortSignal.timeout(1500) }).then((r) => r.text()).then((t) => (/<title>\s*TruckNav Pro/i.test(t) ? { app: 'TruckNav Pro', version: 'older' } : null)).catch(() => null);
  if (other && other.app === 'TruckNav Pro' && other.version === APP_VERSION) {
    log(`TruckNav Pro ${APP_VERSION} is already running (another window, maybe minimized). Using that one.`);
    showWindow(); setTimeout(() => process.exit(0), 1500); return;
  }
  if (listenTries > 12) { log(`port ${PORT} is still busy. Close the other TruckNav Pro window (or restart the PC) and try again.`); process.exit(1); }
  if (listenTries === 1) {
    if (other && other.app === 'TruckNav Pro') {
      log(`an older TruckNav Pro (${other.version}) is running: closing it to start ${APP_VERSION}`);
      const asked = await fetch(`http://127.0.0.1:${PORT}/api/quit`, { method: 'POST', signal: AbortSignal.timeout(1500) }).then((r) => r.ok).catch(() => false);
      if (!asked) endPortOwner();
    } else {
      log(`another program is using port ${PORT}. If it's an old TruckNav Pro, close its window; otherwise close that program and try again.`);
      process.exit(1);
    }
  }
  setTimeout(() => server.listen(PORT, '0.0.0.0'), 700);
});
function endPortOwner() { // Windows: end the process that listens on our port (an older TruckNav Pro without /api/quit)
  if (process.platform !== 'win32') return;
  try {
    const out = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' }).stdout || '';
    const line = out.split(/\r?\n/).find((l) => new RegExp(`[:.]${PORT}\\s`).test(l) && /LISTENING/i.test(l));
    const pid = line && Number(line.trim().split(/\s+/).pop());
    if (pid && pid !== process.pid) { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']); log(`ended the old TruckNav Pro (process ${pid})`); }
  } catch {}
}
server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  log(`TruckNav Pro running. Maps: ${available.join(', ')}`);
  log(`On your iPad, open:  ${ips.map((ip) => `http://${ip}:${PORT}`).join('   or   ') || `http://<this PC's IP>:${PORT}`}`);
  if (sim.on) { simInit(); logbook.sample(tele.game, tele.time); }
  else if (REPLAY) startReplay();
  else {
    startTelemetry();
    if (recorder.list().length) { logReady = false; logbook.fromDrives(recorder.list().map((d) => recorder.path(d.name)).filter(Boolean).reverse()).catch(() => {}).finally(() => { logReady = true; }); }
  }
  openWindowOnPC();
  setInterval(tick, 200);
  if (sim.on) setInterval(simGauges, 100);
});
