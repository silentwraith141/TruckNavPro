// Gauges: truck instruments drawn as dials (SVG). Built once per layout; each update only moves needles, numbers and arcs.
// Gauges.render(el, state, { compact, imperial })  state = the app's S.t (speed, trip, gauges)
(function () {
  const A0 = -225, SWEEP = 270; // dial runs from bottom-left, over the top, to bottom-right
  const pol = (cx, cy, r, deg) => { const a = (deg * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const arcPath = (cx, cy, r, d0, d1) => { const [x0, y0] = pol(cx, cy, r, d0), [x1, y1] = pol(cx, cy, r, d1); return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${d1 - d0 > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };
  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  // one dial. big: numbers round the edge and the needle; small: an arc that fills
  function dialSVG(id, d, big) {
    const S = 200, c = 100, r = big ? 86 : 80;
    let g = `<svg viewBox="0 0 ${S} ${big ? 222 : S}" class="gg-svg">`;
    g += `<path d="${arcPath(c, c, r, A0, A0 + SWEEP)}" fill="none" stroke="rgba(127,127,127,.22)" stroke-width="${big ? 10 : 14}" stroke-linecap="round"/>`;
    for (const z of d.zones || []) g += `<path d="${arcPath(c, c, r, A0 + SWEEP * z[0], A0 + SWEEP * z[1])}" fill="none" stroke="${z[2]}" stroke-width="${big ? 10 : 14}" opacity=".55"/>`;
    if (big) {
      const n = d.ticks || 10;
      for (let i = 0; i <= n * 2; i++) {
        const deg = A0 + (SWEEP * i) / (n * 2), major = i % 2 === 0, [x0, y0] = pol(c, c, r - 9, deg), [x1, y1] = pol(c, c, r - (major ? 22 : 15), deg);
        g += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="currentColor" stroke-width="${major ? 3 : 1.5}" opacity="${major ? .85 : .45}"/>`;
        if (major) { const [tx, ty] = pol(c, c, r - 36, deg); g += `<text x="${tx.toFixed(1)}" y="${(ty + 5).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor" opacity=".8">${d.label(i / 2)}</text>`; }
      }
      g += `<g class="gg-needle" id="${id}-n" style="transform-origin:${c}px ${c}px;transform:rotate(${A0 + 90}deg)"><path d="M${c - 4} ${c}L${c} ${c - r + 14}L${c + 4} ${c}Z" fill="#ef4444"/></g>`;
      g += `<circle cx="${c}" cy="${c}" r="10" fill="#1f2937" stroke="#ef4444" stroke-width="3"/>`;
      g += `<text id="${id}-v" x="${c}" y="${c + 96}" text-anchor="middle" font-size="32" font-weight="800" fill="currentColor">0</text>`;
      g += `<text x="${c}" y="${c + 118}" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor" opacity=".6">${d.unit}</text>`;
      if (d.gear) g += `<rect x="${c - 22}" y="${c + 26}" width="44" height="32" rx="8" fill="rgba(127,127,127,.16)"/><text id="${id}-g" x="${c}" y="${c + 51}" text-anchor="middle" font-size="24" font-weight="800" fill="var(--theme)">N</text>`;
    } else {
      g += `<path id="${id}-a" d="${arcPath(c, c, r, A0, A0 + SWEEP)}" fill="none" stroke="var(--theme)" stroke-width="14" stroke-linecap="round" pathLength="100" stroke-dasharray="0 100" class="gg-fill"/>`;
      g += `<text id="${id}-v" x="${c}" y="${c + 10}" text-anchor="middle" font-size="38" font-weight="800" fill="currentColor">—</text>`;
      g += `<text x="${c}" y="${c + 36}" text-anchor="middle" font-size="15" font-weight="700" fill="currentColor" opacity=".6">${d.unit}</text>`;
    }
    return g + '</svg>';
  }

  // what each dial shows, in the chosen units
  function defs(t, imp) {
    const g = t.gauges || {}, tr = t.trip || {};
    const spMax = imp ? 100 : 160, rpmMax = Math.max(2500, Math.ceil(((g.rpmMax || 2500) * 1.0) / 500) * 500);
    const psi = (v) => (imp ? v : v * 0.0689476), tempC = (v) => (imp ? v * 9 / 5 + 32 : v);
    const pUnit = imp ? 'psi' : 'bar', tUnit = imp ? '°F' : '°C';
    const v12 = !(g.voltsWarn > 16) && !(g.volts > 17); // American trucks run on 12 V, European ones on 24 V (2.21.0)
    const pct = (a, b) => (b > 0 ? (a / b) * 100 : 0);
    return {
      speed: { title: 'Speed', unit: imp ? 'mph' : 'km/h', min: 0, max: spMax, ticks: 10, label: (i) => Math.round((spMax / 10) * i), val: Math.abs(t.speed || 0) * (imp ? 2.23694 : 3.6), dec: 0 },
      rpm: { title: 'Engine', unit: 'rpm  (dial × 100)', min: 0, max: rpmMax, ticks: rpmMax / 250, label: (i) => (i % 2 === 0 ? Math.round((250 * i) / 100) : ''), val: g.rpm || 0, dec: -2, gear: true,
        zones: [[(g.rpmMax ? g.rpmMax * 0.86 : 2100) / rpmMax, 1, '#ef4444']] },
      fuel: { title: 'Fuel', unit: '%', min: 0, max: 100, val: pct(tr.fuel || 0, tr.fuelCap || 0), dec: 0, low: (g.fuelWarn || 0.15) * 100 },
      adblue: { title: 'AdBlue', unit: '%', min: 0, max: 100, val: pct(g.adblue || 0, g.adblueCap || 0), dec: 0, low: 10, none: !(g.adblueCap > 0) },
      air: { title: 'Air pressure', unit: pUnit, min: 0, max: psi(150), val: psi(g.air || 0), dec: imp ? 0 : 1, low: psi(g.airWarn || 70), bad: psi(g.airEmerg || 50) },
      oilP: { title: 'Oil pressure', unit: pUnit, min: 0, max: psi(100), val: psi(g.oilP || 0), dec: imp ? 0 : 1, low: psi(g.oilPWarn || 10), bad: psi((g.oilPWarn || 10) * 0.6), idleOk: !(g.rpm > 300) },
      oilT: { title: 'Oil temp', unit: tUnit, min: tempC(40), max: tempC(140), val: tempC(g.oilT || 0), dec: 0, high: tempC(120) },
      water: { title: 'Water temp', unit: tUnit, min: tempC(40), max: tempC(130), val: tempC(g.waterT || 0), dec: 0, high: tempC(g.waterWarn || 105) },
      volts: { title: 'Battery', unit: 'V', min: v12 ? 9 : 18, max: v12 ? 16 : 30, val: g.volts || 0, dec: 1, low: g.voltsWarn || (v12 ? 11.5 : 22) },
      brakeT: { title: 'Brake temp', unit: tUnit, min: tempC(0), max: tempC(400), val: tempC(g.brakeT || 0), dec: 0, high: tempC(250) },
    };
  }
  const BIG = ['speed', 'rpm'], SMALL_FULL = ['fuel', 'adblue', 'air', 'oilP', 'oilT', 'water', 'volts', 'brakeT'], SMALL_COMPACT = ['fuel', 'air'];

  const OPEN = '<button class="btn gg-open" data-gauges-open>Open on the second screen</button>'; // the full-screen gauge cluster (cluster.html)
  function build(el, d, compact, imp) {
    const smalls = compact ? SMALL_COMPACT : SMALL_FULL;
    el.classList.toggle('gg-compact', compact);
    el.innerHTML = `<div class="gg-hd"><span class="ic">${window.icon ? icon('gauge', 18) : ''}</span><span>Gauges</span>${compact ? '' : OPEN}</div>
      <div class="gg-row"><div class="gg-big">${BIG.map((k) => `<div class="gg-dial big" data-k="${k}">${dialSVG('gg-' + k + (compact ? 'c' : ''), d[k], true)}</div>`).join('')}</div>
      <div class="gg-small">${smalls.map((k) => `<div class="gg-dial" data-k="${k}">${dialSVG('gg-' + k + (compact ? 'c' : ''), d[k], false)}<small>${d[k].title}</small></div>`).join('')}</div></div>`;
    el.dataset.ggKey = `${compact ? 'c' : 'f'}|${imp ? 'i' : 'm'}|${d.rpm.max}|${d.speed.max}`;
  }
  function fmt(v, dec) { if (dec < 0) return String(Math.round(v / 100)); return v.toFixed(dec); }

  window.Gauges = {
    render(el, t, o = {}) {
      if (!el) return;
      const imp = o.imperial !== false, compact = !!o.compact;
      if (!t || !t.ok || !t.gauges) {
        if (el.dataset.ggKey !== 'off') { el.innerHTML = `<div class="gg-hd">${window.icon ? icon('gauge', 18) : ''}<span>Gauges</span>${compact ? '' : OPEN}</div><div class="cj-empty"><b>Game offline</b><small>Start the game to see your instruments.</small></div>`; el.dataset.ggKey = 'off'; }
        return;
      }
      const d = defs(t, imp), key = `${compact ? 'c' : 'f'}|${imp ? 'i' : 'm'}|${d.rpm.max}|${d.speed.max}`;
      if (el.dataset.ggKey !== key) build(el, d, compact, imp);
      const sfx = compact ? 'c' : '';
      for (const k of BIG) {
        const dd = d[k], f = clamp01((dd.val - dd.min) / (dd.max - dd.min));
        const n = el.querySelector(`#gg-${k}${sfx}-n`); if (n) n.style.transform = `rotate(${A0 + 90 + SWEEP * f}deg)`;
        const v = el.querySelector(`#gg-${k}${sfx}-v`); if (v) v.textContent = k === 'rpm' ? Math.round(dd.val).toLocaleString('en-US') : fmt(dd.val, dd.dec);
        if (dd.gear) { const gEl = el.querySelector(`#gg-${k}${sfx}-g`), gr = (t.gauges || {}).gear | 0; if (gEl) gEl.textContent = gr > 0 ? String(gr) : gr < 0 ? `R${-gr}` : 'N'; }
      }
      for (const k of compact ? SMALL_COMPACT : SMALL_FULL) {
        const dd = d[k], box = el.querySelector(`.gg-dial[data-k="${k}"]`); if (!box) continue;
        const f = clamp01((dd.val - dd.min) / (dd.max - dd.min));
        const bad = (dd.bad != null && dd.val < dd.bad && !dd.idleOk) || (dd.high != null && dd.val > dd.high * 1.04);
        const warn = !bad && ((dd.low != null && dd.val < dd.low && !dd.idleOk) || (dd.high != null && dd.val > dd.high));
        const a = el.querySelector(`#gg-${k}${sfx}-a`); if (a) { a.setAttribute('stroke-dasharray', `${(f * 100).toFixed(1)} 100`); a.style.stroke = bad ? '#ef4444' : warn ? '#f5b13d' : 'var(--theme)'; }
        const v = el.querySelector(`#gg-${k}${sfx}-v`); if (v) v.textContent = dd.none ? '—' : fmt(dd.val, dd.dec);
        box.classList.toggle('gwarn', warn); box.classList.toggle('bad', bad);
      }
    },
  };
})();
