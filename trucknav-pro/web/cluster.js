// The gauge cluster: a full-screen instrument panel (http://<PC>:8091/gauges), made for a small 16:9 screen in the dash.
// The faces are drawn once; after that only the needles, numbers and lamps change, so it stays light next to the game.
// Live data: /api/gauges (server/gauges.mjs). Opened without TruckNav Pro, or with ?demo, it plays a sample drive.
{
  const $ = (id) => document.getElementById(id), stage = $('stage');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const LAMPS = ['park', 'jake', 'airWarn', 'airEmerg', 'fuelWarn', 'defWarn', 'oilWarn', 'waterWarn', 'voltWarn', 'electric', 'engine', 'wipers',
    'blinkL', 'blinkR', 'bulbL', 'bulbR', 'parkLights', 'low', 'high', 'beacon', 'brake', 'reverse', 'hazard', 'cruise', 'diff', 'liftAxle']; // the order in server/gauges.mjs

  // ---------------------------------------------------------------- your choices, kept on this screen
  const SET = { look: 'classic', units: 'auto', light: 'auto', size: 100 };
  try { Object.assign(SET, JSON.parse(localStorage.getItem('tnp-cluster') || '{}')); } catch {}
  const query = new URLSearchParams(location.search);
  for (const k of ['look', 'units', 'light']) if (query.get(k)) SET[k] = query.get(k);
  const save = () => { try { localStorage.setItem('tnp-cluster', JSON.stringify(SET)); } catch {} };
  let S = { ok: false }, lampBits = 0;
  const imperial = () => (SET.units === 'auto' ? S.game !== 'ets2' : SET.units === 'imperial');
  const lamp = (k) => !!(lampBits & (1 << LAMPS.indexOf(k)));

  // ---------------------------------------------------------------- drawing
  const A0 = -225, SWEEP = 270;
  const pol = (cx, cy, r, deg) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];
  const f1 = (v) => v.toFixed(1);
  const arc = (cx, cy, r, d0, d1) => { const [x0, y0] = pol(cx, cy, r, d0), [x1, y1] = pol(cx, cy, r, d1); return `M${f1(x0)} ${f1(y0)}A${r} ${r} 0 ${d1 - d0 > 180 ? 1 : 0} 1 ${f1(x1)} ${f1(y1)}`; };
  const ICON = { // 64 x 64
    left: '<path d="M4 32 30 8v13h30v22H30v13z"/>', right: '<path d="M60 32 34 8v13H4v22h30v13z"/>',
    high: '<path d="M34 12c14 0 24 9 24 20S48 52 34 52c-3-6-4-13-4-20s1-14 4-20z"/><path d="M4 16h20M4 27h18M4 38h18M4 49h20" stroke="currentColor" stroke-width="5"/>',
    low: '<path d="M34 12c14 0 24 9 24 20S48 52 34 52c-3-6-4-13-4-20s1-14 4-20z"/><path d="m4 22 20-6M4 33l18-6M4 44l18-6M4 55l20-6" stroke="currentColor" stroke-width="5"/>',
    park: '<circle cx="32" cy="32" r="19" fill="none" stroke="currentColor" stroke-width="5"/><path d="M10 14a28 28 0 0 0 0 36M54 14a28 28 0 0 1 0 36" fill="none" stroke="currentColor" stroke-width="5"/><path d="M27 43V21h7a6.500 6.500 0 0 1 0 13h-7" fill="none" stroke="currentColor" stroke-width="5"/>',
    air: '<text x="32" y="29" font-size="27" font-weight="700" text-anchor="middle">LOW</text><text x="32" y="55" font-size="29" font-weight="700" text-anchor="middle">AIR</text>',
    oil: '<path d="M4 24l10-4 8 6h20l16-8 2 4-15 24H18V32l-12-4z"/><path d="M58 38c4 6 4 10 0 10s-4-4 0-10z"/>',
    water: '<path d="M27 6h10v5h8v5h-8v5h8v5h-8v9a9 9 0 1 1-10 0z"/><path d="M4 50c5-5 9-5 14 0M46 50c5-5 9-5 14 0M4 60c9-6 14-6 19 0s14 6 18 0 14-6 19 0" fill="none" stroke="currentColor" stroke-width="4"/>',
    volts: '<path d="M10 12h12v6h20v-6h12v6h6v36H4V18h6z"/><path d="M12 34h12M40 34h12M46 28v12" stroke="#0a0b0c" stroke-width="5"/>',
    fuel: '<path d="M8 8h30v24h4a6 6 0 0 1 6 6v9a3 3 0 0 0 6 0V26l-9-9 4-4 11 11v23a8.500 8.500 0 0 1-17 0v-9h-5v20H8zM14 14v14h18V14z" fill-rule="evenodd"/>',
    def: '<text x="32" y="27" font-size="27" font-weight="700" text-anchor="middle">DEF</text><path d="M32 32c9 11 12 15 12 19a12 10 0 0 1-24 0c0-4 3-8 12-19z"/>',
    jake: '<text x="32" y="29" font-size="27" font-weight="700" text-anchor="middle">ENG</text><text x="32" y="55" font-size="26" font-weight="700" text-anchor="middle">BRK</text>',
    diff: '<path d="M10 8v18M54 8v18M10 17h44M32 17v30M10 38v18M54 38v18M10 47h15M39 47h15" stroke="currentColor" stroke-width="6"/><path d="m25 40 14 14M39 40 25 54" stroke="currentColor" stroke-width="5"/>',
    hazard: '<path d="M32 6 62 58H2z" fill="none" stroke="currentColor" stroke-width="6"/><path d="M32 25 46 49H18z" fill="none" stroke="currentColor" stroke-width="4"/>',
    cruise: '<path d="M10 50a27 27 0 1 1 44 0" fill="none" stroke="currentColor" stroke-width="6"/><path d="m32 40 14-15" stroke="currentColor" stroke-width="6"/><circle cx="32" cy="41" r="6"/>',
    beacon: '<path d="M18 40V28a14 14 0 0 1 28 0v12zM12 44h40v10H12z"/><path d="M32 3v7M8 12l6 5M56 12l-6 5M3 32h7M54 32h7" stroke="currentColor" stroke-width="5"/>',
    lift: '<circle cx="16" cy="46" r="11" fill="none" stroke="currentColor" stroke-width="6"/><circle cx="46" cy="38" r="11" fill="none" stroke="currentColor" stroke-width="6"/><path d="M46 22V4M38 12l8-8 8 8" fill="none" stroke="currentColor" stroke-width="5"/>',
  };
  const GREEN = '#38e07b', RED = '#ff3b30', AMBER = '#ffb01f', BLUE = '#3f8cff';
  const TELL = [['park', 'park', RED], ['air', 'airWarn', RED], ['oil', 'oilWarn', RED], ['water', 'waterWarn', RED], ['volts', 'voltWarn', RED], ['fuel', 'fuelWarn', AMBER], ['def', 'defWarn', AMBER],
    ['jake', 'jake', AMBER], ['diff', 'diff', AMBER], ['lift', 'liftAxle', AMBER], ['beacon', 'beacon', AMBER], ['low', 'low', GREEN], ['high', 'high', BLUE], ['cruise', 'cruise', GREEN]];
  const iconSVG = (k, size, color = 'currentColor') => `<svg viewBox="0 0 64 64" width="${size}" height="${size}" fill="currentColor" style="color:${color}">${ICON[k]}</svg>`;
  const lampHTML = (k, id, color, x, y, size) => `<div class="lamp" data-l="${id}" style="left:${f1(x)}px;top:${y}px">${iconSVG(k, size, color)}</div>`;

  function arrowSVG(m) { // the same signs as the app's turn card
    const W = 'stroke="currentColor" stroke-width="11" fill="none" stroke-linecap="round" stroke-linejoin="round"', box = (g) => `<svg class="arrow" viewBox="0 0 100 100">${g}</svg>`;
    if (!m) return '';
    if (m.type === 'roundabout') {
      const a = ((m.angle || 0) * Math.PI) / 180, ex = 50 + 36 * Math.sin(a), ey = 46 - 36 * Math.cos(a), h = (k) => `${f1(ex - 13 * Math.sin(a + k))} ${f1(ey + 13 * Math.cos(a + k))}`;
      return box(`<circle cx="50" cy="46" r="15" stroke="currentColor" opacity=".45" stroke-width="8" fill="none"/><path d="M50 94V61M${f1(50 + 15 * Math.sin(a))} ${f1(46 - 15 * Math.cos(a))}L${f1(ex)} ${f1(ey)}M${h(-0.6)}L${f1(ex)} ${f1(ey)}L${h(0.6)}" ${W}/>`);
    }
    if (m.type === 'ferry') return box(`<path d="M16 56H84L74 74H26Z" fill="currentColor"/><path d="M32 56V38H60L70 56" ${W}/><path d="M12 88q9.500-7 19 0t19 0 19 0 19 0" stroke="currentColor" stroke-width="6" fill="none" stroke-linecap="round"/>`);
    if (m.type === 'arrive' || m.type === 'stop') return box('<path fill-rule="evenodd" d="M50 92C50 92 22 60 22 39a28 28 0 0 1 56 0C78 60 50 92 50 92zM50 28a11 11 0 1 0 0 22 11 11 0 0 0 0-22z" fill="currentColor"/>');
    if (m.type === 'uturn') return box(`<g ${m.mod.includes('right') ? 'transform="translate(100 0) scale(-1 1)"' : ''}><path d="M66 90V44a17 17 0 0 0-34 0V70M18 56 32 72 46 56" ${W}/></g>`);
    const sgn = m.mod.includes('left') ? -1 : 1, lat = ['keep', 'exit', 'ramp'].includes(m.type), deg = lat ? 30 : m.type === 'turn' ? (m.mod.startsWith('slight') ? 45 : 90) : 0;
    const a = (sgn * deg * Math.PI) / 180, by = lat ? 60 : 52, ex = 50 + 32 * Math.sin(a), ey = by - 32 * Math.cos(a), h = (k) => `${f1(ex - 14 * Math.sin(a) + 13 * Math.sin(a + k))} ${f1(ey + 14 * Math.cos(a) - 13 * Math.cos(a + k))}`;
    return box(`${lat ? `<path d="M50 60 ${f1(50 - 24 * Math.sin(a))} 28" stroke="currentColor" opacity=".4" stroke-width="8" fill="none" stroke-linecap="round"/>` : ''}<path d="M50 92V${by}L${f1(ex)} ${f1(ey)}M${h(-Math.PI / 2)}L${f1(ex)} ${f1(ey)}L${h(Math.PI / 2)}" ${W}/>`);
  }

  // ---------------------------------------------------------------- what the gauges show
  const mph = (v) => v * 2.23694, kmh = (v) => v * 3.6, degF = (c) => c * 1.8 + 32, bar = (p) => p * 0.0689476;
  function gauges() {
    const im = imperial(), T = im ? degF : (c) => c, P = im ? (p) => p : bar, v12 = !(S.voltsW > 16) && !(S.volts > 17); // American trucks 12 V, European 24 V
    const rMax = Math.max(2500, Math.ceil(((S.rpmMax || 2200) + 200) / 500) * 500);
    return {
      speed: { max: im ? 90 : 140, step: im ? 10 : 20, sub: im ? 2 : 4, unit: im ? 'mph' : 'km/h', val: (s) => (im ? mph(s.v) : kmh(s.v)) },
      rpm: { max: rMax, step: 500, sub: 5, lab: (v) => v / 100, unit: 'rpm x 100', red: S.rpmMax || 2200, val: (s) => s.rpm },
      fuel: { icon: 'fuel', name: 'Fuel', min: 0, max: 100, ends: ['E', 'F'], unit: '%', dec: 0, val: (s) => (s.fuelCap ? (100 * s.fuel) / s.fuelCap : 0), lo: (S.fuelW || 0.15) * 100, soft: true },
      air: { icon: 'air', name: 'Air', min: 0, max: P(150), unit: im ? 'psi' : 'bar', dec: im ? 0 : 1, val: (s) => P(s.air), lo: P(S.airW || 65), mech: true },
      volts: { icon: 'volts', name: 'Battery', min: v12 ? 8 : 20, max: v12 ? 18 : 32, unit: 'V', dec: 1, val: (s) => s.volts, lo: S.voltsW || (v12 ? 11.9 : 22) },
      oil: { icon: 'oil', name: 'Oil', min: 0, max: P(100), unit: im ? 'psi' : 'bar', dec: im ? 0 : 1, val: (s) => P(s.oil), lo: P(S.oilW || 10) },
      water: { icon: 'water', name: 'Water', min: T(40), max: T(120), ends: ['C', 'H'], unit: '°', dec: 0, val: (s) => T(s.water), hi: T(S.waterW || 105) },
      oilT: { icon: 'oil', name: 'Oil temp', min: T(40), max: T(140), ends: ['C', 'H'], unit: '°', dec: 0, val: (s) => T(s.oilT), hi: T(125) },
    };
  }
  let G = gauges(), look = '', els = {}, move = {}; // move: each gauge's place 0..1 (drawn, wanted)
  const frac = (g, v) => clamp((v - (g.min || 0)) / (g.max - (g.min || 0)), 0, 1.02);

  // ---------------------------------------------------------------- classic: chrome, black faces, woodgrain
  const DIALS = { speed: [628, 452, 288], rpm: [1292, 452, 288], fuel: [172, 190, 142], air: [172, 540, 142], volts: [172, 890, 142], oil: [1748, 190, 142], water: [1748, 540, 142], oilT: [1748, 890, 142] };
  function classicFace(k) {
    const g = G[k], [cx, cy, R] = DIALS[k], big = R > 200, r = R - (big ? 26 : 16);
    let o = `<circle cx="${cx}" cy="${cy + (big ? 10 : 6)}" r="${R + 4}" fill="#000" opacity=".45"/><circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#chrome)"/><circle cx="${cx}" cy="${cy}" r="${R - (big ? 9 : 6)}" fill="url(#chrome2)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#dial)" stroke="#000" stroke-width="3"/>`;
    const band = (a, b, c) => `<path d="${arc(cx, cy, r - (big ? 13 : 11), A0 + SWEEP * clamp(a, 0, 1), A0 + SWEEP * clamp(b, 0, 1))}" fill="none" stroke="${c}" stroke-width="${big ? 14 : 12}"/>`;
    if (big) {
      if (g.red) o += band(g.red / g.max, 1, '#d6281f');
      const n = Math.round(g.max / g.step) * g.sub;
      for (let i = 0; i <= n; i++) {
        const major = i % g.sub === 0, a = A0 + (SWEEP * i) / n, [x0, y0] = pol(cx, cy, r - 8, a), [x1, y1] = pol(cx, cy, r - (major ? 42 : 26), a);
        o += `<path d="M${f1(x0)} ${f1(y0)} ${f1(x1)} ${f1(y1)}" stroke="var(--tick)" stroke-width="${major ? 8 : 3.5}"/>`;
        if (major) { const v = (i / g.sub) * g.step, [tx, ty] = pol(cx, cy, r - 78, a); o += `<text x="${f1(tx)}" y="${f1(ty + 20)}" text-anchor="middle" font-size="58" font-weight="600" fill="var(--tick)">${g.lab ? g.lab(v) : v}</text>`; }
      }
      o += `<text x="${cx}" y="${cy + 78}" text-anchor="middle" font-size="38" font-weight="600" fill="var(--tick)" opacity=".85">${g.unit}</text>`;
      o += `<rect x="${cx - 78}" y="${cy + 98}" width="156" height="106" rx="12" fill="var(--lcd)" stroke="#3a3f3d" stroke-width="4"/>`;
    } else {
      if (g.lo != null) o += band(0, frac(g, g.lo), g.soft ? '#d98a10' : '#d6281f');
      if (g.hi != null) o += band(frac(g, g.hi), 1, '#d6281f');
      for (let i = 0; i <= 8; i++) { const major = i % 4 === 0, a = A0 + (SWEEP * i) / 8, [x0, y0] = pol(cx, cy, r - 4, a), [x1, y1] = pol(cx, cy, r - (major ? 27 : 19), a); o += `<path d="M${f1(x0)} ${f1(y0)} ${f1(x1)} ${f1(y1)}" stroke="var(--tick)" stroke-width="${major ? 6 : 3.5}"/>`; }
      if (g.ends) o += `<text x="${cx - 80}" y="${cy + 48}" text-anchor="middle" font-size="36" font-weight="600" fill="var(--tick)">${g.ends[0]}</text><text x="${cx + 80}" y="${cy + 48}" text-anchor="middle" font-size="36" font-weight="600" fill="var(--tick)">${g.ends[1]}</text>`;
      o += `<text x="${cx}" y="${cy + 56}" text-anchor="middle" font-size="36" font-weight="600" fill="var(--tick)">${g.name}</text>`;
    }
    return o;
  }
  function needle(k) {
    const [cx, cy, R] = DIALS[k], big = R > 200, L = R - (big ? 48 : 34), w = big ? 9 : 6, tail = big ? 58 : 26, hub = big ? 34 : 19, S2 = R;
    return `<div class="needle" id="n-${k}" style="left:${cx - S2}px;top:${cy - S2}px;width:${2 * S2}px;height:${2 * S2}px"><svg width="${2 * S2}" height="${2 * S2}"><path d="M${S2 - tail} ${S2 - w}L${S2 + L} ${S2 - 2.5}V${S2 + 2.5}L${S2 - tail} ${S2 + w}Z" fill="var(--hot)"/><circle cx="${S2}" cy="${S2}" r="${hub}" fill="url(#hub)" stroke="#08090a" stroke-width="3"/></svg></div>`;
  }
  function buildClassic() {
    const keys = Object.keys(DIALS), step = 1000 / TELL.length;
    const screw = (x, y) => `<circle cx="${x}" cy="${y}" r="15" fill="url(#chrome)"/><path d="M${x - 9} ${y - 5}L${x + 9} ${y + 5}" stroke="#23272a" stroke-width="4"/>`;
    return `<svg class="lay" viewBox="0 0 1920 1080" width="1920" height="1080"><defs>
      <linearGradient id="chrome" x1="0" y1="0" x2=".25" y2="1"><stop offset="0" stop-color="#fdfefe"/><stop offset=".3" stop-color="#b9c1c4"/><stop offset=".48" stop-color="#4e5659"/><stop offset=".56" stop-color="#8f989b"/><stop offset=".8" stop-color="#eef2f3"/><stop offset="1" stop-color="#7d8689"/></linearGradient>
      <linearGradient id="chrome2" x1="0" y1="1" x2=".25" y2="0"><stop offset="0" stop-color="#e9eeef"/><stop offset=".4" stop-color="#697174"/><stop offset="1" stop-color="#23282a"/></linearGradient>
      <radialGradient id="dial" cx=".5" cy=".42" r=".62"><stop offset="0" stop-color="#1d1f21"/><stop offset=".75" stop-color="#0d0e0f"/><stop offset="1" stop-color="#040505"/></radialGradient>
      <linearGradient id="hub" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4a5052"/><stop offset="1" stop-color="#121415"/></linearGradient><radialGradient id="shade" cx=".5" cy=".42" r=".75"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".62"/></radialGradient>
      <filter id="grain" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".0016 .034" numOctaves="4" seed="11"/><feColorMatrix values="1.9 0 0 0 -.42  1.9 0 0 0 -.42  1.9 0 0 0 -.42  0 0 0 0 1"/><feComponentTransfer><feFuncR type="table" tableValues=".13 .27 .38 .29 .46 .35"/><feFuncG type="table" tableValues=".05 .11 .17 .12 .22 .15"/><feFuncB type="table" tableValues=".035 .07 .10 .07 .13 .09"/></feComponentTransfer></filter></defs>
      <rect width="1920" height="1080" fill="#120a06"/><g id="wood"><rect width="1920" height="1080" filter="url(#grain)"/></g><rect width="1920" height="1080" fill="url(#shade)"/>
      <rect x="338" y="20" width="1244" height="112" rx="20" fill="#08090a" stroke="url(#chrome)" stroke-width="7"/>
      <rect x="344" y="778" width="1232" height="276" rx="26" fill="url(#chrome)"/><rect x="356" y="790" width="1208" height="252" rx="18" fill="var(--lcd)" stroke="#000" stroke-width="4"/>
      ${screw(338, 372)}${screw(1582, 372)}${screw(960, 730)}${keys.map(classicFace).join('')}</svg>
      <div class="lay">${lampHTML('left', 'left', GREEN, 358, 32, 88)}${TELL.map(([k, id, c], i) => lampHTML(k, id, c, 460 + step * i + (step - 58) / 2, 47, 58)).join('')}${lampHTML('right', 'right', GREEN, 1474, 32, 88)}</div>
      <div class="lay key"><div class="num" id="v-speed" style="left:548px;top:${452 + 107}px;width:160px;font-size:92px;color:var(--ink)"></div><div class="num" id="v-gear" style="left:1212px;top:${452 + 107}px;width:160px;font-size:92px;color:var(--ink)"></div>
      ${keys.slice(2).map((k) => `<div class="num" id="v-${k}" style="left:${DIALS[k][0] - 70}px;top:${DIALS[k][1] + 64}px;width:140px;font-size:44px;color:var(--ink)"></div>`).join('')}
      <div class="info"><div id="i-arrow"></div><div class="turn"><b id="i-dist"></b><span id="i-road"></span></div><div id="i-limit" class="limit us none"></div><div class="side" id="i-side"></div></div></div>
      ${keys.map(needle).join('')}
      <svg class="lay" viewBox="0 0 1920 1080" width="1920" height="1080" style="pointer-events:none">${keys.map((k) => { const [x, y, R] = DIALS[k], r = R - (R > 200 ? 34 : 22); return `<path d="M${f1(x - r * 0.93)} ${f1(y - r * 0.36)}A${r} ${r} 0 0 1 ${f1(x + r * 0.62)} ${f1(y - r * 0.78)}Q${x} ${f1(y - r * 0.5)} ${f1(x - r * 0.93)} ${f1(y - r * 0.36)}Z" fill="#fff" opacity=".055"/>`; }).join('')}</svg>`;
  }

  // ---------------------------------------------------------------- modern: one big number, the tachometer round it
  const MC = [960, 640, 455], M0 = -205, MS = 230;
  function buildModern() {
    const g = G.rpm, [cx, cy, R] = MC, n = Math.round(g.max / 500) * 5, at = (v) => M0 + (MS * v) / g.max, step = 1220 / TELL.length;
    let o = `<path d="${arc(cx, cy, R, M0, M0 + MS)}" fill="none" stroke="#1a2022" stroke-width="56"/><path d="${arc(cx, cy, R, at(g.red), M0 + MS)}" fill="none" stroke="#6b1d19" stroke-width="56"/>`;
    let t = '';
    for (let i = 0; i <= n; i++) { const mj = i % 5 === 0, a = M0 + (MS * i) / n, [x0, y0] = pol(cx, cy, R - 40, a), [x1, y1] = pol(cx, cy, R - (mj ? 62 : 52), a); t += `<path d="M${f1(x0)} ${f1(y0)} ${f1(x1)} ${f1(y1)}" stroke="var(--ink)" stroke-width="${mj ? 6 : 3}" opacity="${mj ? 1 : .5}"/>`; if (mj) { const [tx, ty] = pol(cx, cy, R - 98, a); t += `<text x="${f1(tx)}" y="${f1(ty + 18)}" text-anchor="middle" font-size="54" font-weight="600" fill="var(--ink)">${i}</text>`; } }
    const bars = ['fuel', 'air', 'oil', 'water', 'volts'];
    return `<svg class="lay" viewBox="0 0 1920 1080" width="1920" height="1080">${o}<path id="tach" d="${arc(cx, cy, R, M0, M0 + MS)}" fill="none" stroke="#35c9a0" stroke-width="56" pathLength="1000" stroke-dasharray="0 1100"/>${t}</svg>
      <div class="lay">${lampHTML('left', 'left', GREEN, 40, 22, 108)}${TELL.map(([k, id, c], i) => lampHTML(k, id, c, 350 + step * i + (step - 62) / 2, 44, 62)).join('')}${lampHTML('right', 'right', GREEN, 1772, 22, 108)}</div>
      <div class="lay key"><div class="num" id="v-speed" style="left:660px;top:450px;width:600px;font-size:330px;letter-spacing:-4px;color:var(--ink)"></div><div class="num" style="left:660px;top:764px;width:600px;font-size:58px;font-weight:600;color:var(--dim)">${G.speed.unit}</div>
      <div class="num" id="v-gear" style="left:845px;top:850px;width:230px;font-size:124px;color:#35c9a0"></div><div id="i-limit" class="limit us none" style="left:1474px;top:812px"></div>
      <div class="info"><div id="i-arrow"></div><div class="turn"><b id="i-dist"></b><span id="i-road"></span></div></div>
      ${bars.map((k, i) => `<div class="bar" id="b-${k}" style="left:1474px;top:${196 + i * 122}px"><p>${G[k].name}<b id="v-${k}"></b></p><div><i></i></div></div>`).join('')}
      <div class="foot"><span id="i-side"></span><span id="i-foot"></span></div></div>`;
  }

  let builtKey = '';
  function build() {
    G = gauges();
    const key = [SET.look, imperial(), G.rpm.max, G.rpm.red, G.volts.min, S.fuelW, S.airW, S.oilW, S.waterW, S.voltsW, S.game].join('|');
    if (key === builtKey) return;
    builtKey = key; look = SET.look;
    stage.innerHTML = (look === 'modern' ? buildModern() : buildClassic()) + '<div id="fit"></div>';
    stage.classList.toggle('modern', look === 'modern'); stage.classList.toggle('classic', look !== 'modern');
    els = {}; stage.querySelectorAll('[id]').forEach((e) => { els[e.id] = e; });
    lampEls = [...stage.querySelectorAll('.lamp')].map((e) => [e, e.dataset.l]); seen = new WeakMap(); drawn = {}; drawFit(); show(); wake();
  }
  let lampEls = [], seen = new WeakMap(), drawn = {};
  const put = (e, html) => { if (e && seen.get(e) !== html) { seen.set(e, html); e.innerHTML = html; } }; // values here are numbers or go through esc()

  // ---------------------------------------------------------------- numbers, lamps and the information panel
  const dist = (m) => { if (imperial()) { const mi = m / 1609.344; return mi < 0.1 ? [Math.max(50, Math.round((m * 3.28084) / 50) * 50), 'ft'] : [mi < 10 ? mi.toFixed(1) : Math.round(mi), 'mi']; } return m < 1000 ? [Math.max(10, Math.round(m / 10) * 10), 'm'] : [m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000), 'km']; };
  const clock = (min) => { min = Math.round(min) % 1440; const h = Math.floor(min / 60), m = String(min % 60).padStart(2, '0'); return imperial() ? `${h % 12 || 12}:${m}<small> ${h < 12 ? 'AM' : 'PM'}</small>` : `${String(h).padStart(2, '0')}:${m}`; };
  let fitOn = false;
  let test = 0; // while the key is turned on every lamp lights and the needles sweep, as in a real truck
  function show() {
    const on = S.ok && lamp('electric'), lit = SET.light === 'auto' ? lamp('parkLights') || lamp('low') : SET.light === 'night', bulbs = test > performance.now();
    stage.classList.toggle('off', S.ok && !on); stage.classList.toggle('night', lit);
    for (const [e, id] of lampEls) {
      const v = on && (bulbs || (id === 'left' ? lamp('bulbL') : id === 'right' ? lamp('bulbR') : id === 'airWarn' ? lamp('airWarn') || lamp('airEmerg') : id === 'jake' ? lamp('jake') || S.retarder > 0 : lamp(id)));
      if (seen.get(e) !== v) { seen.set(e, v); e.classList.toggle('on', !!v); }
    }
    if (!S.ok) {
      for (const k of ['v-speed', 'v-gear', 'v-fuel', 'v-air', 'v-volts', 'v-oil', 'v-water', 'v-oilT', 'i-arrow', 'i-side', 'i-foot']) put(els[k], '');
      els['i-limit'].classList.add('none'); put(els['i-dist'], 'Ready'); put(els['i-road'], 'Waiting for the game'); return;
    }
    const im = imperial(), sp = G.speed.val(S);
    put(els['v-speed'], String(Math.round(sp))); put(els['v-gear'], S.gear > 0 ? String(S.gear) : S.gear < 0 ? `R${S.gear < -1 ? -S.gear : ''}` : 'N');
    for (const k of ['fuel', 'air', 'volts', 'oil', 'water', 'oilT']) {
      const g = G[k], v = g.val(S); if (!els['v-' + k]) continue;
      put(els['v-' + k], v.toFixed(g.dec) + (look === 'modern' ? `<small>${g.unit}</small>` : g.unit === '%' || g.unit === '°' ? g.unit : ''));
      const b = els['b-' + k]; if (b) { const low = g.lo != null && v < g.lo && (g.soft || k === 'air' || lamp('engine')), bad = low ? !g.soft : g.hi != null && v > g.hi; const c = `bar${bad ? ' bad' : low ? ' warn' : ''}`; if (b.className !== c) b.className = c; }
    }
    const lim = S.lim > 0 ? Math.round((im ? mph(S.lim) : kmh(S.lim)) / 5) * 5 : 0, L = els['i-limit'];
    { const c = `limit ${S.game === 'ets2' ? 'eu' : 'us'}${lim ? '' : ' none'}${lim && sp > lim + (im ? 3 : 5) ? ' over' : ''}`; if (L.className !== c) L.className = c; put(L, `<i>LIMIT</i>${lim}`); }
    const n = S.nav, odo = Math.round(im ? S.odo * 0.621371 : S.odo).toLocaleString('en-US'), u = im ? 'mi' : 'km';
    const set = lamp('cruise') && S.cruise > 0 ? Math.round(im ? mph(S.cruise) : kmh(S.cruise)) : 0;
    if (n) {
      const [v, un] = dist(n.m * n.scale); put(els['i-arrow'], arrowSVG(n)); put(els['i-dist'], `${v}<small>${un}</small>`); put(els['i-road'], esc(n.road || (n.type === 'arrive' ? 'Destination' : '')));
      const [lv, lu] = dist(n.left * n.scale);
      if (look === 'modern') { put(els['i-side'], clock(S.time)); put(els['i-foot'], `${lv}<small> ${lu} to go</small>`); }
      else put(els['i-side'], `${clock(S.time)}<br>${lv}<small> ${lu} to go</small><br>${set ? `${set}<small> cruise</small>` : `${odo}<small> ${u}</small>`}`);
    } else {
      const rg = Math.round(im ? S.range * 0.621371 : S.range).toLocaleString('en-US');
      put(els['i-arrow'], ''); put(els['i-dist'], `${odo}<small>${u}</small>`); put(els['i-road'], `Range ${rg} ${u}`);
      put(els['i-side'], look === 'modern' ? clock(S.time) : `${clock(S.time)}<br>${set ? `${set}<small> cruise</small>` : ''}`); put(els['i-foot'], set ? `${set}<small> cruise</small>` : '');
    }
  }

  // ---------------------------------------------------------------- needles: smooth between the 10 readings a second
  const TAU = { speed: 0.13, rpm: 0.1 };
  let last = 0, running = false;
  const wake = () => { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } };
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now; let busy = false;
    const on = S.ok && lamp('electric'), sweep = test > now ? 1 - (test - now) / 1900 : 0;
    for (const k in G) {
      const g = G[k], m = move[k] || (move[k] = 0);
      let want = S.ok && (on || g.mech || k === 'speed') ? frac(g, g.val(S)) : 0;
      if (sweep && !g.mech) want = sweep < 0.45 ? 1 : 0;
      const nx = m + (want - m) * (1 - Math.exp(-dt / (sweep ? 0.16 : TAU[k] || 0.45)));
      move[k] = Math.abs(want - nx) < 0.0002 ? want : nx; if (move[k] !== want) busy = true;
      const p = move[k]; if (drawn[k] === p) continue; drawn[k] = p;
      if (look === 'modern') {
        if (k === 'rpm') { els.tach.setAttribute('stroke-dasharray', `${f1(clamp(p, 0, 1) * 1000)} 1100`); const c = p * g.max > g.red ? '#ff4a3d' : '#35c9a0'; if (els.tach.getAttribute('stroke') !== c) els.tach.setAttribute('stroke', c); }
        else if (els['b-' + k]) els['b-' + k].querySelector('i').style.transform = `scaleX(${clamp(p, 0, 1).toFixed(4)})`;
      } else if (els['n-' + k]) els['n-' + k].style.transform = `rotate(${(A0 + SWEEP * p).toFixed(2)}deg)`;
    }
    if (sweep) busy = true; else if (test) { test = 0; show(); }
    if (busy) requestAnimationFrame(frame); else running = false;
  }
  let wasOn = false;
  function onData(m) {
    S = m; lampBits = m.lamps || 0;
    const on = m.ok && lamp('electric'); if (on && !wasOn) { test = performance.now() + 1900; } wasOn = on;
    build(); show(); wake();
  }

  // ---------------------------------------------------------------- size, options, fit check
  function size() { const k = Math.min(innerWidth / 1920, innerHeight / 1080) * (fitOn ? 1 : SET.size / 100); stage.style.transform = `scale(${k})`; }
  addEventListener('resize', size);
  function drawFit() { // frames a known distance in from the edge of a 155 mm wide picture (7-inch screen), for lining up a printed faceplate
    const px = 1920 / 155, fr = (mm, c) => { const d = mm * px; return `<rect x="${f1(d + 2)}" y="${f1(d + 2)}" width="${f1(1916 - 2 * d)}" height="${f1(1076 - 2 * d)}" fill="none" stroke="${c}" stroke-width="4"/><text x="960" y="${200 + mm * 28}" text-anchor="middle" font-size="46" font-weight="700" fill="${c}">${mm ? `${mm} mm in from the edge` : 'Edge of the picture'}</text>`; };
    if (els.fit) els.fit.innerHTML = `<svg viewBox="0 0 1920 1080" width="1920" height="1080"><rect width="1920" height="1080" fill="#000"/>${fr(0, '#fff')}${fr(2, '#38e07b')}${fr(4, '#ffb01f')}${fr(6, '#ff5b4e')}<path d="M960 440v200M860 540h200" stroke="#fff" stroke-width="4"/></svg>`;
    if (els.fit) els.fit.classList.toggle('on', fitOn);
  }
  const NAMES = { look: { classic: 'Classic', modern: 'Modern' }, units: { auto: 'Same as the game', imperial: 'mph', metric: 'km/h' }, light: { auto: 'With headlights', day: 'Day', night: 'Night' } };
  const next = (k) => { const l = Object.keys(NAMES[k]); SET[k] = l[(l.indexOf(SET[k]) + 1) % l.length]; };
  function menu() {
    for (const [k, t] of [['look', 'Look'], ['units', 'Units'], ['light', 'Lighting']]) { const b = $('m-' + k); b.textContent = `${t}: `; const v = document.createElement('b'); v.textContent = NAMES[k][SET[k]] || SET[k]; b.append(v); }
    $('m-size').textContent = `Size: ${SET.size}%`; $('m-fit').textContent = fitOn ? 'Back to the gauges' : 'Check the faceplate fit';
  }
  const act = { look: () => next('look'), units: () => next('units'), light: () => next('light'), size: () => { SET.size = SET.size <= 92 ? 100 : SET.size - 2; }, fit: () => { fitOn = !fitOn; },
    full: () => { const d = document; if (d.fullscreenElement) d.exitFullscreen(); else if (d.documentElement.requestFullscreen) d.documentElement.requestFullscreen().catch(() => {}); } };
  const run = (k) => { act[k](); save(); size(); build(); drawFit(); show(); menu(); };
  for (const k in act) $('m-' + k).addEventListener('click', (e) => { e.stopPropagation(); run(k); openMenu(); });
  let hideT = 0; const openMenu = () => { $('menu').classList.add('open'); $('sample').style.display = 'none'; clearTimeout(hideT); hideT = setTimeout(closeMenu, 9000); }, closeMenu = () => { $('menu').classList.remove('open'); $('sample').style.display = demo ? 'block' : ''; };
  document.body.addEventListener('click', (e) => { if (e.target.closest('#menu')) return; $('menu').classList.contains('open') ? closeMenu() : openMenu(); });
  addEventListener('keydown', (e) => { const k = { l: 'look', u: 'units', n: 'light', f: 'full' }[e.key.toLowerCase()]; if (k && !e.ctrlKey && !e.metaKey) run(k); });
  let idleT; const moved = () => { document.body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add('idle'), 3000); }; addEventListener('pointermove', moved); moved();

  // ---------------------------------------------------------------- live data, or the sample drive
  let demo = false;
  function live() {
    const es = new EventSource('/api/gauges' + (query.has('pc') ? '?pc=1' : '')); let t = 0; // pc: the window TruckNav Pro opened on the PC, closed after the game
    const lost = () => onData({ ok: false }); // the server went away: say so instead of freezing on the last speed
    const alive = () => { clearTimeout(t); t = setTimeout(lost, 6000); };
    es.onmessage = (e) => { alive(); let m; try { m = JSON.parse(e.data); } catch { return; } if (m.close) { if (query.has('pc')) window.close(); return; } onData(m); };
    es.onerror = lost;
    // keep the screen from going to sleep
    const lock = () => { if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(() => {}); }; lock(); document.addEventListener('visibilitychange', lock);
  }
  function sampleDrive() {
    demo = true; closeMenu();
    const bit = (...k) => k.reduce((b, x) => b | (1 << LAMPS.indexOf(x)), 0), LOOP = 84;
    const key = [[0, 0], [14, 0], [18, 9], [23, 20], [31, 45], [40, 65], [58, 65], [66, 38], [71, 14], [75, 14], [79, 0], [84, 0]]; // seconds, mph
    const at = (t) => { let i = 0; while (i < key.length - 2 && key[i + 1][0] <= t) i++; const [a, v0] = key[i], [b, v1] = key[i + 1], f = (t - a) / (b - a); return v0 + (v1 - v0) * f * f * (3 - 2 * f); };
    const t0 = performance.now() - (Number(query.get('t')) || 0) * 1000; let rpm = 0, odo = 412873.4, lastT = 0;
    const tick = () => {
      const t = ((performance.now() - t0) / 1000) % LOOP, freeze = query.get('hold'), T = freeze ? Number(freeze) : t, dt = clamp(T - lastT, 0, 0.3); lastT = T;
      const v = at(T), on = T > 1.5 && T < 82.5, run = T > 5 && T < 82.5, slope = at(Math.min(LOOP, T + 0.3)) - v;
      const top = [0, 4, 6, 8, 11, 14, 18, 23, 29, 36, 44, 54, 68, 90], gear = v < 0.4 ? 0 : top.findIndex((q) => q >= v), up = gear ? v / top[gear] : 0;
      const want = !run ? 0 : gear ? clamp(700 + 1050 * up + (slope > 0.05 ? 120 : 0), 650, 1950) : 640; rpm = freeze ? want : rpm + (want - rpm) * 0.3;
      const flash = (T * 1.5) % 1 < 0.5, L = T > 12 && T < 19, R = T > 60 && T < 72, night = T > 44 && T < 84;
      const air = clamp(58 + Math.max(0, T - 5) * 8, 58, 121) - (T > 59 && T < 79 ? 9 : 0);
      odo += (v * 1.609 * dt) / 3600 * 20;
      onData({ ok: true, game: 'ats', lamps: (on ? bit('electric') : 0) | (run ? bit('engine') : 0) | (T < 14 || T > 79.5 ? bit('park') : 0) | (on && air < 65 ? bit('airWarn') : 0) | (on && !run ? bit('oilWarn', 'voltWarn') : 0)
          | (L && flash ? bit('bulbL') : 0) | (R && flash ? bit('bulbR') : 0) | (night ? bit('parkLights', 'low') : 0) | (T > 48 && T < 57 ? bit('high') : 0) | (T > 41 && T < 58 ? bit('cruise') : 0) | (T > 59 && T < 72 ? bit('jake') : 0),
        v: v / 2.23694, lim: T > 24 && T < 66 ? 29.0576 : 13.41, cruise: T > 41 && T < 58 ? 29.0576 : 0, rpm, rpmMax: 2100, gear, air, airW: 65, airE: 30, oil: run ? 22 + rpm / 42 : 0, oilW: 10, oilT: 78 + T * 0.22, water: 74 + clamp(T, 0, 60) * 0.18, waterW: 105,
        volts: on ? (run ? 13.9 : 11.7) : 0, voltsW: 11.9, fuel: 720 - T * 0.4, fuelCap: 984, fuelW: 0.15, range: 1390, odo, time: 1105 + T * 0.35, rest: 400, retarder: 0,
        nav: T < 19 ? { type: 'turn', mod: 'left', road: 'US-63 North', m: Math.max(2, (19 - T) * 3), left: 9100, scale: 20 } : T < 71 ? { type: 'exit', mod: 'right', road: 'Exit 128 to I-70 East', m: Math.max(2, (71 - T) * 24), left: 8800 - (T - 19) * 90, scale: 20 } : { type: 'arrive', mod: '', road: 'Columbia', m: Math.max(3, (79 - T) * 6), left: Math.max(3, (79 - T) * 6), scale: 20 } });
    };
    tick(); setInterval(tick, 100);
  }
  size(); menu(); build(); show();
  if (query.has('demo')) sampleDrive();
  else fetch('/api/ping').then((r) => r.json()).then((j) => { if (j.app !== 'TruckNav Pro') throw 0; live(); }).catch(sampleDrive);
}
