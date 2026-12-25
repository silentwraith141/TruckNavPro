// TruckNav Pro tablet app. Inspired by TruckNav Sim (Rares Muntean, GPL-3.0); all code here is new.
// Map drawing is in game coordinates (x = east, y = south, meters).
'use strict';
const $ = (id) => document.getElementById(id);
const canvas = $('map');
const ctx = canvas.getContext('2d');
document.querySelectorAll('.ic-slot[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon, 20)));

// ============================================================ settings (per game, like the original)
const DEFAULT_PROFILE = {
  truckPaint: '#b3121b', themeColor: '#0ea674', textTheme: 'dark', routeColor: '#0ea674', roadColor: '#515151', backgroundColor: '#1a1a1a', landColor: '#232323',
  arrowColor: '#0ea674', markerShape: 'truck', discColor: '#1f1f1f', discEnabled: true, rimColor: '#ffffff', outerRimEnabled: true, glowColor: '#0ea674', glowEnabled: false,
  natureLayer: true, laneDetail: true, detailedRoads: true, trafficIcons: true, mapStyle: 'auto',
  units: 'imperial', turnNav: true, voiceNav: true, voiceName: '', fontFamily: 'Jakarta', routeMode: 'best',
};
const DEFAULTS = {
  profiles: { ats: { ...DEFAULT_PROFILE, units: 'imperial' }, ets2: { ...DEFAULT_PROFILE, units: 'metric' } },
  view3d: true, zBuildings: 78, zLanes: 80, zTraffic: 81, zPois: 0, zPoiNames: 59, zStates: 66, // zStates: state lines show at this zoom and further out (0 = off)
  // zoom % at which map details appear (100 = closest)
  hudSize: 48, markerSize: 40, tripFont: 18, uiScale: 100, labelScale: 0, routeTime: 'real', drivingHud: true, northUp: false, layout: 'auto',
  // Features (Settings → Features): every one can be switched off
  hitchAssist: true, parkAssist: true, yardZoom: true, spotZoom: true, exitNumbers: true, learnEta: true, trueWidths: true, smoothRoads: true, bridges: true, laneRoute: true, turnHold: true, hookWait: true, yardRoutes: true, laneVoice: true, roadDir: true, laneNow: true, roundabouts: true, defZoom: 0, assistOnReverse: true, junctionSurfaces: true, roadSurfaces: true, fuelPlan: true, sleepPlan: true, weighAlerts: true, speedWarn: true, speedOver: 5, speedChime: false,
  keepAwake: true, updateCheck: true, updateDismissed: '', detailedOn: true, reportBtn: true, hwControls: true, lang: '',
};
let SET = load();
function load() {
  try { const s = JSON.parse(localStorage.getItem('tnp.settings') || 'null'); if (s && s.profiles) {
    const r = deepMerge(structuredClone(DEFAULTS), s);
    // 2.20.1: detailed roads are on from now on. Every setting is saved as it was, so "off" says nothing about a choice:
    // turned on once, and after that it stays as you set it
    if (!s.detailedOn) for (const p of Object.values(r.profiles)) p.detailedRoads = true;
    return r;
  } } catch {}
  return structuredClone(DEFAULTS);
}
function deepMerge(a, b) { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) a[k] = deepMerge(a[k] || {}, b[k]); else a[k] = b[k]; } return a; }
function save() { try { localStorage.setItem('tnp.settings', JSON.stringify(SET)); } catch {} applySettings(); }
const P = () => SET.profiles[S.game || 'ats'];
const truckPaint = () => (!P().truckPaint || P().truckPaint === '#7a1f24' ? '#b3121b' : P().truckPaint); // old default -> new default red

// ============================================================ state
const S = {
  t: null, nav: null, route: null, game: null, meta: null, tiles: new Map(), tileSet: null, cities: [], pois: [],
  view: { cx: 0, cy: 0, mpp: 300, rot: 0 }, follow: true, overview: false, userZoom: 0,
  truck: { x: 0, y: 0, h: 0, px: 0, py: 0, ph: 0, at: 0 },
  tab: 'drive', sheet: null, spoken: new Map(), started: false, dirty: true, warnOpen: new Set(),
};
if (/[?&]debug\b/.test(location.search) || window.__demo) window.__tnp = { S, get SET() { return SET; }, save: () => save() }; // for tests and the browser demo


// ============================================================ units + formatting
const imperial = () => P().units === 'imperial';
// m = in-world meters from the map (scaled up to match the game); pass raw=true for values the game already reports scaled
function dist(m, raw = false) {
  if (!raw) m *= (S.t && S.t.distScale) || (S.game === 'ets2' ? 19 : 20);
  if (imperial()) { const mi = m / 1609.344; if (mi < 0.1) return { v: String(Math.max(50, Math.round(m * 3.28084 / 50) * 50)), u: 'ft' }; return { v: mi < 10 ? mi.toFixed(1) : Math.round(mi).toLocaleString('en-US'), u: 'mi' }; }
  if (m < 1000) return { v: String(Math.max(10, Math.round(m / 10) * 10)), u: 'm' };
  const km = m / 1000; return { v: km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString('en-US'), u: 'km' };
}
const distStr = (m, raw = false) => { const d = dist(m, raw); return `${d.v} ${d.u}`; };
const speedNum = (ms) => Math.round(imperial() ? ms * 2.23694 : ms * 3.6);
const hmParts = (sec) => { const m = Math.max(0, Math.round(sec / 60)); return { h: Math.floor(m / 60), m: m % 60 }; };
const hmStr = (sec) => { const p = hmParts(sec); return p.h ? `${p.h} h ${String(p.m).padStart(2, '0')} m` : `${p.m} min`; };
const gameScale = () => { const sc = S.t && S.t.scale; return sc >= 8 ? sc : (S.game === 'ets2' ? 19 : 20); };
// Ferries (2.20.0): the game's clock jumps ahead by the crossing, yours doesn't. `ferryMin` = game minutes of the crossings still to come.
const gameMin = (x) => x.remainT * gameScale() / 60 + (x.ferryMin || 0);
const etaSec = (realSec, ferryMin = 0) => (SET.routeTime === 'game' ? realSec * gameScale() + ferryMin * 60 : realSec);
// a crossing in a few words: "€1,521 · 11 h 30 m · you arrive fully rested". Each minute aboard gives a minute of driving back.
const FULL_REST = { ats: 840, ets2: 660 };
function ferryInfo(f, secToBoard) {
  const tw = (s, v) => (window.t ? window.t(s, v) : s.replace(/\{(\w+)\}/g, (_, k) => v[k]));
  const out = [f.price > 0 ? (S.game === 'ets2' ? '€' : '$') + f.price.toLocaleString('en-US') : tw('Free'), hmStr(f.min * 60)];
  const left = S.t && S.t.trip && S.t.trip.restStop;
  if (secToBoard != null && left != null) { const at = left - secToBoard * gameScale() / 60; if (at > 0) out.push(at + f.min >= FULL_REST[S.game === 'ets2' ? 'ets2' : 'ats'] ? tw('fully rested after') : tw('+{t} of rest', { t: hmStr(f.min * 60) })); }
  return out.join(' · ');
}
function gameClock(min) { min = Math.round(min) % 1440; let h = Math.floor(min / 60); const mi = String(min % 60).padStart(2, '0'); if (!imperial()) return `${String(h).padStart(2, '0')}:${mi}`; const ap = h < 12 ? 'AM' : 'PM'; h %= 12; return `${h || 12}:${mi} ${ap}`; }
function clock(date) { let h = date.getHours(); const mi = String(date.getMinutes()).padStart(2, '0'); if (!imperial()) return `${String(h).padStart(2, '0')}:${mi}`; const ap = h < 12 ? 'AM' : 'PM'; h %= 12; return `${h || 12}:${mi} ${ap}`; }
function spokenDist(m) {
  m *= (S.t && S.t.distScale) || (S.game === 'ets2' ? 19 : 20);
  if (imperial()) { const mi = m / 1609.344; if (mi >= 1.5) return `${Math.round(mi)} miles`; if (mi >= 0.85) return 'a mile'; if (mi >= 0.4) return 'half a mile'; if (mi >= 0.18) return 'a quarter mile'; return `${Math.round(m * 3.28084 / 100) * 100} feet`; }
  if (m >= 1500) return `${Math.round(m / 1000)} kilometers`; if (m >= 850) return '1 kilometer'; return `${Math.round(m / 100) * 100} meters`;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ============================================================ maneuvers
// road names as people say them: "I-70" -> "I 70", "US-63" -> "U.S. 63", "MO-740" -> "Missouri 740"
const STATE_NAMES = { AL: 'Alabama', AR: 'Arkansas', AZ: 'Arizona', CA: 'California', CO: 'Colorado', IA: 'Iowa', ID: 'Idaho', IL: 'Illinois', KS: 'Kansas', LA: 'Louisiana', MO: 'Missouri', MT: 'Montana', ND: 'North Dakota', NE: 'Nebraska', NM: 'New Mexico', NV: 'Nevada', OK: 'Oklahoma', OR: 'Oregon', SD: 'South Dakota', TX: 'Texas', UT: 'Utah', WA: 'Washington', WY: 'Wyoming', MN: 'Minnesota', WI: 'Wisconsin', MS: 'Mississippi', TN: 'Tennessee', KY: 'Kentucky' };
const sayRoad = (r) => String(r).replace(/^I-(\d+)/, 'I $1').replace(/^US-(\d+)/, 'U.S. $1').replace(/^([A-Z]{2})-(\d+)/, (_, st, n) => `${STATE_NAMES[st] || st} ${n}`);
// "Take exit 358 toward Fairview" / "Take exit 142B to I-35 North toward Laredo" (from the exit signs in the game)
function exitText(m, spoken) {
  const e = m.exit, no = spoken ? String(e.no).replace(/^(\d+)([A-Z])$/, '$1 $2') : e.no;
  const roads = (e.roads || []).slice(0, 2).map((r) => (spoken ? sayRoad(r) : r)), dir = e.dir ? ` ${e.dir}` : '';
  const to = roads.length ? ` to ${roads.join(' / ')}${dir || (m.roadDir && SET.roadDir !== false && (e.roads || [])[0] === m.road ? ` ${m.roadDir}` : '')}` : '';
  const toward = e.toward ? ` toward ${spoken ? e.toward.split(', ')[0] : e.toward}` : '';
  return `Take exit ${no}` + (to || toward ? to + toward : (m.road ? ` to ${spoken ? sayRoad(m.road) : m.road}` : ''));
}
// roundabouts (2.12.11): with the switch off, a roundabout reads like the turn it makes
const rbOff = (m) => (m && m.type === 'roundabout' && SET.roundabouts === false ? { ...m, type: Math.abs(m.angle || 0) >= 30 ? 'turn' : 'straight', mod: m.mod || 'right' } : m);
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
function maneuverText(m, label, spoken = false) {
  if (!m) return '';
  m = rbOff(m);
  const side = (m.mod || '').replace('slight ', '');
  const road = m.road ? (spoken ? sayRoad(m.road) : m.road) + (m.roadDir && SET.roadDir !== false ? ` ${m.roadDir}` : '') : '';
  const onto = road ? ` onto ${road}` : '';
  switch (m.type) {
    case 'turn': return (m.mod.startsWith('slight') ? `Bear ${side}` : `Turn ${side}`) + onto;
    case 'keep': if (m.exit && SET.exitNumbers !== false) return exitText(m, spoken); return `Keep ${side}` + (road ? ` to stay on ${road}` : '');
    case 'exit': if (m.exit && SET.exitNumbers !== false) return exitText(m, spoken); return `Take the exit on the ${side}` + (road ? ` to ${road}` : '');
    case 'ramp': return `Take the ramp on the ${side}` + (road ? ` onto ${road}` : '');
    case 'uturn': return 'Make a U-turn';
    case 'ferry': return `Take the ${m.train ? 'train' : 'ferry'}${m.to ? ` to ${m.to}` : ''}`;
    case 'roundabout': return (ORD[m.exitNo] ? `At the roundabout, take the ${ORD[m.exitNo]} exit` : side === 'right' || side === 'left' ? `At the roundabout, turn ${side}` : 'Go through the roundabout') + onto;
    case 'straight': return 'Continue straight' + onto;
    case 'stop': return `Stop at ${m.label || 'waypoint'}`;
    case 'arrive': return `Arrive at ${label || 'destination'}`;
    default: return 'Continue';
  }
}
function dirSVG(m) {
  const W = 'stroke="#fff" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"';
  m = rbOff(m);
  if (m && m.type === 'roundabout') { // the ring, the way in from below and the way out at the exit's angle
    const a = ((m.angle || 0) * Math.PI) / 180, cx = 50, cy = 46, r = 15, ex = cx + 36 * Math.sin(a), ey = cy - 36 * Math.cos(a), sx = cx + r * Math.sin(a), sy = cy - r * Math.cos(a);
    const h = (k) => [(ex - 13 * Math.sin(a + k)).toFixed(1), (ey + 13 * Math.cos(a + k)).toFixed(1)];
    return `<svg viewBox="0 0 100 100"><circle cx="${cx}" cy="${cy}" r="${r}" stroke="rgba(255,255,255,.45)" stroke-width="8" fill="none"/><path d="M50 94 V${cy + r} " ${W}/><path d="M${sx.toFixed(1)} ${sy.toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)}" ${W}/><path d="M${h(-0.6).join(' ')} L${ex.toFixed(1)} ${ey.toFixed(1)} L${h(0.6).join(' ')}" ${W}/></svg>`;
  }
  if (m && m.type === 'ferry') return `<svg viewBox="0 0 100 100"><path d="M16 56 H84 L74 74 H26 Z" fill="#fff"/><path d="M32 56 V38 H60 L70 56" ${W}/><path d="M12 88 q9.5 -7 19 0 t19 0 t19 0 t19 0" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/></svg>`;
  if (!m || m.type === 'arrive' || m.type === 'stop') return `<svg viewBox="0 0 100 100"><path d="M50 90 C50 90 24 60 24 40 a26 26 0 0 1 52 0 C76 60 50 90 50 90z" fill="#fff"/><circle cx="50" cy="40" r="10" fill="var(--theme)"/></svg>`;
  if (m.type === 'uturn') { const f = m.mod.includes('right') ? 'transform="translate(100 0) scale(-1 1)"' : ''; return `<svg viewBox="0 0 100 100"><g ${f}><path d="M66 90 V44 a17 17 0 0 0 -34 0 V60" ${W}/><path d="M18 52 L32 72 L46 52" ${W}/></g></svg>`; }
  const sgn = (m.mod || '').includes('left') ? -1 : 1;
  const lateral = ['keep', 'exit', 'ramp'].includes(m.type);
  const deg = lateral ? 30 : m.type === 'turn' ? ((m.mod || '').startsWith('slight') ? 45 : 90) : 0;
  const a = sgn * deg * Math.PI / 180, by = lateral ? 60 : 52;
  const ex = 50 + 32 * Math.sin(a), ey = by - 32 * Math.cos(a);
  const p = (k, s) => [(ex - 14 * Math.sin(a) + s * 13 * Math.sin(a + k)).toFixed(1), (ey + 14 * Math.cos(a) - s * 13 * Math.cos(a + k)).toFixed(1)];
  const h1 = p(-Math.PI / 2, 1), h2 = p(Math.PI / 2, 1);
  const ghost = lateral ? `<path d="M50 60 L${(50 - 24 * Math.sin(a)).toFixed(1)} 28" stroke="rgba(255,255,255,.35)" stroke-width="8" fill="none" stroke-linecap="round"/>` : '';
  return `<svg viewBox="0 0 100 100">${ghost}<path d="M50 92 V${by} L${ex.toFixed(1)} ${ey.toFixed(1)}" ${W}/><path d="M${h1[0]} ${h1[1]} L${ex.toFixed(1)} ${ey.toFixed(1)} L${h2[0]} ${h2[1]}" ${W}/></svg>`;
}

// lane arrows (Apple Maps style): T straight, a b c d = slight/normal/sharp right/U-turn, A B C D = left
const LANE_ANG = { T: 0, a: 40, b: 90, c: 135, d: 180, A: -40, B: -90, C: -135, D: -180 };
function laneSVG(chars, active) {
  const on = 'var(--txt)', off = 'rgba(142,142,147,.6)';
  const arrow = (ch, col) => {
    const deg = LANE_ANG[ch] ?? 0, a = deg * Math.PI / 180, st = `stroke="${col}" stroke-width="11" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    if (Math.abs(deg) === 180) { const f = deg > 0 ? 1 : -1; return `<path d="M${50 + 12 * f} 92 V48 a${12} 12 0 0 ${f > 0 ? 0 : 1} ${-24 * f} 0 V62" ${st}/><path d="M${50 - 12 * f - 9} 54 L${50 - 12 * f} 66 L${50 - 12 * f + 9} 54" ${st}/>`; }
    const ex = 50 + 34 * Math.sin(a), ey = 52 - 34 * Math.cos(a) * (Math.abs(deg) > 90 ? -0.2 : 1);
    const hx = (k) => (ex - 13 * Math.sin(a + k)).toFixed(1), hy = (k) => (ey + 13 * Math.cos(a + k) * (Math.abs(deg) > 90 ? -0.2 : 1)).toFixed(1);
    return `<path d="M50 94 V58 Q50 ${deg ? 48 : 40} ${ex.toFixed(1)} ${ey.toFixed(1)}" ${st}/><path d="M${hx(-0.6)} ${hy(-0.6)} L${ex.toFixed(1)} ${ey.toFixed(1)} L${hx(0.6)} ${hy(0.6)}" ${st}/>`;
  };
  const list = [...(chars || 'T')];
  return `<svg viewBox="0 0 100 100">${list.filter((c) => c !== active).map((c) => arrow(c, off)).join('')}${active ? arrow(active, on) : ''}</svg>`;
}
// The junction's lane arrows fitted to the n lanes of the road you're on now (2.12.10): with more arrows than lanes, the
// ones on the side you're going (the others are lanes that only start at the junction); with fewer, plain lanes added
// on the far side.
function fitLanes(str, n, right) {
  const ls = str.split('|'); if (!n || ls.length === n) return str;
  if (ls.length > n) return (right ? ls.slice(ls.length - n) : ls.slice(0, n)).join('|');
  const pad = Array(n - ls.length).fill('T'); return (right ? pad.concat(ls) : ls.concat(pad)).join('|');
}
// lane arrows for the card and the voice: fitted to the road you're on when that's known (seen up close)
const lanesNow = (m) => (m && m.lanes && S.curLanes && SET.laneNow !== false && performance.now() - S.curLanes.at < 5000 ? fitLanes(m.lanes, S.curLanes.n, !/left/.test(m.mod || '')) : m && m.lanes);
function renderLanes(str) {
  const box = $('m-lanes');
  if (!str) { box.classList.add('hidden'); $('maneuver').classList.remove('has-lanes'); box.dataset.k = ''; return; }
  if (box.dataset.k === str) return;
  box.dataset.k = str; box.classList.remove('hidden'); $('maneuver').classList.add('has-lanes');
  box.innerHTML = str.split('|').map((l) => { const [ch, act] = l.split('>'); return `<div class="ln">${laneSVG(ch, act || '')}</div>`; }).join('');
}

// ============================================================ voice
let voiceReady = false;
const voiceLang = () => (window.I18N ? I18N.voiceLang : 'en');
function pickVoice() { const vs = speechSynthesis.getVoices(), vl = voiceLang(), re = new RegExp('^' + vl, 'i'); const mine = vs.find((v) => v.name === P().voiceName); return (mine && re.test(mine.lang) ? mine : null) || vs.find((v) => re.test(v.lang) && v.localService) || vs.find((v) => re.test(v.lang)) || null; }
function gpsStatusText() {
  const g = S.gps;
  if (!g || g.status === -1) return 'GPS plugin not installed: close the game and run 3-install-game-plugins.bat';
  if (g.error) return g.error;
  return { 0: 'GPS plugin starting', 1: 'Ready: set a destination on the in-game map', 2: `Following the game's route (${g.matched}/${g.total} points)`, 3: 'Not supported on this game version yet', 4: 'Ready: waiting for you to drive' }[g.status] || '';
}
// Which screen talks: with the app open on the iPad and the PC, only one speaks (Settings → Navigation → Speak directions on)
S.cid = Math.random().toString(36).slice(2, 10);
S.did = (() => { try { let d = localStorage.getItem('tnp.did'); if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem('tnp.did', d); } return d; } catch { return S.cid; } })();
function screenLabel() {
  const ua = navigator.userAgent, app = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const dev = ipad ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet') : /Windows/.test(ua) ? 'PC' : /Macintosh/.test(ua) ? 'Mac' : 'Screen';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return `${dev}${app ? ' (app)' : br ? ` (${br})` : ''}`;
}
let activeSent = 0;
addEventListener('pointerdown', () => { if (Date.now() - activeSent > 4000) { activeSent = Date.now(); fetch('/api/screens', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: S.cid }) }).catch(() => {}); } }, { capture: true, passive: true });
// Can this screen talk? (2.20.0) A browser keeps a page silent until it's tapped once, and with the start screen closing by
// itself that tap may never come: the voice was on, and nothing was said. Now it says so on the map, and the PC app is told,
// so a screen that can talk is preferred over one that can't (or a second window still on its start screen).
S.canTalk = null;
function setCanTalk(ok) {
  if (S.canTalk === ok) return; const missed = S.canTalk === false || S.voiceMissed; S.canTalk = ok; S.voiceMissed = !ok; tellVoice(); renderWarnings();
  if (ok && missed && speaksHere()) setTimeout(() => runAction('repeat'), 300); // what was said to nobody: the next turn once more
}
function tellVoice() { fetch('/api/screens', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: S.cid, ready: !!S.started && S.canTalk !== false }) }).catch(() => {}); }
const watchVoice = (u) => { u.addEventListener('error', (e) => { if (e.error === 'not-allowed') setCanTalk(false); }); u.addEventListener('start', () => setCanTalk(true)); };
const speaksHere = () => !S.voiceCid || S.voiceCid === S.cid;
function say(text, priority = false, here = false, prompt = false) {
  if (!P().voiceNav || !voiceReady || !('speechSynthesis' in window)) return;
  if (!here && !speaksHere()) return; // another screen is the one that talks
  const now = Date.now(); S.saidAt = S.saidAt || new Map();
  // never the same sentence twice within a minute. Turn prompts (prompt = true) are remembered per turn instead
  // (2.13.2): two different turns can both be "Turn right" a few seconds apart, and the second must still be said.
  if (!prompt && now - (S.saidAt.get(text) || 0) < 60000) return;
  S.saidAt.set(text, now); if (S.saidAt.size > 60) S.saidAt.clear();
  // a priority message cuts off what's being said, but never a turn prompt (2.13.5): that one finishes first
  if (priority && !(S.promptUntil && now < S.promptUntil)) speechSynthesis.cancel();
  if (window.I18N) text = I18N.tr(text); // spoken in your language
  // names in another alphabet (2.14.2): Greek, Cyrillic... said in their own language by a voice for it, not spelled
  // out letter by letter; with no such voice on this device, written in Latin letters so your voice can read them
  const parts = splitScripts(text), v = pickVoice();
  let last = null;
  for (const [t, lang] of parts) {
    const u = new SpeechSynthesisUtterance(t), fv = lang ? foreignVoice(lang) : null;
    if (fv) { u.voice = fv; u.lang = fv.lang; } else if (v) { u.voice = v; u.lang = v.lang; } else u.lang = voiceLang() === 'en' ? 'en-US' : voiceLang();
    watchVoice(u); speechSynthesis.speak(u); last = u;
  }
  if (prompt && last) { S.promptUntil = now + 1500 + text.length * 90; last.onend = () => { S.promptUntil = 0; }; }
}
// the language a run of letters is written in, by alphabet (the map's own names: Greece, Bulgaria, Ukraine, Georgia...)
const SCRIPT_LANGS = [[/\p{Script=Greek}/u, ['el']], [/\p{Script=Cyrillic}/u, ['bg', 'ru', 'uk', 'sr', 'mk']], [/\p{Script=Georgian}/u, ['ka']], [/\p{Script=Armenian}/u, ['hy']], [/\p{Script=Hebrew}/u, ['he']], [/\p{Script=Arabic}/u, ['ar', 'tr']]];
const scriptOf = (ch) => { for (const [re, langs] of SCRIPT_LANGS) if (re.test(ch)) return langs; return null; };
function foreignVoice(langs) {
  const vs = speechSynthesis.getVoices();
  for (const l of langs) { const re = new RegExp('^' + l, 'i'); const v = vs.find((x) => re.test(x.lang) && x.localService) || vs.find((x) => re.test(x.lang)); if (v) return v; }
  return null;
}
const TRANSLIT = { α: 'a', ά: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', έ: 'e', ζ: 'z', η: 'i', ή: 'i', θ: 'th', ι: 'i', ί: 'i', ϊ: 'i', ΐ: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', ό: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', ύ: 'y', ϋ: 'y', ΰ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o', ώ: 'o',
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', ё: 'yo', є: 'ye', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'yi', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', ђ: 'dj', ј: 'j', љ: 'lj', њ: 'nj', ћ: 'c', џ: 'dz', ѓ: 'gj', ќ: 'kj', ѕ: 'dz' };
const translit = (t) => t.replace(/./gu, (c) => { const lo = c.toLowerCase(), r = TRANSLIT[lo]; if (r == null) return c; return c !== lo ? r.charAt(0).toUpperCase() + r.slice(1) : r; });
// [text, langs or null] pieces: runs in another alphabet with a voice for it on their own, the rest together
function splitScripts(text) {
  if (!/[^\u0000-\u024f\u2000-\u206f]/.test(text)) return [[text, null]];
  const out = []; let cur = '', curL = null;
  const flush = () => { if (cur.trim()) out.push([cur, curL]); cur = ''; };
  for (const w of text.split(/(\s+)/)) {
    const ch = [...w].find((c) => /\p{L}/u.test(c)), langs = ch ? scriptOf(ch) : null;
    const key = langs && foreignVoice(langs) ? langs : null;
    const piece = langs && !key ? translit(w) : w; // no voice for it here: in Latin letters
    if (!/\S/.test(w)) { cur += w; continue; }
    if (key !== curL && cur.trim()) flush();
    curL = key; cur += piece;
  }
  flush();
  return out.length ? out : [[text, null]];
}
// a button box / wheel / keyboard press assigned in Settings → Features → Controls
const ACTION_NAMES = { zoom_in: 'Zoom in', zoom_out: 'Zoom out', auto_zoom: 'Auto zoom', follow: 'Follow route', overview: 'Route overview', view3d: '2D / 3D map', north_up: 'North up / heading up',
  voice: 'Voice on / off', repeat: 'Repeat the next direction', scr_dash: 'Show the dashboard', scr_map: 'Show the full map', scr_gauges: 'Show gauges', scr_music: 'Show music', scr_job: 'Show job & truck', scr_log: 'Show the log book', report: 'Report a problem',
  music_play: 'Play / pause music', music_next: 'Next song', music_prev: 'Previous song' };
function runAction(a) {
  const click = (id) => { const el = $(id); if (el) el.click(); };
  const dock = (m) => { const b = document.querySelector(`#dock .dk[data-cp="${m}"]`); if (b) b.click(); };
  if (S.tab !== 'drive' && /^(zoom|auto_zoom|follow|overview|view3d|north|repeat)/.test(a) && window.CP) dock('dash');
  switch (a) {
    case 'zoom_in': click('h-in'); break; case 'zoom_out': click('h-out'); break; case 'auto_zoom': S.zoomHold = null; S.dirty = true; updateDrive(); break;
    case 'follow': click('recenter'); break; case 'overview': click('h-overview'); break; case 'view3d': click('h-3d'); break; case 'north_up': click('h-north'); break;
    case 'voice': click('h-voice'); toast(P().voiceNav ? 'Voice on' : 'Voice off'); break;
    case 'repeat': { const n = S.nav; if (n && n.next && !n.arrived) { const lc = (t) => t.replace(/^./, (c) => c.toLowerCase()); say(`In ${spokenDist(n.next.dist)}, ${lc(maneuverText(n.next, n.label, true))}`, true); } else if (n && n.arrived) say(`You have arrived`, true); break; }
    case 'scr_dash': dock('dash'); break; case 'scr_map': dock('map'); break; case 'scr_gauges': dock('gauges'); break; case 'scr_music': dock('music'); break; case 'scr_job': dock('job'); break; case 'scr_log': dock('log'); break; case 'report': if (window.Extras) Extras.report(); break;
  }
}
// which lanes to use, said with the turn (2.12.6): "the right 2 lanes", from the junction's lane arrows; '' when any lane will do
function laneHint(str) {
  if (!str || SET.laneVoice === false) return '';
  const ls = str.split('|'), act = ls.map((l, i) => (l.includes('>') ? i : -1)).filter((i) => i >= 0), c = act.length;
  if (!c || c === ls.length || act[c - 1] - act[0] !== c - 1) return '';
  if (act[c - 1] === ls.length - 1) return c === 1 ? 'the right lane' : `the right ${c} lanes`;
  if (act[0] === 0) return c === 1 ? 'the left lane' : `the left ${c} lanes`;
  return c === 1 ? 'the middle lane' : 'the middle lanes';
}
// Spoken prompts are remembered per turn (by its place on the map) while it's ahead, so a rebuilt route doesn't repeat
// them. Forgotten 20 s after the turn stops being the next one (2.13.5; was 3 minutes), and for a new destination, so
// coming back to the same junction (rerouted round the block, back out of a yard) announces it again.
const VOICE_FORGET_MS = 20000;
const turnKey = (m) => `${m.type}:${Math.round(m.x / 25)},${Math.round(m.y / 25)}`;
function voiceStage(key, now) {
  S.spokenSeen = S.spokenSeen || new Map(); S.spokenAt = S.spokenAt || new Map();
  // forget first, then note this turn as seen now (the other way round, a turn coming up again was never forgotten)
  const last = S.spokenSeen.get(key);
  if (last != null && now - last > VOICE_FORGET_MS) { S.spokenSeen.delete(key); S.spoken.delete(key); S.spokenAt.delete(key); }
  if (!S.spokenSweep || now - S.spokenSweep > 4000) {
    S.spokenSweep = now;
    for (const [k, t] of S.spokenSeen) if (now - t > VOICE_FORGET_MS) { S.spokenSeen.delete(k); S.spoken.delete(k); S.spokenAt.delete(k); }
  }
  S.spokenSeen.set(key, now);
  return S.spoken.get(key) || 0;
}
function voiceSaid(key, stage, now) { S.spoken.set(key, stage); S.spokenAt.set(key, now); }
// On a roundabout's ring (2.13.2): how far it is to your exit, from the route. null when you're not on one.
function ringExit(n) {
  const r = S.route; if (!r || !r.maneuvers || n.along == null || SET.roundabouts === false) return null;
  for (const m of r.maneuvers) {
    if (m.type !== 'roundabout' || !(m.len > 0)) continue;
    if (n.along >= m.d - 5 && n.along < m.d + m.len + 10) return { m, left: m.d + m.len - n.along };
  }
  return null;
}
const NOW_TYPES = new Set(['turn', 'exit', 'ramp', 'keep', 'uturn', 'roundabout', 'straight']);
function voiceTick() {
  const n = S.nav;
  if (!n || !n.next || n.arrived || !S.t || !P().turnNav || hookWaiting()) return;
  if (n.inYard) return; // in a company yard (2.13.6): directions start once you've driven out, like the game's own GPS
  const now = Date.now(), v = Math.max(S.t.speed, 8);
  const lc = (t) => t.replace(/^./, (c) => c.toLowerCase());
  const speak = (text) => say(text, false, false, true);
  // leaving a roundabout: "Exit the roundabout" as your exit comes up (not for the 1st exit or a tiny ring: that's straight
  // away). 2.13.6: about 6 seconds before the exit (was 3, often only said as you were already turning off)
  const ring = ringExit(n);
  if (ring && ring.m.exitNo !== 1 && ring.m.len >= 40) {
    const rk = 'ring:' + turnKey(ring.m);
    if (voiceStage(rk, now) < 1 && ring.left > 0 && ring.left <= Math.max(v * 6, 45) && ring.left < ring.m.len - 15) {
      const road = ring.m.road ? sayRoad(ring.m.road) + (ring.m.roadDir && SET.roadDir !== false ? ` ${ring.m.roadDir}` : '') : '';
      speak(`Exit the roundabout${road ? ` onto ${road}` : ''}`); voiceSaid(rk, 1, now);
    }
  }
  const m = n.next, d = m.dist, key = turnKey(m), stage = voiceStage(key, now);
  const farD = v > 20 ? 1609 : 400, nearD = Math.max(v * 9, 90); // nearD: the destination heads-up
  // a roundabout's 3rd exit or later: the inside lane (2.13.6), the left one where traffic goes round anticlockwise,
  // the right one on clockwise (UK) roundabouts
  const lh = m.type === 'roundabout' && m.exitNo >= 3 && SET.laneVoice !== false ? (m.cw ? 'the right lane' : 'the left lane') : laneHint(lanesNow(m)), then = (n.then ? `, then ${lc(maneuverText(n.then, n.label, true))}` : '') + (lh ? `, use ${lh}` : '');
  if (m.type === 'arrive' || m.type === 'stop') {
    // which side it's on (2.13.2): "Your destination is on the right", also as a heads-up further out
    const what = m.type === 'stop' ? `Your stop, ${m.label}, is ahead` : m.side === 'right' || m.side === 'left' ? `Your destination is on the ${m.side}` : 'Your destination is ahead';
    if (stage < 1 && m.type === 'arrive' && m.side && d <= farD && d > nearD * 1.5 + v * 6) { speak(`In ${spokenDist(d)}, ${lc(what)}`); voiceSaid(key, 1, now); }
    else if (stage < 2 && d < nearD * 1.5) { speak(what); voiceSaid(key, 2, now); }
    return;
  }
  // right after a turn, when the next one is far away: "Continue on I 70 for 12 miles" (Apple Maps style)
  if (stage < 0.5 && d > farD * 1.6) { const r = n.onRoad ? ` on ${sayRoad(n.onRoad)}` : ''; speak(`Continue${r} for ${spokenDist(d)}`); voiceSaid(key, 0.5, now); return; }
  // Every turn (2.13.5): a heads-up far out, "In <distance>, turn right" about 10 s before it, and "Turn right" at the
  // turn itself (3-4 s before). A turn that comes up quickly after the last one still gets the one at the turn.
  const atD = Math.max(v * 3.5, 30), prepD = Math.max(v * 10, 110);
  if (m.held) return;
  if (stage < 1 && d <= farD && d > prepD + v * 6) { speak(`In ${spokenDist(d)}, ${lc(maneuverText(m, n.label, true))}${lh ? `, use ${lh}` : ''}`); voiceSaid(key, 1, now); }
  else if (stage < 2 && d <= prepD && d > atD + v * 3) { speak(`In ${spokenDist(d)}, ${lc(maneuverText(m, n.label, true))}${then}`); voiceSaid(key, 2, now); }
  else if (stage < 3 && d <= atD && NOW_TYPES.has(m.type) && (stage < 2 || now - (S.spokenAt.get(key) || 0) >= 2500)) {
    speak(stage < 2 ? `${maneuverText(m, n.label, true)}${then}` : maneuverText(m, n.label, true)); voiceSaid(key, 3, now);
  }
}

// ============================================================ server connection
function connect() {
  post('/api/yards', { on: SET.yardRoutes !== false }).catch(() => {});
  const es = new EventSource(`/api/stream?cid=${S.cid}&did=${S.did}&label=${encodeURIComponent(screenLabel())}`);
  es.addEventListener('state', (e) => onState(JSON.parse(e.data)));
  es.addEventListener('ctl', (e) => { try { runAction(JSON.parse(e.data).action); } catch {} });
  es.addEventListener('route', (e) => onRoute(JSON.parse(e.data)));
  es.onopen = () => tellVoice();
  es.onerror = () => showStatus('Connecting to TruckNav Pro…', 'Make sure the window on your PC is open and you are on the same Wi-Fi.');
}
// Keep each turn on the card a little after you reach it (2.12.3), so the next turn is only shown and said once you're
// through the turn, not halfway round it. Nothing extra is shown or said; the next turn still gets its prompts in time.
// At the pickup, before the trailer is hooked (2.12.4): no directions to the delivery yet, just "hook up your trailer"
const hookWaiting = () => !!(S.nav && S.nav.hookWait && SET.hookWait !== false);
const HOLD_M = { turn: 70, uturn: 100, exit: 90, ramp: 90, keep: 70, roundabout: 70 };
// how far to the ferry (2.18.3): some ports' road runs on to the end of the pier and back to where you board, and that was
// counted too (Chios: "990 m" while standing at it). Close by, straight to it
function ferryDist() {
  const x = S.nav && S.nav.next, g = S.t; if (!x || x.type !== 'ferry' || !g) return;
  const d = Math.hypot(g.x - x.x, g.y - x.y); if (d < 150) x.dist = Math.min(x.dist, d);
}
function holdTurn() {
  const n = S.nav, r = S.route;
  if (SET.turnHold === false || !n || !n.next || n.arrived || !r || !r.maneuvers) return;
  const k = r.maneuvers.findIndex((m) => m.d === n.next.d && m.type === n.next.type), pm = k > 0 ? r.maneuvers[k - 1] : null;
  if (!pm || !HOLD_M[pm.type] || n.next.type === 'ferry') return; // at the port the ferry is what's next
  const along = n.next.d - n.next.dist, hold = Math.min(HOLD_M[pm.type] * (/slight/.test(pm.mod || '') ? 0.7 : 1) + (pm.len || 0), n.next.d - pm.d - 120); // a roundabout: once you're off the ring
  if (hold > 0 && along < pm.d + hold) { n.next = { ...pm, dist: 0, held: true }; n.then = null; }
}
// Hitch and parking assist open only once you've put it in reverse inside the yard (2.12.14), then stay open until
// they close by themselves (hooked up, parked, or driven away). Without a job there's no yard to wait for.
const ARM = { hitch: false, park: false };
function armAssist(k, d) {
  if (!d) { ARM[k] = false; return null; }
  if (SET.assistOnReverse === false) return d;
  if (!ARM[k] && d.reversing && (k === 'hitch' || S.yard || !S.flags)) ARM[k] = true; // the trailer itself is right behind you: no yard needed (2.18.3; at yards without driveways in the map it never opened)
  return ARM[k] ? d : null;
}
let wasArrived = false, lastReroute = 0, lastStopSaid = '';
// the version on the start screen (2.12.11), from the running server, so you can see which one you're on
// this page's own version (keep in step with version.json) and the server's, both on the start screen and in Settings (2.12.13)
const PAGE_VER = '2.21.1';
// the full-screen gauges on the PC's second screen (2.21.1): the button on the Gauges screen and in Settings
async function openGauges() {
  let j = {}; try { j = await (await fetch('/api/gauges/open', { method: 'POST' })).json(); } catch {}
  toast(t(j.state === 'opening' ? 'Opening the gauges on the PC\'s second screen' : j.state === 'open' ? 'The gauges are already open on the PC' : 'The gauges could not be opened on the PC'), 4000);
}
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-gauges-open]')) openGauges(); });
fetch('api/ping').then((r) => r.json()).then((j) => { S.serverVer = j && j.version; S.edition = (j && j.edition) || ''; const e = document.getElementById('splash-ver'); if (e) e.textContent = window.t('App {v}', { v: PAGE_VER }) + ' · ' + window.t('Server {v}', { v: S.serverVer || '?' }) + (S.edition ? ' · ' + window.t('Personal') : ''); }).catch(() => {});
function onState(m) {
  if (m.ver) { if (S.ver && S.ver !== m.ver) { location.reload(); return; } S.ver = m.ver; } // TruckNav Pro was updated: load the new version of the page
  S.t = m.t; S.nav = m.nav; S.gps = m.gps;
  if (S.nav && S.nav.next) { S.nav.along = S.nav.next.d - S.nav.next.dist; ferryDist(); } holdTurn();
  if (!S.started && S.t && Math.abs(S.t.speed || 0) > 1.5 && !S.t.paused) startNav(true); // you drove off in the game (2.14.4): the start screen goes away by itself
  if (!!m.yard !== !!S.yard) S.dirty = true; S.yard = m.yard || null; S.voiceCid = m.voice || null;
  S.learned = m.learned || null;
  // learned arrival times: scale the remaining times by what was learned about your driving (Settings → Navigation)
  if (S.nav && SET.learnEta !== false && S.nav.remainTL > 0 && S.nav.remainT > 0) {
    const k = S.nav.remainTL / S.nav.remainT; S.nav.remainT = S.nav.remainTL;
    if (S.nav.legs) for (const lg of S.nav.legs) lg.remainT = Math.round(lg.remainT * k);
  }
  if (S.uiLight !== undefined && uiLight() !== S.uiLight) applySettings(); // Auto map style: night fell (or day broke) in the game
  if (window.Hitch) Hitch.update(SET.hitchAssist === false ? null : armAssist('hitch', m.hitch), { imperial: imperial(), paint: truckPaint() });
  if (window.Park) Park.update(SET.parkAssist === false ? null : armAssist('park', m.park), { imperial: imperial(), paint: truckPaint() });
  { const fk = JSON.stringify(m.flags || null); if (fk !== S.flagsKey) { S.flagsKey = fk; S.flags = m.flags || null; S.dirty = true; } }
  S.ahead = m.ahead || null;
  if (window.CP) CP.update(m);
  const g = m.t.game || (m.maps && m.maps[0]);
  if (g && g !== S.game) { S.game = g; applySettings(); loadGame(g); fetch('/api/mode', { method: 'POST', body: JSON.stringify({ mode: P().routeMode }) }).catch(() => {}); }
  if (!m.t.connected) showStatus('Game offline', 'Start ATS or ETS2. If this stays, install the telemetry plugin (see README).');
  else if (!m.t.ok) showStatus('Game paused or in the menu', 'Load into your truck to start.');
  else if (m.t.game && m.maps && !m.maps.includes(m.t.game)) showStatus(`No map built for ${m.t.game.toUpperCase()}`, 'Run 2-build-map.bat for this game.');
  else hideStatus();
  if (m.t.ok) {
    const tr = S.truck;
    tr.px = tr.at ? tr.x : m.t.x; tr.py = tr.at ? tr.y : m.t.y; tr.ph = tr.at ? tr.h : m.t.heading;
    tr.x = m.t.x; tr.y = m.t.y; tr.h = m.t.heading; tr.at = performance.now();
  }
  const n = S.nav;
  // announce arriving once per destination, even if you drive in and out of the arrival zone while parking
  if (n && n.arrived && n.label !== S.arrivedSaid) { S.arrivedSaid = n.label; say(`You have arrived at ${n.label}`, true); }
  if (!n) S.arrivedSaid = null;
  wasArrived = !!(n && n.arrived);
  if (n && n.rerouted && Date.now() - lastReroute > 30000) { lastReroute = Date.now(); toast('Route updated'); say('Route updated', true); }
  if (n && n.stopReached && n.stopReached !== lastStopSaid) { lastStopSaid = n.stopReached; toast(`Stop reached: ${n.stopReached}`); say(`You have reached your stop, ${n.stopReached}`, true); }
  updateDrive();
  if (S.tab === 'trip') renderTrip();
  if (S.sheet === 'stops') renderSheet();
  voiceTick();
  S.dirty = true;
}
function onRoute(r) {
  if (!r.id) { S.route = null; updateDrive(); if (S.sheet) renderSheet(); S.dirty = true; return; }
  const n = r.coords.length / 2;
  const route = { id: r.id, label: r.label, n, xs: new Float64Array(n), ys: new Float64Array(n), maneuvers: r.maneuvers, ways: r.ways || null, legs: r.legs || [], totalT: r.totalT || 0 };
  for (let i = 0; i < n; i++) { route.xs[i] = r.coords[2 * i]; route.ys[i] = r.coords[2 * i + 1]; }
  if (r.draw && r.draw.c && r.draw.c.length) route.draw = { c: Float32Array.from(r.draw.c), s: Uint32Array.from(r.draw.s), t: Float32Array.from(r.draw.t) }; // smooth line along the road
  const isNew = !S.route || S.route.label !== r.label;
  if (isNew) { S.spoken.clear(); if (S.spokenSeen) S.spokenSeen.clear(); if (S.spokenAt) S.spokenAt.clear(); }
  S.route = route;
  if (isNew && S.started && !(S.nav && S.nav.inYard)) { setTimeout(() => say(`${r.source === 'game' ? 'Following your in-game route to' : 'Route found to'} ${r.label}${S.nav ? ', ' + spokenDist(S.nav.remainD) : ''}`, true), 400); S.follow = true; S.overview = false; }
  if (S.sheet) renderSheet();
  S.dirty = true;
}

// ============================================================ turn list (tap the turn card)
let tlKey = '';
function renderTurnList() {
  const box = $('turnlist'), n = S.nav, r = S.route;
  box.classList.toggle('hidden', !S.turnList);
  $('maneuver').classList.toggle('open', !!S.turnList);
  if (!S.turnList || !n || !r) return;
  const along = n.next ? Math.max(0, n.next.d - n.next.dist) : 0;
  const elapsedT = Math.max(0, (r.totalT || 0) - n.remainT);
  const list = r.maneuvers.filter((m) => m.d > along + 5);
  $('tl-sum').textContent = `${list.filter((m) => m.type !== 'arrive').length} left`;
  const info = (m) => {
    const sec = Math.max(0, (m.t ?? 0) - elapsedT), d = dist(m.d - along);
    return [`${d.v} ${d.u}`, SET.routeTime === 'game' ? hmStr(etaSec(sec, (n.ferries || []).reduce((q, f) => q + (f.d < m.d ? f.min : 0), 0))) : clock(new Date(Date.now() + sec * 1000))];
  };
  // rows are only rebuilt when the set of turns changes; otherwise just their numbers update (taps never get lost)
  const key = r.id + '|' + list.map((m) => `${m.x},${m.y}`).join(';');
  const body = $('tl-body');
  if (key !== tlKey) {
    tlKey = key;
    body.innerHTML = list.length ? list.map((m, k) => {
      const name = m.type === 'arrive' ? `Arrive at ${n.label}` : m.type === 'stop' ? `Stop: ${m.label || 'waypoint'}` : maneuverText(m, n.label);
      return `<button class="tl-row${k === 0 ? ' next' : ''}" data-x="${m.x}" data-y="${m.y}"><span class="tl-ic">${dirSVG(m)}</span><span class="tl-tx"><b>${esc(name)}</b><small></small></span><span class="tl-when"></span></button>`;
    }).join('') : `<div class="empty"><b>No more turns</b>Just follow the road to your destination.</div>`;
  }
  const rows = body.querySelectorAll('.tl-row');
  list.forEach((m, k) => {
    const row = rows[k]; if (!row) return;
    let [d, when] = info(m); { const f = m.type === 'ferry' && (n.ferries || []).find((q) => q.d === m.d); if (f) d += ` · ${ferryInfo(f, f.t)}`; }
    const sm = row.querySelector('small'), wh = row.querySelector('.tl-when');
    if (sm.textContent !== d) sm.textContent = d;
    if (wh.textContent !== when) wh.textContent = when;
    row.classList.toggle('sel', !S.follow && S.tlSel === `${m.x},${m.y}`);
  });
}
// All turns and the Routes / Stops / Nearby panel share the space: opening the turns closes the panel, closing them brings it back
function setTurnList(on) {
  S.turnList = on; tlKey = '';
  if (on) { S.sheetBefore = S.sheet || null; if (S.sheet) closeSheet(); }
  renderTurnList();
  if (!on) { const v = S.sheetBefore; S.sheetBefore = null; if (v && !S.sheet) openSheet(v); }
}
$('maneuver').onclick = () => setTurnList(!S.turnList);
$('tl-x').onclick = (e) => { e.stopPropagation(); setTurnList(false); };
// tap a turn: show it on the map (Follow route brings you back)
$('tl-body').addEventListener('click', (e) => {
  const row = e.target.closest('.tl-row'); if (!row) return;
  S.follow = false; S.overview = false;
  S.view.cx = +row.dataset.x; S.view.cy = +row.dataset.y; S.view.mpp = Math.min(S.view.mpp, 1.6);
  S.tlSel = `${row.dataset.x},${row.dataset.y}`;
  document.querySelectorAll('.tl-row.sel').forEach((x) => x.classList.remove('sel')); row.classList.add('sel');
  S.dirty = true; updateDrive();
});

// ============================================================ drive UI
function updateDrive() {
  const t = S.t, n = S.nav, active = !!(n && S.route);
  if (t && t.ok) {
    $('speed-v').textContent = speedNum(t.speed);
    $('speed-u').textContent = imperial() ? 'mph' : 'km/h';
    const lim = t.limit > 0 ? Math.round(speedNum(t.limit) / (imperial() ? 5 : 10)) * (imperial() ? 5 : 10) : 0;
    $('limit').classList.toggle('hidden', !lim);
    $('limit').classList.toggle('eu', !imperial());
    $('limit-v').textContent = lim || '';
    $('speedcard').classList.toggle('over', window.Extras ? Extras.speedCheck(speedNum(t.speed), lim) : false);
    // active cruise control speed (2.13.4), next to the speed; hidden while cruise control is off
    const cr = t.trip && t.trip.cruise > 0.5 ? speedNum(t.trip.cruise) : 0;
    $('cruise').classList.toggle('hidden', !cr); $('cruise-v').textContent = cr || '';
  }
  $('speedwrap').classList.toggle('hidden', !SET.drivingHud);
  // maneuver card / search bar
  const showTurn = active && P().turnNav;
  $('maneuver').classList.toggle('hidden', !showTurn);
  if (!showTurn && S.turnList) S.turnList = false;
  renderTurnList();
  $('searchbar').classList.toggle('hidden', active);
  if (showTurn) {
    const m = n.arrived || hookWaiting() ? { type: 'arrive', mod: '' } : n.next;
    if (hookWaiting()) { $('m-dist').textContent = ''; $('m-text').textContent = 'Hook up your trailer first'; }
    else if (n.arrived) { $('m-dist').textContent = 'Arrived'; $('m-text').textContent = n.label; }
    else if (m) { const d = dist(m.dist); $('m-dist').innerHTML = `${esc(d.v)}<span class="u">${d.u}</span>`; $('m-text').textContent = maneuverText(m, n.label); }
    $('m-icon').innerHTML = dirSVG(m);
    const sea = !n.arrived && !hookWaiting() && m && m.type === 'ferry' && m.gmin ? (n.ferries || []).find((f) => f.d === m.d) : null;
    $('m-sea').classList.toggle('hidden', !sea); if (sea) $('m-sea').textContent = ferryInfo(sea, sea.t);
    renderLanes(!n.arrived && !hookWaiting() && m && m.lanes && m.dist < 3000 ? lanesNow(m) : '');
    $('m-then').classList.toggle('hidden', !n.then || n.arrived || hookWaiting());
    if (n.then) { $('m-then-icon').innerHTML = dirSVG(n.then).replace(/#fff/g, 'currentColor'); $('m-then-text').textContent = 'Then ' + maneuverText(n.then, n.label).replace(/^./, (c) => c.toLowerCase()); }
  }
  // in-game route the player set themselves (the game only shares its distance)
  const gn = t && t.gameNav, extKey = gn && gn.dist > 150 ? Math.round(gn.dist / 5000) : null;
  const showExt = !!(t && t.ok && gn && gn.dist > 150 && !active && extKey !== S.extHidden);
  $('extroute').classList.toggle('hidden', !showExt);
  if (showExt) $('ext-t').textContent = `In-game route detected · ${distStr(gn.dist, true)}`;
  if (showExt) $('ext-set').textContent = S.gps && S.gps.available ? 'Use game route' : 'Set destination';
  if (showExt) $('ext-s').textContent = S.gps && S.gps.available ? "Tap to follow the route you set in the game again." : S.gps && S.gps.status === 3 ? 'The GPS plugin does not support this game version yet. Set the same destination here.'
    : S.gps && S.gps.error ? S.gps.error : S.gps && S.gps.status >= 0 ? 'Waiting for the GPS plugin to share it…' : "Install the GPS plugin to follow it automatically (see README), or set the same destination here.";
  // compact trip
  const job = t && t.job;
  $('compact').classList.toggle('special', !!(job && job.special));
  $('c-icon').innerHTML = icon(active ? (n.jobRoute ? 'box' : n.source === 'game' ? 'compass' : 'navigation') : 'compass', 20);
  $('compact').classList.toggle('eta-on', active);
  if (active) {
    const d = dist(n.remainD), sec = etaSec(n.remainT, n.ferryMin), e = hmParts(sec);
    // the real clock moves by real seconds, the game clock by game seconds (a game minute passes faster): never mix them
    const realSec = n.remainT, gameSec = gameMin(n) * 60;
    const real = clock(new Date(Date.now() + realSec * 1000)).replace(/ (AM|PM)$/, ''), game = t && t.time ? gameClock(t.time + gameSec / 60).replace(/ (AM|PM)$/, '') : null;
    const dur = e.h ? `${e.h}:${String(e.m).padStart(2, '0')}` : String(e.m);
    const realEta = `<div class="eta"><b>${esc(real)}</b><small>${game ? 'real ETA' : 'arrival'}</small></div>`, gameEta = game ? `<div class="eta"><b>${esc(game)}</b><small>game ETA</small></div>` : '';
    $('c-info').innerHTML = `${SET.routeTime === 'game' ? gameEta + realEta : realEta + gameEta}<div class="eta"><b>${dur}</b><small>${e.h ? 'hrs' : 'min'}</small></div><div class="eta"><b>${esc(d.v)}</b><small>${d.u}</small></div>`;
  } else $('c-info').innerHTML = `<span>${job ? 'Job: ' + esc(job.comp) : 'Free Roam'}</span>`;
  // next stop (2.13.8): a pin set on the in-game map, or a stop you added here, before the destination. Its own ETA bar
  // above the trip bar, like the game's route advisor set to "next destination".
  const nx = active && !n.arrived && n.legs && n.legs.length > 1 ? n.legs.slice(0, -1).find((lg) => !lg.done) : null;
  $('nextstop').classList.toggle('hidden', !nx);
  if (!nx) document.body.style.removeProperty('--ns-h'); // the Follow route button sits above the bar while it shows (2.13.9)
  if (nx) {
    const d = dist(nx.remainD), e = hmParts(etaSec(nx.remainT, nx.ferryMin)), dur = e.h ? `${e.h}:${String(e.m).padStart(2, '0')}` : String(e.m);
    const real = clock(new Date(Date.now() + nx.remainT * 1000)).replace(/ (AM|PM)$/, ''), game = t && t.time ? gameClock(t.time + gameMin(nx)).replace(/ (AM|PM)$/, '') : null;
    const when = SET.routeTime === 'game' && game ? `<div class="eta"><b>${esc(game)}</b><small>game ETA</small></div>` : `<div class="eta"><b>${esc(real)}</b><small>${game ? 'real ETA' : 'arrival'}</small></div>`;
    $('nextstop').innerHTML = `<span class="ns-ic">${icon('map-pin', 18)}</span><div class="ns-name"><small>${nx.pin ? 'Next: in-game pin' : 'Next stop'}</small><b data-noi18n>${esc(nx.label)}</b></div>${when}<div class="eta"><b>${dur}</b><small>${e.h ? 'hrs' : 'min'}</small></div><div class="eta"><b>${esc(d.v)}</b><small>${d.u}</small></div>`;
    { const h = $('nextstop').offsetHeight; if (h) document.body.style.setProperty('--ns-h', `${h + 8}px`); }
  }
  liftOver(nx ? $('nextstop') : null);
  $('c-chev').innerHTML = icon(S.sheet ? 'chevron-down' : 'chevron-up', 18);
  // hud
  $('h-voice').innerHTML = icon(P().voiceNav ? 'volume-2' : 'volume-x', 22); $('h-voice').classList.toggle('on', P().voiceNav);
  $('h-north').innerHTML = icon(SET.northUp ? 'compass' : 'navigation', 22); $('h-north').classList.toggle('on', SET.northUp);
  $('h-3d').textContent = SET.view3d ? '3D' : '2D'; $('h-3d').classList.toggle('on', !!SET.view3d);
  $('h-overview').innerHTML = icon('maximize', 22); $('h-overview').classList.toggle('on', S.overview);
  $('h-report').innerHTML = icon('message-square-warning', 22); $('h-report').classList.toggle('hidden', SET.reportBtn === false);
  $('h-in').innerHTML = icon('plus', 22); $('h-out').innerHTML = icon('minus', 22);
  $('recenter').classList.toggle('hidden', (S.follow && !S.overview) || S.tab !== 'drive');
  $('zoom-auto').classList.toggle('hidden', S.zoomHold == null || !S.follow || S.overview || S.tab !== 'drive');
  renderWarnings(); if (window.Extras) Extras.updateCard();
}

function warnings() {
  const t = S.t, out = [];
  if (S.started && S.canTalk === false && P().voiceNav && speaksHere()) out.push({ id: 'voice', text: 'Tap the screen once to turn the voice on' });
  if (!t || !t.ok || !t.trip) return out;
  const tr = t.trip, fuelPct = tr.fuelCap ? tr.fuel / tr.fuelCap : 1;
  const lowFuel = fuelPct < 0.15, lowRest = tr.restStop != null && tr.restStop < 60;
  const job = t.job, n = S.nav;
  let late = false, urgent = false;
  if (job && job.due) {
    const left = job.due - t.time;
    late = left < 0;
    if (!late && n && n.jobRoute) urgent = gameMin(n) > left * 0.9;
  }
  if (lowFuel && lowRest) out.push({ id: 'fuelrest', text: 'Low fuel & rest' });
  else if (lowFuel) out.push({ id: 'fuel', text: `Low fuel · ${distStr((tr.fuelRange || 0) * 1000, true)} left` });
  else if (lowRest) out.push({ id: 'rest', text: `Low rest · sleep within ${hmStr(Math.max(0, tr.restStop) * 60)}` });
  if (late) out.push({ id: 'late', text: 'Delivery late', red: true });
  else if (urgent) out.push({ id: 'urgent', text: 'Delivery urgent' });
  if (window.Extras) {
    const extra = Extras.plannerWarnings(t, n, S.ahead), has = (id) => extra.some((w) => w.id === id);
    // a planner warning says it better than the general one: drop the general fuel / rest line it covers
    const drop = new Set([...(has('fuelplan') ? ['fuel'] : []), ...(has('sleepplan') ? ['rest'] : [])]);
    for (let i = out.length - 1; i >= 0; i--) {
      const w = out[i];
      if (drop.has(w.id)) out.splice(i, 1);
      else if (w.id === 'fuelrest' && drop.size) { if (drop.has('fuel') && drop.has('rest')) out.splice(i, 1); else out[i] = drop.has('fuel') ? { id: 'rest', text: `Low rest · sleep within ${hmStr(Math.max(0, tr.restStop) * 60)}` } : { id: 'fuel', text: `Low fuel · ${distStr((tr.fuelRange || 0) * 1000, true)} left` }; }
    }
    out.push(...extra);
  }
  return out;
}
function renderWarnings() {
  const box = $('warnings'), list = S.tab === 'drive' ? warnings() : [];
  S.warnActs = {};
  const html = list.map((w) => { if (w.act) S.warnActs[w.id] = w.act; return `<div class="warn${w.red ? ' red' : ''}${S.warnOpen.has(w.id) ? ' open' : ''}" data-w="${w.id}">${icon(w.id === 'weigh' ? 'scale' : w.id === 'sleepplan' ? 'bed' : w.id === 'fuelplan' ? 'fuel' : w.id === 'voice' ? 'volume-x' : 'triangle-alert', 20)}<span>${esc(w.text)}</span>${w.act ? `<button class="warn-act" data-act="${w.id}">${esc(w.act.label)}</button>` : ''}</div>`; }).join('');
  if (html !== box._html) { box._html = html; box.innerHTML = html; } // same warnings: leave the buttons alone so taps land
}
$('ext-set').onclick = async () => {
  // with the GPS plugin: load the game's route again; without it: pick the same place by hand
  if (S.gps && S.gps.available) {
    try {
      const r = await fetch('/api/gameroute/use', { method: 'POST' }); const j = await r.json();
      if (r.ok) { toast(`Following the game's route to ${j.label}`); return; }
      toast(j.error || 'Could not load the game route');
    } catch { toast('PC not reachable'); }
    return;
  }
  openSearch(false);
};
$('ext-x').innerHTML = icon('x', 18);
$('ext-x').onclick = () => { const gn = S.t && S.t.gameNav; S.extHidden = gn ? Math.round(gn.dist / 5000) : null; updateDrive(); };
$('warnings').onclick = async (e) => {
  const a = e.target.closest('[data-act]');
  if (a) { e.stopPropagation(); const act = S.warnActs && S.warnActs[a.dataset.act]; if (act && await post('/api/stops', { op: 'add', target: act.target })) toast(act.label + ' ✓'); return; }
  const w = e.target.closest('[data-w]'); if (!w) return; const id = w.dataset.w; S.warnOpen.has(id) ? S.warnOpen.delete(id) : S.warnOpen.add(id); renderWarnings(); };

// ---------- bottom sheet (Routes / Stops / Nearby)
function openSheet(view) { S.sheet = view; $('sheet').classList.remove('hidden'); document.querySelectorAll('.pill').forEach((p) => p.classList.toggle('active', p.dataset.view === view)); renderSheet(); updateDrive(); }
function closeSheet() { S.sheet = null; $('sheet').classList.add('hidden'); updateDrive(); }
$('compact').onclick = () => (S.sheet ? closeSheet() : openSheet(S.route ? 'stops' : 'nearby'));
document.querySelectorAll('.pill').forEach((p) => (p.onclick = () => openSheet(p.dataset.view)));
const emptyRoad = () => `<div class="empty"><b>Open road ahead</b>No active delivery. Pick up a contract from the freight market, or search for a destination.</div>`;
async function renderSheet() {
  const body = $('sheet-body');
  if (S.sheet === 'routes') {
    if (!S.route) { body.innerHTML = `<p class="cat">Route modes</p>${emptyRoad()}`; return; }
    if (!body.dataset.modes) body.innerHTML = `<p class="cat">Route modes</p><div class="empty">Comparing routes…</div>`;
    let data; try { data = await (await fetch('/api/modes')).json(); } catch { return; }
    const info = { best: ['zap', 'Best', 'Fastest highway route'], shortest: ['ruler', 'Shortest', 'Least total distance'], scenic: ['mountain-snow', 'Scenic', 'Scenic backroads & small towns'] };
    body.innerHTML = `<p class="cat">Route modes</p>` + data.modes.map((m) => {
      const [ic, name, desc] = info[m.mode];
      const right = m.error ? `<small>${esc(m.error)}</small>` : `<b>${hmStr(etaSec(m.t, m.ferryMin))}</b><small>${distStr(m.d)}</small>`;
      return `<button class="row-card${data.current === m.mode ? ' active' : ''}" data-mode="${m.mode}"><div class="ico" style="background:var(--theme)">${icon(ic, 20)}</div><div class="tx"><b>${name}</b><small>${desc}</small></div><div class="rt">${right}</div></button>`;
    }).join('');
    body.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = async () => { await post('/api/mode', { mode: b.dataset.mode }); P().routeMode = b.dataset.mode; save(); renderSheet(); }));
  } else if (S.sheet === 'stops') {
    const n = S.nav;
    if (!S.route || !n || !n.legs) { body.innerHTML = `<p class="cat">Stops timeline</p>${emptyRoad()}`; return; }
    const items = [`<div class="tl-item"><div class="tl-dot">${icon('warehouse', 16)}</div><div class="tx"><b>Current location</b><small>${S.t && S.t.job ? esc(S.t.job.srcCity || '') : 'Your truck'}</small></div></div>`];
    n.legs.forEach((lg, i) => {
      const last = i === n.legs.length - 1;
      items.push(`<div class="tl-item${lg.done ? ' done' : ''}"><div class="tl-dot">${icon(last ? 'flag-triangle-right' : lg.done ? 'check' : 'circle-dot', 16)}</div><div class="tx"><b>${esc(lg.label)}</b><small>${esc(lg.sub || '')}${lg.done ? '' : ` · ${distStr(lg.remainD)} · ${hmStr(etaSec(lg.remainT, lg.ferryMin))}`}</small></div>${lg.done ? '' : `<button class="tl-x${lg.pin ? ' hidden' : ''}" data-rm="${i}" title="Remove">${icon('x', 16)}</button>`}</div>`);
    });
    body.innerHTML = `<p class="cat">Stops timeline</p><div class="timeline">${items.join('')}</div><button class="btn" id="add-stop" style="width:100%;margin-top:8px">${icon('plus', 18)}Add a stop</button>`;
    body.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => {
      const legs = n.legs, i = +b.dataset.rm;
      const pendingBefore = legs.slice(0, i).filter((l) => !l.done).length; // stops already passed are no longer in the server list
      post('/api/stops', { op: 'remove', index: pendingBefore + (i === legs.length - 1 ? 999 : 0) });
    }));
    $('add-stop').onclick = () => openSearch(true);
  } else if (S.sheet === 'nearby') {
    const q = [['gas', 'fuel', 'Gas Station', '#008037'], ['parking', 'square-parking', 'Parking Rest', '#246db5'], ['service', 'wrench', 'Service Area', '#8c1414']];
    body.innerHTML = `<p class="cat">Quick route${S.route ? ' · adds a stop to your route' : ''}</p>` + q.map(([k, ic, name, col]) => `<button class="row-card" data-near="${k}"><div class="ico" style="background:${col}d2">${icon(ic, 20)}</div><div class="tx"><b>${name}</b><small>Nearest by driving time</small></div>${icon('chevron-right', 18)}</button>`).join('');
    body.querySelectorAll('[data-near]').forEach((b) => (b.onclick = async () => {
      const target = { kind: 'nearest', key: b.dataset.near };
      const ok = S.route ? await post('/api/stops', { op: 'add', target }) : await post('/api/route', target);
      if (ok) { toast(S.route ? 'Stop added' : 'Route found'); openSheet('stops'); }
    }));
  }
  body.dataset.modes = S.sheet === 'routes' ? '1' : '';
}
async function post(url, body) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (j.error) { toast(j.error, 3500); return false; }
    S.follow = true; S.overview = false; S.userZoom = 0;
    return true;
  } catch { toast('PC not reachable'); return false; }
}

// ============================================================ trip tab
let tripCard = 'job';
function renderTrip() {
  const t = S.t, grid = $('trip-grid');
  if (!t || !t.ok || !t.trip) { grid.innerHTML = `<div class="tcard"><div class="empty"><b>Game offline</b>Start the game to see your truck and job.</div></div>`; return; }
  const tr = t.trip, job = t.job, n = S.nav;
  const fuelPct = tr.fuelCap ? Math.round(tr.fuel / tr.fuelCap * 100) : 0;
  const fuelCol = fuelPct < 15 ? 'var(--red)' : fuelPct < 30 ? 'var(--warn)' : 'var(--theme)';
  const cons = imperial() ? `${(tr.fuelAvg > 0 ? 2.35215 / tr.fuelAvg : 0).toFixed(1)}<span class="u">mpg</span>` : `${(tr.fuelAvg * 100).toFixed(1)}<span class="u">L/100km</span>`;
  const restPct = tr.restStop == null ? 100 : Math.max(0, Math.min(100, Math.round(tr.restStop / 660 * 100)));
  const restCol = restPct < 10 ? 'var(--red)' : restPct < 25 ? 'var(--warn)' : 'var(--theme)';
  const lim = t.limit > 0 ? speedNum(t.limit) : 0, sp = speedNum(t.speed);
  const vehicle = `<div class="tcard"><div class="hd">Vehicle ${icon('truck', 18)}</div>
    <div><span class="big">${esc(tr.brand || 'Truck')}</span> <span style="color:var(--muted)">${esc(tr.truck)} (${distStr(tr.odometer * 1000, true)})</span></div>
    <div class="row"><span style="display:flex;gap:8px;align-items:center;color:${fuelCol}">${icon('fuel', 18)}<span style="color:var(--txt)">Fuel <small>(${fuelPct}%)</small></span></span><span><b>${distStr(tr.fuelRange * 1000, true)}</b> <small>range</small> · <b>${cons}</b></span></div>
    <div class="bar"><i style="width:${fuelPct}%;background:${fuelCol}"></i></div></div>`;
  const speed = `<div class="tcard"><div class="hd">Speed ${icon('gauge', 18)}</div><div class="big">${sp}<span class="u">${imperial() ? 'mph' : 'km/h'}</span></div><div class="row"><small>${lim ? `Limit ${lim}` : 'No limit'}</small><b style="color:${lim && sp > lim + 3 ? 'var(--red)' : 'var(--theme)'}">${lim && sp > lim + 3 ? 'Over limit' : 'Safe speed'}</b></div></div>`;
  const rest = `<div class="tcard"><div class="hd">Rest ${icon('bed', 18)}</div><div class="big">${restPct}<span class="u">%</span></div><div class="bar"><i style="width:${restPct}%;background:${restCol}"></i></div><div class="row"><small>${restPct < 25 ? 'Need resting' : 'Rested'}</small><small>${tr.restStop != null ? 'Sleep in ' + hmStr(Math.max(0, tr.restStop) * 60) : ''}</small></div></div>`;
  let jobCard;
  if (job) {
    const left = job.due ? (job.due - t.time) * 60 : null;
    const total = n && n.jobRoute ? n.totalD : 0, done = total ? Math.round((1 - n.remainD / total) * 100) : 0;
    const mass = imperial() ? `${Math.round(job.mass * 2.20462).toLocaleString('en-US')}<span class="u">lb</span>` : `${(job.mass / 1000).toFixed(1)}<span class="u">t</span>`;
    jobCard = `<div class="tcard" id="jobcard"><div class="hd">Current job ${icon('box', 18)}</div>
      <div class="jobline"><div class="end"><b>${esc(job.srcCity || '—')}</b><small>${esc(job.srcComp || '')}</small></div>
      <div class="mid"><b>${n && n.jobRoute ? distStr(n.remainD) : '—'}</b><div class="track"><i style="width:${done}%"></i></div></div>
      <div class="end"><b>${esc(job.city)}</b><small>${esc(job.comp)}</small></div></div>
      <div class="kv"><div><small>Cargo</small><b>${esc(job.cargo || '—')}</b></div><div><small>Weight</small><b>${mass}</b></div>
      <div><small>Remains</small><b style="color:${left != null && left < 0 ? 'var(--red)' : 'inherit'}">${left == null ? '—' : left < 0 ? 'Late' : hmStr(left)}</b></div><div><small>Wear</small><b>${Math.round(job.damage * 100)}<span class="u">%</span></b></div>
      <div><small>In-game GPS</small><b>${t.gameNav && t.gameNav.dist > 0 ? distStr(t.gameNav.dist, true) : '—'}</b></div><div><small>TruckNav route</small><b>${n && n.jobRoute ? distStr(n.remainD) : '—'}</b></div><div><small>Payout</small><b>${S.game === 'ets2' ? '€' : '$'}${Number(job.income || 0).toLocaleString('en-US')}</b></div><div><small>Arrive (real)</small><b>${n && n.jobRoute ? clock(new Date(Date.now() + n.remainT * 1000)) : '—'}</b></div></div></div>`;
  } else jobCard = `<div class="tcard" id="jobcard"><div class="hd">Free roam ${icon('compass', 18)}</div><div class="empty"><b>Open road ahead</b>No active delivery. Pick up a contract from the freight market or enjoy the drive.</div></div>`;
  const w = tr.wear, parts = [['Engine', w.engine, 'cog'], ['Transmission', w.transmission, 'settings-2'], ['Cabin', w.cabin, 'truck'], ['Chassis', w.chassis, 'box'], ['Wheels', w.wheels, 'circle']];
  const dmg = `<div class="tcard"><div class="hd">Vehicle damage ${icon('hammer', 18)}</div>${parts.map(([name, v, ic]) => { const p = Math.round(v * 100), c = p > 30 ? 'var(--red)' : p > 10 ? 'var(--warn)' : 'var(--theme)'; return `<div class="dmg" title="${name}">${icon(ic, 20)}<div><small>${name}</small><div class="bar"><i style="width:${Math.max(2, p)}%;background:${c}"></i></div></div><b>${p}%</b></div>`; }).join('')}</div>`;
  grid.innerHTML = vehicle + `<div class="split">${speed}${rest}</div>` + jobCard + dmg;
}

// ============================================================ settings tab
const THEME_COLORS = ['#0ea674', '#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#ef4444', '#14b8a6', '#e5e5e5'];
const FONTS = { Jakarta: 'Jakarta', System: '-apple-system, system-ui', Rounded: 'ui-rounded, "SF Pro Rounded", system-ui', Serif: 'ui-serif, Georgia', Mono: 'ui-monospace, Menlo' };
let setView = 'main';
// ---- settings search (2.13.9): type what you want in plain English ("turn off lane lines", "make the voice quieter",
// "use kilometres"); every setting on every page is searched, the choices in its drop-down menus too
const SET_VIEWS = { appearance: 'Appearance', navigation: 'Navigation', general: 'General', features: 'Features' };
const SEARCH_STOP = new Set('a an the i my me to of for in on at and or is it be do does can how what where which want would like please make set change turn switch get show let use using with when while from this that some any so too more less off on up down way setting settings option options'.split(' '));
const SEARCH_SYN = { kilometres: 'km metric units', kilometers: 'km metric units', km: 'metric units', miles: 'imperial units mph', mph: 'imperial units', metric: 'units km', imperial: 'units miles',
  voice: 'speak spoken voice', talk: 'speak voice', speak: 'voice', quieter: 'volume voice', louder: 'volume voice', sound: 'voice volume chime', mute: 'voice volume',
  text: 'font size scale', dark: 'theme night', light: 'theme day', night: 'theme dark', colour: 'color', colours: 'color', font: 'font text', bigger: 'size scale', smaller: 'size scale', size: 'scale size',
  lanes: 'lane', lines: 'lane line', map: 'map', roads: 'road', '3d': '3d view', camera: '3d view zoom', zoom: 'zoom', north: 'north up', rotate: 'north up',
  fuel: 'fuel gas', gas: 'fuel', petrol: 'fuel', diesel: 'fuel', sleep: 'sleep rest', rest: 'sleep rest', tired: 'sleep', speeding: 'speed limit warning', speed: 'speed limit',
  language: 'language', translate: 'language', update: 'update', updates: 'update', buttons: 'button controls', wheel: 'button controls moza', joystick: 'button controls',
  arrow: 'arrow marker', truck: 'truck marker', icon: 'marker', traffic: 'traffic', trees: 'nature', buildings: 'buildings', time: 'time clock eta', clock: 'time', arrival: 'eta time' };
// letters of any language (2.14.5): accents are folded, so "reglages" finds "Réglages"; English endings are trimmed
const fold = (w) => String(w).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/ø/g, 'o');
const WORD_SPLIT = /[^\p{L}\p{N}]+/u;
const stem = (w) => fold(w).replace(/[^\p{L}\p{N}]/gu, '').replace(/(ing|ed|es|s)$/, '');
function settingsIndex() {
  const keep = setView, out = [];
  try {
    for (const v of Object.keys(SET_VIEWS)) {
      setView = v; const d = document.createElement('div'); renderSettings(d);
      d.querySelectorAll('.set-row').forEach((row) => {
        const tb = row.querySelector('.tx b'); if (!tb) return;
        const sec = row.closest('.set-sec'), h = sec && sec.querySelector('h3');
        const opts = [...row.querySelectorAll('option, .seg button')].map((o) => o.textContent.trim()).filter(Boolean);
        out.push({ view: v, title: tb.textContent.trim(), sub: (row.querySelector('.tx small') || {}).textContent || '', sec: h ? h.textContent.trim() : '', opts });
      });
    }
  } finally { setView = keep; }
  return out;
}
function searchSettings(query) {
  const words = fold(query).split(WORD_SPLIT).filter((w) => w && !SEARCH_STOP.has(w));
  if (!words.length) return [];
  const terms = words.map((w) => [stem(w), ...(SEARCH_SYN[w] || '').split(' ').filter(Boolean).map(stem)]);
  const has = (text, t) => text.split(WORD_SPLIT).some((x) => { const s = stem(x); return s && (s === t || (t.length >= 4 && s.startsWith(t)) || (s.length >= 4 && t.startsWith(s))); });
  return settingsIndex().map((r) => {
    // the English words and the ones on your screen (2.14.5): searching in your own language works too
    const tr = (x) => (window.I18N && x ? I18N.tr(x) : '');
    const T = fold(r.title + ' ' + tr(r.title)), U = fold([r.sub, r.sec, tr(r.sub), tr(r.sec)].join(' '));
    const opts = r.opts.map((o) => ({ o, f: fold(o + ' ' + tr(o)) }));
    let score = 0, opt = null, hit = 0;
    for (const alts of terms) {
      let best = 0;
      for (const t of alts) { const w = t === alts[0] ? 1 : 0.6; if (has(T, t)) best = Math.max(best, 3 * w); else if (has(U, t)) best = Math.max(best, 1 * w); else { const o = opts.find((x) => has(x.f, t)); if (o) { best = Math.max(best, 2 * w); opt = opt || o.o; } } }
      if (best) hit++; score += best;
    }
    return { ...r, score: score * (hit / terms.length), opt };
  }).filter((r) => r.score >= 1).sort((a, b) => b.score - a.score).slice(0, 12);
}
function showSettingsSearch() {
  const box = $('set-results'), main = $('set-main'); if (!box || !main) return;
  const q = (S.setQ || '').trim();
  main.classList.toggle('hidden', !!q);
  if (!q) { box.innerHTML = ''; return; }
  const res = searchSettings(q);
  box.innerHTML = res.length ? `<div class="set-sec"><h3>Results</h3><div class="set-group">${res.map((r, i) => `<button class="set-row nav-row" data-hit="${i}"><div class="tx"><b>${esc(r.title)}</b><small>${esc(SET_VIEWS[r.view])}${r.sec ? ' › ' + esc(r.sec) : ''}${r.opt ? ' · ' + esc(r.opt) : ''}</small></div>${icon('chevron-right', 18)}</button>`).join('')}</div></div>`
    : `<p class="note">No setting matches that. Try other words, like "voice", "lane lines" or "units".</p>`;
  box.querySelectorAll('[data-hit]').forEach((el) => (el.onclick = () => {
    const r = res[+el.dataset.hit]; setView = r.view; renderSettings(); $('settings').scrollTop = 0;
    const row = [...$('set-body').querySelectorAll('.set-row')].find((x) => { const t = x.querySelector('.tx b'); return t && t.textContent.trim() === r.title; });
    if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 2200); }
  }));
}
const zlText = (v, min, out) => (out ? (v <= 0 ? 'Off' : `At ${v}% zoom and further out`) : v <= min ? (min ? `From ${v}% zoom (the furthest out it can show)` : 'Always') : `From ${v}% zoom and closer`);
function renderSettings(target = null) {
  const b = target || $('set-body'), p = P(); // target (2.13.9): render a view into a spare element, for the settings search
  const tog = (key, obj = 'p') => `<button class="toggle${(obj === 'p' ? p : SET)[key] ? ' on' : ''}" data-tog="${obj}.${key}"></button>`;
  const seg = (key, opts, obj = 'p') => `<div class="seg">${opts.map(([v, l]) => `<button class="${(obj === 'p' ? p : SET)[key] === v ? 'on' : ''}" data-seg="${obj}.${key}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const color = (key) => `<input type="color" value="${p[key]}" data-col="${key}">`;
  const zl = (key, min, out) => `<span data-zl="${key}"${out ? ' data-out="1"' : ''}>${zlText(SET[key], min, out)}</span>`;
  const range = (key, min, max, step) => `<input type="range" min="${min}" max="${max}" step="${step}" value="${SET[key]}" data-rng="${key}">`;
  const row = (title, sub, ctl) => `<div class="set-row"><div class="tx"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>${ctl}</div>`;
  const pcRow = (key, title, sub) => {
    const pc = S.pc, on = !!(pc && pc[key]), ready = pc && (pc.watcher || key === 'gauges') && (key !== 'moza' || pc.mozaFound) && (key !== 'simhub' || pc.simhubFound);
    return row(title, pc ? sub : 'Loading…', `<button class="toggle${on ? ' on' : ''}${ready ? '' : ' off-dim'}" data-pc="${key}"></button>`);
  };
  const navRow = (view, ic, title, sub) => `<button class="set-row nav-row" data-view="${view}"><div style="display:flex;gap:12px;align-items:center">${icon(ic, 20)}<div class="tx"><b>${title}</b><small>${sub}</small></div></div>${icon('chevron-right', 18)}</button>`;
  if (!target) $('set-title').innerHTML = setView === 'main' ? 'Settings' : `<button class="back" id="set-back">${icon('arrow-left', 20)}</button>${{ appearance: 'Appearance', navigation: 'Navigation', general: 'General', features: 'Features', controls: 'Assign buttons' }[setView]}`;
  if (setView === 'main') {
    b.innerHTML = `<div class="set-search">${icon('search', 18)}<input id="set-q" type="search" autocomplete="off" placeholder="Search settings, like &quot;turn off lane lines&quot;" value="${esc(S.setQ || '')}"></div><div id="set-results"></div><div id="set-main"><div class="set-sec"><h3>${S.game ? S.game.toUpperCase() + ' profile' : 'Preferences'}</h3><div class="set-group">
      ${navRow('appearance', 'palette', 'Appearance', 'Themes & map styling')}${navRow('navigation', 'navigation', 'Navigation', 'Guidance, voice & time')}${navRow('general', 'settings-2', 'General', 'HUD, sizing & system')}${navRow('features', 'sliders-horizontal', 'Features', 'Planners, alerts, controls, updates')}</div></div>
      <div class="set-sec"><h3>About</h3><div class="set-group"><div class="set-row"><div class="tx"><b>TruckNav Pro</b><small>Unofficial. Inspired by TruckNav Sim by Rares Muntean (GPL-3.0). Map data built from your own game files.</small></div></div></div></div></div>`;
  } else if (setView === 'appearance') {
    b.innerHTML = `<div class="set-sec"><h3>Theme</h3><div class="set-group">
      ${row('Theme color', '', `<div class="swatches">${THEME_COLORS.map((c) => `<button class="sw${p.themeColor === c ? ' on' : ''}" style="background:${c}" data-theme-c="${c}"></button>`).join('')}</div>`)}
      ${row('Text theme', 'Panels and buttons (with Map style: My colors)', seg('textTheme', [['dark', 'Dark'], ['light', 'Light']]))}
      ${row('App font', '', `<select data-sel="fontFamily">${Object.keys(FONTS).map((f) => `<option${p.fontFamily === f ? ' selected' : ''}>${f}</option>`).join('')}</select>`)}</div></div>
      <div class="set-sec"><h3>Colors & map</h3><div class="set-group">
      ${row('Music app', 'Which player the music card starts on. It stays on that app; when several are open, switch with the buttons on the music card.', seg('musicApp', [['auto', 'Auto'], ['spotify', 'Spotify'], ['apple', 'Apple Music'], ['youtube', 'YouTube']], 's'))}
      ${row('Map style', 'Auto = dark from 8 PM to 6 AM game time. Panels follow it too.', seg('mapStyle', [['auto', 'Auto'], ['day', 'Light'], ['night', 'Dark'], ['custom', 'My colors']]))}
      ${row('3D map', 'Tilted view while driving', tog('view3d', 's'))}
      ${row('Background', 'Outside towns (My colors)', color('backgroundColor'))}${row('Land', 'Towns and areas', color('landColor'))}${row('Roads', '', color('roadColor'))}${row('Route', '', color('routeColor'))}
      ${row('Water & terrain', 'Real-world water, parks, forests and desert', tog('natureLayer'))}
      ${row('Detailed roads (beta)', 'Every lane, lane lines and the real road shapes when zoomed in. There are still issues at some junctions that are being worked on. Off: simple, smooth roads like the game\'s own map', tog('detailedRoads'))}
      ${row('Route in your lane', 'Up close, the route and the turn point sit in the lane to be in, like the turn lane at junctions', tog('laneRoute', 's'))}
      ${row('Traffic lights & stop signs', 'At intersections', tog('trafficIcons'))}
      ${row('Your truck', 'Paint color of the Kenworth in parking and hitch assist', color('truckPaint'))}
      ${row('Glow effect', 'Glow around the route', `<div style="display:flex;gap:10px;align-items:center">${color('glowColor')}${tog('glowEnabled')}</div>`)}</div></div>
      <div class="set-sec"><h3>Map details by zoom</h3><div class="set-group">
      ${row('Current map zoom', '100% is the closest the map goes, 0% shows the whole map', `<b class="zoom-now">${Math.round(zoomPct(S.view.mpp))}%</b>`)}
      ${row('Default zoom', 'The zoom the map starts at while driving and goes back to with Auto zoom or re-center. Auto zooms out as you go faster', `<select id="def-zoom"><option value="0">Auto</option>${[40, 50, 60, 70, 75, 80, 85, 90, 95, 100, 110, 120].map((z) => `<option value="${z}"${+SET.defZoom === z ? ' selected' : ''}>${z}%</option>`).join('')}</select>`)}
      ${row('Buildings', zl('zBuildings', 65), range('zBuildings', 65, 100, 1))}
      ${row('True road widths', 'Roads and shoulders as wide as in the game (maps updated with 2.11 or newer)', tog('trueWidths', 's'))}
      ${row('Smooth roads', 'Rounds off kinks and zigzags in roads and lane lines up close', tog('smoothRoads', 's'))}
      ${row('Seamless junctions', 'Crossroads as one surface with stop lines; ramps and splits merge into the road with lane lines that carry on', tog('junctionSurfaces', 's'))}
      ${row('Seamless road surfaces', 'Up close, all the asphalt round you is one shape, with edge lines that never break (maps updated with 2.13 or newer)', tog('roadSurfaces', 's'))}
      ${row('Bridges and overpasses', 'Draws bridges on top of the roads and water they cross, with an edge (maps updated with 2.12 or newer)', tog('bridges', 's'))}
      ${row('Lane lines', zl('zLanes', 65), range('zLanes', 65, 100, 1))}
      ${row('Traffic lights & stop signs', zl('zTraffic', 50), range('zTraffic', 50, 100, 1))}
      ${row('Gas, parking & service icons', zl('zPois', 0), range('zPois', 0, 100, 1))}
      ${row('Icon names', zl('zPoiNames', 0), range('zPoiNames', 0, 100, 1))}
      ${row('State lines', zl('zStates', 0, true), range('zStates', 0, 95, 1))}
      <button class="btn" id="reset-zoom" style="width:100%;margin-top:6px">Reset these to defaults</button></div></div>
      <div class="set-sec"><h3>Truck marker</h3><div class="set-group">
      ${row('Position marker', '', `<select data-sel="markerShape"><option value="truck"${p.markerShape !== 'arrow' ? ' selected' : ''}>Truck</option><option value="arrow"${p.markerShape === 'arrow' ? ' selected' : ''}>Arrow</option></select>`)}${row('Arrow', '', color('arrowColor'))}${row('Show disc', 'Circle behind the arrow', `<div style="display:flex;gap:10px;align-items:center">${color('discColor')}${tog('discEnabled')}</div>`)}
      ${row('Outer rim', '', `<div style="display:flex;gap:10px;align-items:center">${color('rimColor')}${tog('outerRimEnabled')}</div>`)}</div></div>
      <button class="btn" id="reset-look" style="width:100%">Reset to defaults</button>`;
  } else if (setView === 'navigation') {
    if (!S.screensAt || Date.now() - S.screensAt > 4000) { S.screensAt = Date.now(); fetch('/api/screens').then((r) => r.json()).then((j) => { S.screens = j; if (setView === 'navigation') renderSettings(); }).catch(() => {}); }
    const voices = ('speechSynthesis' in window ? speechSynthesis.getVoices() : []).filter((v) => new RegExp('^' + voiceLang(), 'i').test(v.lang));
    b.innerHTML = `<div class="set-sec"><h3>Guidance & time</h3><div class="set-group">
      ${row('Guided navigation', 'Turn card with next instruction', tog('turnNav'))}
      ${row('Voice navigation', 'Spoken directions', tog('voiceNav'))}
      ${row('Lane arrows for your road', 'The lane arrows show the lanes of the road you are on now, not only the ones at the junction', tog('laneNow', 's'))}
      ${row('Roundabout exits', 'At a roundabout: "take the 2nd exit" on the card and in the voice. Needs a map update (Setup, then Update)', tog('roundabouts', 's'))}
      ${row('Road directions', 'Says which way the road you turn onto goes: "turn right onto I-80 East"', tog('roadDir', 's'))}
      ${row('Say which lanes to use', 'Adds "use the right 2 lanes" to the directions where the lane arrows show it', tog('laneVoice', 's'))}
      ${row('Routes through company yards', 'From the trailer out to the road and from the gate to the drop-off, around the buildings (maps updated with 2.12.5 or newer)', tog('yardRoutes', 's'))}
      ${row('Wait for the trailer', 'At the pickup, no directions to the delivery until your trailer is hooked', tog('hookWait', 's'))}
      ${row('Finish the turn first', 'The next turn shows and is said only once you are through the one you are making', tog('turnHold', 's'))}
      ${row('Exit numbers', 'Say "Take exit 358 toward Fairview" using the signs in the game', tog('exitNumbers', 's'))}
      ${row('Learn my driving for ETAs', S.learned && S.learned.km > 5 ? `Learned from ${Math.round(imperial() ? S.learned.km / 1.609 : S.learned.km)} ${imperial() ? 'mi' : 'km'} of your driving` : 'Arrival times adjust to how fast you really drive on each kind of road', tog('learnEta', 's'))}
      ${SET.learnEta !== false && S.learned && S.learned.km > 0 ? row('Forget what was learned', 'Start learning your driving again', `<button class="btn" id="learn-reset">${icon('refresh-cw', 16)}Reset</button>`) : ''}
      ${row('Speak directions on', S.screens ? (speaksHere() ? 'This screen is talking' : 'Another screen is talking') : 'Only one screen talks when the app is open on more than one', `<select id="voice-screen"><option value="">The screen you used last</option>${(S.screens ? S.screens.screens : []).map((sc) => `<option value="${esc(sc.did)}"${S.screens.did === sc.did ? ' selected' : ''}>${esc(sc.label)}${sc.did === S.did ? ' · ' + esc(t('this screen')) : ''}</option>`).join('')}</select>`)}
      ${row('Voice', voices.length ? '' : 'Tap Start Navigation first to load voices', `<select data-sel="voiceName"><option value="">Default</option>${voices.map((v) => `<option${p.voiceName === v.name ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select>`)}
      ${row('Test voice', '', `<button class="btn" id="voice-test">${icon('play', 16)}Play</button>`)}
      ${row('Estimated time', 'Show ETAs in', seg('routeTime', [['real', 'Real'], ['game', 'Game']], 's'))}</div></div>
      <div class="set-sec"><h3>Regional & game</h3><div class="set-group">
      ${row('Units', '', seg('units', [['imperial', 'Imperial'], ['metric', 'Metric']]))}
      ${row('Routing', 'Default route mode', seg('routeMode', [['best', 'Best'], ['shortest', 'Shortest'], ['scenic', 'Scenic']]))}</div></div>
      <p class="note">Map expansions: TruckNav Pro builds its map from the game files on your PC, so the DLCs you own are included automatically. Re-run 2-build-map.bat after buying a new map DLC.</p>`;
  } else if (setView === 'features') {
    const u = window.Extras && Extras.update, unit = imperial() ? 'mph' : 'km/h';
    const updSub = !SET.updateCheck ? 'Off' : !u ? 'Checks GitHub for a newer version' : u.error ? `Couldn't check (${esc(u.error)})` : u.newer ? `Version ${esc(u.latest)} is out (you have ${esc(u.current)})` : `You have the newest version (${esc(u.current)})`;
    b.innerHTML = `<div class="set-sec"><h3>Assists</h3><div class="set-group">
      ${row('Hitch assist', 'Opens when you back up to a trailer, closes once you\'re hooked up', tog('hitchAssist', 's'))}
      ${row('Parking assist', 'Opens near the drop-off spot and shows how to back the trailer in', tog('parkAssist', 's'))}
      ${row('Wait for reverse', 'Hitch and parking assist open only once you put it in reverse inside the yard', tog('assistOnReverse', 's'))}
      ${row('Zoom to the yard', 'Pulling into a pickup or delivery, the map zooms so the whole yard and your trailer\'s flag fit', tog('yardZoom', 's'))}
      ${row('Close-up at the trailer or drop-off', 'Near the trailer you\'re picking up or the spot you\'re dropping at, the map zooms in to 120% on your truck and the flag', tog('spotZoom', 's'))}</div></div>
      <div class="set-sec"><h3>Trip planners</h3><div class="set-group">
      ${row('Fuel planner', 'Warns when you won\'t reach the destination and offers a fuel stop on the route', tog('fuelPlan', 's'))}
      ${row('Sleep planner', 'Warns when you need to sleep before you arrive and offers a truck stop you can reach', tog('sleepPlan', 's'))}</div></div>
      <div class="set-sec"><h3>Alerts</h3><div class="set-group">
      ${row('Weigh stations', 'A heads-up (and a spoken one with voice on) before a weigh station', tog('weighAlerts', 's'))}
      ${row('Speed warning', 'Speed turns red when you\'re over the limit by', tog('speedWarn', 's'))}
      ${SET.speedWarn ? row('Over by', `${SET.speedOver} ${unit}`, range('speedOver', 0, 15, 1)) + row('Chime', 'A short sound when you go over', tog('speedChime', 's')) : ''}
      <div class="set-row"><div class="tx"><small>Speed cameras: the game files TruckNav Pro reads don't say where cameras are, so there are no camera alerts.</small></div></div></div></div>
      <div class="set-sec"><h3>Controls</h3><div class="set-group">
      ${row('Button box, wheel & keys', 'Use buttons on your button box, wheel or keyboard for zoom, voice, music and more', tog('hwControls', 's'))}
      ${SET.hwControls ? navRow('controls', 'gamepad-2', 'Assign buttons', 'Press a button to give it a job') : ''}</div></div>
      ${S.sleepAny && S.sleepAny.installed ? `<div class="set-sec"><h3>Your plugins</h3><div class="set-group">
      ${row('SleepAnywhere', 'Rest anywhere while stopped: Ctrl + F8 in the game. A change applies the next time you start the game.', `<button class="toggle${S.sleepAny.on ? ' on' : ''}" id="sa-tog"></button>`)}</div></div>` : ''}
      <div class="set-sec"><h3>iPad & screen</h3><div class="set-group">
      ${row('Keep screen awake', 'Stops the iPad from dimming and locking while TruckNav Pro is open', tog('keepAwake', 's'))}
      <div class="set-row"><div class="tx"><small>For full screen on an iPad: in Safari tap Share → Add to Home Screen, then open TruckNav Pro from its icon.</small></div></div></div></div>
      <div class="set-sec"><h3>Updates & help</h3><div class="set-group">
      ${row('Tell me about updates', updSub, tog('updateCheck', 's'))}
      ${u && u.newer ? row('Get the update', 'Download the new zip, run TruckNav Pro Setup from it and click Update', `<button class="btn primary" id="upd-get">${icon('download', 16)}Download</button>`) : ''}
      ${row('Check now', '', `<button class="btn" id="upd-now">${icon('refresh-cw', 16)}Check</button>`)}
      ${row('Running version', (S.ver || S.serverVer) && (S.ver || S.serverVer) !== PAGE_VER ? 'The page and the server differ: close TruckNav Pro and start it again' : 'The app on this screen and the TruckNav Pro server on your PC', `<b>${esc(window.t('App {v}', { v: PAGE_VER }))} · ${esc(window.t('Server {v}', { v: S.ver || S.serverVer || '?' }))}</b>`)}
      ${row('Report button on the map', 'One tap saves the last 2 minutes of your drive, a picture and the log on your PC, to send with a problem', tog('reportBtn', 's'))}
      ${row('Copy diagnostics', 'Versions, status and the recent log, for a bug report', `<button class="btn" id="diag-btn">${icon('clipboard', 16)}Show</button>`)}
      ${row('Drive recorder', S.recorder ? (S.recorder.on ? (S.recorder.recording ? 'Recording this drive' : 'Saves your last 5 drives on the PC, so a problem can be played back exactly') : 'Off') : 'Saves your last 5 drives on the PC, so a problem can be played back exactly', `<button class="toggle${!S.recorder || S.recorder.on ? ' on' : ''}" id="rec-tog"></button>`)}
      ${row('Save map sample', 'The map around your truck (6 × 6 km) as one file, to send with a problem about roads, junctions or a route', `<a class="btn" href="/api/mapsample" download>${icon('download', 16)}Save</a>`)}
      ${row('Saved reports, drives and logs', 'Download them from the PC to attach to a bug report', `<button class="btn" id="saved-btn">${icon('download', 16)}Show</button>`)}</div></div>`;
    if (!S.recorderAt || Date.now() - S.recorderAt > 5000) { S.recorderAt = Date.now(); fetch('/api/recorder').then((r) => r.json()).then((j) => { S.recorder = j; if (setView === 'features') renderSettings(); }).catch(() => {}); }
  } else if (setView === 'controls') {
    const c = S.controls;
    if (!c) { b.innerHTML = '<p class="note">Loading…</p>'; fetch('/api/controls').then((r) => r.json()).then((j) => { S.controls = j; if (setView === 'controls') renderSettings(); }).catch(() => {}); }
    else {
      const rowsFor = (ids) => ids.map((a) => { const list = (c.binds[a] || []); return row(ACTION_NAMES[a] || a, list.length ? list.map((x) => esc(x.label)).join(' · ') : 'Not assigned',
        `<div style="display:flex;gap:8px">${list.length ? `<button class="btn" data-clr="${a}" title="Remove">${icon('x', 16)}</button>` : ''}<button class="btn${S.learnAct === a ? ' primary' : ''}" data-learn="${a}">${S.learnAct === a ? 'Press a button…' : 'Assign'}</button></div>`); }).join('');
      b.innerHTML = `${!c.available ? '<p class="note">Button controls need TruckNav Pro running on Windows.</p>' : ''}
        <p class="note">Tap Assign, then press the button (or key) within 10 seconds. It works while the game is in front.</p>
        <p class="note">${c.devices.length ? `<span>Controllers found:</span> <span data-noi18n>${esc(c.devices.join(', '))}</span>` : 'No controllers found yet. Plug one in and give it a few seconds.'}</p>
        ${c.many && c.many.length ? `<p class="note">${esc(t('Only the first 32 buttons of a controller can be read. Higher buttons on {names} won\'t work yet.', { names: c.many.join(', ') }))}</p>` : ''}
        <div class="set-sec"><h3>Map</h3><div class="set-group">${rowsFor(['zoom_in', 'zoom_out', 'auto_zoom', 'follow', 'overview', 'view3d', 'north_up'])}</div></div>
        <div class="set-sec"><h3>Voice</h3><div class="set-group">${rowsFor(['voice', 'repeat'])}</div></div>
        <div class="set-sec"><h3>Screens</h3><div class="set-group">${rowsFor(['scr_dash', 'scr_map', 'scr_gauges', 'scr_music', 'scr_job', 'scr_log', 'report'])}</div></div>
        <div class="set-sec"><h3>Music</h3><div class="set-group">${rowsFor(['music_play', 'music_next', 'music_prev'])}</div></div>
        <p class="note">A button does one job: assigning it again moves it. Keyboard keys only work for the keys you assign; TruckNav Pro doesn't watch other typing.</p>`;
    }
  } else if (setView === 'general') {
    b.innerHTML = `<div class="set-sec"><h3>HUD & sizing</h3><div class="set-group">
      ${row('Driving HUD', 'Speed and speed limit on the map', tog('drivingHud', 's'))}
      ${row('UI scale', `${SET.uiScale}%`, range('uiScale', 80, 130, 5))}
      ${row('HUD buttons', `${SET.hudSize}px`, range('hudSize', 40, 64, 2))}
      ${row('Truck marker', `${SET.markerSize}px`, range('markerSize', 28, 64, 2))}
      ${row('Compact trip', `${SET.tripFont}px`, range('tripFont', 14, 26, 1))}
      ${row('Map labels', SET.labelScale ? `+${SET.labelScale}` : 'Normal', range('labelScale', 0, 6, 1))}</div></div>
      <div class="set-sec"><h3>Language</h3><div class="set-group">
      ${row('Language', SET.lang ? '' : 'Same as TruckNav Pro Setup / your device', `<select id="lang-sel"><option value="" data-noi18n>${esc(window.I18N ? window.t('Automatic · {lang}', { lang: I18N.LANGS[I18N.installed || I18N.browser || 'en'] }) : 'Automatic')}</option>${Object.entries(window.I18N ? I18N.LANGS : { en: 'English' }).map(([k, v]) => `<option value="${k}" data-noi18n${SET.lang === k ? ' selected' : ''}>${v}</option>`).join('')}</select>`)}</div></div>
      <div class="set-sec"><h3>System</h3><div class="set-group">
      ${row('Screen layout', 'Dashboard = map on the left, music and job on the right (like CarPlay)', seg('layout', [['auto', 'Auto'], ['dash', 'Dashboard'], ['classic', 'Map only']], 's'))}
      ${row('North up', 'Off = map turns with your truck', tog('northUp', 's'))}
      ${row('In-game route', gpsStatusText(), '')}
      ${row('Reset everything', 'All settings for both games', `<button class="btn" id="reset-all">Reset</button>`)}</div></div>
      <div class="set-sec"><h3>Gauge cluster</h3><div class="set-group">
      ${row('Full-screen gauges', 'An instrument panel for the PC\'s second screen, like one in your dash', `<button class="btn" data-gauges-open>Open</button>`)}
      ${pcRow('gauges', 'Open them with the game', 'Opens when ATS/ETS2 starts and closes after you quit')}</div></div>
      <div class="set-sec"><h3>With the game (on the PC)</h3><div class="set-group">
      ${pcRow('trucknav', 'Start TruckNav Pro', 'Starts when ATS/ETS2 starts, stops after you quit')}
      ${pcRow('moza', 'Start MOZA Pit House', 'Opens Pit House with the game and closes it after')}
      ${pcRow('simhub', 'Start SimHub', 'Opens SimHub with the game and closes it after (if it opened it)')}
      ${S.pc && !S.pc.watcher ? `<div class="set-row"><div class="tx"><small>To use these, run <b>enable-autostart.bat</b>, <b>enable-moza.bat</b> or <b>enable-simhub.bat</b> on the PC once (Windows asks for permission there). After that you can switch them here.</small></div></div>` : ''}</div></div>`;
  }
  // wiring
  if (target) return;
  const bk = $('set-back'); if (bk) bk.onclick = () => { setView = 'main'; renderSettings(); };
  const q = $('set-q'); if (q) { q.oninput = () => { S.setQ = q.value; showSettingsSearch(); }; if (S.setQ) showSettingsSearch(); }
  // SleepAnywhere (your own copy, 2.13.8): on/off for the next game start; Windows may ask for permission on the PC
  if (setView === 'features' && !S.sleepAnyAt) { S.sleepAnyAt = 1; fetch('/api/sleepanywhere').then((r) => r.json()).then((j) => { const was = JSON.stringify(S.sleepAny); S.sleepAny = j; if (setView === 'features' && JSON.stringify(j) !== was) renderSettings(); }).catch(() => {}).finally(() => setTimeout(() => (S.sleepAnyAt = 0), 5000)); }
  const sat = $('sa-tog'); if (sat) sat.onclick = async () => {
    sat.disabled = true; const on = !(S.sleepAny && S.sleepAny.on); toast(t('Switching… Windows may ask for permission on the PC'));
    try { const r = await fetch('/api/sleepanywhere', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) }); S.sleepAny = await r.json(); toast(S.sleepAny.ok ? t(on ? 'SleepAnywhere on from the next game start' : 'SleepAnywhere off from the next game start') : t('Not switched: permission was not given on the PC')); } catch {}
    renderSettings();
  };
  const un = $('upd-now'); if (un) un.onclick = async () => { un.disabled = true; await Extras.checkUpdate(true); renderSettings(); };
  const db = $('diag-btn'); if (db) db.onclick = () => Extras.diagnostics();
  const rt = $('rec-tog'); if (rt) rt.onclick = async () => { const on = !(S.recorder ? S.recorder.on : true); try { S.recorder = await (await fetch('/api/recorder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) })).json(); } catch {} renderSettings(); };
  const sb = $('saved-btn'); if (sb) sb.onclick = () => Extras.savedFiles();
  const lr = $('learn-reset'); if (lr) lr.onclick = async () => { try { await fetch('/api/learned', { method: 'DELETE' }); } catch {} S.learned = null; toast(t('Cleared')); renderSettings(); };
  const ls = $('lang-sel'); if (ls) ls.onchange = () => { SET.lang = ls.value; save(); setTimeout(() => location.reload(), 150); };
  b.querySelectorAll('[data-learn]').forEach((el) => (el.onclick = async () => {
    const a = el.dataset.learn; S.learnAct = a; renderSettings();
    try { const r = await fetch('/api/controls/learn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: a }) }); const j = await r.json(); if (j.state) S.controls = j.state; toast(j.ok ? `${ACTION_NAMES[a]}: ${j.label}` : (j.error || 'Nothing assigned')); } catch {}
    S.learnAct = null; renderSettings();
  }));
  b.querySelectorAll('[data-clr]').forEach((el) => (el.onclick = async () => { try { const r = await fetch('/api/controls/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: el.dataset.clr }) }); S.controls = await r.json(); } catch {} renderSettings(); }));
  b.querySelectorAll('[data-view]').forEach((el) => (el.onclick = () => { setView = el.dataset.view; if (setView === 'controls') S.controls = null; renderSettings(); $('settings').scrollTop = 0; }));
  b.querySelectorAll('[data-tog]').forEach((el) => (el.onclick = async () => { const [o, k] = el.dataset.tog.split('.'); const tgt = o === 'p' ? P() : SET; tgt[k] = !tgt[k]; save(); if (k === 'keepAwake' && window.Extras) Extras.awakeSync(); if (k === 'updateCheck' && window.Extras && SET.updateCheck) await Extras.checkUpdate(false); if (k === 'hwControls') post('/api/controls', { on: SET.hwControls }); if (k === 'yardRoutes') post('/api/yards', { on: SET.yardRoutes !== false }); if (k === 'trueWidths' || k === 'smoothRoads' || k === 'roadSurfaces' || k === 'detailedRoads') { S.tiles.clear(); S.dirty = true; } if (k === 'laneRoute') S.dirty = true; renderSettings(); }));
  b.querySelectorAll('[data-seg]').forEach((el) => (el.onclick = () => {
    const [o, k] = el.dataset.seg.split('.'); (o === 'p' ? P() : SET)[k] = el.dataset.v; save(); renderSettings();
    if (k === 'layout' && window.CP) CP.relayout();
    if (k === 'routeMode') post('/api/mode', { mode: el.dataset.v });
  }));
  b.querySelectorAll('[data-col]').forEach((el) => (el.oninput = () => { P()[el.dataset.col] = el.value; save(); }));
  b.querySelectorAll('[data-sel]').forEach((el) => (el.onchange = () => { P()[el.dataset.sel] = el.value; save(); }));
  const vs = $('voice-screen'); if (vs) vs.onchange = async () => { try { S.screens = await (await fetch('/api/screens', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ did: vs.value || null }) })).json(); S.voiceCid = S.screens.voice; } catch {} renderSettings(); };
  b.querySelectorAll('[data-rng]').forEach((el) => {
    el.oninput = () => { SET[el.dataset.rng] = +el.value; save(); const l = b.querySelector(`[data-zl="${el.dataset.rng}"]`); if (l) l.textContent = zlText(+el.value, +el.min, !!l.dataset.out); S.dirty = true; };
    el.onchange = () => renderSettings();
  });
  const dz = $('def-zoom'); if (dz) dz.onchange = () => { SET.defZoom = +dz.value || 0; save(); S.zoomHold = null; S.userZoom = 0; updateDrive(); S.dirty = true; };
  const rz = $('reset-zoom'); if (rz) rz.onclick = () => { for (const k of ['zLanes', 'zTraffic', 'zPois', 'zPoiNames', 'zBuildings', 'zStates']) SET[k] = DEFAULTS[k]; save(); renderSettings(); };
  b.querySelectorAll('[data-theme-c]').forEach((el) => (el.onclick = () => { const c = el.dataset.themeC; Object.assign(P(), { themeColor: c, routeColor: c, arrowColor: c, glowColor: c }); save(); renderSettings(); }));
  const rl = $('reset-look'); if (rl) rl.onclick = () => { const u = P().units; SET.profiles[S.game || 'ats'] = { ...DEFAULT_PROFILE, units: u }; save(); renderSettings(); };
  b.querySelectorAll('[data-pc]').forEach((el) => (el.onclick = async () => {
    const k = el.dataset.pc;
    try {
      const r = await fetch('/api/pc', { method: 'POST', body: JSON.stringify({ [k]: !(S.pc && S.pc[k]) }) }); const j = await r.json();
      if (!r.ok) { toast(j.error || 'Could not change that', 5000); return; }
      S.pc = j; renderSettings();
    } catch { toast('PC not reachable'); }
  }));
  if (setView === 'general' && !S.pcLoading) { S.pcLoading = true; fetch('/api/pc').then((r) => r.json()).then((j) => { const first = !S.pc; S.pc = j; if (first && setView === 'general') renderSettings(); }).catch(() => {}).finally(() => { setTimeout(() => (S.pcLoading = false), 3000); }); }
  const ra = $('reset-all'); if (ra) ra.onclick = () => { SET = structuredClone(DEFAULTS); save(); renderSettings(); };
  const ug = $('upd-get'); if (ug) ug.onclick = () => Extras.getUpdate('zip');
  const vt = $('voice-test'); if (vt) vt.onclick = () => { voiceReady = true; say(`In half a mile, take the exit on the right`, true, true); };
}

function applySettings() {
  const p = P(), r = document.documentElement.style;
  if (S.lastMusicApp !== undefined && SET.musicApp !== S.lastMusicApp) SET.musicPick = null; // Settings choice replaces a button pick
  S.lastMusicApp = SET.musicApp;
  if ((SET.musicPick || SET.musicApp || 'auto') !== S.sentMusicApp) { S.sentMusicApp = SET.musicPick || SET.musicApp || 'auto'; fetch('/api/media/source', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ src: S.sentMusicApp }) }).catch(() => { S.sentMusicApp = null; }); }
  r.setProperty('--theme', p.themeColor);
  r.setProperty('--scale', SET.uiScale / 100);
  r.setProperty('--hud', `${SET.hudSize}px`);
  r.setProperty('--trip-font', `${SET.tripFont}px`);
  r.setProperty('--font', `${FONTS[p.fontFamily] || FONTS.Jakarta}, -apple-system, system-ui, sans-serif`);
  const light = uiLight(); S.uiLight = light;
  document.body.classList.toggle('light', light);
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = light ? '#f2f2f2' : '#232323';
  S.dirty = true;
  if (S.t) updateDrive();
}

// ============================================================ tabs, search, toast
function setTab(tab) {
  S.tab = tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  $('trip').classList.toggle('hidden', tab !== 'trip');
  $('settings').classList.toggle('hidden', tab !== 'settings');
  $('drive').classList.toggle('hidden', tab !== 'drive');
  if (tab === 'trip') renderTrip();
  if (tab === 'settings') { setView = 'main'; renderSettings(); }
  updateDrive();
}
document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => setTab(t.dataset.tab)));

let searchAsStop = false, searchTimer = 0;
function openSearch(asStop = false) { searchAsStop = asStop; $('search').classList.remove('hidden'); $('s-input').value = ''; $('s-input').placeholder = asStop ? 'Add a stop: city, company, gas…' : 'City, company, gas, parking…'; runSearch(''); setTimeout(() => $('s-input').focus(), 60); }
function closeSearch() { $('search').classList.add('hidden'); $('s-input').blur(); }
$('searchbar').onclick = () => openSearch(false);
$('s-close').onclick = closeSearch;
$('s-input').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => runSearch($('s-input').value), 150); };
async function runSearch(q) {
  let res = [];
  try { res = await (await fetch(`/api/search?q=${encodeURIComponent(q)}`)).json(); } catch { $('s-results').innerHTML = `<div class="empty">PC not reachable</div>`; return; }
  const extra = [];
  if (!q && S.t && S.t.job && !searchAsStop) extra.push({ kind: 'job', title: S.t.job.comp, sub: `Job delivery · ${S.t.job.city}` });
  if (!q) extra.push({ kind: 'nearest', key: 'gas', title: 'Nearest gas station', sub: 'By driving time' }, { kind: 'nearest', key: 'parking', title: 'Nearest parking rest', sub: 'By driving time' }, { kind: 'nearest', key: 'service', title: 'Nearest service area', sub: 'By driving time' });
  const list = [...extra, ...res];
  const ico = (r) => ({ city: 'map-pin', company: 'warehouse', job: 'box', nearest: r.key === 'gas' ? 'fuel' : r.key === 'parking' ? 'square-parking' : 'wrench' }[r.kind] || 'map-pin');
  if (!list.length) { $('s-results').innerHTML = `<div class="empty">No matches. Try a city or company name.</div>`; return; }
  $('s-results').innerHTML = list.map((r, i) => `<div class="res"><div class="ico">${icon(ico(r), 20)}</div><div class="tx"><b>${esc(r.title)}</b><small>${esc(r.sub || '')}${r.dist != null ? ' · ' + distStr(r.dist) : ''}</small></div><div class="acts">${S.route && r.kind !== 'job' ? `<button class="btn" data-stop="${i}">${icon('plus', 16)}Stop</button>` : ''}${searchAsStop && S.route ? '' : `<button class="btn primary" data-go="${i}">Go</button>`}</div></div>`).join('');
  const target = (r) => (r.kind === 'job' ? { kind: 'job' } : { kind: r.kind, key: r.key });
  $('s-results').querySelectorAll('[data-go]').forEach((b) => (b.onclick = async () => { if (await post('/api/route', target(list[+b.dataset.go]))) { closeSearch(); closeSheet(); } }));
  $('s-results').querySelectorAll('[data-stop]').forEach((b) => (b.onclick = async () => { if (await post('/api/stops', { op: 'add', target: target(list[+b.dataset.stop]) })) { closeSearch(); toast('Stop added'); openSheet('stops'); } }));
}
let toastT = 0;
// the next stop's bar is wide: on a narrow map (an iPad with panels) it lay over the speed and the warnings beside it.
// Whatever it would cover moves up above it (2.19.0)
function liftOver(bar) {
  const b = bar && bar.getBoundingClientRect();
  for (const [id, v] of [['speedwrap', '--lift-l'], ['warnings', '--lift-r']]) {
    const el = $(id), r = el.getBoundingClientRect(), hit = b && b.width && r.width && r.left < b.right + 6 && r.right > b.left - 6, now = parseFloat(document.body.style.getPropertyValue(v)) || 0;
    const need = hit ? Math.max(0, Math.round(r.bottom + now - b.top + 8)) : 0; if (need !== now) { if (need) document.body.style.setProperty(v, `${need}px`); else document.body.style.removeProperty(v); }
  }
  { // a tall stack of warnings steps to the left of the map buttons instead of lying on them
    const w = $('warnings'), r = w.getBoundingClientRect(), h = $('hud').getBoundingClientRect(); const on = r.height > 0 && r.top < h.bottom + 6, s = $('speedwrap').getBoundingClientRect(); w.classList.toggle('aside', on);
    const room = on && s.width && r.bottom > s.top && r.top < s.bottom ? Math.max(170, Math.floor(h.left - s.right - 20)) : 0, v = room ? `${room}px` : ''; if (w.style.maxWidth !== v) w.style.maxWidth = v; } // and beside the speed, not over it
}
function toast(msg, ms = 2500) { $('toast').textContent = msg; $('toast').classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.add('hidden'), ms); }
let statusOn = false;
function showStatus(t, s) { $('status-t').textContent = t; $('status-s').textContent = s || ''; $('status').classList.toggle('hidden', S.tab !== 'drive'); statusOn = true; }
function hideStatus() { if (statusOn) { $('status').classList.add('hidden'); statusOn = false; } }

// ============================================================ map data / tiles
async function loadGame(game) {
  S.tiles.clear();
  try {
    const meta = await (await fetch(`/api/meta?game=${game}`)).json();
    S.meta = meta; S.tileSet = meta.levels.map((l) => new Set(l.tiles)); S.cities = (meta.cities || []).sort((a, b) => b.pop - a.pop);
    S.dry = null; fetch(`/dry/${game}.json`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (!d || S.game !== game) return; const q = new Path2D(); for (const e of d.p) { let x = 0, y = 0; for (let i = 0; i < e.length; i += 2) { x += e[i]; y += e[i + 1]; if (i) q.lineTo(x, y); else q.moveTo(x, y); } q.closePath(); } S.dry = q; S.dirty = true; }).catch(() => {}); // land under towns (2.17.0)
    if (!S.rules) fetch('/markings.json').then((r) => (r.ok ? r.json() : null)).then((d) => { S.rules = d; S.dirty = true; }).catch(() => {}); // each country's rules for painted lines
    S.nature = null; fetch(`/nature/${game}/index.json`).then((r) => (r.ok ? r.json() : null)).then((n) => { if (n && S.game === game) { S.nature = { levels: n.levels, sets: n.levels.map((l) => new Set(l.tiles)) }; S.dirty = true; } }).catch(() => {});
    if (!S.truck.at) { S.view.cx = (meta.bounds.minX + meta.bounds.maxX) / 2; S.view.cy = (meta.bounds.minY + meta.bounds.maxY) / 2; S.view.mpp = 300; }
  } catch (e) { console.error(e); }
  S.dirty = true;
}
// Up close, roads are drawn smooth: the map gives each road as straight pieces with positions rounded to 0.5 m, which
// shows as kinks and zigzags at high zoom. Each road is re-traced through evenly spaced points and gently averaged
// (about 6 m either side). Both ends stay exactly where they were, so roads still meet each other.
const SMOOTH_STEP = 2, SMOOTH_R = 3, SMOOTH_KEEP = 0.03;
function smoothLine(pts) {
  const n = pts.length / 2; if (n < 2) return pts;
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
  const L = cum[n - 1]; if (L < 2 * SMOOTH_STEP) return pts;
  const m = Math.ceil(L / SMOOTH_STEP), x = new Float64Array(m + 1), y = new Float64Array(m + 1);
  for (let j = 0, i = 0; j <= m; j++) {
    const s = (L * j) / m; while (i < n - 2 && cum[i + 1] < s) i++;
    const seg = cum[i + 1] - cum[i], t = seg ? Math.min(1, (s - cum[i]) / seg) : 0;
    x[j] = pts[2 * i] + (pts[2 * i + 2] - pts[2 * i]) * t; y[j] = pts[2 * i + 1] + (pts[2 * i + 3] - pts[2 * i + 1]) * t;
  }
  for (let pass = 0; pass < 2; pass++) {
    const sx = x.slice(), sy = y.slice();
    for (let j = 1; j < m; j++) {
      const r = Math.min(SMOOTH_R, j, m - j); let ax = 0, ay = 0;
      for (let q = -r; q <= r; q++) { ax += sx[j + q]; ay += sy[j + q]; }
      x[j] = ax / (2 * r + 1); y[j] = ay / (2 * r + 1);
    }
  }
  // drop points that sit on a straight stretch (keeps long straight roads cheap to draw)
  const keep = new Uint8Array(m + 1); keep[0] = keep[m] = 1;
  const stack = [[0, m]], t2 = SMOOTH_KEEP * SMOOTH_KEEP;
  while (stack.length) {
    const [a, b] = stack.pop(), dx = x[b] - x[a], dy = y[b] - y[a], LL = dx * dx + dy * dy;
    let best = -1, bi = -1;
    for (let j = a + 1; j < b; j++) {
      const t = LL ? Math.max(0, Math.min(1, ((x[j] - x[a]) * dx + (y[j] - y[a]) * dy) / LL)) : 0;
      const ex = x[a] + t * dx - x[j], ey = y[a] + t * dy - y[j], d = ex * ex + ey * ey;
      if (d > best) { best = d; bi = j; }
    }
    if (best > t2) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  const out = []; for (let j = 0; j <= m; j++) if (keep[j]) out.push(x[j], y[j]);
  return Float32Array.from(out);
}
// Is a building footprint (tile coordinates) standing on a road? Its middle on the road surface, or half its corners
// (pulled in a little) on it. Roads as drawn: lanes plus shoulders; junction lanes and bridges too (2.12.7).
function roadCover(detail, curveList, bridges) {
  const G = 24, grid = new Map(), add = (p, l, r) => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x0 = Math.floor((Math.min(p[i], p[i + 2]) - r) / G), x1 = Math.floor((Math.max(p[i], p[i + 2]) + r) / G), y0 = Math.floor((Math.min(p[i + 1], p[i + 3]) - r) / G), y1 = Math.floor((Math.max(p[i + 1], p[i + 3]) + r) / G);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 100) continue;
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) { const k = gx * 65536 + gy; let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(p, i, l, r); }
    }
  };
  const side = (d) => { const n = d.left + d.right; if (d.left && d.right) return [d.left * LANE_W + (d.off || 0) / 2 + d.sl, d.right * LANE_W + (d.off || 0) / 2 + d.sr]; const h = (Math.max(1, n) * LANE_W) / 2; return [h + d.sl, h + d.sr]; };
  for (const d of detail) { const [l, r] = side(d); add(d.pts, l, r); }
  for (const p of curveList) add(p, LANE_W / 2 + 0.5, LANE_W / 2 + 0.5);
  for (const b of bridges) for (const d of b.lt.detail) { const [l, r] = side(d); add(d.pts, l, r); }
  const on = (x, y) => {
    const a = grid.get(Math.floor(x / G) * 65536 + Math.floor(y / G)); if (!a) return false;
    for (let q = 0; q < a.length; q += 4) {
      const p = a[q], i = a[q + 1], dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L2 = dx * dx + dy * dy; if (!L2) continue;
      const u = ((x - p[i]) * dx + (y - p[i + 1]) * dy) / L2; if (u < 0 || u > 1) continue;
      const L = Math.sqrt(L2), lat = ((x - p[i]) * -dy + (y - p[i + 1]) * dx) / L; // + = right of the road's direction
      if (lat >= -a[q + 2] && lat <= a[q + 3]) return true;
    }
    return false;
  };
  return (pts) => {
    const n = pts.length / 2; if (!grid.size || n < 3) return false;
    let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += pts[2 * i]; cy += pts[2 * i + 1]; } cx /= n; cy /= n;
    if (on(cx, cy)) return true;
    let hits = 0; for (let i = 0; i < n; i++) if (on(cx + (pts[2 * i] - cx) * 0.8, cy + (pts[2 * i + 1] - cy) * 0.8)) hits++;
    return hits * 2 >= n;
  };
}
const lineLen = (p) => { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; };
// Junction surfaces (2.12.15), Apple Maps style: the lane curves of one crossroads (the ones with stop signs or lights,
// drawn without lane lines) make one flat piece of asphalt, their outline with the corners rounded by the turn lanes,
// instead of a bundle of separate lanes with dark gaps between them. A white curb runs round it, and each way in gets
// a stop line. Ramps, merges and roundabouts keep their lanes. Works on the curves of one tile, in its coordinates.
function junctionSurfaces(list, marks, detail = []) {
  const n = list.length; if (!n) return null;
  const bb = list.map((p) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < y0) y0 = p[i + 1]; if (p[i + 1] > y1) y1 = p[i + 1]; } return [x0, y0, x1, y1]; });
  const par = Array.from({ length: n }, (_, i) => i), root = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  const touch = (a, b) => { for (let i = 0; i < a.length; i += 2) for (let j = 0; j < b.length; j += 2) { const dx = a[i] - b[j], dy = a[i + 1] - b[j + 1]; if (dx * dx + dy * dy < 4) return true; } return false; };
  const order = list.map((_, i) => i).sort((a, b) => bb[a][0] - bb[b][0]); // sweep along x
  for (let u = 0; u < n; u++) { const a = order[u]; for (let v = u + 1; v < n; v++) { const b = order[v]; if (bb[b][0] > bb[a][2] + 2) break; if (bb[b][1] > bb[a][3] + 2 || bb[a][1] > bb[b][3] + 2) continue; if (marks[a] === marks[b] && root(a) !== root(b) && touch(list[a], list[b])) par[root(a)] = root(b); } } // a crossroads' lanes, not the ramp next to it
  const groups = new Map(); for (let i = 0; i < n; i++) { const r = root(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); }
  const fill = new Path2D(), curb = new Path2D(), stops = new Path2D(), H = LANE_W / 2 + 0.4, used = new Set(); let any = false;
  // the ends of the roads in this tile, with where their white edge lines run (m right of the road line), so each
  // junction narrows to meet the road it joins exactly: its curb carries on from the road's edge line
  const rends = [];
  for (const d of detail) {
    const p = d.pts, n2 = p.length; if (n2 < 4) continue;
    const lo = d.left && d.right ? -d.left * LANE_W - (d.off || 0) / 2 + 0.4 : (d.right > 0 ? -Math.max(1, d.right) * LANE_W / 2 + 0.4 : -Math.max(1, d.left) * LANE_W / 2 + 0.4);
    const hi = d.left && d.right ? d.right * LANE_W + (d.off || 0) / 2 - 0.4 : (d.right > 0 ? Math.max(1, d.right) * LANE_W / 2 - 0.4 : Math.max(1, d.left) * LANE_W / 2 - 0.4);
    for (const [i, j] of [[0, 2], [n2 - 2, n2 - 4]]) { const dx = p[i] - p[j], dy = p[i + 1] - p[j + 1], L = Math.hypot(dx, dy) || 1; rends.push({ x: p[i], y: p[i + 1], dx: (i === 0 ? -dx : dx) / L, dy: (i === 0 ? -dy : dy) / L, lo, hi }); }
  }
  const clampToRoad = (q, bx, by, m) => { // a mouth point: keep it within the joining road's edge lines
    let best = null, bd = 144;
    for (const r of rends) { const d2 = (r.x - bx) ** 2 + (r.y - by) ** 2; if (d2 < bd && Math.abs(r.dx * m[0] + r.dy * m[1]) > 0.8) { bd = d2; best = r; } }
    if (!best) return q;
    const nx = -best.dy, ny = best.dx, t = (q[0] - best.x) * nx + (q[1] - best.y) * ny, c = Math.max(best.lo - 0.2, Math.min(best.hi + 0.2, t));
    return [q[0] - nx * (t - c), q[1] - ny * (t - c), q[2]];
  };
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (const ids of groups.values()) {
    if (ids.length < 3 || ids.some((i) => marks[i])) continue; // ramps, merges, roundabouts: their lanes as drawn
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const i of ids) { x0 = Math.min(x0, bb[i][0]); y0 = Math.min(y0, bb[i][1]); x1 = Math.max(x1, bb[i][2]); y1 = Math.max(y1, bb[i][3]); }
    if (x1 - x0 > 110 || y1 - y0 > 110) continue; // a long chain of pieces, not one crossroads
    // the outline: every lane's edges, wrapped (convex hull)
    // where lanes come in or go out (a curve's start that no other curve leads into, or its end that leads nowhere on)
    const ends = [], starts = [];
    for (const i of ids) { const p = list[i]; starts.push([p[0], p[1]]); ends.push([p[p.length - 2], p[p.length - 1]]); }
    const at = (arr, x, y) => arr.some((q) => (q[0] - x) ** 2 + (q[1] - y) ** 2 < 1);
    const P = [];
    for (const i of ids) {
      const p = list[i], last = p.length - 2, mouthS = !at(ends, p[0], p[1]), mouthE = !at(starts, p[last], p[last + 1]);
      for (let k = 0; k < p.length; k += 2) {
        const a = Math.max(0, k - 2), b = Math.min(last, k + 2), dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], L = Math.hypot(dx, dy) || 1, nx = -dy / L * H, ny = dx / L * H;
        const m = (k === 0 && mouthS) || (k === last && mouthE) ? [dx / L, dy / L] : null; // a mouth point, with the lane's direction
        const q1 = [p[k] + nx, p[k + 1] + ny, m], q2 = [p[k] - nx, p[k + 1] - ny, m];
        if (m) P.push(clampToRoad(q1, p[k], p[k + 1], m), clampToRoad(q2, p[k], p[k + 1], m)); else P.push(q1, q2);
      }
    }
    P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const lo = [], hi = [];
    for (const q of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let k = P.length - 1; k >= 0; k--) { const q = P[k]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
    const hull = lo.slice(0, -1).concat(hi.slice(0, -1)); if (hull.length < 3) continue;
    fill.moveTo(hull[0][0], hull[0][1]); for (let k = 1; k < hull.length; k++) fill.lineTo(hull[k][0], hull[k][1]); fill.closePath(); any = true;
    for (const i of ids) used.add(i);
    // the curb: the outline except across the mouths, where the roads come in (an edge between two mouth points running
    // across the lanes)
    for (let k = 0; k < hull.length; k++) {
      const A = hull[k], B = hull[(k + 1) % hull.length], ex = B[0] - A[0], ey = B[1] - A[1], EL = Math.hypot(ex, ey) || 1;
      const across = (m) => m && Math.abs((ex * m[0] + ey * m[1]) / EL) < 0.35;
      if (across(A[2]) && across(B[2])) continue;
      curb.moveTo(A[0], A[1]); curb.lineTo(B[0], B[1]);
    }
    // stop lines: the lanes coming in at the same place and going the same way, a line across them just inside the junction
    const ins = ids.filter((i) => !at(ends, list[i][0], list[i][1])).map((i) => { const p = list[i], m = Math.min(p.length - 2, 6), dx = p[m] - p[0], dy = p[m + 1] - p[1], L = Math.hypot(dx, dy) || 1; return { x: p[0], y: p[1], dx: dx / L, dy: dy / L }; });
    const taken = new Set();
    for (let a = 0; a < ins.length; a++) {
      if (taken.has(a)) continue;
      const arm = [ins[a]]; taken.add(a);
      for (let b = a + 1; b < ins.length; b++) if (!taken.has(b) && ins[a].dx * ins[b].dx + ins[a].dy * ins[b].dy > 0.9 && Math.abs((ins[b].x - ins[a].x) * ins[a].dx + (ins[b].y - ins[a].y) * ins[a].dy) < 3 && Math.hypot(ins[b].x - ins[a].x, ins[b].y - ins[a].y) < 16) { arm.push(ins[b]); taken.add(b); }
      const dx = arm[0].dx, dy = arm[0].dy, rx = -dy, ry = dx; // right of travel (y grows south)
      let lo2 = Infinity, hi2 = -Infinity, ax = 0, ay = 0; for (const q of arm) { ax += q.x; ay += q.y; }
      ax /= arm.length; ay /= arm.length;
      const seen = []; for (const q of arm) { const t = (q.x - ax) * rx + (q.y - ay) * ry; if (seen.some((u) => Math.abs(u - t) < 1)) continue; seen.push(t); lo2 = Math.min(lo2, t - LANE_W / 2 + 0.3); hi2 = Math.max(hi2, t + LANE_W / 2 - 0.3); }
      const cx = ax + dx * 1.2, cy = ay + dy * 1.2;
      // kept within the road's own lanes coming in (the junction's lanes can sit wider than the road's)
      const e1 = clampToRoad([cx + rx * lo2, cy + ry * lo2], ax, ay, [dx, dy]), e2 = clampToRoad([cx + rx * hi2, cy + ry * hi2], ax, ay, [dx, dy]);
      stops.moveTo(e1[0], e1[1]); stops.lineTo(e2[0], e2[1]);
    }
  }
  return any ? { fill, curb, stops, used } : null;
}
// Ramps that run onto a bigger road (2.12.15): the ramp's lane lines stop where it meets the road's asphalt, so the
// two merge into one road like on a real map instead of the ramp's lines cutting across the road's lanes.
// Sets d.mpts on the pieces to trim (the stretch whose lines are drawn); the asphalt still runs to the end.
function trimMerges(detail) {
  if (detail.length < 2) return;
  const G = 40, grid = new Map(), ext = (d) => { // the asphalt across the piece: [from, to] metres right of its line, lanes
    const n = Math.max(1, d.left + d.right), W = LANE_W;
    let c, w;
    if (d.left && d.right) { c = ((d.right - d.left) / 2) * W + (d.sr - d.sl) / 2; w = n * W + (d.off || 0) + d.sl + d.sr; }
    else { const fwd = d.right > 0 ? 1 : -1, inner = -fwd * (n * W) / 2, shIn = fwd > 0 ? d.sl : d.sr, shOut = fwd > 0 ? d.sr : d.sl; c = inner + fwd * ((n * W) / 2 + (shOut - shIn) / 2); w = n * W + d.sl + d.sr; }
    return [c - w / 2, c + w / 2, n];
  };
  detail.forEach((d, i) => { d.ex = ext(d); for (let k = 0; k < d.pts.length; k += 2) { const key = Math.floor(d.pts[k] / G) * 1e5 + Math.floor(d.pts[k + 1] / G); let a = grid.get(key); if (!a) grid.set(key, (a = new Set())); a.add(i); } });
  // is (x,y) on the asphalt of a piece B at least as big as A (beside it, not out past its end)?
  const onB = (x, y, ai) => {
    const A = detail[ai], cx = Math.floor(x / G), cy = Math.floor(y / G), seen = new Set();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const bi of grid.get((cx + i) * 1e5 + cy + j) || []) {
      if (bi === ai || seen.has(bi)) continue; seen.add(bi);
      const B = detail[bi], p = B.pts, [lo, hi, nb] = B.ex; if (nb < A.ex[2] || (nb === A.ex[2] && bi > ai)) continue; // same size: only one of the two gives way
      let best = 1e9, lat = 0, past = false;
      for (let k = 0; k + 3 < p.length; k += 2) {
        const dx = p[k + 2] - p[k], dy = p[k + 3] - p[k + 1], L2 = dx * dx + dy * dy || 1, L = Math.sqrt(L2);
        const tr = ((x - p[k]) * dx + (y - p[k + 1]) * dy) / L2, t = Math.max(0, Math.min(1, tr)), ex = x - p[k] - t * dx, ey = y - p[k + 1] - t * dy, e = ex * ex + ey * ey;
        if (e < best) { best = e; lat = (-dy * ex + dx * ey) / L; past = (k === 0 && tr * L < -0.5) || (k + 4 >= p.length && (tr - 1) * L > 0.5); }
      }
      if (!past && lat > lo + 0.3 && lat < hi - 0.3) return true;
    }
    return false;
  };
  for (let ai = 0; ai < detail.length; ai++) {
    const d = detail[ai]; if (!d.marks) continue;
    const p = d.pts, n = p.length / 2; if (n < 2) continue;
    // walk in from each end in ~2 m steps while still on another road's asphalt
    const cut = (from, step) => {
      let i = from, run = 0, walked = 0; // the first 8 m are where it splits off at a shared end: always under the road
      while (i + step >= 0 && i + step < n && run < 120) {
        const x0 = p[2 * i], y0 = p[2 * i + 1], x1 = p[2 * (i + step)], y1 = p[2 * (i + step) + 1], L = Math.hypot(x1 - x0, y1 - y0), m = Math.max(1, Math.ceil(L / 2));
        for (let s = 0; s < m; s++) { const t = s / m, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; if (walked > 8) { if (!onB(x, y, ai)) return run ? [i, t] : null; run += L / m; } walked += L / m; }
        i += step;
      }
      return run ? [i, 0] : null;
    };
    const a = cut(0, 1), b = cut(n - 1, -1);
    if (!a && !b) continue;
    const out = [];
    const ia = a ? a[0] : 0, ib = b ? b[0] : n - 1;
    if (a) { const t = a[1], j = Math.min(n - 1, ia + 1); out.push(p[2 * ia] + (p[2 * j] - p[2 * ia]) * t, p[2 * ia + 1] + (p[2 * j + 1] - p[2 * ia + 1]) * t); }
    for (let i = a ? ia + 1 : 0; i <= (b ? ib - 1 : n - 1); i++) out.push(p[2 * i], p[2 * i + 1]);
    if (b) { const t = b[1], j = Math.max(0, ib - 1); out.push(p[2 * ib] + (p[2 * j] - p[2 * ib]) * t, p[2 * ib + 1] + (p[2 * j + 1] - p[2 * ib + 1]) * t); }
    d.mpts = out.length >= 4 && (!a || !b || ia < ib) ? Float32Array.from(out) : new Float32Array(0);
  }
}
// Lane lines through ramps, splits and merges (2.12.15): the game gives one curve per lane, so where two lanes run side
// by side the same way, a dashed line goes between them; where they part, it stops and the gore opens up.
function curveDashes(list, marks, detail = []) {
  const G = 12, grid = new Map(), W = LANE_W, out = new Path2D(), pl = []; let any = false, cur = null;
  const dirAt = (p, k) => { const n = p.length / 2, a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1), dx = p[2 * b] - p[2 * a], dy = p[2 * b + 1] - p[2 * a + 1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
  list.forEach((p, i) => { if (!marks[i]) return; for (let k = 0; k < p.length; k += 2) { const key = Math.floor(p[k] / G) * 1e5 + Math.floor(p[k + 1] / G); let a = grid.get(key); if (!a) grid.set(key, (a = [])); a.push(i, k / 2); } });
  // another lane's line passes (x,y) going the same way?
  const beside = (x, y, ux, uy, self, tol = 1.0, anyDir = false, want = 0.94) => { // want < 0: a lane going the other way (returns its number + 1)
    const cx = Math.floor(x / G), cy = Math.floor(y / G);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = grid.get((cx + i) * 1e5 + cy + j); if (!a) continue;
      for (let q = 0; q < a.length; q += 2) {
        const o = a[q], k = a[q + 1]; if (o === self) continue;
        const p = list[o], n = p.length / 2;
        for (const kk of [k - 1, k]) { // the segments either side of that point
          if (kk < 0 || kk + 1 >= n) continue;
          const ax = p[2 * kk], ay = p[2 * kk + 1], dx = p[2 * kk + 2] - ax, dy = p[2 * kk + 3] - ay, L2 = dx * dx + dy * dy; if (!L2) continue;
          const t = ((x - ax) * dx + (y - ay) * dy) / L2; if (t < 0 || t > 1) continue;
          const ex = ax + t * dx - x, ey = ay + t * dy - y, L = Math.sqrt(L2);
          if (ex * ex + ey * ey < tol * tol && (anyDir || (want > 0 ? (dx * ux + dy * uy) / L > want : (dx * ux + dy * uy) / L < want))) return want > 0 ? true : o + 1;
        }
      }
    }
    return false;
  };
  // the centre line between a lane and the lane beside it going the other way (2.15.0): a divided road's yellow line
  // carries on through the junction instead of stopping at its edge (Mannheim: both directions looked like one wide road)
  const mid = []; let mcur = null;
  list.forEach((p, i) => {
    if (!marks[i]) return;
    const n = p.length / 2; let open = false;
    for (let k = 0; k < n; k++) {
      const [ux, uy] = dirAt(p, k), lx = uy, ly = -ux; // left of travel
      let o = 0, d = W; // the other way's lane: right beside, or across a narrow median (up to about 2.5 lanes away)
      for (; d <= 2.6 * W && !o; d += 0.25 * W) o = beside(p[2 * k] + lx * d, p[2 * k + 1] + ly * d, ux, uy, i, 0.6, false, -0.94);
      d -= 0.25 * W;
      const x = p[2 * k] + lx * d / 2, y = p[2 * k + 1] + ly * d / 2;
      if (o && o - 1 > i && !beside(x, y, ux, uy, i, Math.max(1.0, d / 2 - W / 2 - 0.3), true)) { const O = Math.max(0, (d - W) / 2); if (open) { mcur.pts.push(x, y); mcur.O = Math.max(mcur.O, O); } else mid.push((mcur = { pts: [x, y], O })); open = true; } else open = false;
    }
  });
  list.forEach((p, i) => {
    if (!marks[i]) return;
    const n = p.length / 2; let open = false;
    for (let k = 0; k < n; k++) {
      const [ux, uy] = dirAt(p, k), rx = -uy, ry = ux; // right of travel (y grows south)
      const hit = beside(p[2 * k] + rx * W, p[2 * k + 1] + ry * W, ux, uy, i);
      const x = p[2 * k] + rx * W / 2, y = p[2 * k + 1] + ry * W / 2;
      if (hit && beside(x, y, ux, uy, i, 1.6, true)) { open = false; continue; } // another lane runs right there: no line down the middle of it
      if (hit) { if (open) { out.lineTo(x, y); cur.push(x, y); } else { out.moveTo(x, y); pl.push((cur = [x, y])); } open = true; any = true; } else open = false;
    }
  });
  // straighten each end and carry it on 1.5 m (2.15.0): the lanes beside it start a little apart, so its last few metres
  // hooked sideways, and the road's own yellow stops at the junction edge. The last 3 m are redrawn along the way the
  // line runs over the 8 m before them.
  // where the roads' own centre lines start: a two-way road's middle, or halfway between the median edges of the two
  // one-way roads of a divided road ending side by side
  const cends = [], edges = [];
  for (const r of detail) { if (!r.marks) continue; const p = r.pts, m = p.length / 2; if (m < 2) continue;
    for (const [k, kk] of [[0, 1], [m - 1, m - 2]]) { const x = p[2 * k], y = p[2 * k + 1]; let ux = p[2 * kk] - x, uy = p[2 * kk + 1] - y; const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l; if (k) { ux = -ux; uy = -uy; } // ux, uy: start to end
      if (r.left && r.right) { cends.push(x, y); continue; }
      const nl = Math.max(1, r.left || r.right), fwd = r.right > 0 ? 1 : -1, o = -fwd * (nl * LANE_W) / 2; edges.push([x - uy * o, y + ux * o, ux * fwd, uy * fwd]); } }
  for (const a of edges) for (const b of edges) if (a !== b && a[2] * b[2] + a[3] * b[3] < -0.9 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 12 && (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]))) cends.push((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  const snapEnd = (x, y, ux, uy, reach) => { let best = null, bd = 1.2; // a road centre start just ahead, within 1.2 m to the side
    for (let i = 0; i < cends.length; i += 2) { const dx = cends[i] - x, dy = cends[i + 1] - y, al = dx * ux + dy * uy, la = Math.abs(dx * -uy + dy * ux); if (al > -1 && al < reach && la < bd) { bd = la; best = [cends[i], cends[i + 1]]; } }
    return best; };
  const straightEnd = (q) => { const n = q.length / 2; if (n < 3) return q; let d = 0, j = n - 1;
    while (j > 0 && d < 3) { d += Math.hypot(q[2 * j] - q[2 * j - 2], q[2 * j + 1] - q[2 * j - 1]); j--; }
    let e = 0, i = j; while (i > 0 && e < 8) { e += Math.hypot(q[2 * i] - q[2 * i - 2], q[2 * i + 1] - q[2 * i - 1]); i--; }
    const dx = q[2 * j] - q[2 * i], dy = q[2 * j + 1] - q[2 * i + 1], l = Math.hypot(dx, dy); if (l < 1) return q;
    const ux = dx / l, uy = dy / l, at = snapEnd(q[2 * j], q[2 * j + 1], ux, uy, d + 4); // meet the road's centre line exactly
    return at ? [...q.slice(0, 2 * j + 2), at[0], at[1]] : [...q.slice(0, 2 * j + 2), q[2 * j] + ux * (d + 1.5), q[2 * j + 1] + uy * (d + 1.5)]; };
  const rev = (q) => { const o = []; for (let i = q.length - 2; i >= 0; i -= 2) o.push(q[i], q[i + 1]); return o; };
  out.mid = mid.filter((q) => q.pts.length >= 4 && lineLen(q.pts) >= 5).map((q) => ({ O: q.O, pts: rev(straightEnd(rev(straightEnd([...q.pts])))) }));
  if (!any && !out.mid.length) return null;
  out.pl = pl.filter((q) => q.length >= 4); // the same lines as point lists, for guessedLines
  return out;
}
// The map marks a junction piece as a crossing when it has signs; freeway splits and merges often do too. A group of
// lanes where none cross each other is a split or a merge (2.12.15): it gets edges and lane lines like a ramp.
function splitsAsRamps(list, marks) {
  const n = list.length, par = Array.from({ length: n }, (_, i) => i), root = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  const ends = (p) => [p[0], p[1], p[p.length - 2], p[p.length - 1]];
  const idx = []; for (let i = 0; i < n; i++) if (!marks[i] && list[i].length >= 4) idx.push(i);
  const key = (x, y) => Math.round(x / 2) * 1e5 + Math.round(y / 2), at = new Map();
  for (const i of idx) { const e = ends(list[i]); for (const [x, y] of [[e[0], e[1]], [e[2], e[3]]]) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = key(x, y) + a * 1e5 + b; const o = at.get(k); if (o !== undefined && root(o) !== root(i)) { const pe = ends(list[o]); if ([[pe[0], pe[1]], [pe[2], pe[3]]].some(([u, v]) => (u - x) ** 2 + (v - y) ** 2 < 4)) par[root(o)] = root(i); } } for (const [x, y] of [[e[0], e[1]], [e[2], e[3]]]) at.set(key(x, y), i); }
  const groups = new Map(); for (const i of idx) { const r = root(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); }
  const crosses = (a, b) => { // two lanes cutting across each other (not just touching at an end, not a gentle lane shift)
    for (let i = 0; i + 3 < a.length; i += 2) for (let j = 0; j + 3 < b.length; j += 2) {
      const ax = a[i], ay = a[i + 1], bx = a[i + 2] - ax, by = a[i + 3] - ay, cx = b[j], cy = b[j + 1], dx = b[j + 2] - cx, dy = b[j + 3] - cy;
      const den = bx * dy - by * dx; if (Math.abs(den) < 1e-9) continue;
      const t = ((cx - ax) * dy - (cy - ay) * dx) / den, u = ((cx - ax) * by - (cy - ay) * bx) / den;
      if (t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98 && Math.abs(den) / (Math.hypot(bx, by) * Math.hypot(dx, dy)) > 0.34) return true; // > 20°
    }
    return false;
  };
  const out = marks.slice();
  for (const ids of groups.values()) {
    if (ids.length > 40) continue;
    let x = false; for (let u = 0; u < ids.length && !x; u++) for (let v = u + 1; v < ids.length && !x; v++) x = crosses(list[ids[u]], list[ids[v]]);
    if (!x) for (const i of ids) out[i] = true;
  }
  return out;
}
// Where a road meets a junction piece or another road with narrower shoulders, its shoulders taper over the last 40 m
// to meet it at the same width (2.12.16): no steps or bulges where a ramp joins. d.tp = [start, end]: [left, right]
// shoulder widths to reach there, or null.
const TAPER_M = 40;
function taperEnds(detail, curves) {
  const G = 4, ends = new Map(), key = (x, y) => Math.floor(x / G) * 1e5 + Math.floor(y / G);
  const put = (x, y, v) => { const k = key(x, y); let a = ends.get(k); if (!a) ends.set(k, (a = [])); a.push(v); };
  const near = (x, y, f) => { const cx = Math.floor(x / G), cy = Math.floor(y / G); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const v of ends.get((cx + i) * 1e5 + cy + j) || []) if ((v.x - x) ** 2 + (v.y - y) ** 2 < 9 && f(v)) return v; return null; };
  const endOf = (p, e) => { const n = p.length; return e ? [p[n - 2], p[n - 1], p[n - 4] - p[n - 2], p[n - 3] - p[n - 1]] : [p[0], p[1], p[2] - p[0], p[3] - p[1]]; }; // point + direction into the piece
  detail.forEach((d, i) => { if (d.pts.length < 4) return; for (const e of [0, 1]) { const [x, y, ux, uy] = endOf(d.pts, e), L = Math.hypot(ux, uy) || 1; put(x, y, { i, e, x, y, ux: ux / L, uy: uy / L }); } });
  for (const c of curves) { if (c.length < 4) continue; for (const e of [0, 1]) { const [x, y] = endOf(c, e); put(x, y, { i: -1, x, y }); } }
  detail.forEach((d, i) => {
    if (d.pts.length < 4 || lineLen(d.pts) < 4) return;
    d.tp = [0, 1].map((e) => {
      const [x, y, ux, uy] = endOf(d.pts, e), L = Math.hypot(ux, uy) || 1;
      const o = near(x, y, (v) => v.i >= 0 && v.i !== i && (v.ux * ux + v.uy * uy) / L < -0.8);
      if (o) {
        const od = detail[o.i], same = o.e === e; // both start (or both end) here: they run opposite ways, so sides swap
        const nsl = same ? od.sr : od.sl, nsr = same ? od.sl : od.sr;
        return nsl < d.sl - 0.2 || nsr < d.sr - 0.2 ? [Math.min(d.sl, nsl), Math.min(d.sr, nsr)] : null;
      }
      return near(x, y, (v) => v.i < 0) ? [Math.min(d.sl, 0.3), Math.min(d.sr, 0.3)] : null; // runs into a junction piece's lanes
    });
    if (!d.tp[0] && !d.tp[1]) d.tp = null;
  });
}
// The yellow centre line across a small junction piece (2.15.0). A two-way road often stops for a few metres where a
// junction piece sits in it (a driveway, a lay-by, a sign), and its centre line stopped with it. Where the same road
// carries on beyond, in line, with the same lanes, and no other road meets it there, the line is carried across along
// a smooth curve from the one end to the other. Real crossroads (another road meets or crosses) keep their gap.
const LINK_M = 45;
function centreLinks(detail) {
  const ends = [];
  const endOf = (p, e) => { const n = p.length; const [x, y, x2, y2] = e ? [p[n - 2], p[n - 1], p[n - 4], p[n - 3]] : [p[0], p[1], p[2], p[3]], L = Math.hypot(x2 - x, y2 - y) || 1; return { x, y, ux: (x2 - x) / L, uy: (y2 - y) / L }; }; // direction into the road
  detail.forEach((d, i) => { if (d.pts.length < 4) return; for (const e of [0, 1]) ends.push({ i, e, ...endOf(d.pts, e) }); });
  const nearLine = (x, y, r, skip) => detail.some((d, i) => { if (skip.has(i)) return false; const p = d.pts; for (let k = 0; k + 3 < p.length; k += 2) { const dx = p[k + 2] - p[k], dy = p[k + 3] - p[k + 1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - p[k]) * dx + (y - p[k + 1]) * dy) / L2)); if ((p[k] + t * dx - x) ** 2 + (p[k + 1] + t * dy - y) ** 2 < r * r) return true; } return false; });
  const out = [], done = new Set();
  for (const A of ends) {
    const da = detail[A.i]; if (!da.left || !da.right || !da.marks || (da.off || 0) > 5) continue;
    let best = null;
    for (const B of ends) {
      if (B.i === A.i) continue; const db = detail[B.i]; if (!db.left || !db.right || !db.marks || (db.off || 0) > 5) continue;
      const dx = B.x - A.x, dy = B.y - A.y, D = Math.hypot(dx, dy); if (D < 0.5 || D > LINK_M) continue;
      if (A.ux * B.ux + A.uy * B.uy > -0.9) continue; // facing each other
      const along = -(A.ux * dx + A.uy * dy), side = Math.abs(A.ux * dy - A.uy * dx); if (along < 0.85 * D || B.ux * dx + B.uy * dy < 0.85 * D || side > 2.5) continue; // in line
      const same = A.e !== B.e, bl = same ? db.left : db.right, br = same ? db.right : db.left; if (bl !== da.left || br !== da.right || Math.abs((db.off || 0) - (da.off || 0)) > 0.6) continue; // the same road
      if (!best || D < best.D) best = { B, D };
    }
    if (!best) continue;
    const { B, D } = best, key = A.i < B.i ? `${A.i}.${A.e}.${B.i}.${B.e}` : `${B.i}.${B.e}.${A.i}.${A.e}`; if (done.has(key)) continue; done.add(key);
    // no other road meets the gap: none ends in it and none runs through it
    const skip = new Set([A.i, B.i]), mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, r = D / 2 + Math.max(da.left + da.right, 2) * LANE_W / 2 + 3;
    if (ends.some((E) => !skip.has(E.i) && (E.x - mx) ** 2 + (E.y - my) ** 2 < r * r)) continue;
    if (nearLine(mx, my, Math.max(da.left + da.right, 2) * LANE_W / 2 + 2, skip)) continue;
    const pts = [], m = Math.max(4, Math.ceil(D / 2)), T = D;
    for (let j = 0; j <= m; j++) {
      const t = j / m, h00 = 2 * t ** 3 - 3 * t ** 2 + 1, h10 = t ** 3 - 2 * t ** 2 + t, h01 = -2 * t ** 3 + 3 * t ** 2, h11 = t ** 3 - t ** 2;
      pts.push(h00 * A.x + h10 * T * -A.ux + h01 * B.x + h11 * T * B.ux, h00 * A.y + h10 * T * -A.uy + h01 * B.y + h11 * T * B.uy);
    }
    out.push({ pts: Float32Array.from(pts), O: (da.off || 0) / 2 });
  }
  return out;
}
// a road's asphalt as one outline, shoulders tapering towards its ends (see taperEnds)
function taperPoly(path, pts, a, b, sl, sr, tp) {
  const n = pts.length / 2, cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]));
  const tot = cum[n - 1], LT = Math.min(TAPER_M, tot / 2), P = [];
  for (let i = 0; i < n; i++) { // extra points where a taper starts, so it runs straight
    if (i) for (const t of [LT, tot - LT]) if (t > cum[i - 1] + 0.5 && t < cum[i] - 0.5) { const f = (t - cum[i - 1]) / (cum[i] - cum[i - 1]); P.push(pts[2 * i - 2] + (pts[2 * i] - pts[2 * i - 2]) * f, pts[2 * i - 1] + (pts[2 * i + 1] - pts[2 * i - 1]) * f, t, i - 1, i); }
    P.push(pts[2 * i], pts[2 * i + 1], cum[i], Math.max(0, i - 1), Math.min(n - 1, i + 1));
  }
  const L = [], R = [];
  for (let q = 0; q < P.length; q += 5) {
    const [x, y, sv, ia, ib] = P.slice(q, q + 5), dx = pts[2 * ib] - pts[2 * ia], dy = pts[2 * ib + 1] - pts[2 * ia + 1], dl = Math.hypot(dx, dy) || 1, nx = -dy / dl, ny = dx / dl;
    let l = sl, r = sr;
    if (tp[0] && sv < LT) { const f = sv / LT; l = tp[0][0] + (sl - tp[0][0]) * f; r = tp[0][1] + (sr - tp[0][1]) * f; }
    if (tp[1] && tot - sv < LT) { const f = (tot - sv) / LT; l = Math.min(l, tp[1][0] + (sl - tp[1][0]) * f); r = Math.min(r, tp[1][1] + (sr - tp[1][1]) * f); }
    R.push(x + nx * (b + r), y + ny * (b + r)); L.push(x + nx * (a - l), y + ny * (a - l));
  }
  path.moveTo(R[0], R[1]); for (let i = 2; i < R.length; i += 2) path.lineTo(R[i], R[i + 1]);
  for (let i = L.length - 2; i >= 0; i -= 2) path.lineTo(L[i], L[i + 1]);
  path.closePath();
}
// A road can lie over a junction piece's own lane curves for part of its length (often a junction piece whose lanes
// were guessed, see decodeTile): its lines are only drawn where no curves run along it, so they don't double up (2.12.16).
function guessedLines(detail, curves) {
  const G = 16, grid = new Map();
  curves.forEach((c) => { for (let k = 0; k + 3 < c.length; k += 2) { const key = Math.floor(c[k] / G) * 1e5 + Math.floor(c[k + 1] / G); let a = grid.get(key); if (!a) grid.set(key, (a = [])); a.push(c, k); } });
  const covered = (x, y, tol, ux, uy) => { // a lane curve runs along here, the same way or the other (not just ends nearby)
    const cx = Math.floor(x / G), cy = Math.floor(y / G);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = grid.get((cx + i) * 1e5 + cy + j); if (!a) continue;
      for (let q = 0; q < a.length; q += 2) {
        const c = a[q], k = a[q + 1], ax = c[k], ay = c[k + 1], dx = c[k + 2] - ax, dy = c[k + 3] - ay, L2 = dx * dx + dy * dy || 1, L = Math.sqrt(L2), tr = ((x - ax) * dx + (y - ay) * dy) / L2;
        if ((k === 0 && tr * L < -0.5) || (k + 4 >= c.length && (tr - 1) * L > 0.5)) continue;
        const t = Math.max(0, Math.min(1, tr));
        if ((ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2 < tol * tol && Math.abs((dx * ux + dy * uy) / L) > 0.9) return true;
      } }
    return false;
  };
  for (const d of detail) {
    if (!d.marks) continue;
    const p = d.pts, n = p.length / 2, tol = Math.max(1, d.left + d.right) * LANE_W / 2 + (d.off || 0) / 2 - 1, segs = []; let cur = null, run = 0, any = false;
    for (let i = 0; i < n; i++) {
      // sample every ~3 m up to the next point
      const m = i + 1 < n ? Math.max(1, Math.ceil(Math.hypot(p[2 * i + 2] - p[2 * i], p[2 * i + 3] - p[2 * i + 1]) / 3)) : 1;
      for (let s2 = 0; s2 < m; s2++) {
        const t = s2 / m, x = i + 1 < n ? p[2 * i] + (p[2 * i + 2] - p[2 * i]) * t : p[2 * i], y = i + 1 < n ? p[2 * i + 1] + (p[2 * i + 3] - p[2 * i + 1]) * t : p[2 * i + 1];
        const ux0 = i + 1 < n ? p[2 * i + 2] - p[2 * i] : p[2 * i] - p[2 * i - 2], uy0 = i + 1 < n ? p[2 * i + 3] - p[2 * i + 1] : p[2 * i + 1] - p[2 * i - 1], ul = Math.hypot(ux0, uy0) || 1;
        if (covered(x, y, tol, ux0 / ul, uy0 / ul)) { if (cur && run >= 6) segs.push(Float32Array.from(cur)); cur = null; run = 0; any = true; }
        else { if (!cur) cur = []; else run += Math.hypot(x - cur[cur.length - 2], y - cur[cur.length - 1]); cur.push(x, y); }
      }
    }
    if (cur && run >= 6) segs.push(Float32Array.from(cur));
    if (any) d.mseg = segs; // untouched roads keep their lines as they were
  }
}
// A junction's rough route lines (pieces the game's map gives through a junction, flag 1) lose all their lines (edges,
// centre and dashes) where the junction's own lanes already cover them (2.15.0): at Jefferson City (US-54/US-50) one
// ran slantwise across three lanes of the merge with a yellow line of its own, cutting across the real lane lines.
function slantedOverLanes(detail, curves) {
  const G = 16, grid = new Map();
  curves.forEach((c) => { for (let k = 0; k + 3 < c.length; k += 2) { const key = Math.floor(c[k] / G) * 1e5 + Math.floor(c[k + 1] / G); let a = grid.get(key); if (!a) grid.set(key, (a = [])); a.push(c, k); } });
  const covered = (x, y, tol, ux, uy) => { // a lane curve runs along here, the same way or the other (not just ends nearby)
    const cx = Math.floor(x / G), cy = Math.floor(y / G);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = grid.get((cx + i) * 1e5 + cy + j); if (!a) continue;
      for (let q = 0; q < a.length; q += 2) {
        const c = a[q], k = a[q + 1], ax = c[k], ay = c[k + 1], dx = c[k + 2] - ax, dy = c[k + 3] - ay, L2 = dx * dx + dy * dy || 1, L = Math.sqrt(L2), tr = ((x - ax) * dx + (y - ay) * dy) / L2;
        if ((k === 0 && tr * L < -0.5) || (k + 4 >= c.length && (tr - 1) * L > 0.5)) continue;
        const t = Math.max(0, Math.min(1, tr));
        if ((ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2 < tol * tol && Math.abs((dx * ux + dy * uy) / L) > 0.9) return [dx / L, dy / L]; // the lane's way
      } }
    return null;
  };
  for (const d of detail) {
    if (!d.marks) continue;
    // where each lane runs, across the road (right of travel); one lane: anywhere on it (a slanted ramp crosses lanes)
    const nl = Math.max(1, d.left + d.right), O = (d.off || 0) / 2, lat = [];
    if (d.left && d.right) { for (let i = 0; i < d.right; i++) lat.push(O + (i + 0.5) * LANE_W); for (let i = 0; i < d.left; i++) lat.push(-O - (i + 0.5) * LANE_W); }
    else for (let i = 0; i < nl; i++) lat.push((i + 0.5 - nl / 2) * LANE_W);
    const allOn = d.guess ? (x, y, ux, uy) => covered(x, y, LANE_W, ux, uy) : (x, y, ux, uy) => { let w = null; for (const l of lat) { const c = covered(x - uy * l, y + ux * l, nl === 1 ? LANE_W : 1.5, ux, uy); if (!c) return null; w = w || c; } return w; };
    const p = d.pts, n = p.length / 2, xs = [], on = [], at = [0];
    for (let i = 0; i < n; i++) {
      // sample every ~3 m up to the next point
      const m = i + 1 < n ? Math.max(1, Math.ceil(Math.hypot(p[2 * i + 2] - p[2 * i], p[2 * i + 3] - p[2 * i + 1]) / 3)) : 1;
      for (let s2 = 0; s2 < m; s2++) {
        const t = s2 / m, x = i + 1 < n ? p[2 * i] + (p[2 * i + 2] - p[2 * i]) * t : p[2 * i], y = i + 1 < n ? p[2 * i + 1] + (p[2 * i + 3] - p[2 * i + 1]) * t : p[2 * i + 1];
        const ux0 = i + 1 < n ? p[2 * i + 2] - p[2 * i] : p[2 * i] - p[2 * i - 2], uy0 = i + 1 < n ? p[2 * i + 3] - p[2 * i + 1] : p[2 * i + 1] - p[2 * i - 1], ul = Math.hypot(ux0, uy0) || 1;
        if (xs.length) at.push(at[at.length - 1] + Math.hypot(x - xs[xs.length - 2], y - xs[xs.length - 1]));
        xs.push(x, y); on.push(allOn(x, y, ux0 / ul, uy0 / ul));
      }
    }
    // only an end that runs on over the junction's lanes: the furthest point back from it with 80 % of the way covered
    if (d.guess) { // a junction's rough route line (flag 1): its lines go wherever the junction's lanes run, at any point along it
      const segs = []; let cur = null;
      const keep = (c) => { if (c && lineLen(c) >= 12) segs.push(Float32Array.from(c)); }; // no short leftovers between lanes
      for (let j = 0; j < on.length; j++) { if (on[j]) { keep(cur); cur = null; } else (cur ||= []).push(xs[2 * j], xs[2 * j + 1]); }
      keep(cur);
      if (on.some(Boolean)) { d.cut = segs; d.mseg = segs; }
      continue;
    }
    const N = on.length, tail = (from, step) => { let c = 0, best = -1; for (let j = from, k = 1; j >= 0 && j < N; j += step, k++) { if (on[j]) c++; if (on[j] && c / k >= 0.7) best = j; } return best; };
    // slanted: the end's straight line runs 8 to 30 degrees off the junction lanes it lies on (one lying along them keeps its lines)
    const slant = (i, j) => { const ex = xs[2 * j] - xs[2 * i], ey = xs[2 * j + 1] - xs[2 * i + 1], el = Math.hypot(ex, ey) || 1; let c = 0, k = 0;
      for (let q = Math.min(i, j); q <= Math.max(i, j); q++) if (on[q]) { c += Math.abs((on[q][0] * ex + on[q][1] * ey) / el); k++; }
      const m = k ? c / k : 1; return m < 0.99 && m > 0.86; };
    const A = on[0] ? tail(0, 1) : -1, B = on[N - 1] ? tail(N - 1, -1) : N;
    const keepA = A >= 0 && at[A] >= 15 && slant(0, A) ? A + 1 : 0, keepB = B < N && at[N - 1] - at[B] >= 15 && slant(B, N - 1) ? B : N;
    if (keepA === 0 && keepB === N) continue; // untouched roads keep their lines as they were
    d.cut = keepB - keepA >= 3 ? [Float32Array.from(xs.slice(2 * keepA, 2 * keepB))] : []; d.mseg = d.cut;
  }
}
// a line made a few metres longer at both ends, the way it was going (simple roads: small gaps where pieces meet close up)
function stretchEnds(p, m) {
  const n = p.length; if (n < 4) return p;
  const o = new Float32Array(n + 4); o.set(p, 2);
  const a = Math.hypot(p[0] - p[2], p[1] - p[3]) || 1, b = Math.hypot(p[n - 2] - p[n - 4], p[n - 1] - p[n - 3]) || 1;
  o[0] = p[0] + ((p[0] - p[2]) / a) * m; o[1] = p[1] + ((p[1] - p[3]) / a) * m;
  o[n + 2] = p[n - 2] + ((p[n - 2] - p[n - 4]) / b) * m; o[n + 3] = p[n - 1] + ((p[n - 1] - p[n - 3]) / b) * m;
  return o;
}
// Detailed roads (lanes, lane lines, the real road shapes) or simple ones like the game's own map (2.13.9, the default)
const detailedRoads = () => !!P().detailedRoads;
// Simple roads (2.13.9): junction lanes that lead nowhere (into a side road or driveway that isn't drawn) dropped, and a
// road that stops short of the next one joined to it, so the map has no stubs sticking out and no missing pieces
function simplifyRoads(raw, list, addLine) {
  const endsOf = (p) => { const n = p.length; return [[p[0], p[1], p[0] - p[2], p[1] - p[3]], [p[n - 2], p[n - 1], p[n - 2] - p[n - 4], p[n - 1] - p[n - 3]]]; }; // point, pointing out
  const len = (p) => { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; };
  const roadEnds = []; for (const r of raw) if (r.pts.length >= 4) for (const e of endsOf(r.pts)) roadEnds.push({ r, x: e[0], y: e[1], ux: e[2], uy: e[3], h: (Math.max(1, r.left + r.right) * LANE_W) / 2 + 1.5 });
  // a lane that joins a road along its side (a merge) is linked too: its end lies on the road
  const onRoad = (x, y) => raw.some((r) => { const p = r.pts, h = (Math.max(1, r.left + r.right) * LANE_W) / 2 + 1.5; for (let k = 0; k + 3 < p.length; k += 2) { const dx = p[k + 2] - p[k], dy = p[k + 3] - p[k + 1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - p[k]) * dx + (y - p[k + 1]) * dy) / L2)); if ((p[k] + t * dx - x) ** 2 + (p[k + 1] + t * dy - y) ** 2 < h * h) return true; } return false; });
  let keep = list.filter((p) => p.length >= 4);
  for (let pass = 0; pass < 3; pass++) {
    const cends = []; keep.forEach((p, i) => { for (const e of endsOf(p)) cends.push([i, e[0], e[1]]); });
    const linked = (i, x, y) => cends.some(([j, a, b]) => j !== i && (a - x) ** 2 + (b - y) ** 2 < 6.25) || roadEnds.some((E) => (E.x - x) ** 2 + (E.y - y) ** 2 < E.h * E.h) || onRoad(x, y);
    const next = keep.filter((p, i) => len(p) >= 35 || endsOf(p).every((e) => linked(i, e[0], e[1])));
    if (next.length === keep.length) break; keep = next;
  }
  const lane = { left: 0, right: 1, cls: 1, sl: 0, sr: 0 }, all = roadEnds.slice();
  for (const p of keep) for (const e of endsOf(p)) all.push({ r: p, lane: true, x: e[0], y: e[1], ux: e[2], uy: e[3], h: LANE_W / 2 + 1 });
  const done = new Set();
  for (const A of all) {
    // meets something: another end right there, or (a lane) the road it joins
    if (all.some((B) => B.r !== A.r && (B.x - A.x) ** 2 + (B.y - A.y) ** 2 < (A.lane && !B.lane ? B.h * B.h : 6.25)) || (A.lane && onRoad(A.x, A.y))) continue;
    const ul = Math.hypot(A.ux, A.uy) || 1, ux = A.ux / ul, uy = A.uy / ul; let best = null;
    for (const B of all) {
      if (B.r === A.r || done.has(B)) continue;
      const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy); if (d < 2.5 || d > 30) continue;
      const bl = Math.hypot(B.ux, B.uy) || 1, vx = B.ux / bl, vy = B.uy / bl;
      if ((dx * ux + dy * uy) < 0.85 * d || ux * vx + uy * vy > -0.7 || Math.abs(dx * uy - dy * ux) > 4) continue; // ahead, in line, facing back
      if (!best || d < best.d) best = { B, d, vx, vy };
    }
    if (!best) continue;
    done.add(A);
    const { B, d, vx, vy } = best, pts = [];
    for (let k = 0; k <= 8; k++) { const t = k / 8, h00 = 2 * t ** 3 - 3 * t ** 2 + 1, h10 = t ** 3 - 2 * t ** 2 + t, h01 = -2 * t ** 3 + 3 * t ** 2, h11 = t ** 3 - t ** 2;
      pts.push(h00 * A.x + h10 * d * ux + h01 * B.x - h11 * d * vx, h00 * A.y + h10 * d * uy + h01 * B.y - h11 * d * vy); }
    addLine(A.lane || B.lane ? lane : A.r.left + A.r.right <= B.r.left + B.r.right ? A.r : B.r, pts);
  }
  return keep;
}
function decodeTile(level, key, data) {
  const size = S.meta.levels[level].size, [tx, ty] = key.split('_').map(Number);
  const dec = (enc) => { const o = new Float32Array(enc.length); let x = 0, y = 0; for (let i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; o[i] = x / 2; o[i + 1] = y / 2; } return o; };
  const poly = (pts, p) => { p.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]); p.closePath(); };
  const line = (pts, p) => { p.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]); };
  const group = (arr) => { const m = new Map(); for (const [color, z, enc] of arr) { const k = `${z}|${color}`; if (!m.has(k)) m.set(k, { z, color, path: new Path2D() }); poly(dec(enc), m.get(k).path); } return [...m.values()]; };
  const roads = [new Path2D(), new Path2D(), new Path2D(), new Path2D()], lanes = [0, 0, 0, 0], counts = [0, 0, 0, 0];
  const detail = [], wide = new Map(), simpleLater = [];
  const raw = [];
  for (let [cls, ln, enc, left, right, flags, shL, shR, off, s0, s1] of data.r || []) {
    let pts = level === 0 && SET.smoothRoads !== false ? smoothLine(dec(enc)) : dec(enc);
    if (level === 0 && (s0 || s1)) pts = shiftLine(pts, s0 || 0, s1 || 0); // lined up with the junction lanes (map surfaces 8, tools/surfaces.mjs rule 15)
    line(pts, roads[cls]); // the roads of the zoomed-out map (2.18.2: these had ended up behind a comment in 2.15.0, and every road was gone from there out)
    lanes[cls] += Math.max(1, ln); counts[cls]++;
    if (left === undefined) continue;
    raw.push({ pts, cls, left, right, flags, off: off > 0 || (off < 0 && left > 0 && right > 0) ? off : 0, unknown: left < 0 || right < 0, sl: shL != null && shL >= 0 ? shL : (cls === 0 ? 1.5 : 0.6), sr: shR != null && shR >= 0 ? shR : (cls === 0 ? 1.5 : 0.6) });
  }
  // junction pieces whose lanes the map doesn't know (2.12.15): take them from the road they carry on from, else no lines
  for (const d of raw) {
    if (!d.unknown) continue;
    const p = d.pts, n = p.length; let got = null;
    for (const [ex, ey, ux, uy] of [[p[0], p[1], p[2] - p[0], p[3] - p[1]], [p[n - 2], p[n - 1], p[n - 4] - p[n - 2], p[n - 3] - p[n - 1]]]) { // each end, pointing into the piece
      for (const o of raw) {
        if (o.unknown || o === d) continue;
        const q = o.pts, m = q.length;
        for (const [qx, qy, vx, vy] of [[q[0], q[1], q[2] - q[0], q[3] - q[1]], [q[m - 2], q[m - 1], q[m - 4] - q[m - 2], q[m - 3] - q[m - 1]]]) {
          if ((qx - ex) ** 2 + (qy - ey) ** 2 > 9) continue;
          const dot = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1); if (dot > -0.9) continue; // carries straight on
          const same = (q === o.pts && qx === q[0]) === (ex === p[0]); // both start (or both end) here: they run opposite ways
          got = same ? [o.right, o.left] : [o.left, o.right]; break;
        }
        if (got) break;
      }
      if (got) break;
    }
    if (got) { [d.left, d.right] = got; d.unknown = false; d.guess = true; } else { d.left = 0; d.right = 1; }
  }
  for (const { pts, cls, left, right, flags, unknown, guess, sl, sr, off: off0 } of raw) {
    const off = left && right && SET.trueWidths !== false ? off0 : 0; // a two-way road's centre gap (turn lane, painted median), map format 14
    // true width: 4.5 m lanes plus the road's own shoulders (maps built with 2.11+; older maps: typical shoulders),
    // grouped so each width is one stroke
    const simple = level === 0 && !detailedRoads(); // simple roads (2.13.9): lanes only, no wide shoulders, like the game's map
    const n = Math.max(1, left + right), w = Math.round((n * LANE_W + (simple ? Math.min(1, sl + sr) : off + (SET.trueWidths === false ? (cls === 0 ? 3 : 1.2) : sl + sr))) * 2) / 2, k = `${cls}|${w}`;
    if (!wide.has(k)) wide.set(k, { cls, w, path: new Path2D(), caps: new Path2D() });
    if (simple) simpleLater.push({ pts, g: wide.get(k), h: (n * LANE_W) / 2 + 1.5 }); else line(pts, wide.get(k).path);
    detail.push({ pts, left, right, off, cls, guess: guess || !!(flags & 1), marks: !unknown && (!(flags & 1) || lineLen(pts) > 80), sl, sr }); // long road pieces in a junction get lane lines too (2.12.10)
  }
  if (level === 0 && SET.junctionSurfaces !== false && detailedRoads()) trimMerges(detail);
  // lanes through junction pieces (maps built with 2.9.1+): one curve per lane
  const curves = { all: new Path2D(), marked: new Path2D(), n: 0, list: [] };
  const cmarks = [];
  for (const [, marks, enc] of data.c || []) { const pts = SET.smoothRoads !== false ? smoothLine(dec(enc)) : dec(enc); curves.list.push(pts); cmarks.push(!!marks); }
  if (level === 0 && !detailedRoads()) { // simple roads: no stubs, gaps joined
    const kept = new Set(simplifyRoads(raw.filter((r) => !r.unknown || true), curves.list, (r, pts) => {
      const n = Math.max(1, r.left + r.right), w = Math.round((n * LANE_W + Math.min(1, r.sl + r.sr)) * 2) / 2, k = `${r.cls}|${w}`;
      if (!wide.has(k)) wide.set(k, { cls: r.cls, w, path: new Path2D(), caps: new Path2D() }); line(pts, wide.get(k).caps); // a joining piece: round at both ends
    }));
    for (let i = curves.list.length - 1; i >= 0; i--) if (!kept.has(curves.list[i])) { curves.list.splice(i, 1); cmarks.splice(i, 1); }
    // a road end where a junction's lanes take over: cut square (the lanes carry on from its full width), so no round
    // knob of road sticks out where the lanes split away; every other end: a little longer and rounded, so pieces meet
    const cEnds = []; for (const q of curves.list) { const m = q.length; cEnds.push(q[0], q[1], q[m - 2], q[m - 1]); }
    const rEnds = []; for (const { pts } of simpleLater) { const m = pts.length; rEnds.push(pts[0], pts[1], pts[m - 2], pts[m - 1]); }
    const near = (arr, x, y, r) => { for (let i = 0; i < arr.length; i += 2) if ((arr[i] - x) ** 2 + (arr[i + 1] - y) ** 2 < r * r) return true; return false; };
    for (const { pts, g, h } of simpleLater) {
      const m = pts.length; if (m < 4) continue;
      const toLanes = (x, y) => near(cEnds, x, y, h) && rEnds.filter((v, i) => i % 2 === 0 && (v - x) ** 2 + (rEnds[i + 1] - y) ** 2 < 6.25).length < 2; // lanes there, no other road
      const sq0 = toLanes(pts[0], pts[1]), sq1 = toLanes(pts[m - 2], pts[m - 1]);
      // where lanes take over: the road stops half its width short, so its round end finishes right where the lanes
      // start (no knob past them, no square corners); elsewhere a few metres longer, so pieces meet
      const st = stretchEnds(pts, 3), cut = Math.min(g.w / 2, lineLen(pts) / 3), q = Array.from(pts);
      const pull = (e) => { const k = e ? q.length - 2 : 0, j = e ? q.length - 4 : 2, L = Math.hypot(q[j] - q[k], q[j + 1] - q[k + 1]); if (L < 0.2) return; const f = Math.min(cut, L - 0.1) / L; q[k] += (q[j] - q[k]) * f; q[k + 1] += (q[j + 1] - q[k + 1]) * f; };
      if (sq0) pull(0); else q.unshift(st[0], st[1]);
      if (sq1) pull(1); else q.push(st[st.length - 2], st[st.length - 1]);
      line(q, g.caps);
    }
  }
  for (const pts of curves.list) { line(level === 0 && !detailedRoads() ? stretchEnds(pts, 3) : pts, curves.all); curves.n++; }
  if (level === 0 && SET.junctionSurfaces !== false && detailedRoads() && curves.n) { const m2 = splitsAsRamps(curves.list, cmarks); for (let i = 0; i < m2.length; i++) cmarks[i] = m2[i]; }
  curves.list.forEach((pts, i) => { if (cmarks[i]) line(pts, curves.marked); });
  if (level === 0 && SET.junctionSurfaces !== false && detailedRoads() && curves.list.length) curves.dash = curveDashes(curves.list, cmarks, detail);
  if (level === 0 && SET.junctionSurfaces !== false && detailedRoads()) { taperEnds(detail, curves.list); guessedLines(detail, curves.dash ? curves.dash.pl : []); slantedOverLanes(detail, curves.list); } // a road's lines give way only where junction lane lines are drawn along it (2.15.0): a lone junction lane lying along a motorway left it with no lines at all
  if (level === 0 && SET.junctionSurfaces !== false && detailedRoads()) curves.surf = junctionSurfaces(curves.list, cmarks, detail);
  const ylinks = level === 0 && SET.junctionSurfaces !== false && detailedRoads() ? centreLinks(detail) : null;
  if (curves.surf) { curves.all = new Path2D(); curves.list.forEach((pts, i) => { if (!curves.surf.used.has(i)) line(pts, curves.all); }); } // the crossroads' own lanes are its surface now
  // bridges and overpasses (maps built with 2.12+): drawn last, on top of what they cross
  const bridges = [];
  // with road surfaces the roads' white edge lines run along the shoulder's outer edge (tools/surfaces.mjs, EDGE_IN), so
  // a bridge's do too (2.15.0): at the lane's edge they stepped in by the shoulder's width where the road ran onto it
  const surfOn = level === 0 && !!(data.s && data.s.f) && SET.roadSurfaces !== false && SET.trueWidths !== false;
  for (let [cls, , enc, left, right, flags, shL, shR, h] of data.g || []) {
    const unknown = left < 0 || right < 0; if (unknown) { left = 0; right = 1; }
    let pts = SET.smoothRoads !== false ? smoothLine(dec(enc)) : dec(enc);
    let sl = shL ?? (cls === 0 ? 1.5 : 0.6), sr = shR ?? (cls === 0 ? 1.5 : 0.6), off = 0;
    const snap = level === 0 ? bridgeSnap(pts, left, right, detail, curves && curves.list) : null; // the road it carries on from: same place, same widths
    if (snap) { pts = shiftLine(pts, snap.s0, snap.s1); off = snap.off; if (snap.sl !== undefined) { sl = snap.sl; sr = snap.sr; } }
    const path = new Path2D(); line(pts, path);
    bridges.push({ cls, h: h || 0, path, sl, sr, w: Math.max(1, left + right) * LANE_W, lt: { detail: [{ pts, left, right, off, cls, marks: !unknown && (!(flags & 1) || lineLen(pts) > 80), sl, sr, edgeOut: surfOn }], marks: null } });
  }
  const ferries = new Path2D(), ferryPts = []; for (const [enc] of data.f || []) { const p = dec(enc); line(p, ferries); ferryPts.push(p); }
  const pois = (data.i || []).map(([kind, x, y, label]) => ({ kind, x: tx * size + x / 2, y: ty * size + y / 2, label: label || '' }));
  let bldPath = null; const blds = [];
  if (data.b && data.b.length) {
    bldPath = new Path2D();
    const onRoad = roadCover(detail, data.c ? curves.list : [], bridges);
    for (const [h, enc] of data.b) {
      const pts = dec(enc);
      if (onRoad(pts)) continue; // a model standing on the road (sign gantries, overpass parts, ...): not a building
      poly(pts, bldPath);
      let cx = 0, cy = 0; for (let i = 0; i < pts.length; i += 2) { cx += pts[i]; cy += pts[i + 1]; }
      blds.push({ h, pts, cx: tx * size + cx / (pts.length / 2), cy: ty * size + cy / (pts.length / 2) });
    }
  }
  // road surface (map format 14, 2.13.0): all the asphalt round here as one shape, with its edge lines traced round it
  let surf = null;
  if (level === 0 && data.s && data.s.f && SET.roadSurfaces !== false && SET.trueWidths !== false) {
    const dm = (enc, p, close) => { let x = 0, y = 0; for (let i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; if (i) p.lineTo(x / 10, y / 10); else p.moveTo(x / 10, y / 10); } if (close) p.closePath(); };
    surf = { fill: new Path2D(), edge: new Path2D() };
    for (const r of data.s.f) dm(r, surf.fill, true);
    for (const l of data.s.e || []) dm(l, surf.edge, false);
  }
  // painted lines (map format 17, 2.17.0): worked out with the map (tools/markings.mjs), grouped by how they look
  let paint = null;
  if (level === 0 && data.m) { paint = new Map(); for (const [type, zone, cc, br, enc] of data.m.l) { if (type[0] === 'A') { const k = `${br}|A`; let g = paint.get(k); if (!g) paint.set(k, (g = { br, type: 'A', zone, cc, path: new Path2D() })); arrowInto(g.path, enc[0] / 10, enc[1] / 10, enc[2], type.slice(1), cc === 'US' ? 5 : 6); continue; } const k = `${br}|${type}|${zone}|${cc}`; let g = paint.get(k); if (!g) paint.set(k, (g = { br, type, zone, cc, path: new Path2D(), y: 0 })); let x = 0, y = 0; for (let i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; if (i) g.path.lineTo(x / 10, y / 10); else g.path.moveTo(x / 10, y / 10); } } paint = [...paint.values()]; }
  return { ferryPts, paint, arrows: level === 0 && data.m ? data.m.l.filter((l) => l[0][0] === 'A') : null, lh: data.k === 'GB', ox: tx * size, oy: ty * size, surf, areas: group(data.a || []), prefabs: group(data.p || []), roads, detail, ylinks, bldPath, blds, wide: wide.size ? [...wide.values()] : null, marks: null, lanes: lanes.map((l, i) => (counts[i] ? l / counts[i] : 2)), ferries, hasFerry: (data.f || []).length > 0, bridges, pois, curves: curves.n ? curves : null };
}
// ---- lane markings (built the first time a tile is seen up close)
const LANE_W = 4.5;
// "zoom %": 100 = closest the map goes (0.3 m per pixel), 0 = whole country (2000 m per pixel), on a log scale
const Z_NEAR = 0.3, Z_FAR = 2000, Z_SPAN = Math.log(Z_FAR / Z_NEAR);
const Z_MIN = 0.05; // closest you can zoom: well past 100% (100% = Z_NEAR), for yards and backing up
const zoomPct = (mpp) => Math.max(0, Math.min(130, 100 * Math.log(Z_FAR / mpp) / Z_SPAN));
const mppAt = (pct) => Z_FAR / Math.exp((pct / 100) * Z_SPAN);
const shown = (key) => zoomPct(S.view.mpp) >= SET[key] - 0.01;
// a road moved sideways: s0 m right of travel at its first point, s1 at its last, changing evenly along it (as tools/surfaces.mjs)
// A bridge lines up with the road it carries on from (2.15.0): the road was moved sideways to meet its junctions and has
// its own centre gap and shoulders, the bridge didn't, so the lane lines jogged where the road ran onto it. Each end
// takes the sideways offset of the road ending there (same lanes, same direction, within 3 m); one matched end sets both.
function bridgeSnap(pts, left, right, detail, cl) {
  const n = pts.length / 2; if (n < 2) return null;
  const endAt = (k, kk) => { const x = pts[2 * k], y = pts[2 * k + 1], dx = pts[2 * kk] - x, dy = pts[2 * kk + 1] - y, l = Math.hypot(dx, dy) || 1; return [x, y, dx / l, dy / l]; };
  const look = (x, y, ux, uy, into) => { // ux, uy: from the bridge end into the bridge; into: +1 start, -1 end
    // the nearest point on a road with the same lanes running the bridge's way: the road it carries on from (its end
    // meets the bridge's) or the one it's a piece of (the bridge lies along it)
    let best = null;
    for (const d of detail) {
      if (d.left !== left || d.right !== right) continue;
      const p = d.pts, m = p.length / 2;
      for (let i = 0; i + 1 < m; i++) {
        const x0 = p[2 * i], y0 = p[2 * i + 1], sx = p[2 * i + 2] - x0, sy = p[2 * i + 3] - y0, l2 = sx * sx + sy * sy; if (l2 < 1e-6) continue;
        const tt = Math.max(0, Math.min(1, ((x - x0) * sx + (y - y0) * sy) / l2)), qx = x0 + sx * tt, qy = y0 + sy * tt, dist = Math.hypot(qx - x, qy - y); if (dist > 3) continue;
        const l = Math.sqrt(l2); if (((sx * ux + sy * uy) / l) * into < 0.9) continue; // the road runs the same way as the bridge
        if (!best || dist < best.dist) best = { dist, lat: (qx - x) * -uy + (qy - y) * ux, d };
      }
    }
    return best;
  };
  // or a junction's own lanes (one-way bridges): the one sideways move that puts the most bridge lanes onto lane ends there
  const nl = Math.max(left, right), fwd = right > 0 ? 1 : -1;
  const lanes = (x, y, ux, uy, into) => {
    if (!cl || (left && right)) return null;
    const lats = [];
    for (const p of cl) { const m = p.length / 2; if (m < 2) continue;
      for (const [k, kk] of [[0, 1], [m - 1, m - 2]]) {
        const qx = p[2 * k], qy = p[2 * k + 1]; if (Math.hypot(qx - x, qy - y) > (nl + 1) * LANE_W) continue;
        let vx = p[2 * k] - p[2 * kk], vy = p[2 * k + 1] - p[2 * kk + 1]; const vl = Math.hypot(vx, vy) || 1; vx /= vl; vy /= vl; // pointing out of the curve
        const dir = k === 0 ? -1 : 1; // travel at that end: out of the curve (k = last) or into it (k = 0)
        const along = (qx - x) * ux + (qy - y) * uy; if (Math.abs(along) > 2.5) continue;
        if ((vx * ux + vy * uy) * dir * into * fwd < 0.9) continue; // the lane's travel runs the bridge's way
        lats.push((qx - x) * -uy + (qy - y) * ux);
      } }
    if (!lats.length) return null;
    const want = []; for (let i = 0; i < nl; i++) want.push((i + 0.5 - nl / 2) * LANE_W);
    let best = null;
    for (const l of lats) for (const w of want) { const sft = l - w; if (Math.abs(sft) > 3.4) continue; let hit = 0, res = 0;
      for (const w2 of want) { let bb = null; for (const l2 of lats) { const r = l2 - w2 - sft; if (Math.abs(r) < 0.6 && (bb === null || Math.abs(r) < Math.abs(bb))) bb = r; } if (bb !== null) { hit++; res += Math.abs(bb); } }
      if (!best || hit > best.hit || (hit === best.hit && res < best.res)) best = { hit, res, lat: sft }; }
    return best && best.hit >= Math.min(nl, 2) ? best : null;
  };
  const [ax, ay, aux, auy] = endAt(0, 1), [bx, by, bux, buy] = endAt(n - 1, n - 2);
  const a = look(ax, ay, aux, auy, 1) || lanes(ax, ay, aux, auy, 1), b = look(bx, by, bux, buy, -1) || lanes(bx, by, bux, buy, -1); if (!a && !b) return null;
  // shiftLine moves points to the left of travel (start to end) by d; at the far end "into the bridge" is backwards
  const s0 = a ? a.lat : -b.lat, s1 = b ? -b.lat : a.lat, src = (a && a.d) || (b && b.d);
  return { s0: Math.abs(s0) < 3.4 ? s0 : 0, s1: Math.abs(s1) < 3.4 ? s1 : 0, off: src ? src.off || 0 : 0, sl: src ? src.sl : undefined, sr: src ? src.sr : undefined };
}
function shiftLine(pts, s0, s1) {
  const n = pts.length / 2; if (n < 2 || (!s0 && !s1)) return pts;
  const cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]));
  const L = cum[n - 1] || 1, out = new Array(pts.length);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = pts[2 * b] - pts[2 * a], dy = pts[2 * b + 1] - pts[2 * a + 1], l = Math.hypot(dx, dy) || 1;
    const t = cum[i] / L, d = s0 + (s1 - s0) * t;
    out[2 * i] = pts[2 * i] - (dy / l) * d; out[2 * i + 1] = pts[2 * i + 1] + (dx / l) * d;
  }
  return out;
}
function offsetInto(path, pts, d) {
  const n = pts.length / 2; if (n < 2) return;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const dx = pts[2 * b] - pts[2 * a], dy = pts[2 * b + 1] - pts[2 * a + 1], L = Math.hypot(dx, dy) || 1;
    const x = pts[2 * i] - (dy / L) * d, y = pts[2 * i + 1] + (dx / L) * d; // +d = right of travel (y grows south)
    if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
  }
}
// Lane lines (and, when zoomed out past real size, roads drawn wider by k so lanes stay readable).
// Divided highways grow outward from the median so the two sides don't run into each other.
function laneMarks(t, k = 1) {
  if (t.marks && t.marks.k === k) return t.marks;
  const W = LANE_W * k, m = { k, yellow: new Path2D(), dash: new Path2D(), edge: new Path2D(), fill: new Map() };
  const fillPath = (cls, w) => { const key = `${cls}|${Math.round(w * 4) / 4}`; if (!m.fill.has(key)) m.fill.set(key, { cls, w, path: new Path2D() }); return m.fill.get(key).path; };
  const polyPath = (cls) => { const key = `${cls}|poly`; if (!m.fill.has(key)) m.fill.set(key, { cls, w: 0, poly: true, path: new Path2D() }); return m.fill.get(key).path; };
  for (const { pts: fp, mpts, mseg, cut, left, right, off = 0, cls, marks: mk, sl: sl0, sr: sr0, tp, edgeOut } of t.detail) {
    const segs = (cut || [mpts || fp]).filter((q) => q.length >= 4), marks = mk && segs.length; // the stretches that get edge lines
    const dsegs = mseg ? mseg.filter((q) => q.length >= 4) : segs; // and dashed lane lines (not where a junction's own lanes run: they have theirs)
    const real = SET.trueWidths !== false, sl = real ? sl0 : (cls === 0 ? 1.5 : 0.6), sr = real ? sr0 : (cls === 0 ? 1.5 : 0.6), sh = sl + sr;
    if (left && right) { // two-way road: double yellow in the middle; asphalt from the left shoulder to the right one
      const O = off / 2; // half the centre gap: each side's lanes start this far from the line (0 on older maps)
      if (off > 5) { offsetInto(fillPath(cls, left * W + sl), fp, -O - (left * W + sl) / 2); offsetInto(fillPath(cls, right * W + sr), fp, O + (right * W + sr) / 2); } // a grass median (wider than 5 m): two carriageways
      else if (tp && real) taperPoly(polyPath(cls), fp, -left * W - O, right * W + O, sl, sr, tp); else offsetInto(fillPath(cls, (left + right) * W + off + sh), fp, ((right - left) / 2) * W + (sr - sl) / 2);
      if (!marks) continue;
      for (const pts of segs) {
        if (O) { offsetInto(m.yellow, pts, -O); offsetInto(m.yellow, pts, O); } else { offsetInto(m.yellow, pts, -0.22 * k); offsetInto(m.yellow, pts, 0.22 * k); } // a turn lane or median: a yellow line each side of it
        const eR = edgeOut ? sr : 0, eL = edgeOut ? sl : 0; // edgeOut: at the shoulder's edge, as the road surface draws it
        offsetInto(m.edge, pts, right * W + O + eR - 0.4 * k); offsetInto(m.edge, pts, -left * W - O - eL + 0.4 * k);
      }
      for (const pts of dsegs) { for (let i = 1; i < right; i++) offsetInto(m.dash, pts, O + i * W); for (let i = 1; i < left; i++) offsetInto(m.dash, pts, -O - i * W); }
    } else { // one carriageway of a divided road: yellow on the median side, white on the outside
      const n = Math.max(1, left || right), fwd = right > 0 ? 1 : -1, inner = -fwd * (n * LANE_W) / 2;
      const shIn = fwd > 0 ? sl : sr, shOut = fwd > 0 ? sr : sl; // median-side and outside shoulders
      if (tp && real) taperPoly(polyPath(cls), fp, -(n * W) / 2, (n * W) / 2, sl, sr, tp); else offsetInto(fillPath(cls, n * W + sh), fp, inner + fwd * ((n * W) / 2 + (shOut - shIn) / 2));
      if (!marks) continue;
      for (const pts of segs) {
        offsetInto(m.yellow, pts, inner + fwd * 0.4 * k); offsetInto(m.edge, pts, inner + fwd * (n * W + (edgeOut ? shOut : 0) - 0.4 * k));
      }
      for (const pts of dsegs) for (let i = 1; i < n; i++) offsetInto(m.dash, pts, inner + fwd * i * W);
    }
  }
  for (const { pts, O } of t.ylinks || []) { if (O) { offsetInto(m.yellow, pts, -O); offsetInto(m.yellow, pts, O); } else { offsetInto(m.yellow, pts, -0.22 * k); offsetInto(m.yellow, pts, 0.22 * k); } } // centre lines across small junction pieces (centreLinks)
  m.fill = [...m.fill.values()];
  return (t.marks = m);
}
// ---- real-world water, parks and land cover
const NATURE_ORDER = [5, 1, 2, 3, 4, 0]; // dry, desert, forest, wetland, park, water
function decodeNature(level, key, data) {
  const size = S.nature.levels[level].size, [tx, ty] = key.split('_').map(Number), kinds = new Map(), rivers = new Map();
  for (const [kind, ...rings] of data.p || []) {
    if (!kinds.has(kind)) kinds.set(kind, new Path2D());
    const p = kinds.get(kind);
    for (const enc of rings) { let x = 0, y = 0; for (let i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; if (i) p.lineTo(x, y); else p.moveTo(x, y); } p.closePath(); }
  }
  for (const [w, enc] of data.l || []) {
    const k = w & 127; if (!rivers.has(k)) rivers.set(k, new Path2D());
    const p = rivers.get(k); let x = 0, y = 0;
    for (let i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; if (i) p.lineTo(x, y); else p.moveTo(x, y); }
  }
  const borders = [new Path2D(), new Path2D()]; let nb = 0; // 0 = state / province lines, 1 = country borders
  for (const [kind, enc] of data.b || []) { const p = borders[kind ? 1 : 0]; let x = 0, y = 0; for (let i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; if (i) p.lineTo(x, y); else p.moveTo(x, y); } nb++; }
  return { ox: tx * size, oy: ty * size, kinds, rivers: [...rivers.entries()], borders: nb ? borders : null };
}
function getNature(level, key) {
  const id = `N${level}/${key}`, t = S.tiles.get(id);
  if (t) { t.used = performance.now(); return t.data; }
  if (inflight.has(id) || inflight.size > 12) return null;
  inflight.add(id);
  fetch(`/nature/${S.game}/N${level}/${key}.json?v=${PAGE_VER}`).then((r) => r.json()).then((d) => { if (S.nature) { S.tiles.set(id, { data: decodeNature(level, key, d), used: performance.now() }); S.dirty = true; } }).catch(() => {}).finally(() => inflight.delete(id));
  return null;
}
const inflight = new Set();
let l0Gen = 0; // counts close-up map pieces loaded (the route-in-your-lane line is worked out again when it changes)
function getTile(level, key) {
  const id = `${level}/${key}`, t = S.tiles.get(id);
  if (t) { t.used = performance.now(); return t.data; }
  if (inflight.has(id) || inflight.size > 12) return null;
  inflight.add(id);
  // ?v= the map's build time: a rebuilt map gets new addresses, so browsers can't keep showing the old tiles
  fetch(`/tiles/${S.game}/L${level}/${key}.json?v=${encodeURIComponent(S.meta.builtAt || '')}`).then((r) => r.json()).then((d) => {
    S.tiles.set(id, { data: decodeTile(level, key, d), used: performance.now() }); S.dirty = true; if (level === 0) l0Gen++;
    if (S.tiles.size > 400) for (const [k] of [...S.tiles.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, 100)) S.tiles.delete(k);
  }).catch(() => {}).finally(() => inflight.delete(id));
  return null;
}

// ============================================================ rendering
const shade = (hex, amt) => { const n = parseInt(hex.slice(1), 16); const f = (c) => Math.max(0, Math.min(255, Math.round(c + amt * 255))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const lum = (hex) => { const [r, g, b] = rgbOf(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
const mix = (a, b, t) => { const A = rgbOf(a), B = rgbOf(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; };
const natCache = {};
function natureColors(bg) {
  if (natCache[bg]) return natCache[bg];
  const light = lum(bg) > 0.5;
  // [color, strength] for a dark and a light background
  const T = light
    ? { base: ['#cfe3bf', 0.55], 5: ['#e9dfbf', 0.7], 1: ['#ecd9b0', 0.75], 2: ['#b9d9a6', 0.7], 3: ['#b8dccf', 0.6], 4: ['#a5d69a', 0.8], 0: ['#9fc6f0', 0.9] }
    : { base: ['#3f6b3c', 0.1], 5: ['#8f7f55', 0.13], 1: ['#a98a5a', 0.2], 2: ['#2f6b3a', 0.24], 3: ['#2f7464', 0.22], 4: ['#2e8c4c', 0.32], 0: ['#2b5f93', 0.5] };
  const o = {}; for (const k in T) o[k] = mix(bg, T[k][0], T[k][1]);
  return (natCache[bg] = o);
}
// Apple Maps-like styles. "auto" switches between day and night with the in-game clock.
const MAP_STYLES = {
  night: { backgroundColor: '#1c2632', landColor: '#232f3c', roadColor: '#4f5a68', routeColor: '#2f8cff', sky: '#121a24',
    nat: { base: '#1d2b33', 5: '#252c31', 1: '#2a2b2e', 2: '#17423d', 3: '#183d3f', 4: '#15584e', 0: '#0f2b48' } },
  day: { backgroundColor: '#eef0ea', landColor: '#f6f5f1', roadColor: '#ffffff', routeColor: '#1a7cff', sky: '#dfe9f2',
    nat: { base: '#e2eed9', 5: '#eee8d6', 1: '#f0e4c5', 2: '#bfe1a8', 3: '#c3e2d5', 4: '#a6dc92', 0: '#9cc8f2' } },
};
function mapStyle() {
  const st = P().mapStyle || 'custom';
  if (st === 'auto') { const m = S.t && S.t.time ? S.t.time % 1440 : 12 * 60; return MAP_STYLES[m < 6 * 60 || m >= 20 * 60 ? 'night' : 'day']; }
  return MAP_STYLES[st] || null;
}
// panels and buttons follow the map style (Light / Dark / Auto); "My colors" uses the Text theme setting
const uiLight = () => { const ms = mapStyle(); return ms ? ms === MAP_STYLES.day : P().textTheme === 'light'; };
const routeColor = () => (mapStyle() || P()).routeColor;
function palette() {
  const ms = mapStyle(), p = ms ? { ...P(), ...ms } : P(), land = p.landColor, road = p.roadColor;
  return {
    bg: p.backgroundColor,
    area: [road, land, shade(land, -0.02), shade(land, 0.02) + '', shade(land, 0.04), shade(land, 0.03), shade(land, 0.03), shade(land, 0.03), shade(land, 0.03)],
    green: 'rgba(14,166,116,0.10)',
    road: [shade(road, 0.16), shade(road, 0.08), road, shade(road, -0.04)],
    casing: [shade(road, -0.12), shade(road, -0.1), shade(road, -0.1), shade(road, -0.1)],
    nat: ms ? ms.nat : natureColors(p.backgroundColor),
    bld: ms && ms === MAP_STYLES.day ? { foot: '#e2e2e6', roof: '#eceef2', wallA: '#cfd2d8', wallB: '#dcdfe4', edge: 'rgba(0,0,0,.08)' }
      : ms ? { foot: '#2e3a48', roof: '#3d4c5e', wallA: '#2a3544', wallB: '#334152', edge: 'rgba(255,255,255,.06)' }
      : { foot: shade(land, 0.05), roof: shade(land, 0.12), wallA: shade(land, 0.02), wallB: shade(land, 0.07), edge: 'rgba(127,127,127,.15)' },
    lightBg: lum(p.backgroundColor) > 0.5,
    // asphalt when lanes are drawn (white lane lines need a darker road under them)
    asphalt: ms === MAP_STYLES.day ? ['#8f959e', '#868c95'] : ms ? ['#3a4452', '#2a323d'] : lum(road) > 0.6 ? [shade(road, -0.38), shade(road, -0.45)] : [shade(road, 0.02), shade(road, -0.1)],
    sky: ms ? ms.sky : shade(p.backgroundColor, lum(p.backgroundColor) > 0.5 ? 0.04 : -0.04).replace(/rgb\((\d+),(\d+),(\d+)\)/, (_, r, g, b) => '#' + [r, g, b].map((v) => (+v).toString(16).padStart(2, '0')).join('')),
  };
}
let dpr = 1, W = 0, H = 0;           // the map (ground) canvas: logical size and pixel ratio
let SW = 0, SH = 0, odpr = 1, G3 = null; // screen size, overlay pixel ratio, 3D projection (null = flat map)
const ov = $('map-ov'), octx = ov.getContext('2d');
let uctx = ctx, udpr = 1;             // where icons, labels and the truck are drawn (overlay in 3D)
const TILT = 40;
const want3d = () => !!SET.view3d && !S.overview && !yardOn(); // a yard is easier to read flat, from above
const yardOn = () => !!(S.yard && SET.yardZoom !== false && S.follow && !S.overview && S.tab === 'drive');
// the close-up: within SPOT_NEAR m of the exact trailer (pickup) or drop-off spot flag, keep SPOT_PAD m of room around the truck and the flag
const SPOT_NEAR = 80, SPOT_PAD = 8;
const spotNow = () => { if (SET.spotZoom === false || !S.yard || !S.flags) return null; const f = S.flags[S.yard.kind]; return f && f.exact ? f : null; };
// your +/- zoom in the yard: a factor on the yard view (or on the close-up), allowed to go all the way in to the closest zoom (~120%)
function yardZoomBy(mpp) {
  if (S.closeFit) { SET.closeK = Math.max(Z_MIN / S.closeFit, Math.min(20, mpp / S.closeFit)); return; }
  if (S.yardFit) SET.yardK = Math.max(Z_MIN / S.yardFit, Math.min(3, mpp / S.yardFit));
}
const PANE = { x: 0, y: 0 };
const Q3 = [1.0, 0.8, 0.65]; // 3D ground resolution steps; the map steps down when the iPad can't keep up
function resize() {
  odpr = Math.min(window.devicePixelRatio || 1, 2);
  const pr = $('mappane').getBoundingClientRect(); PANE.x = pr.left; PANE.y = pr.top;
  SW = Math.max(1, Math.round(pr.width)) || innerWidth; SH = Math.max(1, Math.round(pr.height)) || innerHeight;
  const on = want3d(); S.is3d = on; document.body.classList.toggle('view3d', on);
  if (on) {
    // tilted map: a bigger flat canvas, leaned back so the road ahead runs to the horizon
    const A = (TILT * Math.PI) / 180, p = 1.4 * SH, top = 1.3 * SH, bottom = 0.36 * SH;
    W = Math.round(1.66 * SW); H = Math.round(top + bottom); dpr = Q3[S.q3 || 0]; // tilted ground: normal resolution (text and icons are on the sharp overlay)
    G3 = { sin: Math.sin(A), cos: Math.cos(A), p, ox: W / 2, oy: top, sox: SW / 2, soy: SH * 0.72 };
    Object.assign(canvas.style, { position: 'absolute', inset: 'auto', left: `${G3.sox - G3.ox}px`, top: `${G3.soy - G3.oy}px`, width: `${W}px`, height: `${H}px`, transformOrigin: `${G3.ox}px ${G3.oy}px`, transform: `perspective(${p}px) rotateX(${TILT}deg)` });
  } else {
    G3 = null; W = SW; H = SH; dpr = odpr;
    Object.assign(canvas.style, { position: '', inset: '', left: '', top: '', width: '', height: '', transformOrigin: '', transform: '' });
  }
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  ov.width = Math.round(SW * odpr); ov.height = Math.round(SH * odpr);
  uctx = G3 ? octx : ctx; udpr = G3 ? odpr : dpr;
  S.dirty = true;
}
addEventListener('resize', resize);
const TOP = 120, BOTTOM = 160;
function anchor() { if (G3) return [G3.ox, G3.oy]; if (S.overview || yardOn()) return [(W - 70) / 2, (TOP + H - BOTTOM) / 2]; return S.follow && !SET.northUp ? [W / 2, H * 0.64] : [W / 2, H * 0.55]; }
function viewMatrix(ox = 0, oy = 0) {
  const v = S.view, th = -v.rot * Math.PI / 180, s = dpr / v.mpp;
  const a = s * Math.cos(th), b = s * Math.sin(th), c = -s * Math.sin(th), d = s * Math.cos(th), [ax, ay] = anchor();
  return [a, b, c, d, ax * dpr - (a * (v.cx - ox) + c * (v.cy - oy)), ay * dpr - (b * (v.cx - ox) + d * (v.cy - oy))];
}
// ground canvas coordinates (the flat map) <-> world
function w2g(x, y) { const [a, b, c, d, e, f] = viewMatrix(); return [(a * x + c * y + e) / dpr, (b * x + d * y + f) / dpr]; }
function g2w(sx, sy) { const [a, b, c, d, e, f] = viewMatrix(); const X = sx * dpr - e, Y = sy * dpr - f, det = a * d - b * c; return [(d * X - c * Y) / det, (-b * X + a * Y) / det]; }
// screen <-> world: in 3D the flat map is tilted back with a CSS perspective, so project through it
function g2s(gx, gy) { if (!G3) return [gx, gy]; const dx = gx - G3.ox, dy = gy - G3.oy, sc = G3.p / (G3.p - dy * G3.sin); return [G3.sox + dx * sc, G3.soy + dy * G3.cos * sc]; }
function w2s(x, y) { const g = w2g(x, y); return G3 ? g2s(g[0], g[1]) : g; }
function s2w(sx, sy) {
  if (!G3) return g2w(sx, sy);
  const Y = sy - G3.soy, den = Math.max(G3.p * 0.06, G3.p * G3.cos + Y * G3.sin), dy = (Y * G3.p) / den, dx = ((sx - G3.sox) * (G3.p - dy * G3.sin)) / G3.p;
  return g2w(G3.ox + dx, G3.oy + dy);
}
function visibleTiles(level, src = S.meta, set = S.tileSet) {
  const size = src.levels[level].size, pts = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => g2w(x, y));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.floor(Math.min(...xs) / size), x1 = Math.floor(Math.max(...xs) / size), y0 = Math.floor(Math.min(...ys) / size), y1 = Math.floor(Math.max(...ys) / size);
  const out = []; if ((x1 - x0 + 1) * (y1 - y0 + 1) > 220) return out;
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = `${x}_${y}`; if (set[level].has(k)) out.push(k); }
  return out;
}
function drawNature(C) {
  const mpp = S.view.mpp, z = zoomPct(mpp), wantB = SET.zStates > 0 && z <= SET.zStates + 0.01;
  if (!S.nature || (!P().natureLayer && !wantB)) return;
  const nl = mpp < 40 ? 0 : 1, N = C.nat;
  const tiles = visibleTiles(nl, S.nature, S.nature.sets).map((k) => getNature(nl, k)).filter(Boolean);
  if (P().natureLayer) drawNatureFill(C, tiles, mpp, N);
  if (wantB) { // state lines (dashed) and country borders, fading in over the last few % past your setting
    const light = uiLight(), a = Math.min(1, (SET.zStates - z) / 3 + 0.45);
    ctx.lineJoin = 'round'; ctx.lineCap = 'butt'; ctx.globalAlpha = a;
    for (const t of tiles) {
      if (!t.borders) continue; ctx.setTransform(...viewMatrix(t.ox, t.oy));
      ctx.strokeStyle = light ? 'rgba(120,96,150,.55)' : 'rgba(196,178,226,.42)'; ctx.lineWidth = 1.4 * mpp; ctx.setLineDash([7 * mpp, 5 * mpp]); ctx.stroke(t.borders[0]);
      ctx.setLineDash([]); ctx.strokeStyle = light ? 'rgba(110,86,140,.7)' : 'rgba(206,190,236,.55)'; ctx.lineWidth = 2.4 * mpp; ctx.stroke(t.borders[1]);
    }
    ctx.globalAlpha = 1; ctx.lineCap = 'round';
  }
}
function drawNatureFill(C, tiles, mpp, N) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = N.base; ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const kind of NATURE_ORDER) for (const t of tiles) {
    const p = t.kinds.get(kind); if (!p) continue;
    ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.fillStyle = N[kind]; ctx.fill(p, 'nonzero');
  }
  ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = N[0];
  for (const t of tiles) { ctx.setTransform(...viewMatrix(t.ox, t.oy)); for (const [w, p] of t.rivers) { ctx.lineWidth = Math.max(mpp < 40 ? 1.1 : 0.7, w * 0.6 / mpp) * mpp; ctx.stroke(p); } }
  if (S.dry) { ctx.setTransform(...viewMatrix(0, 0)); ctx.fillStyle = N.base; ctx.fill(S.dry); } // where the game has a town, there is land
}
// 3D buildings: boxes standing up from their footprints, drawn far to near on the upright layer
function w2s3(x, y, z) {
  const g = w2g(x, y), hz = z / S.view.mpp, dx = g[0] - G3.ox, dy = g[1] - G3.oy;
  const yy = dy * G3.cos - hz * G3.sin, zz = dy * G3.sin + hz * G3.cos, sc = G3.p / (G3.p - zz);
  return [G3.sox + dx * sc, G3.soy + yy * sc];
}
function drawBuildings3D(C) {
  if (!G3 || !S.meta || !shown('zBuildings')) return;
  const list = [];
  for (const k of visibleTiles(0)) { const t = S.tiles.get(`0/${k}`); if (t && t.data.blds.length) for (const b of t.data.blds) list.push([b, t.data]); }
  if (!list.length) return;
  const items = [];
  for (const [b, t] of list) {
    const g = w2g(b.cx, b.cy); if (g[0] < -50 || g[0] > W + 50 || g[1] < 0 || g[1] > H + 40) continue;
    items.push({ b, t, d: g[1] });
  }
  items.sort((p, q) => p.d - q.d);
  const use = items.slice(-900);
  const c = uctx; c.setTransform(udpr, 0, 0, udpr, 0, 0); c.lineJoin = 'round';
  const rot = (S.view.rot * Math.PI) / 180;
  for (const { b, t } of use) {
    const n = b.pts.length / 2, base = [], roof = [];
    for (let i = 0; i < n; i++) { const x = t.ox + b.pts[2 * i], y = t.oy + b.pts[2 * i + 1]; base.push(w2s3(x, y, 0)); roof.push(w2s3(x, y, b.h)); }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ex = b.pts[2 * j] - b.pts[2 * i], ey = b.pts[2 * j + 1] - b.pts[2 * i + 1];
      const face = Math.atan2(ey, ex) - rot; // light from the upper left
      c.beginPath(); c.moveTo(...base[i]); c.lineTo(...base[j]); c.lineTo(...roof[j]); c.lineTo(...roof[i]); c.closePath();
      c.fillStyle = Math.sin(face) > 0 ? C.bld.wallA : C.bld.wallB; c.fill();
    }
    c.beginPath(); roof.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.closePath();
    c.fillStyle = C.bld.roof; c.fill(); c.strokeStyle = C.bld.edge; c.lineWidth = 1; c.stroke();
  }
}
function drawTraffic(C) {
  const mpp = S.view.mpp; if (!P().trafficIcons || !shown('zTraffic') || !S.meta) return;
  let list = S.pois;
  if (mpp >= 5) { list = []; const keys = visibleTiles(0); if (keys.length > 160) return; for (const k of keys) { const t = getTile(0, k); if (t) for (const p of t.pois) if (p.kind === 'light' || p.kind === 'stop') list.push(p); } }
  uctx.setTransform(udpr, 0, 0, udpr, 0, 0); uctx.globalAlpha = Math.min(1, (zoomPct(mpp) - SET.zTraffic) / 3 + 0.4);
  const s = mpp < 0.7 ? 1.15 : mpp < 3 ? 0.95 : 0.8, placed = [];
  for (const p of list) {
    if (p.kind !== 'light' && p.kind !== 'stop') continue;
    const [x, y] = w2s(p.x, p.y); if (x < -20 || y < -20 || x > SW + 20 || y > SH + 20) continue;
    // a 4-way stop has a sign on each corner: show one until you're close enough to tell them apart
    if (placed.some(([a, b]) => Math.abs(a - x) < 22 && Math.abs(b - y) < 22)) continue;
    placed.push([x, y]);
    if (p.kind === 'light') {
      uctx.beginPath(); uctx.roundRect(x - 5.5 * s, y - 13 * s, 11 * s, 26 * s, 4 * s); uctx.fillStyle = '#1c1c1e'; uctx.fill(); uctx.lineWidth = 1.5; uctx.strokeStyle = 'rgba(255,255,255,.85)'; uctx.stroke();
      ['#ff453a', '#ffd60a', '#32d74b'].forEach((c, i) => { uctx.beginPath(); uctx.arc(x, y + (i - 1) * 7.6 * s, 2.7 * s, 0, Math.PI * 2); uctx.fillStyle = c; uctx.fill(); });
    } else {
      const r = 7.5 * s; uctx.beginPath();
      for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; uctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
      uctx.closePath(); uctx.fillStyle = '#d70015'; uctx.fill(); uctx.lineWidth = 1.5; uctx.strokeStyle = '#fff'; uctx.stroke();
      if (s > 1) { uctx.fillStyle = '#fff'; uctx.font = `800 ${4.2 * s}px Jakarta, system-ui`; uctx.textAlign = 'center'; uctx.textBaseline = 'middle'; uctx.fillText('STOP', x, y + 0.3); }
    }
  }
  uctx.globalAlpha = 1;
}
function drawTiles(C) {
  if (!S.meta) return;
  const mpp = S.view.mpp, level = mpp < 5 ? 0 : mpp < 40 ? 1 : 2;
  drawNature(C);
  const levels = level === 0 ? [1, 0] : [level];
  S.pois = []; for (const k of visibleTiles(level)) { const t = getTile(level, k); if (t) S.pois.push(...t.pois); }
  for (const L of levels) {
    const tiles = visibleTiles(L).map((k) => getTile(L, k)).filter(Boolean);
    if (L === 1 && level === 0 && visibleTiles(0).every((k) => S.tiles.has(`0/${k}`))) continue;
    for (const pass of ['areas', 'prefabs']) {
      const list = []; for (const t of tiles) for (const a of t[pass]) list.push([a.z, t, a]);
      list.sort((p, q) => p[0] - q[0]);
      let cur = null;
      for (const [, t, a] of list) {
        if (cur !== t) { ctx.setTransform(...viewMatrix(t.ox, t.oy)); cur = t; }
        const natGreen = a.color === 3 && pass === 'areas' && S.nature && P().natureLayer;
        ctx.fillStyle = natGreen ? C.nat[4] : C.area[a.color] || C.area[1]; ctx.fill(a.path);
        if (a.color === 3 && pass === 'areas' && !natGreen) { ctx.fillStyle = C.green; ctx.fill(a.path); }
      }
    }
    if (L === 0 && shown('zBuildings')) { ctx.fillStyle = C.bld.foot; for (const t of tiles) if (t.bldPath) { ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.fill(t.bldPath); } }
    const px = (cls, ln) => Math.max([4, 3.2, 2.6, 1.8][cls], (Math.max(1, ln) * 3.6 + (cls === 0 ? 4 : 1)) / mpp);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const minPx = [4, 3.2, 2.6, 1.8];
    const lanesOn = L === 0 && detailedRoads() && shown('zLanes'), simpleNear = L === 0 && !detailedRoads() && shown('zLanes'); // simple roads (2.13.9): asphalt grey up close, no lanes
    const inked = lanesOn && painted(); S.asphaltNow = C.asphalt[0];
    const k = lanesOn && !inked ? Math.max(1, Math.min(4, Math.round((5 * mpp / LANE_W) * 4) / 4)) : 1; // keep lanes at least ~5 px wide
    const surfOn = (lanesOn && k === 1) || ((simpleNear || lanesOn) && S.meta.exactRoads && k === 1), sf = (t) => surfOn && t.surf; // simple roads too (2.16.0): the same asphalt without lines, where the map has the game's own road pieces // road surfaces (2.13.0): only at real lane size
    for (const casing of [true, false]) for (let cls = 3; cls >= 0; cls--) for (const t of tiles) {
      if (casing && mpp > 8) continue;
      ctx.setTransform(...viewMatrix(t.ox, t.oy));
      if (sf(t)) { // the whole tile's asphalt as one shape, drawn once (after the smaller roads' turn)
        if (cls === 0) { if (casing) { ctx.strokeStyle = C.asphalt[1]; ctx.lineJoin = 'round'; ctx.lineWidth = 2 * mpp; ctx.stroke(t.surf.fill); } else { ctx.fillStyle = C.asphalt[0]; ctx.fill(t.surf.fill, 'evenodd'); } }
        continue;
      }
      if (cls === 1 && t.curves) { // junction lanes: one lane wide each, under the roads of their class
        const w = lanesOn ? LANE_W * k + 0.6 : Math.max(minPx[1], LANE_W / mpp) * mpp;
        ctx.lineCap = 'round'; ctx.strokeStyle = lanesOn || simpleNear ? (casing ? C.asphalt[1] : C.asphalt[0]) : casing ? C.casing[1] : C.road[1]; // round ends: one curve runs into the next without notches (2.12.12)
        ctx.lineWidth = casing ? w + 2 * mpp : w; ctx.stroke(t.curves.all);
        if (t.curves.surf) { if (casing) { ctx.lineJoin = 'round'; ctx.lineWidth = 2 * mpp; ctx.stroke(t.curves.surf.fill); } ctx.fillStyle = ctx.strokeStyle; ctx.fill(t.curves.surf.fill); } // the crossroads as one surface
      }
      if (lanesOn && t.detail && t.detail.length) { // lane view: roads drawn from the lane geometry
        const m = laneMarks(t, k); ctx.strokeStyle = casing ? C.asphalt[1] : C.asphalt[0];
        for (const g of m.fill) { if (g.cls !== cls) continue; if (g.poly) { ctx.fillStyle = ctx.strokeStyle; ctx.fill(g.path); if (casing) { ctx.lineWidth = 2 * mpp; ctx.lineJoin = 'round'; ctx.stroke(g.path); } continue; } ctx.lineWidth = (casing ? g.w / mpp + 2 : g.w / mpp) * mpp; ctx.stroke(g.path); }
        continue;
      }
      if (t.wide) { // full-detail tile: every road at its real width
        ctx.strokeStyle = simpleNear ? (casing ? C.asphalt[1] : C.asphalt[0]) : casing ? C.casing[cls] : C.road[cls];
        for (const g of t.wide) { if (g.cls !== cls) continue; const w = Math.max(minPx[cls], g.w / mpp); ctx.lineWidth = (casing ? w + 2 : w) * mpp; if (g.caps) { ctx.lineCap = 'butt'; ctx.stroke(g.path); ctx.lineCap = 'round'; ctx.stroke(g.caps); } else ctx.stroke(g.path); } /* the simple roads' lines are in caps at every zoom (2.17.0): between the asphalt look and the regional map they weren't drawn at all */
        continue;
      }
      const w = px(cls, t.lanes[cls]); ctx.lineWidth = (casing ? w + 2 : w) * mpp; ctx.strokeStyle = casing ? C.casing[cls] : C.road[cls]; ctx.stroke(t.roads[cls]);
    }
    if (inked) { const a = Math.min(1, (zoomPct(mpp) - SET.zLanes) / 3 + 0.35) * 0.95; ctx.lineCap = 'butt'; ctx.lineJoin = 'round'; for (const t of tiles) { ctx.setTransform(...viewMatrix(t.ox, t.oy)); drawPaint(t, -1, a); } ctx.lineCap = 'round'; }
    else if (lanesOn) { // lane lines, fading in over the last few % before your setting
      const a = Math.min(1, (zoomPct(mpp) - SET.zLanes) / 3 + 0.35);
      ctx.lineCap = 'butt';
      // ramps and merges inside junction pieces: white edge along the outside of the lanes (white wide, then asphalt on top)
      const ew = Math.max(1.4, 0.2 * k / mpp) * mpp, cw = LANE_W * k + 0.6;
      ctx.lineCap = 'round';
      for (const t of tiles) { if (!t.curves || sf(t)) continue; ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.globalAlpha = a * 0.95; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = cw + 2 * ew; ctx.stroke(t.curves.marked); if (t.curves.surf) { ctx.lineCap = 'round'; ctx.lineWidth = 2 * ew; ctx.stroke(t.curves.surf.curb); } } // the curb round each crossroads
      ctx.globalAlpha = 1;
      for (const t of tiles) { if (!t.curves || sf(t)) continue; ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.strokeStyle = C.asphalt[0]; ctx.lineWidth = cw; ctx.stroke(t.curves.all); if (t.curves.surf) { ctx.fillStyle = C.asphalt[0]; ctx.fill(t.curves.surf.fill); } } // a bit wider than a lane: side-by-side lanes join up with no seam
      // the roads again on top (2.12.12): where a ramp's lanes run into the road, its white edges no longer cut across the
      // road's lanes, so the two read as one continuous road; the road's own lane lines go on top of that below
      for (const t of tiles) {
        if (!t.detail || !t.detail.length || sf(t)) continue;
        const m = laneMarks(t, k); ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.strokeStyle = C.asphalt[0];
        for (const g of m.fill) { if (g.poly) { ctx.fillStyle = C.asphalt[0]; ctx.fill(g.path); continue; } ctx.lineWidth = g.w; ctx.stroke(g.path); }
      }
      ctx.lineCap = 'butt';
      for (const t of tiles) { if (!sf(t)) continue; ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.globalAlpha = a * 0.95; ctx.strokeStyle = '#ffffff'; ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(1.4, 0.2 / mpp) * mpp; ctx.stroke(t.surf.edge); } // edge lines round the surface: no breaks
      ctx.globalAlpha = 1;
      for (const t of tiles) {
        if (!t.detail || !t.detail.length) continue;
        const m = laneMarks(t, k); ctx.setTransform(...viewMatrix(t.ox, t.oy));
        const clip = t.curves && t.curves.surf; // no road lines inside a crossroads: they stop where the road meets it
        if (clip) { ctx.save(); const cp = new Path2D(); cp.rect(-4000, -4000, 10000, 10000); cp.addPath(clip.fill); ctx.clip(cp, 'evenodd'); }
        if (sf(t)) { ctx.save(); ctx.clip(t.surf.fill, 'evenodd'); } // lane lines only on the asphalt (a lane that ends: its line ends with it)
        ctx.globalAlpha = a * 0.95; ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.4, 0.2 * k / mpp) * mpp; if (!sf(t)) ctx.stroke(m.edge);
        ctx.setLineDash([4 * k, 7 * k]); ctx.stroke(m.dash); ctx.setLineDash([]);
        ctx.strokeStyle = '#f5c518'; ctx.lineWidth = Math.max(1.1, 0.16 * k / mpp) * mpp; ctx.stroke(m.yellow);
        if (sf(t)) ctx.restore();
        if (clip) ctx.restore();
      }
      for (const t of tiles) { if (!t.curves || !t.curves.dash) continue; ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.globalAlpha = a * 0.95; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.4, 0.2 * k / mpp) * mpp; ctx.setLineDash([4 * k, 7 * k]); ctx.stroke(t.curves.dash); ctx.setLineDash([]);
        if (t.curves.dash.mid.length) { const d = t.curves.dash; if (d.midK !== k) { d.midK = k; d.midPath = new Path2D(); for (const { pts: q, O } of d.mid) { const h = O > 0.3 ? O + 0.4 * k : 0.22 * k; /* 0.4 m into each lane, where a divided road's own yellow runs */ offsetInto(d.midPath, q, -h); offsetInto(d.midPath, q, h); } } ctx.strokeStyle = '#f5c518'; ctx.lineWidth = Math.max(1.1, 0.16 * k / mpp) * mpp; const cs = sf(t); if (cs) { ctx.save(); ctx.clip(t.surf.fill, 'evenodd'); } ctx.stroke(d.midPath); if (cs) ctx.restore(); } } // only on the asphalt // lane lines between side-by-side lanes in ramps and splits; the centre line between the two directions
      for (const t of tiles) { if (!t.curves || !t.curves.surf) continue; ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.globalAlpha = a * 0.95; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(2, 0.5 * k / mpp) * mpp; ctx.stroke(t.curves.surf.stops); } // stop lines
      ctx.globalAlpha = 1; ctx.lineCap = 'round';
    }
    if (L === 0 && SET.bridges !== false) drawBridges(C, tiles, lanesOn, k, minPx);
    for (const t of tiles) if (t.hasFerry) { ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.setLineDash([6 * mpp, 6 * mpp]); ctx.lineWidth = 2 * mpp; ctx.strokeStyle = '#4a7fb5'; ctx.stroke(t.ferries); ctx.setLineDash([]); }
  }
}
// How a painted line looks in a country (web/markings.json): [dash or null, width in metres, yellow, gap between a double
// line's two lines or 0]. What a country's rules leave out comes from the common European pattern.
const lineLook = new Map();
function lineRule(type, zone, cc) {
  const id = `${type}|${zone}|${cc}`; if (lineLook.has(id)) return lineLook.get(id);
  const R = S.rules || {}, c = R[cc] || {}, E = R.EU || {}, us = cc === 'US', v = (k) => (c[k] !== undefined ? c[k] : E[k]), zk = ['mw', 'ru', 'ur'][zone];
  const w = (zone === 0 ? c.w || E.w : c.wr || c.w || E.wr) || 0.15, of = (o) => (o ? o[zk] || o.ru || null : null), cy = v('centreColour') === 'y';
  const ed = v('edge'), eg = ed && ed[zk] !== undefined ? ed[zk] : null, ew = zone === 2 ? w : zone === 0 ? c.edgeW || w : Math.min(c.edgeW || w, 0.2);
  const r = { L: [of(v('lane')), w, false, 0], LS: [null, w, false, 0], X: [v('aux'), c.auxW || w * 2, false, 0], C: [of(v('centre')), w, cy, 0], CS: [null, w, cy, us || cc === 'N' ? 0.15 : 0], CD: [null, w, cy, 0.15], TO: [null, w, cy, 0], TI: [of(v('centre')), w, cy, 0], ER: [eg, ew, false, 0], EL: [null, ew, v('leftColour') === 'y', 0], G: [null, us ? 0.2 : Math.max(ew, w), false, 0], S: [null, v('stop') || 0.5, false, 0] }[type];
  if (S.rules) lineLook.set(id, r || null); return r;
}
// An arrow on the road (2.18.0) at (x, y), pointing along deg, for a lane that may go the ways in dirs (T ahead, a b c
// right, A B C left): one stem, a branch and a head for each way. len: metres. Every part is wound the same way, so they
// fill as one shape.
function arrowInto(path, x, y, deg, dirs, len) {
  const h = (deg * Math.PI) / 180, c = Math.cos(h), s = Math.sin(h), S = len / 5, put = (P) => { let A = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; A += a[0] * b[1] - b[0] * a[1]; } if (A < 0) P.reverse(); P.forEach(([f, r], i) => { const X = x + (f * c - r * s) * S, Y = y + (f * s + r * c) * S; if (i) path.lineTo(X, Y); else path.moveTo(X, Y); }); path.closePath(); }; // f: metres forward, r: metres right
  const w = 0.17, ahead = dirs.includes('T'), turns = [...dirs].filter((d) => d !== 'T'), ANG = { a: 45, b: 90, c: 135, d: 170 };
  const bar = (f0, r0, f1, r1) => { const df = f1 - f0, dr = r1 - r0, l = Math.hypot(df, dr) || 1, nf = (-dr / l) * w, nr = (df / l) * w; put([[f0 + nf, r0 + nr], [f1 + nf, r1 + nr], [f1 - nf, r1 - nr], [f0 - nf, r0 - nr]]); };
  const head = (f, r, a, z) => { const cf = Math.cos(a), sr = Math.sin(a); put([[f + cf * z * 1.5, r + sr * z * 1.5], [f - sr * z * 0.75, r + cf * z * 0.75], [f + sr * z * 0.75, r - cf * z * 0.75]]); };
  const bend = ahead ? 0 : 0.9; bar(-2.5, 0, ahead ? 1.2 : bend, 0); if (ahead) head(1.2, 0, 0, 0.87);
  for (const d of turns) { const sd = d === d.toLowerCase() ? 1 : -1, a = (ANG[d.toLowerCase()] || 90) * Math.PI / 180, L = ahead ? 0.75 : 0.65, f1 = bend + Math.cos(a) * L, r1 = sd * Math.sin(a) * L; bar(bend - (a > 1 ? 0 : 0.05), 0, f1, r1); if (a > 1) put([[bend + w, -w], [bend + w, w], [bend - w, w], [bend - w, -w]]); head(f1, r1, sd * a, 0.8); }
}
// lines are drawn a little wider than life (the game's lanes are 4.5 m, real ones about 3.6 m), and never under a pixel or so
function drawPaint(t, br, alpha) {
  const mpp = S.view.mpp; if (!t.paint || !S.rules) return; const cut = br < 0 && t.surf; if (cut) { ctx.save(); ctx.clip(t.surf.fill, 'evenodd'); } // never off the asphalt
  for (const g of t.paint) {
    if (g.br !== br) continue; if (g.type === 'A') { if (mpp < 0.9) { ctx.globalAlpha = alpha * Math.min(1, (0.9 - mpp) / 0.25); ctx.fillStyle = '#ffffff'; ctx.fill(g.path, 'nonzero'); } continue; }
    const r = lineRule(g.type, g.zone, g.cc); if (!r) continue; const [dash, w0, yellow, dbl] = r;
    if (mpp > 2.2 && (dash || g.type === 'S')) continue; // too small to tell the dashes apart: solid lines only
    const w = Math.max(w0 * 1.25, 1.15 * mpp); ctx.globalAlpha = alpha * (dash && mpp > 1.4 ? (2.2 - mpp) / 0.8 : 1); ctx.strokeStyle = yellow ? '#f5c518' : '#ffffff'; ctx.setLineDash(dash || []);
    if (dbl) { const gap = Math.max(dbl * 1.25, 1.1 * mpp); if (mpp > 0.9) { ctx.lineWidth = w * 1.5; ctx.stroke(g.path); } else { ctx.lineWidth = 2 * w + gap; ctx.stroke(g.path); ctx.strokeStyle = S.asphaltNow; ctx.lineWidth = gap; ctx.stroke(g.path); } }
    else { ctx.lineWidth = w; ctx.stroke(g.path); }
  }
  if (cut) ctx.restore(); ctx.setLineDash([]); ctx.globalAlpha = 1;
}
const painted = () => detailedRoads() && S.meta && S.meta.exactRoads && S.meta.markings && SET.roadSurfaces !== false && SET.trueWidths !== false; // the map has its painted lines worked out
// Bridges and overpasses: each piece again on top, lowest first, with a shadow and a darker edge so it reads as a deck.
function drawBridges(C, tiles, lanesOn, k, minPx) {
  const list = []; for (const t of tiles) for (const b of t.bridges || []) list.push([b.h, t, b]);
  if (!list.length) return;
  list.sort((p, q) => p[0] - q[0]);
  const mpp = S.view.mpp, a = lanesOn ? Math.min(1, (zoomPct(mpp) - SET.zLanes) / 3 + 0.35) : 1;
  const simpleNear = !lanesOn && mpp < 5 && !detailedRoads() && shown('zLanes'); // simple roads up close: the deck in asphalt grey too
  const paveNear = simpleNear && S.meta.exactRoads && SET.roadSurfaces !== false; // simple roads on real pavement (2.16.0): real deck widths, a soft edge along each side
  ctx.lineCap = 'butt';
  // bridges at the same height go together (2.15.0): borders of all, then their decks, then their lines. The two halves
  // of a divided highway's bridge overlap at the median, and drawn one after the other the second covered the first's
  // yellow edge line and drew its black border across it; now they read as one wide deck, edged only on the outside.
  const groups = []; for (const e of list) { const g = groups[groups.length - 1]; if (g && Math.abs(e[0] - g[0][0]) < 1.5) g.push(e); else groups.push([e]); }
  for (const grp of groups) {
    const items = grp.map(([, t, b]) => { const real = SET.trueWidths !== false, sh = real ? b.sl + b.sr : (b.cls === 0 ? 3 : 1.2);
      return { t, b, fills: lanesOn || paveNear ? laneMarks(b.lt, k).fill : [{ path: b.path, w: Math.max(minPx[b.cls] * mpp, b.w + (simpleNear ? Math.min(1, sh) : sh)) }] }; });
    ctx.lineCap = simpleNear && !paveNear ? 'round' : 'butt'; // simple roads: a bridge is just more road, joined smoothly to the rest
    // a thin black border just outside the deck (2.15.0): it used to be a wide grey edge that made the bridge wider than
    // its road, so the road's edge lines stepped in and out at each end. The deck is now exactly the road's width.
    if (!simpleNear || paveNear) for (const { t, fills } of items) { ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.strokeStyle = paveNear ? 'rgba(45,50,60,.6)' : 'rgba(0,0,0,.85)'; for (const g of fills) { ctx.lineWidth = g.w + 2 * Math.max(1.5 * mpp, 0.25); ctx.stroke(g.path); } } // simple roads: no deck edge, the bridge blends into the road
    for (const { t, b, fills } of items) { ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.strokeStyle = lanesOn || simpleNear ? C.asphalt[0] : C.road[b.cls]; for (const g of fills) { ctx.lineWidth = g.w; ctx.stroke(g.path); } }
    if (!lanesOn) continue;
    for (const { t, b } of items) {
      ctx.setTransform(...viewMatrix(t.ox, t.oy));
      if (painted()) { drawPaint(t, t.bridges.indexOf(b), a * 0.95); continue; }
      const m = laneMarks(b.lt, k);
      ctx.globalAlpha = a * 0.95; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.4, 0.2 * k / mpp) * mpp; ctx.stroke(m.edge);
      ctx.setLineDash([4 * k, 7 * k]); ctx.stroke(m.dash); ctx.setLineDash([]);
      ctx.strokeStyle = '#f5c518'; ctx.lineWidth = Math.max(1.1, 0.16 * k / mpp) * mpp; ctx.stroke(m.yellow);
      ctx.globalAlpha = 1;
    }
  }
  ctx.lineCap = 'round';
}
// ---- route in your lane (2.12.2)
// Up close, the route line runs in the middle of the lanes that go your way instead of on the road's centre line,
// and through junctions it follows the game's own lane curve for the way you go: the right-hand turn lane for a right
// turn, the left-hand one for a left turn (and into the nearest lane after the turn). The turn point sits on that curve.
// Worked out from the close-up map pieces already loaded for the screen, for the next few km of the route.
const LR = { key: '', at: 0, L: null, out: null, outK: -1 };
const LR_BACK = 1400, /* how far back (2.18.0; it was 200 m): inside a big interchange, the lane you came in on decides the way through */ LR_AHEAD = 5000, LR_BLEND = 80, LR_WIN = 120;
// the road under (x, y) going roughly along (hx, hy) in close-up tile t: the road and which way you drive along it
// was: where the line was one point back, on a road (2.18.0). The road that carries on from there is the one, however far
// the route's rough line strays from it (up to 25 m); only without one is it the nearest
function roadUnder(t, x, y, hx, hy, was = null) {
  const G = 16;
  if (!t.segs) { // road pieces on a 16 m grid, once per tile
    t.segs = new Map();
    t.detail.forEach((r, ri) => { const p = r.pts; for (let i = 0; i + 3 < p.length; i += 2) {
      // every square it runs through (2.18.0): long straight pieces were left out before, so on a straight highway there was no road under the line
      const n = Math.max(1, Math.ceil(Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) / (G / 2))); let last = null;
      for (let q = 0; q <= n; q++) { const k = Math.floor((p[i] + ((p[i + 2] - p[i]) * q) / n) / G) * 65536 + Math.floor((p[i + 1] + ((p[i + 3] - p[i + 1]) * q) / n) / G); if (k === last) continue; last = k; let a = t.segs.get(k); if (!a) t.segs.set(k, (a = [])); a.push(ri, i); }
    } });
  }
  // the road's own line within 3.5 m; or, on a divided road (route on the middle of the median), your side's carriageway
  // within 25 m, going your way
  const lx = x - t.ox, ly = y - t.oy, gx = Math.floor(lx / G), gy = Math.floor(ly / G);
  let best = null, keep = null, kd = 4, bd = S.meta && S.meta.exactRoads ? 8 : 25; // maps from 2.16 on have each carriageway in its own place: any further off is another road (a ramp alongside, 2.18.0)
  for (let cx = gx - 2; cx <= gx + 2; cx++) for (let cy = gy - 2; cy <= gy + 2; cy++) {
    const a = t.segs.get(cx * 65536 + cy); if (!a) continue;
    for (let q = 0; q < a.length; q += 2) {
      const r = t.detail[a[q]], p = r.pts, i = a[q + 1], dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L2 = dx * dx + dy * dy; if (!L2) continue;
      const L = Math.sqrt(L2), dot = (dx * hx + dy * hy) / L; if (Math.abs(dot) < 0.85) continue;
      const u = Math.max(0, Math.min(1, ((lx - p[i]) * dx + (ly - p[i + 1]) * dy) / L2)), qx = p[i] + u * dx, qy = p[i + 1] + u * dy, d = Math.hypot(qx - lx, qy - ly);
      if (Math.abs((qx - lx) * dx + (qy - ly) * dy) / L > 1.5) continue; // past its end: in the junction there, not on this road (2.18.0)
      const dir = dot > 0 ? 1 : -1, twoWay = r.left && r.right;
      if (was && d < 25 && (twoWay || (r.right ? dir > 0 : dir < 0))) { // does it carry on from there?
        const vx = (dx / L) * dir, vy = (dy / L) * dir, sd = t.lh ? -1 : 1, mine = dir > 0 === !t.lh ? r.right : r.left, o = twoWay ? sd * ((r.off || 0) / 2 + (mine * LANE_W) / 2) : 0, e = Math.abs(-(p[i] + u * dx - vy * o + t.ox - was[0]) * vy + (p[i + 1] + u * dy + vx * o + t.oy - was[1]) * vx);
        if (e < kd) { kd = e; keep = { d, r, dir, lat: (qx - lx) * -hy + (qy - ly) * hx, ux: vx, uy: vy, dx: qx - lx, dy: qy - ly, lh: !!t.lh }; }
      }
      if (twoWay ? d > 3.5 : (r.right ? dir < 0 : dir > 0) && d > 3.5) continue; // the other way's carriageway: not yours
      if (d < bd) { bd = d; best = { r, dir, lat: (qx - lx) * -hy + (qy - ly) * hx, ux: dx / L * dir, uy: dy / L * dir, dx: qx - lx, dy: qy - ly, lh: !!t.lh }; }
    }
  }
  // the route runs right along a two-way road's own line: that's the road, whatever else carries on from where you were.
  // Some roads have two leftover one-way lines on top of them, and the line went onto the oncoming one (2.18.3, Kavala)
  if (keep && best && keep.r !== best.r && best.r.left && best.r.right && bd < 1.5 && keep.d > 4) return best;
  return keep || best;
}
// your side of the road as the lane lines are drawn: e = metres right of the route to its left edge (lanes go on to
// the right from there, LANE_W * k each), n = how many lanes
function laneSide(h) {
  const r = h.r;
  if (r.left && r.right && h.lh) { const n = h.dir > 0 ? r.left : r.right; return { e: h.lat - (r.off || 0) / 2 - n * LANE_W, n }; } // driving on the left (UK, 2.18.0)
  if (r.left && r.right) return { e: h.lat + (r.off || 0) / 2, n: h.dir > 0 ? r.right : r.left }; // two-way road: left edge = the double yellow (or the edge of the turn lane)
  const n = Math.max(1, r.left || r.right); return { e: h.lat - (n * LANE_W) / 2, n }; // one side of a divided road: its middle is the line
}
// the lanes to be in from a junction's lane arrows ("Tb>b|T|..." left to right, > marks the ones to use), on a side with
// n lanes: { lo, hi } (0 = leftmost), or null when every lane will do
function lanesToUse(str0, n, right = true) {
  const str = fitLanes(str0, n, right), ls = str.split('|'), act = ls.map((l, i) => (l.includes('>') ? i : -1)).filter((i) => i >= 0);
  if (!act.length || act.length === ls.length) return null;
  const sh = Math.max(0, n - ls.length); // fewer arrows than lanes: they're the right-hand ones
  return { lo: Math.min(n - 1, act[0] + sh), hi: Math.min(n - 1, act[act.length - 1] + sh) };
}
// the junction lane curves of a close-up tile, in map coordinates
function laneCurves(td) {
  if (td.cvs) return td.cvs;
  td.cvs = (td.curves ? td.curves.list : []).filter((p) => p.length >= 4).map((p) => {
    const n = p.length / 2, w = new Float64Array(p.length); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { const x = (w[2 * i] = p[2 * i] + td.ox), y = (w[2 * i + 1] = p[2 * i + 1] + td.oy); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const h = (i, j) => { const dx = w[2 * j] - w[2 * i], dy = w[2 * j + 1] - w[2 * i + 1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
    return { w, n, x0, y0, x1, y1, ha: h(0, 1), hb: h(n - 2, n - 1) };
  });
  return td.cvs;
}
const angOf = (a, b) => Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) * 180 / Math.PI;
// The way through the junction at maneuver mv: the chain of lane curves that follows the route there, in the lane to be in.
// want: [[x, y], [x, y]] just before it, the middles of the outermost lanes that go your way, where they're several: the chain is then the middle between
// the way through in the one and in the other
// after: the road it comes out on, { x, y, nx, ny, w }: its left edge, across, how wide
function laneChain(B, i0, i1, mv, jm, offAt, want = null, after = null) {
  const { X, Y, A } = B, am = A[jm];
  let w0 = jm, w1 = jm; while (w0 > i0 && A[w0 - 1] >= am - LR_WIN) w0--; while (w1 < i1 && A[w1 + 1] <= am + LR_WIN) w1++;
  if (w1 - w0 < 1) return null;
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (let i = w0; i <= w1; i++) { bx0 = Math.min(bx0, X[i]); bx1 = Math.max(bx1, X[i]); by0 = Math.min(by0, Y[i]); by1 = Math.max(by1, Y[i]); }
  bx0 -= 20; by0 -= 20; bx1 += 20; by1 += 20;
  const proj = (px, py) => { // closest point of the route (in the window) to (px, py)
    let bd = Infinity, o = null;
    for (let i = w0; i < w1; i++) {
      const dx = X[i + 1] - X[i], dy = Y[i + 1] - Y[i], L2 = dx * dx + dy * dy; if (!L2) continue;
      const u = Math.max(0, Math.min(1, ((px - X[i]) * dx + (py - Y[i]) * dy) / L2)), qx = X[i] + u * dx, qy = Y[i] + u * dy, d = (qx - px) ** 2 + (qy - py) ** 2;
      if (d < bd) { bd = d; const L = Math.sqrt(L2); o = { d: 0, a: A[i] + u * L, h: [B.H1[2 * i], B.H1[2 * i + 1]], qx, qy, i }; }
    }
    if (o) { o.d = Math.sqrt(bd); o.lat = (px - o.qx) * -o.h[1] + (py - o.qy) * o.h[0]; } // lat > 0: right of the route
    return o;
  };
  const headAt = (a) => { let i = w0; while (i < w1 - 1 && A[i + 1] <= a) i++; const dx = X[i + 1] - X[i], dy = Y[i + 1] - Y[i], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
  // lane curves that run along the route here, the same way
  const sz = S.meta.levels[0].size, C = [];
  for (let tx = Math.floor(bx0 / sz); tx <= Math.floor(bx1 / sz); tx++) for (let ty = Math.floor(by0 / sz); ty <= Math.floor(by1 / sz); ty++) {
    const t = S.tiles.get(`0/${tx}_${ty}`); if (!t) continue;
    for (const c of laneCurves(t.data)) {
      if (c.x1 < bx0 || c.x0 > bx1 || c.y1 < by0 || c.y0 > by1) continue;
      let ok = true;
      for (let k = 0; k < c.n && ok; k++) {
        const pr = proj(c.w[2 * k], c.w[2 * k + 1]); if (!pr || pr.d > 16) { ok = false; break; }
        const a = Math.max(0, k - 1), b = Math.min(c.n - 1, k + 1), dx = c.w[2 * b] - c.w[2 * a], dy = c.w[2 * b + 1] - c.w[2 * a + 1], L = Math.hypot(dx, dy) || 1;
        if ((dx * pr.h[0] + dy * pr.h[1]) / L < 0.3) ok = false;
      }
      if (!ok) continue;
      const pa = proj(c.w[0], c.w[1]), pb = proj(c.w[2 * c.n - 2], c.w[2 * c.n - 1]);
      if (pb.a > pa.a + 1 || (pb.a > pa.a - 4 && Math.hypot(c.w[2 * c.n - 2] - c.w[0], c.w[2 * c.n - 1] - c.w[1]) < 8)) C.push({ c, pa, pb }); // (2.18.0) a piece of a lane can be a metre or two long: without it the lane it belongs to was broken in two
    }
  }
  if (!C.length) return null;
  // chain them: one curve's end is the next one's start
  const succ = C.map((p) => C.map((q, j) => (p !== q && Math.hypot(p.c.w[2 * p.c.n - 2] - q.c.w[0], p.c.w[2 * p.c.n - 1] - q.c.w[1]) < 1.5 && p.c.hb[0] * q.c.ha[0] + p.c.hb[1] * q.c.ha[1] > 0.8 ? j : -1)).filter((j) => j >= 0));
  const hasPred = new Uint8Array(C.length); succ.forEach((l) => l.forEach((j) => (hasPred[j] = 1)));
  const paths = [];
  const walk = (i, path) => { if (paths.length > 300 || path.length > 8) return; path.push(i); if (!succ[i].length) paths.push(path.slice()); else for (const j of succ[i]) if (!path.includes(j)) walk(j, path); path.pop(); };
  C.forEach((_, i) => { if (!hasPred[i]) walk(i, []); });
  const side = /right/.test(mv.mod || '') ? 1 : /left/.test(mv.mod || '') ? -1 : 0;
  let best = null; const fit = [];
  for (const path of paths) {
    const f = C[path[0]], l = C[path[path.length - 1]];
    if (f.pa.a > am + 15 || l.pb.a < am - 15 || l.pb.a - f.pa.a < 8) continue; // must take you through the turn
    if (Math.abs(angOf(headAt(f.pa.a - 10), headAt(l.pb.a + 10)) - angOf(f.c.ha, l.c.hb)) > 35) continue; // and turn the way the route turns
    fit.push({ path, f, l });
    const s1 = side ? side * f.pa.lat : -Math.abs(f.pa.lat - offAt(f.pa.a)), s2 = side ? side * l.pb.lat : 0, s3 = l.pb.a - f.pa.a;
    if (!best || s1 > best.s1 + 1.2 || (s1 > best.s1 - 1.2 && (s2 > best.s2 + 1.2 || (s2 > best.s2 - 1.2 && s3 > best.s3)))) best = { path, f, l, s1, s2, s3 };
  }
  if (!best) return null;
  const line = (path) => { const o = []; path.forEach((ci, k) => { const w = C[ci].c.w; for (let q = k ? 2 : 0; q < w.length; q += 2) o.push(w[q], w[q + 1]); }); return o; };
  let pts = null;
  const endsOn = (p) => { const w = p.l.c.w, n = w.length; if (after) { const t = (w[n - 2] - after.x) * after.nx + (w[n - 1] - after.y) * after.ny; return t > 0.5 && t < after.w - 0.5; } return Math.abs(p.l.pb.lat - best.l.pb.lat) < 1.6 + (want ? Math.hypot(want[1][0] - want[0][0], want[1][1] - want[0][1]) : 0); };
  if (want) { // the way through in the outermost lane on each side, and the line halfway between them
    const pick = (lat, sd) => { let b = null; for (const p of fit) { const w0 = p.f.c.w, ax = w0[0] - lat[0], ay = w0[1] - lat[1], e = Math.abs(-ax * p.f.c.ha[1] + ay * p.f.c.ha[0]); if (e > 1.6 || Math.abs(ax * p.f.c.ha[0] + ay * p.f.c.ha[1]) > 25 || !endsOn(p)) continue; /* ends on the road the route takes, not the other branch */ const v = e < 0.8 ? sd * p.l.pb.lat : -100 - e; if (!b || v > b.v + 0.5 || (v > b.v - 0.5 && p.l.pb.a > b.p.l.pb.a)) b = { p, v }; } return b && b.p; };
    const a = pick(want[0], -1), b = pick(want[1], 1);
    if (a && b && a !== b) {
      const even = (p) => { const L = [0]; for (let i = 2; i < p.length; i += 2) L.push(L[L.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])); return { p, L, T: L[L.length - 1] }; }, at = (e, t) => { const s = t * e.T; let i = 1; while (i < e.L.length - 1 && e.L[i] < s) i++; const u = e.L[i] > e.L[i - 1] ? (s - e.L[i - 1]) / (e.L[i] - e.L[i - 1]) : 0; return [e.p[2 * i - 2] + (e.p[2 * i] - e.p[2 * i - 2]) * u, e.p[2 * i - 1] + (e.p[2 * i + 1] - e.p[2 * i - 1]) * u]; };
      const ea = even(line(a.path)), eb = even(line(b.path)), m = Math.max(4, Math.ceil(Math.max(ea.T, eb.T) / 3)); pts = []; for (let i = 0; i <= m; i++) { const [x0, y0] = at(ea, i / m), [x1, y1] = at(eb, i / m); pts.push((x0 + x1) / 2, (y0 + y1) / 2); }
      const mix = (p, q) => ({ ...p, a: (p.a + q.a) / 2, lat: (p.lat + q.lat) / 2 }); best = { path: a.path, f: { ...a.f, pa: mix(a.f.pa, b.f.pa) }, l: { ...a.l, pb: mix(a.l.pb, b.l.pb) } };
    } else if (a || b) best = a || b;
  }
  if (!pts) pts = line(best.path);
  // where each point is along the route, for the part of the line already behind the truck
  const ps = [], pt = []; let dot = null, dd = Infinity;
  for (let q = 0; q < pts.length; q += 2) {
    const pr = proj(pts[q], pts[q + 1]); let i = pr.i; while (i < w1 && A[i + 1] <= pr.a) i++;
    ps.push(B.Sg[i]); pt.push(B.Tt[i]);
    const d = Math.hypot(pts[q] - mv.x, pts[q + 1] - mv.y); if (d < dd) { dd = d; dot = [pts[q], pts[q + 1]]; }
  }
  return { a0: best.f.pa.a, a1: best.l.pb.a, lat0: best.f.pa.lat, lat1: best.l.pb.lat, ha: best.f.c.ha, hb: best.l.c.hb, pts, ps, pt, dot, mi: mv.i };
}
const LR_STEP = 4;
// from one point of the line to the next: is that over a ferry crossing? (2.18.3) By its length: rounding the line moves
// its points from one piece of the route to the next
const overSea = (fl, s, x0, y0, x1, y1) => fl.some((m) => Math.abs(s - m.i) <= 3 && Math.hypot(x1 - x0, y1 - y0) > Math.max(60, 0.5 * Math.hypot(m.land.x - m.x, m.land.y - m.y)));
function denseRoute(B, idx, fl = []) {
  let v = 0; while (v < B.n - 1 && B.Sg[v] < idx) v++;
  const a0 = B.A[v] - LR_BACK - 60, a1 = B.A[v] + LR_AHEAD + 60, X = [], Y = [], Sg = [], Tt = [], A = [];
  for (let i = 0; i < B.n; i++) {
    if (i && B.A[i] > a0 && B.A[i - 1] < a1 && !(fl.length && overSea(fl, B.Sg[i], B.X[i - 1], B.Y[i - 1], B.X[i], B.Y[i]))) {
      const L = B.A[i] - B.A[i - 1], m = Math.ceil(L / LR_STEP), t1 = B.Sg[i] === B.Sg[i - 1] ? B.Tt[i] : 1; // how far along the route's piece: runs on to its end where the next one starts
      for (let k = 1; k < m; k++) { const t = k / m; X.push(B.X[i - 1] + (B.X[i] - B.X[i - 1]) * t); Y.push(B.Y[i - 1] + (B.Y[i] - B.Y[i - 1]) * t); Sg.push(B.Sg[i - 1]); Tt.push(B.Tt[i - 1] + (t1 - B.Tt[i - 1]) * t); A.push(B.A[i - 1] + L * t); }
    }
    X.push(B.X[i]); Y.push(B.Y[i]); Sg.push(B.Sg[i]); Tt.push(B.Tt[i]); A.push(B.A[i]);
  }
  // which way it runs at each point, over a few metres each way: where two pieces of the route don't meet end to end it
  // steps up to 12 m sideways, and from one point to the next that looked like a turn
  const n = X.length, way = (R) => { const H = new Float32Array(2 * n); for (let i = 0, a = 0, b = 0; i < n; i++) { while (a < i && A[i] - A[a + 1] >= R) a++; if (b < i) b = i; while (b < n - 1 && A[b] - A[i] < R) b++; const p = A[i] - A[a] > 3 * R ? Math.max(0, i - 1) : a, q = A[b] - A[i] > 3 * R ? Math.min(n - 1, i + 1) : b, dx = X[q] - X[p], dy = Y[q] - Y[p], l = Math.hypot(dx, dy) || 1; H[2 * i] = dx / l; H[2 * i + 1] = dy / l; } return H; };
  return { n, H1: way(12), H2: way(22), X: Float64Array.from(X), Y: Float64Array.from(Y), Sg: Uint32Array.from(Sg), Tt: Float32Array.from(Tt), A: Float64Array.from(A) };
}
// the middle of the junction lane that runs along (x, y) the way (hx, hy), nearest to it within r metres: how far to the
// right of (x, y) it is, or null
function laneBeside(x, y, hx, hy, r) {
  const sz = S.meta.levels[0].size, t = S.tiles.get(`0/${Math.floor(x / sz)}_${Math.floor(y / sz)}`); if (!t) return null;
  let best = null;
  for (const c of laneCurves(t.data)) {
    if (x < c.x0 - r || x > c.x1 + r || y < c.y0 - r || y > c.y1 + r) continue;
    for (let i = 0; i + 1 < c.n; i++) { const ax = c.w[2 * i], ay = c.w[2 * i + 1], dx = c.w[2 * i + 2] - ax, dy = c.w[2 * i + 3] - ay, L2 = dx * dx + dy * dy; if (!L2) continue; const u = ((x - ax) * dx + (y - ay) * dy) / L2; if (u < -0.02 || u > 1.02 || (dx * hx + dy * hy) / Math.sqrt(L2) < 0.9) continue; const lat = (ax + u * dx - x) * -hy + (ay + u * dy - y) * hx; if (Math.abs(lat) <= r && (best === null || Math.abs(lat) < Math.abs(best))) best = lat; }
  }
  return best;
}
// The way through a junction by its lanes alone (2.18.0): from the lanes you come in on, from lane to lane wherever one ends
// where the next starts, to the road the route comes out on. The route's own line is no help in a big interchange: it's a
// plain curve from end to end, 40 m from the ramp in places.
// from: [[x, y], ...] the middles of the lanes to use at the end of the road, left to right, (hx, hy): the way it runs;
// after: { x, y, nx, ny, w } as in laneChain. Returns the line (the middle of all the ways through), or null
function laneWay(from, hx, hy, after, far) {
  const x0 = Math.min(from[0][0], after.x) - 450, x1 = Math.max(from[0][0], after.x) + 450, y0 = Math.min(from[0][1], after.y) - 450, y1 = Math.max(from[0][1], after.y) + 450, sz = S.meta.levels[0].size, C = [], had = new Set(), at = new Map(), K = (x, y) => Math.floor(x / 3) * 1e6 + Math.floor(y / 3);
  for (let tx = Math.floor(x0 / sz); tx <= Math.floor(x1 / sz); tx++) for (let ty = Math.floor(y0 / sz); ty <= Math.floor(y1 / sz); ty++) {
    const t = S.tiles.get(`0/${tx}_${ty}`); if (!t || !t.data) continue;
    for (const c of laneCurves(t.data)) { if (c.x1 < x0 || c.x0 > x1 || c.y1 < y0 || c.y0 > y1) continue; const w = c.w, n = w.length, k = `${w[0]},${w[1]},${w[n - 2]},${w[n - 1]}`; if (had.has(k)) continue; had.add(k); let L = 0; for (let i = 2; i < n; i += 2) L += Math.hypot(w[i] - w[i - 2], w[i + 1] - w[i - 1]); C.push({ c, L, ex: w[n - 2], ey: w[n - 1] }); const q = K(w[0], w[1]), a = at.get(q); if (a) a.push(C.length - 1); else at.set(q, [C.length - 1]); }
  }
  const starts = (x, y, ux, uy, r, along, turn = 0.85) => { const o = [], R = Math.ceil(Math.max(r, along) / 3), cx = Math.floor(x / 3), cy = Math.floor(y / 3); for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (const k of at.get((cx + i) * 1e6 + cy + j) || []) { const w = C[k].c.w, dx = w[0] - x, dy = w[1] - y, al = dx * ux + dy * uy; if (Math.abs(-dx * uy + dy * ux) <= r + Math.max(0, al) * 0.03 && al >= -2.5 && al <= along && C[k].c.ha[0] * ux + C[k].c.ha[1] * uy > turn) o.push(k); } return o; };
  const ux = after.ny, uy = -after.nx, goal = (q) => { const dx = q.ex - after.x, dy = q.ey - after.y, t = dx * after.nx + dy * after.ny; return t > 0.5 && t < after.w - 0.5 && dx * ux + dy * uy < 9 && dx * ux + dy * uy > -40 && q.c.hb[0] * ux + q.c.hb[1] * uy > 0.9 ? t : null; };
  const lines = [];
  for (const p of from) {
    const D = new Map(), Q = starts(p[0], p[1], hx, hy, 1.4, 40).map((k) => [C[k].L, k, -1]), ends = [], back = new Map();
    while (Q.length) { let b = 0; for (let i = 1; i < Q.length; i++) if (Q[i][0] < Q[b][0]) b = i; const [d, k, pr] = Q.splice(b, 1)[0]; if (D.has(k) || d > far) continue; D.set(k, d); back.set(k, pr); const t = goal(C[k]); if (t !== null) { ends.push([k, d, t]); continue; } for (const n of starts(C[k].ex, C[k].ey, C[k].c.hb[0], C[k].c.hb[1], 1, 1.5, 0.7 /* pieces that touch: a tight corner bends up to 45 degrees between two of them */)) if (!D.has(n)) Q.push([d + C[n].L, n, k]); }
    const short = Math.min(...ends.map((e) => e[1])); for (const [k, d, t] of ends) { if (d > short * 1.3 + 15) continue; const ks = []; for (let q = k; q >= 0; q = back.get(q)) ks.push(q); const w = []; ks.reverse().forEach((q, i) => { const v = C[q].c.w; for (let z = i ? 2 : 0; z < v.length; z += 2) w.push(v[z], v[z + 1]); }); lines.push({ w, t, L: d, ha: C[ks[0]].c.ha, hb: C[k].c.hb }); }
  }
  if (!lines.length) return null;
  // the middle: between the leftmost and the rightmost of them, coming in and going out
  // only ways that run side by side the whole way: a rest area's road leads to the same place too, but it isn't your lane
  const base = lines.reduce((p, q) => (q.L < p.L ? q : p)), apart = (l) => { let m = 0; for (let i = 0; i < l.w.length; i += 2) { let d = Infinity; const x = l.w[i], y = l.w[i + 1], v = base.w; for (let k = 0; k + 3 < v.length; k += 2) { const dx = v[k + 2] - v[k], dy = v[k + 3] - v[k + 1], u = Math.max(0, Math.min(1, ((x - v[k]) * dx + (y - v[k + 1]) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(v[k] + u * dx - x, v[k + 1] + u * dy - y)); } m = Math.max(m, d); } return m; };
  const use = lines.filter((l) => l === base || (l.L < base.L * 1.3 + 15 && apart(l) < LANE_W * Math.max(from.length, after.w / LANE_W) + 0.5)), side = (l) => -(l.w[0] - from[0][0]) * hy + (l.w[1] - from[0][1]) * hx + l.t; let a = use[0], b = use[0]; for (const l of use) { if (side(l) < side(a)) a = l; if (side(l) > side(b)) b = l; }
  if (a === b) return a;
  const even = (p) => { const L = [0]; for (let i = 2; i < p.length; i += 2) L.push(L[L.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])); return { p, L, T: L[L.length - 1] }; }, pos = (e, t) => { const s = t * e.T; let i = 1; while (i < e.L.length - 1 && e.L[i] < s) i++; const u = e.L[i] > e.L[i - 1] ? (s - e.L[i - 1]) / (e.L[i] - e.L[i - 1]) : 0; return [e.p[2 * i - 2] + (e.p[2 * i] - e.p[2 * i - 2]) * u, e.p[2 * i - 1] + (e.p[2 * i + 1] - e.p[2 * i - 1]) * u]; };
  const ea = even(a.w), eb = even(b.w), m = Math.max(4, Math.ceil(Math.max(ea.T, eb.T) / 3)), w = []; for (let i = 0; i <= m; i++) { const [p, q] = pos(ea, i / m), [u, v] = pos(eb, i / m); w.push((p + u) / 2, (q + v) / 2); }
  return { ...a, w };
}
function laneCompute(r, idx) {
  if (!r.lb) { // the route line as plain arrays, with its length so far at each point
    const D = r.draw, n = D ? D.s.length : r.n, B = { n, X: new Float64Array(n), Y: new Float64Array(n), Sg: new Uint32Array(n), Tt: new Float32Array(n), A: new Float64Array(n) };
    for (let i = 0; i < n; i++) {
      B.X[i] = D ? D.c[2 * i] : r.xs[i]; B.Y[i] = D ? D.c[2 * i + 1] : r.ys[i]; B.Sg[i] = D ? D.s[i] : i; B.Tt[i] = D ? D.t[i] : 0;
      if (i) B.A[i] = B.A[i - 1] + Math.hypot(B.X[i] - B.X[i - 1], B.Y[i] - B.Y[i - 1]);
    }
    r.lb = B;
  }
  // a point at least every LR_STEP metres for the stretch worked out here (2.18.0): the route's own points are far apart on
  // straight roads, so the line cut across where the lanes shift or bend between two of them
  const B = denseRoute(r.lb, idx, ferryLegs(r)), { n, X, Y, A } = B; if (n < 2) return null;
  let v = 0; while (v < n - 1 && B.Sg[v] < idx) v++;
  let i0 = v, i1 = v; while (i0 > 0 && A[i0 - 1] >= A[v] - LR_BACK) i0--; while (i1 < n - 1 && A[i1 + 1] <= A[v] + LR_AHEAD) i1++;
  // per point: E = your side's left edge (m right of the route), N = its lanes, P = which lane to be in (lanes from the
  // left edge, 0.5 = middle of the leftmost), F = fade
  const m = i1 - i0 + 1, NX = new Float32Array(m), NY = new Float32Array(m), E0 = new Float32Array(m), N0 = new Float32Array(m), P0 = new Float32Array(m), E = new Float32Array(m), P = new Float32Array(m), F = new Float32Array(m), W = new Float32Array(m), TG = new Float32Array(m), KN = new Uint8Array(m), US = new Uint8Array(m);
  const sz = S.meta.levels[0].size;
  let last = { e: -LANE_W / 2, n: 1 }, lastA = -1e9;
  for (let j = 0; j < m; j++) {
    const i = i0 + j, p = Math.max(0, i - 1), q = Math.min(n - 1, i + 1), dx = X[q] - X[p], dy = Y[q] - Y[p], L = Math.hypot(dx, dy) || 1;
    NX[j] = -B.H2[2 * i + 1]; NY[j] = B.H2[2 * i]; // to the right of travel (y grows south)
    const t = S.tiles.get(`0/${Math.floor(X[i] / sz)}_${Math.floor(Y[i] / sz)}`), mid = E0[j - 1] + (N0[j - 1] * LANE_W) / 2, was = j && KN[j - 1] ? [X[i - 1] + NX[j - 1] * mid, Y[i - 1] + NY[j - 1] * mid] : null, hit = t && t.data.detail.length ? roadUnder(t.data, X[i], Y[i], B.H1[2 * i], B.H1[2 * i + 1], was) : null;
    if (hit) { NX[j] = -hit.uy; NY[j] = hit.ux; hit.lat = hit.dx * NX[j] + hit.dy * NY[j]; last = laneSide(hit); // measured across the road itself: where two pieces of the route meet, its own direction swings for a moment
      lastA = A[i]; } else if (A[i] - lastA >= 80) last = { e: -LANE_W / 2, n: 1 }; // through junctions: stay put
    E0[j] = last.e; N0[j] = last.n; P0[j] = last.n / 2; KN[j] = hit ? 1 : 0; // the middle of your side of the road: every lane will do (2.18.0; it was the right-hand lane)
  }
  // before a junction with lane arrows: the middle of the lanes it says to use. The see-through blue band over all of them is
  // gone (2.17.0): it looked like blue patches on the road, and the arrows on the card say the same
  const at = (mv) => { let jm = -1, dd = 60; for (let i = i0; i <= i1; i++) if (B.Sg[i] >= mv.i - 2 && B.Sg[i] <= mv.i + 2) { const d = Math.hypot(X[i] - mv.x, Y[i] - mv.y); if (d < dd) { dd = d; jm = i; } } return jm; };
  const free = [], spans = []; // the junctions ahead: which lanes go your way, and where that is
  if (r.ways) for (const [k, str] of r.ways) {
    if (k < B.Sg[i0] - 1 || k > B.Sg[i1]) continue; let jw = -1; for (let i = i0; i <= i1; i++) if (B.Sg[i] >= k) { jw = i - i0; break; } if (jw < 0) continue;
    const ls = str.split('|'), act = ls.map((l, i) => (l.includes('>') ? i : -1)).filter((i) => i >= 0), lefty = act[0] === 0; // fewer lanes further back: the ones on the side you're going are the same
    let je = jw; while (je > 0 && !KN[je]) je--; const back = act.every((i) => /T/.test(ls[i].split('>')[1])) ? 600 : 1200; // straight on: no need to move over that early
    if (act.length === ls.length) { free.push({ je, u: { lo: 0, hi: N0[je] - 1 }, a: A[i0 + jw] }); continue; } // every lane will do: nothing to move over for
    spans.push({ jw, je, str, lefty, back, a: A[i0 + jw] });
  }
  // two lanes will do at this junction, but only one of them at the next, not far on: that one already (2.18.3). With a
  // driveway 70 m before a light the line stayed between the lanes until after the driveway (Columbia, Golden Meadows)
  const ahead = (u, q, n, a) => { for (let k = q + 1; k < spans.length && u.hi > u.lo && spans[k].a - a < 500; k++) { const v = lanesToUse(spans[k].str, n, !spans[k].lefty); if (!v) continue; const lo = Math.max(u.lo, v.lo), hi = Math.min(u.hi, v.hi); if (lo > hi) break; u = { lo, hi }; } return u; };
  for (let q = 0; q < spans.length; q++) {
    const sp = spans[q], a0 = q ? spans[q - 1].a : -1e9;
    for (let j = 0; j <= sp.jw; j++) { const a = A[i0 + j]; if (a < sp.a - sp.back || a <= a0) continue; const u = ahead(lanesToUse(sp.str, N0[j], !sp.lefty) || { lo: 0, hi: N0[j] - 1 }, q, N0[j], a); P0[j] = (u.lo + u.hi) / 2 + 0.5; US[j] = 1; if (j <= sp.je) sp.u = u; }
    for (let j = sp.jw + 1; j < m && !KN[j]; j++) P0[j] = P0[sp.jw]; // and through the junction itself
  }
  let from = -1e9; // each junction's arrows count only from the junction before it (2.17.0): with two close together the second one's lanes were used before the first (keep right, then an exit on the left: the left lanes were marked)
  for (const mv of r.ways ? [] : r.maneuvers || []) { // a server from before 2.18
    const jm = at(mv); if (jm < 0) continue; const lo0 = from; if (mv.type !== 'stop') from = A[jm];
    if (!mv.lanes) continue;
    for (let j = 0; j < m; j++) {
      const a = A[i0 + j]; if (a < A[jm] - 1200 || a > A[jm] || a <= lo0) continue;
      const u = lanesToUse(mv.lanes, N0[j], !/left/.test(mv.mod || '')); if (!u) continue;
      P0[j] = (u.lo + u.hi) / 2 + 0.5; US[j] = 1; // one lane: its middle; several: the middle of them all, so the line shows which ones
    }
  }
  // through a junction there's no road under the line, only the game's lanes: it follows the one that carries on from the
  // lane it was in, instead of keeping its distance from the route's straight line there
  const rbs = new Set((r.maneuvers || []).filter((mv) => mv.rb).map((mv) => mv.i)), RB = new Uint8Array(m); if (rbs.size) for (let j = 0; j < m; j++) if (!KN[j] && rbs.has(B.Sg[i0 + j])) { RB[j] = 1; E0[j] = -P0[j] * LANE_W; } // round a roundabout the route itself is the game's lane round the ring: as it is, but only there, not on the road after it (2.18.0)
  for (let j = 0; j < m; j++) {
    if (KN[j] || RB[j]) continue; const i = i0 + j, off = E0[j] + P0[j] * LANE_W, x = X[i] + NX[j] * off, y = Y[i] + NY[j] * off, R1 = j && !KN[j - 1] ? 2 : 2.6;
    let d; if (Math.abs(P0[j] - Math.round(P0[j])) < 0.1) { const h = LANE_W / 2, a = laneBeside(x - NX[j] * h, y - NY[j] * h, NY[j], -NX[j], R1), b = laneBeside(x + NX[j] * h, y + NY[j] * h, NY[j], -NX[j], R1); d = a === null ? b : b === null ? a : (a + b) / 2; } else d = laneBeside(x, y, NY[j], -NX[j], R1); // between two lanes: halfway between them
    if (d !== null) { E0[j] += d; for (let q = j + 1; q < m && !KN[q] && !RB[q]; q++) E0[q] += d; }
  }
  const smooth = (src, dst, R) => { for (let j = 0, a = 0, b = 0, sum = 0; j < m; j++) { while (b < m && A[i0 + b] <= A[i0 + j] + R) sum += src[b++]; while (A[i0 + a] < A[i0 + j] - R) sum -= src[a++]; dst[j] = sum / (b - a); } };
  smooth(E0, E, 12); smooth(P0, P, 60); // so lane counts changing and moving over don't make steps
  for (let j = 0; j < m; j++) F[j] = Math.min(1, Math.max(0, (A[i1] - A[i0 + j]) / 150)); // back on the plain line at the far end (off screen)
  // every point exactly where its lane is; where that steps sideways from one point to the next (a lane change, a lane
  // added) the step is spread out before and after it, 14 m along for each metre across
  const O = new Float32Array(m), CC = new Float32Array(m); for (let j = 0; j < m; j++) O[j] = E0[j] + P0[j] * LANE_W;
  const offK = (j, k) => (k === 1 ? O[j] + CC[j] : E[j] + P[j] * LANE_W * k) * F[j];
  const offAt = (a) => { let j = 0; while (j < m - 1 && A[i0 + j] < a) j++; return offK(j, 1); };
  // through every junction, turn or not, the game's own lanes (2.18.0; it was only at the turns): runs of the route with no
  // road under them. A turn's own point is somewhere in or beside its run.
  const chains = [], dots = new Map(), mvs = (r.maneuvers || []).filter((mv) => !['arrive', 'stop', 'ferry'].includes(mv.type)).map((mv) => ({ mv, jm: at(mv) })).filter((q) => q.jm >= 0), jobs = [];
  const pack = (w, e, f, ha, hb) => { // a line through the junction from point e of the route to point f, each of its points with how far along the route that is
    const n = w.length / 2, L = [0]; for (let i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(w[2 * i] - w[2 * i - 2], w[2 * i + 1] - w[2 * i - 1])); const a0 = A[i0 + e], a1 = A[i0 + f], ps = [], pt = []; let q = i0 + e;
    for (let i = 0; i < n; i++) { const a = a0 + ((a1 - a0) * L[i]) / (L[n - 1] || 1); while (q < i0 + f && A[q + 1] <= a) q++; ps.push(B.Sg[q]); pt.push(B.Tt[q]); }
    return { a0, a1, ha, hb, pts: w, ps, pt };
  };
  for (let j = 1; j < m; j++) {
    if (KN[j]) continue;
    // by the lanes alone, to the first road they lead to among the next few the route meets
    if (KN[j - 1] && !RB[j]) {
      const e = j - 1, n0 = N0[e], sp = spans.concat(free).find((q) => q.u && Math.abs(q.a - A[i0 + e]) < 25), later = US[e] && (!sp || free.includes(sp)) ? spans.find((q) => q.a > A[i0 + e] && q.a - q.back <= A[i0 + e]) : null, u = (later && ((v) => v && ahead(v, spans.indexOf(later), n0, A[i0 + e]))(lanesToUse(later.str, n0, !later.lefty))) || (sp ? sp.u : { lo: 0, hi: n0 - 1 }), from = []; /* every lane will do here, but the next junction already wants one: keep to it */ for (let l = u.lo; l <= u.hi; l++) { const o = E0[e] + (l + 0.5) * LANE_W; from.push([X[i0 + e] + NX[e] * o, Y[i0 + e] + NY[e] * o]); }
      let f = j, got = null, rb = false; for (let tries = 0; tries < 5 && !got && !rb; tries++) {
        while (f < m && !KN[f]) { if (RB[f]) rb = true; f++; } if (f >= m || A[i0 + f] - A[i0 + e] > 1800 || rb) break;
        got = laneWay(from, NY[e], -NX[e], { x: X[i0 + f] + NX[f] * E0[f], y: Y[i0 + f] + NY[f] * E0[f], nx: NX[f], ny: NY[f], w: N0[f] * LANE_W }, (A[i0 + f] - A[i0 + e]) * 3 + 400);
        if (!got) while (f < m && KN[f]) f++;
      }
      if (got) {
        chains.push(pack(got.w, e, f, got.ha, got.hb));
        for (const q of mvs) { const jq = q.jm - i0; if (q.mv.rb || q.done || jq < e - 3 || jq > f + 3) continue; q.done = 1; let bd = Infinity, o = null; for (let z = 0; z < got.w.length; z += 2) { const d = Math.hypot(got.w[z] - q.mv.x, got.w[z + 1] - q.mv.y); if (d < bd) { bd = d; o = { x: got.w[z], y: got.w[z + 1] }; } } dots.set(q.mv.i, o); }
        j = f; continue;
      }
    }
    let e = j; while (e < m - 1 && !KN[e + 1]) e++;
    const len = A[i0 + Math.min(m - 1, e + 1)] - A[i0 + j - 1];
    if (len > 8 && !mvs.some((q) => q.mv.rb && q.jm - i0 >= j - 8 && q.jm - i0 <= e + 8)) {
      const own = mvs.filter((q) => !q.mv.rb && q.jm - i0 >= j - 10 && q.jm - i0 <= e + 10), am = (A[i0 + j] + A[i0 + e]) / 2; let mid = j; while (mid < e && A[i0 + mid] < am) mid++;
      if (own.length) for (const q of own) jobs.push({ ...q, j }); else for (let q = j + Math.min(10, (e - j) >> 1); q <= e; q += 50) jobs.push({ mv: { x: X[i0 + q], y: Y[i0 + q], i: B.Sg[i0 + q], mod: '' }, jm: i0 + q, j });
    }
    j = e;
  }
  for (const q of mvs) { if (q.mv.rb) dots.set(q.mv.i, { j: q.jm - i0 }); else if (!q.done && !jobs.some((g) => g.mv === q.mv)) { let j = q.jm - i0; jobs.push({ ...q, j }); } }
  jobs.sort((p, q) => p.jm - q.jm);
  for (const { mv, jm, j } of jobs) {
    if (chains.some((c) => c.pts && A[jm] > c.a0 - 2 && A[jm] < c.a1 + 2 && c.lat0 === undefined)) continue;
    if (chains.some((c) => A[jm] > c.a0 && A[jm] < c.a1 - 2)) { if (mv.type) { const w = chains.find((c) => A[jm] > c.a0 && A[jm] < c.a1 - 2).pts; let bd = Infinity, o = null; for (let q = 0; q < w.length; q += 2) { const d = Math.hypot(w[q] - mv.x, w[q + 1] - mv.y); if (d < bd) { bd = d; o = { x: w[q], y: w[q + 1] }; } } dots.set(mv.i, o); } continue; } // that way through is there already
    let e = Math.max(0, j - 1); while (e > 0 && !KN[e]) e--; // the last bit of road before it
    let f = Math.max(j, jm - i0); while (f < m && !KN[f]) f++; if (f === jm - i0 && j < f) f = Math.min(m - 1, f + 1); // and the first after it
    const n0 = N0[e], sp = spans.concat(free).find((q) => q.u && Math.abs(q.a - A[i0 + e]) < 25), u = sp ? sp.u : { lo: 0, hi: n0 - 1 }, pt = (l) => { const o = E0[e] + (l + 0.5) * LANE_W; return [X[i0 + e] + NX[e] * o, Y[i0 + e] + NY[e] * o]; };
    const ch = laneChain(B, i0, i1, mv, jm, offAt, KN[e] ? [pt(u.lo), pt(u.hi)] : null, f < m && KN[f] && A[i0 + f] - A[jm] < 150 ? { x: X[i0 + f] + NX[f] * E0[f], y: Y[i0 + f] + NY[f] * E0[f], nx: NX[f], ny: NY[f], w: N0[f] * LANE_W } : null);
    if (ch && !chains.some((c) => ch.a0 < c.a1 - 1 && ch.a1 > c.a0 + 1)) { chains.push(ch); if (mv.type) dots.set(mv.i, { x: ch.dot[0], y: ch.dot[1] }); }
    else if (mv.type) dots.set(mv.i, { j: jm - i0 });
  }
  chains.sort((p, q) => p.a0 - q.a0);
  const ease = (u) => u * u * (3 - 2 * u), inCh = new Uint8Array(m); for (const ch of chains) for (let j = 0; j < m; j++) if (A[i0 + j] > ch.a0 && A[i0 + j] < ch.a1) inCh[j] = 1; // set by the junction's own lanes
  for (let j = 0; j < m; j++) if (RB[j]) inCh[j] = 1;
  for (let j = 1; j < m; j++) {
    if ((inCh[j] || inCh[j - 1]) && RB[j] === RB[j - 1]) continue; const i = i0 + j, d = (X[i] + NX[j] * O[j] - X[i - 1] - NX[j - 1] * O[j - 1]) * NX[j] + (Y[i] + NY[j] * O[j] - Y[i - 1] - NY[j - 1] * O[j - 1]) * NY[j]; if (Math.abs(d) < 0.35 || Math.abs(d) > 20) continue;
    const H = Math.max(14, Math.min(70, 14 * Math.abs(d)));
    const pre = RB[j - 1] ? 0 : RB[j] ? d : d / 2, post = RB[j] ? 0 : RB[j - 1] ? d : d / 2; // next to a roundabout all of it on the road's side
    for (let q = j - 1; pre && q >= 0; q--) { const u = 1 - (A[i] - A[i0 + q]) / H; if (u <= 0 || inCh[q]) break; CC[q] += pre * ease(u); }
    for (let q = j; post && q < m; q++) { const u = 1 - (A[i0 + q] - A[i - 1]) / H; if (u <= 0 || inCh[q]) break; CC[q] -= post * ease(u); }
  }
  // into each of those ways through and out of it: whatever step sideways is left is spread out on the road before / after
  const side = (j, x, y) => (x - X[i0 + j] - NX[j] * (O[j] + CC[j])) * NX[j] + (y - Y[i0 + j] - NY[j] * (O[j] + CC[j])) * NY[j];
  chains.forEach((ch, c) => {
    const w = ch.pts, n2 = w.length; let j0 = -1, j1 = -1; for (let j = 0; j < m; j++) { if (A[i0 + j] <= ch.a0) j0 = j; if (j1 < 0 && A[i0 + j] >= ch.a1) j1 = j; }
    if (j0 >= 0) { const d = side(j0, w[0], w[1]), lim = c ? (ch.a0 - chains[c - 1].a1) / 2 : 1e9, H = Math.min(lim, Math.max(14, Math.min(70, 14 * Math.abs(d)))); if (Math.abs(d) < 14 && H > 1) for (let q = j0; q >= 0; q--) { const u = 1 - (ch.a0 - A[i0 + q]) / H; if (u <= 0) break; CC[q] += d * ease(u); } }
    if (j1 >= 0) { const d = side(j1, w[n2 - 2], w[n2 - 1]), lim = c < chains.length - 1 ? (chains[c + 1].a0 - ch.a1) / 2 : 1e9, H = Math.min(lim, Math.max(14, Math.min(70, 14 * Math.abs(d)))); if (Math.abs(d) < 14 && H > 1) for (let q = j1; q < m; q++) { const u = 1 - (A[i0 + q] - ch.a1) / H; if (u <= 0) break; CC[q] += d * ease(u); } }
  });
  return { r, B, i0, i1, NX, NY, offK, W, TG, chains, dots, N0, KN };
}
// the route line to draw, { c, s, t } like route.draw, for lane lines k times wider than real (k = 1 up close)
function laneOut(L, k) {
  const { B, i0, i1, NX, NY, offK, W, TG, chains } = L, c = [], s = [], t = [];
  const push = (x, y, sg, tt) => { if (s.length && (sg < s[s.length - 1] || (sg === s[s.length - 1] && tt < t[t.length - 1]))) { sg = s[s.length - 1]; tt = t[t.length - 1]; } c.push(x, y); s.push(sg); t.push(tt); };
  for (let i = 0; i < i0; i++) push(B.X[i], B.Y[i], B.Sg[i], B.Tt[i]);
  let ci = 0;
  for (let i = i0; i <= i1; i++) {
    const j = i - i0, a = B.A[i];
    while (ci < chains.length && chains[ci].a1 <= a) { const ch = chains[ci]; if (!ch.done) { for (let q = 0; q < ch.pts.length; q += 2) push(ch.pts[q], ch.pts[q + 1], ch.ps[q / 2], ch.pt[q / 2]); ch.done = 1; } ci++; }
    const ch = chains[ci];
    if (ch && a > ch.a0) { if (!ch.done) { for (let q = 0; q < ch.pts.length; q += 2) push(ch.pts[q], ch.pts[q + 1], ch.ps[q / 2], ch.pt[q / 2]); ch.done = 1; } continue; }
    const off = offK(j, k) * (1 - W[j]) + TG[j] * W[j], x = B.X[i] + NX[j] * off, y = B.Y[i] + NY[j] * off;
    if (ch && a > ch.a0 - 15 && (x - ch.pts[0]) * ch.ha[0] + (y - ch.pts[1]) * ch.ha[1] > -0.5) continue; // no step back at the curve's ends
    const pc = ci ? chains[ci - 1] : null, e = pc ? pc.pts.length - 2 : 0;
    if (pc && a < pc.a1 + 15 && (x - pc.pts[e]) * pc.hb[0] + (y - pc.pts[e + 1]) * pc.hb[1] < 0.5) continue;
    push(x, y, B.Sg[i], B.Tt[i]);
  }
  for (const ch of chains) ch.done = 0;
  for (let i = i1 + 1; i < B.n; i++) push(B.X[i], B.Y[i], B.Sg[i], B.Tt[i]);
  return { c: Float64Array.from(c), s: Uint32Array.from(s), t: Float32Array.from(t), k };
}
// The route line without kinks where it goes straight on (2.13.9). Where a junction piece meets a road, the line can jump
// sideways from the junction's lane to the road's line (on a divided highway that line is in the median) and even
// double back for a few metres. Where the way ahead and the way behind (40 m each) are within 32° of each other, points
// that go backwards are dropped and the corners left are rounded off over up to 25 m, so a lane change reads as a drift.
// Turns keep their shape. Cached per line object.
const JOG_CACHE = new WeakMap();
function straightJogs(D) {
  if (!D || !D.c || D.c.length < 8) return D;
  const hit = JOG_CACHE.get(D); if (hit) return hit;
  const n = D.c.length / 2, X = new Float64Array(n), Y = new Float64Array(n), A = new Float64Array(n);
  for (let i = 0; i < n; i++) { X[i] = D.c[2 * i]; Y[i] = D.c[2 * i + 1]; if (i) A[i] = A[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]); }
  const BACK = 40, EASE = 25, COS = Math.cos(32 * Math.PI / 180);
  const straight = new Int8Array(n), FX = new Float64Array(n), FY = new Float64Array(n);
  for (let i = 0, jb = 0, jf = 0; i < n; i++) {
    while (jb < i && A[i] - A[jb + 1] >= BACK) jb++;
    if (jf < i) jf = i; while (jf < n - 1 && A[jf] - A[i] < BACK) jf++;
    if (A[i] - A[jb] < BACK * 0.8 || A[jf] - A[i] < BACK * 0.8) continue;
    const ux = X[i] - X[jb], uy = Y[i] - Y[jb], vx = X[jf] - X[i], vy = Y[jf] - Y[i], ul = Math.hypot(ux, uy), vl = Math.hypot(vx, vy);
    if (ul < BACK * 0.5 || vl < BACK * 0.5 || (ux * vx + uy * vy) / (ul * vl) < COS) continue;
    const fx = X[jf] - X[jb], fy = Y[jf] - Y[jb], fl = Math.hypot(fx, fy) || 1; straight[i] = 1; FX[i] = fx / fl; FY[i] = fy / fl;
  }
  // 1. drop points that go backwards on a straight stretch
  const keep = []; let kx = X[0], ky = Y[0]; keep.push(0);
  for (let i = 1; i < n; i++) {
    if (straight[i] && (X[i] - kx) * FX[i] + (Y[i] - ky) * FY[i] < 0.3 && i < n - 1) continue;
    keep.push(i); kx = X[i]; ky = Y[i];
  }
  // 2. round off the corners that are left (a sideways step, the edge of a junction piece) with a curve through them,
  // up to EASE metres either side of the corner, not more than half of either side's length
  const c = [], so = [], to = [], bo = [];
  const emit = (x, y, k) => { c.push(x, y); if (D.s) so.push(D.s[k]); if (D.t) to.push(D.t[k]); if (D.b) bo.push(D.b[k]); };
  const m = keep.length; emit(X[keep[0]], Y[keep[0]], keep[0]);
  for (let q = 1; q < m - 1; q++) {
    const a = keep[q - 1], i = keep[q], b = keep[q + 1];
    const ux = X[i] - X[a], uy = Y[i] - Y[a], vx = X[b] - X[i], vy = Y[b] - Y[i], ul = Math.hypot(ux, uy), vl = Math.hypot(vx, vy);
    const cs = ul && vl ? (ux * vx + uy * vy) / (ul * vl) : 1;
    if (!straight[i] || cs > 0.9995 || cs < 0.2 || ul < 0.5 || vl < 0.5) { emit(X[i], Y[i], i); continue; } // a sharp step is fine: the road around it runs straight
    const r1 = Math.min(EASE, ul / 2), r2 = Math.min(EASE, vl / 2);
    const p0x = X[i] - ux / ul * r1, p0y = Y[i] - uy / ul * r1, p2x = X[i] + vx / vl * r2, p2y = Y[i] + vy / vl * r2, steps = Math.max(3, Math.ceil((r1 + r2) / 2));
    for (let k = 0; k <= steps; k++) { const t = k / steps, w0 = (1 - t) ** 2, w1 = 2 * t * (1 - t), w2 = t * t; emit(w0 * p0x + w1 * X[i] + w2 * p2x, w0 * p0y + w1 * Y[i] + w2 * p2y, t < 0.5 ? a : i); }
  }
  if (m > 1) emit(X[keep[m - 1]], Y[keep[m - 1]], keep[m - 1]);
  const out = { ...D, c: Float64Array.from(c), s: D.s ? Uint32Array.from(so) : D.s, t: D.t ? Float32Array.from(to) : D.t, b: D.b ? Uint8Array.from(bo) : D.b };
  JOG_CACHE.set(D, out); return out;
}
// Up close: the route line in your lane, and where to put the turn point. Else null (the plain line is drawn).
function laneRoute(r, idx, k) {
  if (SET.laneRoute === false || !S.meta || S.view.mpp >= 5) return null;
  const B = r.lb, a = B ? B.A[Math.min(B.n - 1, (() => { let v = 0; while (v < B.n - 1 && B.Sg[v] < idx) v++; return v; })())] : 0;
  const key = `${r.id}|${l0Gen}|${Math.floor(a / 1000)}|${SET.trueWidths}`, now = performance.now();
  if (key !== LR.key && (now - LR.at > 300 || !LR.L || LR.L.r !== r)) {
    LR.key = key; LR.at = now; LR.out = null;
    try { LR.L = laneCompute(r, idx); } catch (e) { LR.L = null; console.warn('lane route', e); }
  } else if (key !== LR.key) S.dirty = true; // try again shortly
  if (!LR.L || LR.L.r !== r) return null;
  if (now - (LR.pre || 0) > 400) { // the map pieces along the next 2.5 km, on screen or not (2.18.0): a ramp can loop well off the screen, and its lanes are needed to follow it
    LR.pre = now; const L = LR.L, B = L.B, sz = S.meta.levels[0].size; let i = L.i0; while (i < L.i1 && B.Sg[i] < idx) i++; const a0 = B.A[i], want = new Set();
    for (let next = a0; i < L.i1 && B.A[i] < a0 + 2500; i++) if (B.A[i] >= next) { next = B.A[i] + 200; for (const dx of [-400, 0, 400]) for (const dy of [-400, 0, 400]) want.add(`${Math.floor((B.X[i] + dx) / sz)}_${Math.floor((B.Y[i] + dy) / sz)}`); }
    for (const k of want) if (S.tileSet && S.tileSet[0].has(k)) getTile(0, k);
  }
  { // the lanes of the road you're on now, for the lane arrows
    const L = LR.L, B = L.B; let i = L.i0; while (i < L.i1 && B.Sg[i] < idx) i++;
    const j = i - L.i0; if (L.KN[j]) S.curLanes = { n: L.N0[j], at: performance.now() };
  }
  if (!LR.out || LR.outK !== k) { LR.out = laneOut(LR.L, k); LR.outK = k; }
  return { draw: LR.out, dot: (m) => { const d = LR.L.dots.get(m.i); if (!d) return null; if (d.x != null) return [d.x, d.y]; const L = LR.L, i = L.i0 + d.j, off = L.offK(d.j, k) * (1 - L.W[d.j]) + L.TG[d.j] * L.W[d.j]; return [L.B.X[i] + L.NX[d.j] * off, L.B.Y[i] + L.NY[d.j] * off]; } };
}
// at the pickup before hooking: only the way to the trailer along the yard's driveways (maps built with 2.12.5+)
function drawHookPath() {
  const pth = S.nav.hookWait.path; if (!pth || pth.length < 4) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const w = Math.max(6, Math.min(13, 32 / Math.sqrt(S.view.mpp)));
  ctx.beginPath(); const [tx, ty] = w2g(S.view.tx ?? pth[0], S.view.ty ?? pth[1]); ctx.moveTo(tx, ty);
  for (let i = 2; i < pth.length; i += 2) { const [x, y] = w2g(pth[i], pth[i + 1]); ctx.lineTo(x, y); }
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = w + 4; ctx.stroke();
  ctx.strokeStyle = routeColor(); ctx.lineWidth = w; ctx.stroke();
}
// The arrows in the lanes the route line runs in, once more on top of it (2.18.0): it covered the very arrows that matter.
// Only those pointing the way the line goes there: not the ones on a road it crosses over or under.
const overArrows = new WeakMap();
function arrowsNear(D, t) {
  let c = overArrows.get(D); if (!c) { c = { at: new Map(), T: new WeakMap() }; for (let i = 1; i < D.c.length / 2; i++) { // a point at least every 4 m, by 8 m squares
    const ax = D.c[2 * i - 2], ay = D.c[2 * i - 1], dx = D.c[2 * i] - ax, dy = D.c[2 * i + 1] - ay, L = Math.hypot(dx, dy); if (L < 0.01 || L > 3000) continue; const n = Math.ceil(L / 4);
    for (let q = 1; q <= n; q++) { const x = ax + (dx * q) / n, y = ay + (dy * q) / n, k = Math.floor(x / 8) * 1e6 + Math.floor(y / 8), g = c.at.get(k), v = [x, y, dx / L, dy / L]; if (g) g.push(v); else c.at.set(k, [v]); } } overArrows.set(D, c); }
  let path = c.T.get(t); if (path !== undefined) return path; path = null;
  if (t.arrows) for (const [type, , cc, , enc] of t.arrows) { const x = enc[0] / 10 + t.ox, y = enc[1] / 10 + t.oy, a = (enc[2] * Math.PI) / 180, hx = Math.cos(a), hy = Math.sin(a), cx = Math.floor(x / 8), cy = Math.floor(y / 8); let on = false;
    for (let i = -1; i <= 1 && !on; i++) for (let j = -1; j <= 1 && !on; j++) for (const v of c.at.get((cx + i) * 1e6 + cy + j) || []) if (v[2] * hx + v[3] * hy > 0.8 && Math.abs((x - v[0]) * -v[3] + (y - v[1]) * v[2]) < LANE_W && Math.abs((x - v[0]) * v[2] + (y - v[1]) * v[3]) < 3) { on = true; break; }
    if (on) arrowInto(path || (path = new Path2D()), enc[0] / 10, enc[1] / 10, enc[2], type.slice(1), cc === 'US' ? 5 : 6); }
  c.T.set(t, path); return path;
}
// A ferry crossing on the route (2.18.3): the game's own ferry line, dashed. It was a thick straight line from port to
// port, right through the town and over land.
function ferryLegs(r) { return (r.maneuvers || []).filter((m) => m.type === 'ferry' && m.land); }
function ferryCurve(m) {
  if (m.curve) return m.curve; let best = null;
  for (const { data: t } of S.tiles.values()) for (const p of (t && t.ferryPts) || []) { const n = p.length, x0 = p[0] + t.ox, y0 = p[1] + t.oy, x1 = p[n - 2] + t.ox, y1 = p[n - 1] + t.oy;
    for (const back of [false, true]) { const d = back ? Math.hypot(x1 - m.x, y1 - m.y) + Math.hypot(x0 - m.land.x, y0 - m.land.y) : Math.hypot(x0 - m.x, y0 - m.y) + Math.hypot(x1 - m.land.x, y1 - m.land.y); if (d < 1500 && (!best || d < best.d - 1)) best = { d, p, t, back }; } }
  if (!best) return [m.x, m.y, m.land.x, m.land.y];
  const o = [m.x, m.y], n = best.p.length / 2; for (let i = 0; i < n; i++) { const k = best.back ? n - 1 - i : i; o.push(best.p[2 * k] + best.t.ox, best.p[2 * k + 1] + best.t.oy); } o.push(m.land.x, m.land.y);
  return (m.curve = o);
}
// the line once more, faint, over the 3D buildings (2.18.3): in narrow streets they hid it
let routeGhost = null;
function drawRouteGhost() { if (!routeGhost || !G3 || S.view.mpp > 4) return; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.save(); ctx.lineJoin = ctx.lineCap = 'round'; ctx.globalAlpha = 0.45; ctx.strokeStyle = routeColor(); ctx.lineWidth = routeGhost.w * 0.8; ctx.stroke(routeGhost.path); ctx.restore(); }
function drawRoute() {
  routeGhost = null;
  const r = S.route; if (!r) return;
  if (hookWaiting()) { drawHookPath(); return; }
  const p = P(), idx = S.nav ? S.nav.idx : 0;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const w = Math.max(6, Math.min(13, 32 / Math.sqrt(S.view.mpp)));
  const path = new Path2D(), fl = ferryLegs(r), jump = (s, x0, y0, x1, y1) => fl.length && overSea(fl, s, x0, y0, x1, y1);
  const [tx, ty] = w2g(S.view.tx ?? r.xs[idx], S.view.ty ?? r.ys[idx]); path.moveTo(tx, ty);
  let lx = tx, ly = ty;
  const lk = S.view.mpp < 5 && !painted() ? Math.max(1, Math.min(4, Math.round((5 * S.view.mpp / LANE_W) * 4) / 4)) : 1; // lanes drawn k times wider (as in drawTiles)
  const lane = detailedRoads() && shown('zLanes') ? laneRoute(r, idx, lk) : laneRoute(r, idx, 1), D0 = straightJogs(lane ? lane.draw : r.draw);
  if (D0) { // the smooth line: skip the part of the current piece that's already behind the truck
    const D = D0, ax = r.xs[idx], ay = r.ys[idx], bx = r.xs[Math.min(r.n - 1, idx + 1)], by = r.ys[Math.min(r.n - 1, idx + 1)];
    const L2 = (bx - ax) ** 2 + (by - ay) ** 2, px = S.view.tx ?? ax, py = S.view.ty ?? ay, tt = L2 ? ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / L2 : 0;
    let k = 0; while (k < D.s.length && (D.s[k] < idx || (D.s[k] === idx && D.t[k] <= tt))) k++;
    for (; k < D.s.length; k++) { const [x, y] = w2g(D.c[2 * k], D.c[2 * k + 1]); if (Math.abs(x - lx) + Math.abs(y - ly) < 1.5 && k < D.s.length - 1 && !(k && jump(D.s[k], D.c[2 * k - 2], D.c[2 * k - 1], D.c[2 * k], D.c[2 * k + 1]))) continue; if (k && jump(D.s[k], D.c[2 * k - 2], D.c[2 * k - 1], D.c[2 * k], D.c[2 * k + 1])) path.moveTo(x, y); else path.lineTo(x, y); lx = x; ly = y; }
  } else for (let i = idx + 1; i < r.n; i++) { const [x, y] = w2g(r.xs[i], r.ys[i]); if (Math.abs(x - lx) + Math.abs(y - ly) < 2 && i < r.n - 1 && !jump(i, r.xs[i - 1], r.ys[i - 1], r.xs[i], r.ys[i])) continue; if (jump(i, r.xs[i - 1], r.ys[i - 1], r.xs[i], r.ys[i])) path.moveTo(x, y); else path.lineTo(x, y); lx = x; ly = y; }
  if (p.glowEnabled) { ctx.save(); ctx.shadowColor = p.glowColor; ctx.shadowBlur = 18; ctx.strokeStyle = p.glowColor; ctx.lineWidth = w + 4; ctx.globalAlpha = 0.7; ctx.stroke(path); ctx.restore(); }
  for (const m of fl) if (m.land.i > idx) { const c = ferryCurve(m), q = new Path2D(); for (let i = 0; i < c.length; i += 2) { const [x, y] = w2g(c[i], c[i + 1]); if (i) q.lineTo(x, y); else q.moveTo(x, y); } ctx.save(); ctx.lineCap = 'butt'; ctx.setLineDash([w * 1.6, w * 1.1]); ctx.strokeStyle = routeColor(); ctx.lineWidth = w * 0.55; ctx.stroke(q); ctx.restore(); }
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = w + 4; ctx.stroke(path);
  ctx.strokeStyle = routeColor(); ctx.lineWidth = w; ctx.stroke(path); routeGhost = { path, w };
  if (G3) { ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = w * 0.35; ctx.stroke(path); }
  if (D0 && S.view.mpp < 0.9 && painted() && shown('zLanes')) { const a = Math.min(1, (0.9 - S.view.mpp) / 0.25), sz = S.meta.levels[0].size, x0 = S.view.cx ?? tx, R = 900 * S.view.mpp + 1200; ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = '#ffffff';
    for (const { data: t } of S.tiles.values()) { if (!t || !t.arrows || !t.arrows.length || x0 + R < t.ox || x0 - R > t.ox + sz) continue; const g = arrowsNear(D0, t); if (g) { ctx.setTransform(...viewMatrix(t.ox, t.oy)); ctx.fill(g, 'nonzero'); } } ctx.restore(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  const m = S.nav && S.nav.next;
  uctx.setTransform(udpr, 0, 0, udpr, 0, 0);
  if (m && m.type !== 'arrive' && m.type !== 'stop' && !m.held) { const at = (lane && lane.dot(m)) || [m.x, m.y], [x, y] = w2s(at[0], at[1]); uctx.beginPath(); uctx.arc(x, y, w * 0.85, 0, Math.PI * 2); uctx.fillStyle = '#fff'; uctx.fill(); uctx.lineWidth = 3; uctx.strokeStyle = 'rgba(0,0,0,.5)'; uctx.stroke(); }
  // stops and destination
  (r.legs || []).forEach((lg, i) => {
    const [x, y] = w2s(lg.x, lg.y), last = i === r.legs.length - 1;
    if (last && S.flags && S.flags.drop && Math.hypot(S.flags.drop.x - lg.x, S.flags.drop.y - lg.y) < 400) return;
    uctx.beginPath(); uctx.arc(x, y - 22, 13, 0, Math.PI * 2); uctx.fillStyle = last ? p.themeColor : '#f2f2f2'; uctx.fill(); uctx.lineWidth = 3; uctx.strokeStyle = '#111'; uctx.stroke();
    uctx.beginPath(); uctx.moveTo(x, y); uctx.lineTo(x - 6, y - 12); uctx.lineTo(x + 6, y - 12); uctx.closePath(); uctx.fillStyle = '#111'; uctx.fill();
    uctx.fillStyle = last ? '#fff' : '#111'; uctx.font = '800 13px Jakarta, system-ui'; uctx.textAlign = 'center'; uctx.textBaseline = 'middle';
    uctx.fillText(last ? '★' : String(i + 1), x, y - 21);
  });
}
const POI_STYLE = { gas: ['fuel', '#008037', 'Gas station'], service: ['wrench', '#8c1414', 'Service area'], weigh: ['weight', '#6d4cc2', 'Weigh station'], parking: ['square-parking', '#246db5', 'Parking rest'], view: ['mountain-snow', '#c2416d', 'Viewpoint'], ferry: ['route', '#2b8fa3', 'Ferry'], garage: ['warehouse', '#3b7d3b', 'Garage'], dealer: ['truck', '#3b7d3b', 'Truck dealer'], landmark: ['flag', '#8a5cc2', 'Landmark'] };
const poiImgs = {};
function poiImg(kind) {
  if (poiImgs[kind]) return poiImgs[kind];
  const st = POI_STYLE[kind]; const img = new Image();
  img.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[st[0]]}</svg>`);
  img.onload = () => (S.dirty = true);
  return (poiImgs[kind] = img);
}
let drawnPois = [];
function drawPois() {
  drawnPois = []; if (!S.pois.length || !shown('zPois')) return;
  uctx.setTransform(udpr, 0, 0, udpr, 0, 0);
  const mpp = S.view.mpp, r = mpp < 8 ? 15 : 13, placed = [];
  const order = { view: 0, ferry: 1, weigh: 2, gas: 3, service: 4, dealer: 5, garage: 6, landmark: 7, parking: 8 };
  for (const p of S.pois.slice().sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9))) {
    const st = POI_STYLE[p.kind]; if (!st) continue;
    const [x, y] = w2s(p.x, p.y);
    if (x < -20 || y < -20 || x > SW + 20 || y > SH + 20 || placed.some(([a, b]) => Math.abs(a - x) < r * 2.1 && Math.abs(b - y) < r * 2.1)) continue;
    placed.push([x, y]);
    uctx.beginPath(); uctx.roundRect(x - r, y - r, r * 2, r * 2, 7); uctx.fillStyle = st[1]; uctx.fill(); uctx.lineWidth = 2; uctx.strokeStyle = 'rgba(255,255,255,.85)'; uctx.stroke();
    const img = poiImg(p.kind); if (img.complete) uctx.drawImage(img, x - r * 0.62, y - r * 0.62, r * 1.24, r * 1.24);
    if (p.label && (shown('zPoiNames') || p.kind === 'view')) { uctx.font = `600 ${13 + SET.labelScale}px Jakarta, system-ui`; uctx.textAlign = 'left'; uctx.textBaseline = 'middle'; uctx.lineWidth = 4; uctx.strokeStyle = 'rgba(0,0,0,.7)'; uctx.strokeText(p.label, x + r + 6, y); uctx.fillStyle = '#e8e8e8'; uctx.fillText(p.label, x + r + 6, y); }
    drawnPois.push({ x, y, p });
  }
}
// job flags like the game: green flag where the trailer waits (until you hook it), red flag at the drop-off
function drawFlag(x, y, color, label) {
  const u = uctx, pole = 34, fw = 24, fh = 16;
  u.save();
  u.fillStyle = 'rgba(0,0,0,.35)'; u.beginPath(); u.ellipse(x, y, 7, 3, 0, 0, Math.PI * 2); u.fill();                    // shadow on the ground
  u.lineCap = 'round'; u.strokeStyle = '#1b1f24'; u.lineWidth = 5; u.beginPath(); u.moveTo(x, y); u.lineTo(x, y - pole); u.stroke();
  u.strokeStyle = '#e9edf1'; u.lineWidth = 2.5; u.beginPath(); u.moveTo(x, y); u.lineTo(x, y - pole); u.stroke();          // pole
  const t = y - pole, wave = (k) => Math.sin(k * Math.PI) * 3;
  u.beginPath(); u.moveTo(x + 1, t);                                                                                      // cloth, gently waving
  u.bezierCurveTo(x + fw * 0.35, t - 4, x + fw * 0.65, t + 4, x + fw, t + wave(0.5));
  u.lineTo(x + fw, t + fh + wave(0.5));
  u.bezierCurveTo(x + fw * 0.65, t + fh + 4, x + fw * 0.35, t + fh - 4, x + 1, t + fh);
  u.closePath();
  u.fillStyle = color; u.fill(); u.lineWidth = 2; u.strokeStyle = 'rgba(0,0,0,.55)'; u.stroke();
  u.fillStyle = 'rgba(255,255,255,.22)'; u.beginPath(); u.moveTo(x + 1, t); u.bezierCurveTo(x + fw * 0.35, t - 4, x + fw * 0.65, t + 4, x + fw, t + wave(0.5)); u.lineTo(x + fw, t + 5); u.bezierCurveTo(x + fw * 0.65, t + 8, x + fw * 0.35, t + 1, x + 1, t + 5); u.closePath(); u.fill();
  u.fillStyle = '#e9edf1'; u.beginPath(); u.arc(x, t - 2, 2.6, 0, Math.PI * 2); u.fill();                                // finial
  if (label) {
    u.font = `700 ${13 + SET.labelScale}px Jakarta, system-ui`; u.textAlign = 'left'; u.textBaseline = 'middle';
    u.lineWidth = 4; u.strokeStyle = 'rgba(0,0,0,.75)'; u.strokeText(label, x + fw + 6, t + fh / 2); u.fillStyle = '#fff'; u.fillText(label, x + fw + 6, t + fh / 2);
  }
  u.restore();
}
function drawFlags() {
  const f = S.flags; if (!f) return;
  uctx.setTransform(udpr, 0, 0, udpr, 0, 0);
  const named = S.view.mpp < 40; // names when zoomed in a bit
  for (const [p, color] of [[f.pickup, '#22c55e'], [f.drop, '#ef4444']]) {
    if (!p) continue;
    const [x, y] = w2s(p.x, p.y);
    if (x < -40 || y < -60 || x > SW + 40 || y > SH + 40) continue;
    drawFlag(x, y, color, named ? p.label : '');
  }
}
function drawLabels() {
  uctx.setTransform(udpr, 0, 0, udpr, 0, 0);
  const mpp = S.view.mpp, minPop = mpp < 6 ? 0 : mpp < 25 ? 30000 : mpp < 80 ? 150000 : 400000, placed = [];
  uctx.textAlign = 'center'; uctx.textBaseline = 'middle';
  for (const c of S.cities) {
    if (c.pop < minPop) continue;
    const [x, y] = w2s(c.x, c.y); if (x < -60 || y < -20 || x > SW + 60 || y > SH + 20) continue;
    const big = c.pop >= 150000; uctx.font = `${big ? 750 : 600} ${(big ? 17 : 14) + SET.labelScale}px Jakarta, system-ui`;
    const w = uctx.measureText(c.n).width, box = [x - w / 2 - 4, y - 10, x + w / 2 + 4, y + 10];
    if (placed.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
    placed.push(box); uctx.lineWidth = 4; uctx.strokeStyle = 'rgba(0,0,0,.75)'; uctx.strokeText(c.n, x, y); uctx.fillStyle = big ? '#f2f2f2' : '#bdbdbd'; uctx.fillText(c.n, x, y);
  }
}
function drawTruck(x, y, h) {
  const p = P(), [sx, sy] = w2s(x, y), s = SET.markerSize / 40;
  uctx.setTransform(udpr, 0, 0, udpr, sx * udpr, sy * udpr); if (G3) uctx.scale(1, 0.7); uctx.rotate((h - S.view.rot) * Math.PI / 180); uctx.scale(s, s);
  if (p.discEnabled) { uctx.beginPath(); uctx.arc(0, 0, 22, 0, Math.PI * 2); uctx.fillStyle = p.discColor; uctx.fill(); if (p.outerRimEnabled) { uctx.lineWidth = 3; uctx.strokeStyle = p.rimColor; uctx.stroke(); } }
  const rim = () => { if (!p.discEnabled && p.outerRimEnabled) { uctx.lineWidth = 2.5; uctx.strokeStyle = p.rimColor; uctx.stroke(); } };
  if (p.markerShape === 'arrow') {
    uctx.beginPath(); uctx.moveTo(0, -15); uctx.lineTo(11, 11); uctx.lineTo(0, 5); uctx.lineTo(-11, 11); uctx.closePath();
    uctx.fillStyle = p.arrowColor; uctx.fill(); rim(); return;
  }
  // a little semi from above (2.13.4), nose pointing the way you drive: the cab with its windshield, then the trailer
  const rr = (x0, y0, w, hh, r) => { uctx.moveTo(x0 + r, y0); uctx.arcTo(x0 + w, y0, x0 + w, y0 + hh, r); uctx.arcTo(x0 + w, y0 + hh, x0, y0 + hh, r); uctx.arcTo(x0, y0 + hh, x0, y0, r); uctx.arcTo(x0, y0, x0 + w, y0, r); uctx.closePath(); };
  uctx.beginPath(); rr(-7, -19, 14, 12, 3.6); rr(-7.5, -5, 15, 24, 1.8); // cab, trailer
  uctx.rect(-9.3, -15.5, 2.3, 2.2); uctx.rect(7, -15.5, 2.3, 2.2); // mirrors
  uctx.fillStyle = p.arrowColor; uctx.fill(); rim();
  const dark = p.discEnabled ? p.discColor : 'rgba(0,0,0,.55)';
  uctx.beginPath(); rr(-5.4, -17.4, 10.8, 3.6, 1.3); uctx.fillStyle = dark; uctx.fill(); // windshield
  uctx.beginPath(); for (const yy of [1, 7, 13]) { uctx.moveTo(-5.5, yy); uctx.lineTo(5.5, yy); } // the trailer's roof panels
  uctx.lineWidth = 1.1; uctx.strokeStyle = 'rgba(0,0,0,.22)'; uctx.stroke();
}
const lerpAngle = (a, b, t) => { const d = ((b - a + 540) % 360) - 180; return (a + d * t + 360) % 360; };
const baseMpp = (speed) => 0.75 + Math.min(speed, 32) * 0.1;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  // steady 30 frames a second leaves time between frames for taps; watch how long frames really take and lighten the 3D map if needed
  const pf = S.perf || (S.perf = { last: now, ema: 33, slowSince: 0, fastSince: 0 });
  if (now - pf.last < 31) return;
  const gap = now - pf.last; pf.last = now; pf.ema += (Math.min(gap, 250) - pf.ema) * 0.1;
  if (G3) {
    if (pf.ema > 55) { pf.fastSince = 0; if (!pf.slowSince) pf.slowSince = now; else if (now - pf.slowSince > 2500 && (S.q3 || 0) < Q3.length - 1) { S.q3 = (S.q3 || 0) + 1; pf.slowSince = 0; resize(); S.dirty = true; } }
    else if (pf.ema < 36) { pf.slowSince = 0; if (!pf.fastSince) pf.fastSince = now; else if (now - pf.fastSince > 20000 && (S.q3 || 0) > 0) { S.q3--; pf.fastSince = 0; resize(); S.dirty = true; } }
    else { pf.slowSince = 0; pf.fastSince = 0; }
  }
  const tr = S.truck;
  let x = tr.x, y = tr.y, h = tr.h;
  if (tr.at) { const k = Math.min(1, (now - tr.at) / 200); x = tr.px + (tr.x - tr.px) * k; y = tr.py + (tr.y - tr.py) * k; h = lerpAngle(tr.ph, tr.h, k); if (k < 1) S.dirty = true; }
  const v = S.view;
  if (S.overview && S.route) {
    const r = S.route; let x0 = x, x1 = x, y0 = y, y1 = y;
    for (let i = 0; i < r.n; i++) { x0 = Math.min(x0, r.xs[i]); x1 = Math.max(x1, r.xs[i]); y0 = Math.min(y0, r.ys[i]); y1 = Math.max(y1, r.ys[i]); }
    v.cx = (x0 + x1) / 2; v.cy = (y0 + y1) / 2; v.rot = 0; v.mpp = Math.max((x1 - x0) / (W - 150), (y1 - y0) / (H - TOP - BOTTOM - 70), 1) * 1.1;
  } else if (S.follow && tr.at) {
    const inYard = yardOn() && !G3; // in a yard the view holds still (centred on the yard, not turning with every move)
    if (!inYard) { v.cx = x; v.cy = y; v.rot = lerpAngle(v.rot, SET.northUp ? 0 : h, 0.25); }
    let target = baseMpp(S.t ? S.t.speed : 0);
    const nx = S.nav && S.nav.next; if (nx && nx.type !== 'arrive' && nx.dist < 400) target = Math.min(target, 1.3);
    if (G3) target = 0.6 + Math.min(S.t ? S.t.speed : 0, 32) * 0.03; // 3D: close in, like Apple Maps' driving view
    if (+SET.defZoom > 0) target = Math.min(Z_FAR / Math.exp((+SET.defZoom / 100) * Z_SPAN), nx && nx.type !== 'arrive' && nx.dist < 400 ? Math.max(target, 0.3) : Infinity); // your default zoom (2.12.11), still closing in for a turn
    target *= Math.pow(1.6, S.userZoom);
    if (S.zoomHold != null) target = S.zoomHold; // you set the zoom: keep it while following, no speed-based zooming
    if (yardOn() && !G3) { // pulling into the pickup or delivery yard: the whole yard fills the map (your +/- zoom on top of that)
      const b = S.yard.box.slice(); if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; // and the truck, coming in
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, th = -v.rot * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
      let ex = 0, ey = 0; for (const [px, py] of [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]]) { const dx = px - cx, dy = py - cy; ex = Math.max(ex, Math.abs(cs * dx - sn * dy)); ey = Math.max(ey, Math.abs(sn * dx + cs * dy)); }
      const fit = Math.max(ex / Math.max(80, (W - 70) / 2 - 20), ey / Math.max(80, (H - TOP - BOTTOM) / 2 - 10), Z_MIN);
      S.yardFit = fit; target = Math.max(Z_MIN, Math.min(8, fit * (SET.yardK || 1)));
      let fx = cx, fy = cy; S.closeFit = 0;
      const sp = spotNow();
      if (sp && Math.hypot(sp.x - x, sp.y - y) < SPOT_NEAR) { // close to the trailer / drop-off flag: zoom in on the truck and the flag (120% once they're close)
        const mx = (x + sp.x) / 2, my = (y + sp.y) / 2; let qx = 0, qy = 0;
        for (const [px, py] of [[x, y], [sp.x, sp.y]]) { const dx = px - mx, dy = py - my; qx = Math.max(qx, Math.abs(cs * dx - sn * dy) + SPOT_PAD); qy = Math.max(qy, Math.abs(sn * dx + cs * dy) + SPOT_PAD); }
        const need = Math.max(Z_MIN, qx / Math.max(80, (W - 70) / 2 - 20), qy / Math.max(80, (H - TOP - BOTTOM) / 2 - 10));
        S.closeFit = need; target = Math.min(target, Math.max(Z_MIN, need * (SET.closeK || 1))); fx = mx; fy = my;
      }
      v.cx += (fx - v.cx) * 0.15; v.cy += (fy - v.cy) * 0.15; if (Math.abs(fx - v.cx) + Math.abs(fy - v.cy) > 0.05) S.dirty = true;
    }
    v.mpp += (target - v.mpp) * (S.zoomHold != null ? 0.25 : 0.06); if (Math.abs(target - v.mpp) > 0.01) S.dirty = true;
  }
  v.tx = x; v.ty = y;
  if (want3d() !== !!S.is3d) resize();
  if (!S.dirty || S.tab !== 'drive') return;
  S.dirty = false;
  const C = palette();
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = C.bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (G3) { // overlay: clear, then sky and haze over the far distance
    octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, ov.width, ov.height);
    const hz = g2s(G3.ox, 0)[1] * odpr, g = octx.createLinearGradient(0, 0, 0, hz + SH * 0.22 * odpr);
    g.addColorStop(0, C.sky); g.addColorStop(Math.max(0.01, hz / (hz + SH * 0.22 * odpr)), C.sky); g.addColorStop(1, C.sky + '00');
    octx.fillStyle = g; octx.fillRect(0, 0, ov.width, hz + SH * 0.22 * odpr);
  }
  drawTiles(C); drawRoute(); drawBuildings3D(C); drawRouteGhost(); drawTraffic(C); drawPois(); drawFlags(); drawLabels();
  { // zoom % badge while the zoom changes
    const z = Math.round(zoomPct(S.view.mpp)), zb = $('zoom-badge');
    if (zb && z !== S.lastZoom) {
      if (S.lastZoom != null) { zb.textContent = `Zoom ${z}%`; zb.classList.remove('hidden'); clearTimeout(S.zoomT); S.zoomT = setTimeout(() => zb.classList.add('hidden'), 1500); }
      S.lastZoom = z; document.querySelectorAll('.zoom-now').forEach((e) => (e.textContent = z + '%'));
    }
  }
  if (tr.at) drawTruck(x, y, h);
}

// ============================================================ gestures + buttons
const pointers = new Map(); let pinch = null, pan = null, longT = 0, pinWorld = null, pinLabel = '';
[canvas, ov].forEach((el) => el.addEventListener('pointerdown', (e) => {
  e.currentTarget.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [(e.clientX - PANE.x), (e.clientY - PANE.y)]);
  if (pointers.size === 1) { pan = { x: (e.clientX - PANE.x), y: (e.clientY - PANE.y), moved: false }; clearTimeout(longT); longT = setTimeout(() => { if (pan && !pan.moved) openPin(s2w((e.clientX - PANE.x), (e.clientY - PANE.y)), ''); }, 650); }
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), mpp: S.view.mpp }; clearTimeout(longT); }
}));
[canvas, ov].forEach((el) => el.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const prev = pointers.get(e.pointerId); pointers.set(e.pointerId, [(e.clientX - PANE.x), (e.clientY - PANE.y)]);
  if (pointers.size === 2 && pinch) {
    const [a, b] = [...pointers.values()], mpp = Math.max(Z_MIN, Math.min(2000, pinch.mpp * pinch.d / Math.hypot(a[0] - b[0], a[1] - b[1])));
    if (yardOn() && S.yardFit) { yardZoomBy(mpp); S.view.mpp = mpp; } else if (S.follow && !S.overview) { S.zoomHold = mpp; updateDrive(); } else S.view.mpp = mpp;
    S.dirty = true; return;
  }
  if (pointers.size === 1 && pan) {
    if (Math.hypot((e.clientX - PANE.x) - pan.x, (e.clientY - PANE.y) - pan.y) > 8) pan.moved = true;
    if (!pan.moved) return;
    S.follow = false; S.overview = false;
    const [x0, y0] = s2w(prev[0], prev[1]), [x1, y1] = s2w((e.clientX - PANE.x), (e.clientY - PANE.y));
    S.view.cx -= x1 - x0; S.view.cy -= y1 - y0; S.dirty = true; updateDrive();
  }
}));
const endPtr = (e) => {
  if (e.type === 'pointerup' && pan && !pan.moved && pointers.size === 1) {
    const hit = drawnPois.find((d) => Math.hypot(d.x - (e.clientX - PANE.x), d.y - (e.clientY - PANE.y)) < 24);
    if (hit) { clearTimeout(longT); openPin([hit.p.x, hit.p.y], hit.p.label || POI_STYLE[hit.p.kind][2], hit.p.kind === 'ferry'); }
    else if (S.sheet) closeSheet();
  }
  pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; if (!pointers.size) { clearTimeout(longT); pan = null; }
};
[canvas, ov].forEach((el) => { el.addEventListener('pointerup', endPtr); el.addEventListener('pointercancel', endPtr); });
[canvas, ov].forEach((el) => el.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(e.deltaY > 0 ? 1 : -1); }, { passive: false }));
function zoomBy(step) { if (yardOn()) { yardZoomBy(Math.max(Z_MIN, S.view.mpp) * Math.pow(1.6, step)); save(); S.dirty = true; return; } if (S.follow && !S.overview) { S.zoomHold = Math.max(Z_MIN, Math.min(2000, (S.zoomHold ?? S.view.mpp) * Math.pow(1.6, step))); updateDrive(); } else S.view.mpp = Math.max(Z_MIN, Math.min(2000, S.view.mpp * Math.pow(1.6, step))); S.dirty = true; }
let portAsk = 0;
async function portInfo(x, y) { // a port on the map: every crossing from there
  const ask = ++portAsk, box = $('pin-sea'); let p; try { p = await (await fetch(`/api/port?game=${S.game}&x=${x}&y=${y}`)).json(); } catch { return; }
  if (ask !== portAsk || !p.to || !p.to.length) return;
  $('pin-t').textContent = p.n; pinLabel = p.n;
  box.innerHTML = p.to.slice().sort((a, b) => a.min - b.min).map((c) => `<div><b data-noi18n>${esc(c.n)}</b><span data-noi18n>${esc(ferryInfo(c))}</span></div>`).join(''); box.classList.remove('hidden');
}
function openPin(world, label, port) { portAsk++; $('pin-sea').classList.add('hidden'); if (port) portInfo(world[0], world[1]); pinWorld = world; pinLabel = label; $('pin-t').textContent = label ? `${label}` : 'Dropped pin'; $('pin-stop').classList.toggle('hidden', !S.route); $('pin').classList.remove('hidden'); }
const pinTarget = () => ({ kind: 'point', x: pinWorld[0], y: pinWorld[1], label: pinLabel || 'Dropped pin', sub: pinLabel ? 'Map place' : 'Map point' });
$('pin-go').onclick = async () => { $('pin').classList.add('hidden'); await post('/api/route', pinTarget()); };
$('pin-stop').onclick = async () => { $('pin').classList.add('hidden'); if (await post('/api/stops', { op: 'add', target: pinTarget() })) { toast('Stop added'); openSheet('stops'); } };
$('pin-x').onclick = () => $('pin').classList.add('hidden');
$('h-voice').onclick = () => { P().voiceNav = !P().voiceNav; save(); if (!P().voiceNav) speechSynthesis.cancel(); else say('Voice guidance on'); };
$('h-north').onclick = () => { SET.northUp = !SET.northUp; save(); };
$('h-3d').onclick = () => { SET.view3d = !SET.view3d; save(); S.dirty = true; };
$('h-overview').onclick = () => { if (!S.route) return; S.overview = !S.overview; S.follow = !S.overview; updateDrive(); S.dirty = true; };
$('h-in').onclick = () => zoomBy(-1); $('h-out').onclick = () => zoomBy(1);
$('h-report').onclick = () => Extras.report();
$('zoom-auto').onclick = () => { S.zoomHold = null; S.userZoom = 0; updateDrive(); S.dirty = true; };
$('recenter').onclick = () => { S.follow = true; S.overview = false; S.userZoom = 0; updateDrive(); S.dirty = true; };

$('splash-logo').innerHTML = icon('navigation', 48);
const unlockVoice = () => { if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; watchVoice(u); speechSynthesis.speak(u); voiceReady = true; speechSynthesis.getVoices(); } };
async function startNav(auto = false) {
  if (S.started) return;
  $('splash').classList.add('hidden'); S.started = true;
  unlockVoice();
  // closed by itself (you drove off): some browsers only let a page talk after a tap, so the first tap or key anywhere
  // also wakes the voice up
  tellVoice();
  // 'click' too: a finger going down doesn't count as a tap yet for the browser, only letting go does (2.20.0)
  let woke = false; const wake = (e) => { if (S.canTalk !== false && (woke || !auto)) return; woke = e.type !== 'pointerdown'; if (S.canTalk === false) S.canTalk = null; unlockVoice(); renderWarnings(); };
  for (const k of ['pointerdown', 'click', 'keydown']) window.addEventListener(k, wake, true);
  try { if ('wakeLock' in navigator) { const lock = async () => { try { await navigator.wakeLock.request('screen'); } catch {} }; await lock(); document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && lock()); } } catch {}
  if (S.route && S.nav) say(`Route to ${S.nav.label}`, true);
}
$('btn-start').onclick = () => startNav(false);

// ============================================================ go
applySettings(); resize(); updateDrive(); connect(); requestAnimationFrame(frame);
setInterval(() => { if (S.tab === 'trip') renderTrip(); }, 5000);
