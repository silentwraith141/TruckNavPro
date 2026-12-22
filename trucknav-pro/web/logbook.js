// Log Book (2.19.0): the driver's daily log, simplified. A home panel (today's grid) and a full screen page: the
// 24-hour grid with its four duty lines, the hours of each, the day's remarks (numbered on the grid) and the last 7
// days. The server writes it (server/logbook.mjs); here it's only drawn. Uses app.js globals (S, $, icon, esc, ...).
(function () {
  const t_ = (s, v) => (window.t ? window.t(s, v) : s.replace(/\{(\w+)\}/g, (_, k) => (v && v[k] != null ? v[k] : '')));
  const DUTY = [['Off duty', 'OFF'], ['Sleeper', 'SB'], ['Driving', 'D'], ['On duty', 'ON']];
  let day = null, data = null, key = '', at = 0, busy = false, full = false, pick = -1, onOpen = null;
  const hm = (min) => { const m = Math.round(min); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  const cur = () => (data && data.game === 'ets2' ? '€' : '$'), money = (v) => cur() + Math.abs(Math.round(v)).toLocaleString('en-US');
  const km = (v) => (imperial() ? `${Math.round(v * 0.621371).toLocaleString('en-US')} mi` : `${Math.round(v).toLocaleString('en-US')} km`);
  const loc = () => (window.I18N && window.I18N.lang) || 'en';
  const weekday = (d, len) => new Date(Date.UTC(2023, 0, 1 + (((d % 7) + 7) % 7))).toLocaleDateString(loc(), { weekday: len, timeZone: 'UTC' });
  const name = (s) => `<span data-noi18n>${esc(s)}</span>`;

  // the grid. w = width in px; big = with labels, hours of the day and totals
  function grid(p, w, h, big) {
    const long = (a, k) => Math.round(Math.max(...a.map((q) => t_(q).length)) * k), L = big ? Math.max(84, long(DUTY.map((q) => q[0]), 7.8) + 12) : 30, R = big ? Math.max(62, long(['Hours'], 7.6) + 20) : 6, T = big ? 26 : 16, B = big ? 26 : 2, W = Math.max(120, w - L - R), rh = Math.max(10, (h - T - B) / 4), H = T + 4 * rh, x = (m) => L + m / 1440 * W, y = (s) => T + (s + 0.5) * rh;
    let o = `<svg class="lb-grid" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${t_('Log Book')}">`;
    o += `<rect class="dr" x="${L}" y="${T + 2 * rh}" width="${W}" height="${rh}"/>`;
    for (let q = 0; q <= 96; q++) { // hours; half hours as short ticks in each line, like the paper form
      const X = x(q * 15).toFixed(1); if (q % 4 === 0) o += `<line class="${q % 48 === 0 ? 'hh' : 'h'}" x1="${X}" x2="${X}" y1="${T}" y2="${H}"/>`;
      else if (big && (W > 560 || q % 2 === 0)) for (let s = 0; s < 4; s++) o += `<line class="q" x1="${X}" x2="${X}" y1="${(T + s * rh).toFixed(1)}" y2="${(T + s * rh + rh * (q % 2 ? 0.2 : 0.38)).toFixed(1)}"/>`;
    }
    for (let s = 0; s <= 4; s++) o += `<line class="r" x1="${L}" x2="${L + W}" y1="${(T + s * rh).toFixed(1)}" y2="${(T + s * rh).toFixed(1)}"/>`;
    const every = W / 24 > 27 ? 1 : W / 12 > 26 ? 2 : W / 8 > 24 ? 3 : 6;
    for (let k = 0; k <= 24; k += every) { const c = k % 24, n = c === 12 ? t_('Noon') : c === 0 ? (big ? t_('Mid') : '') : imperial() ? c % 12 : c; o += `<text class="hr${c % 12 === 0 ? ' b' : ''}" x="${x(k * 60).toFixed(1)}" y="${T - (big ? 9 : 5)}" text-anchor="middle">${imperial() || c % 12 === 0 && !(c === 0) ? n : c === 0 ? (big ? '0' : '') : c}</text>`; }
    DUTY.forEach(([n, a], s) => { o += `<text class="lb${s === 2 ? ' b' : ''}" x="${big ? L - 10 : L - 5}" y="${(y(s) + 4.5).toFixed(1)}" text-anchor="end">${big ? t_(n) : a}</text>`; if (big) o += `<text class="tot${s === 2 ? ' b' : ''}" x="${w - 4}" y="${(y(s) + 6).toFixed(1)}" text-anchor="end">${hm(p.total[s])}</text>`; });
    if (big) o += `<text class="hr" x="${w - 4}" y="${T - 9}" text-anchor="end">${t_('Hours')}</text>`;
    // the pen line: along each duty, straight up or down where it changes; it stops where nothing was recorded
    let d = '', pe = null; for (const [a, z, s] of p.segs) { d += pe && Math.abs(pe[0] - a) < 2 ? `L${x(a).toFixed(1)} ${y(s).toFixed(1)}` : `M${x(a).toFixed(1)} ${y(s).toFixed(1)}`; d += `L${Math.max(x(z), x(a) + 0.5).toFixed(1)} ${y(s).toFixed(1)}`; pe = [z, s]; }
    o += `<path class="pen" d="${d}"/>`;
    if (p.now != null) o += `<line class="now" x1="${x(p.now).toFixed(1)}" x2="${x(p.now).toFixed(1)}" y1="${T}" y2="${H}"/>`;
    if (big) { // the remarks' numbers under the grid, moved apart where they'd touch
      const r = 9.5, xs = p.ev.map((e) => x(e.t)), n = xs.length, fit = n * (2 * r + 2) <= W; if (fit) { for (let i = 1; i < n; i++) xs[i] = Math.max(xs[i], xs[i - 1] + 2 * r + 2); if (n && xs[n - 1] > L + W) { xs[n - 1] = L + W; for (let i = n - 2; i >= 0; i--) xs[i] = Math.min(xs[i], xs[i + 1] - 2 * r - 2); } }
      p.ev.forEach((e, i) => { const X = x(e.t).toFixed(1); o += `<g class="mk${i === pick ? ' on' : ''}" data-i="${i}"><path d="M${X} ${H} L${xs[i].toFixed(1)} ${H + 6}"/>${fit ? `<circle cx="${xs[i].toFixed(1)}" cy="${H + 6 + r}" r="${r}"/><text x="${xs[i].toFixed(1)}" y="${H + 10 + r}" text-anchor="middle">${i + 1}</text>` : ''}</g>`; });
    }
    return o + '</svg>';
  }

  const OFFENCE = { crash: 'Crash', speeding: 'Speeding', speed_camera: 'Speeding', red_signal: 'Red light', wrong_way: 'Wrong way', no_lights: 'No lights', avoid_sleeping: 'Driving tired', avoid_weighing: 'Skipped the weigh station', avoid_inspection: 'Skipped the inspection' };
  const mass = (m) => (imperial() ? `${Math.round(m * 2.20462).toLocaleString('en-US')} lb` : `${(m / 1000).toFixed(1)} t`);
  function remark(e) { // [what, details]
    switch (e.k) {
      case 'pickup': return ['Picked up', [e.c && name(e.c), e.m > 0 && mass(e.m), e.dc && `→ ${name(e.dc)}`]];
      case 'delivered': return ['Delivered', [e.c && name(e.c), e.km > 0 && km(e.km), e.a > 0 && `<em class="pos">+${money(e.a)}</em>`]];
      case 'cancelled': return ['Job cancelled', [e.c && name(e.c), e.a > 0 && `<em class="neg">−${money(e.a)}</em>`]];
      case 'fuel': return ['Fuel', [imperial() ? `${Math.round(e.l * 0.264172)} gal` : `${Math.round(e.l)} L`]];
      case 'fined': return ['Fine', [`<span>${esc(OFFENCE[e.o] || (e.o || '').replace(/_/g, ' '))}</span>`, `<em class="neg">−${money(e.a)}</em>`]];
      case 'ferry': case 'train': return [e.k === 'ferry' ? 'Ferry' : 'Train', [e.a > 0 && `<em class="neg">−${money(e.a)}</em>`]];
      case 'sleep': return ['Slept', [hmStr(e.min * 60)]];
      default: return [e.k, []];
    }
  }
  const title = () => { const p = data; return `${weekday(p.day, 'long')}`; };
  const played = () => (data.real ? new Date(data.real).toLocaleDateString(loc(), { month: 'short', day: 'numeric' }) : '');
  const empty = () => `<div class="lb-empty">${icon('notebook-pen', 34)}<b>Nothing written yet</b><small>Your log fills in by itself as you drive.</small></div>`;

  function drawPanel(box) {
    if (!data || data.empty) { box.innerHTML = `<div class="cj-hd">${icon('notebook-pen', 18)}<span>Log Book</span></div>${empty()}`; return; }
    const p = data, st = getComputedStyle(box), w = box.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight), stats = !box.matches('.h-xs, .h-xxs'), room = box.clientHeight - parseFloat(st.paddingTop) - parseFloat(st.paddingBottom) - (box.classList.contains('h-xxs') ? 0 : 28) - (stats ? 58 : 0) - 12, h = Math.max(58, Math.min(230, room)), jobs = p.ev.filter((e) => e.k === 'delivered').length;
    box.innerHTML = `<div class="cj-hd">${icon('notebook-pen', 18)}<span>Log Book</span><b class="lb-day" data-noi18n>${esc(title())}</b></div>
      <div class="lb-paper lb-mini">${grid(p, Math.round(w - 14), Math.round(h), false)}</div>
      <div class="lb-stats"><div><small>Driving</small><b>${hm(p.total[2])}</b></div><div><small>Distance</small><b>${km(p.km)}</b></div><div><small>Deliveries</small><b>${jobs}</b></div></div>`;
  }
  function drawPage(box) {
    if (!data || data.empty) { box.innerHTML = `<div class="lb-paper lb-page">${empty()}</div>`; return; }
    const p = data, ev = p.ev, first = ev.find((e) => e.k === 'pickup') || ev.find((e) => e.p), dl = ev.filter((e) => e.k === 'delivered' || e.k === 'pickup').pop(), to = dl && (dl.k === 'pickup' ? dl.dc : dl.p), jobs = ev.filter((e) => e.k === 'delivered').length;
    const wide = box.clientWidth >= 700, pad = wide ? 28 : 14, w = Math.max(260, box.clientWidth - 2 * pad - 2), gh = Math.max(190, Math.min(320, box.clientHeight * 0.34)), max = Math.max(60, ...p.week.map((d) => d.drive));
    const old = box.querySelector('.lb-rem'), top = old && old.dataset.day === String(p.day) ? old.scrollTop : 0;
    box.innerHTML = `<div class="lb-paper lb-page" style="--pad:${pad}px">
      <header><button class="lb-nav" data-go="${p.prev ?? ''}" ${p.prev == null ? 'disabled' : ''} title="Previous day">${icon('chevron-left', 28)}</button>
        <div class="lb-ttl"><small>Driver's daily log</small><h1 data-noi18n>${esc(title())}</h1></div>
        <div class="lb-when">${p.today ? '<b>Today</b>' : ''}<small data-noi18n>${esc(played())}</small></div>
        <button class="lb-nav" data-go="${p.next ?? ''}" ${p.next == null ? 'disabled' : ''} title="Next day">${icon('chevron-right', 28)}</button></header>
      <dl><div class="g"><dt>Truck</dt><dd data-noi18n>${esc(p.truck || '—')}</dd></div><div class="g"><dt>From</dt><dd data-noi18n>${esc((first && first.p) || '—')}</dd></div><div class="g"><dt>To</dt><dd data-noi18n>${esc(to || '—')}</dd></div><div><dt>Distance</dt><dd>${km(p.km)}</dd></div><div><dt>Deliveries</dt><dd>${jobs}</dd></div></dl>
      ${grid(p, Math.round(w), Math.round(gh), true)}
      <div class="lb-cols"><section><h2>Remarks</h2><ol class="lb-rem" data-day="${p.day}">${ev.map((e, i) => { const [a, more] = remark(e); return `<li data-i="${i}" class="${i === pick ? 'on' : ''}"><i>${i + 1}</i><time>${gameClock(e.t)}</time><span class="w"><b>${a}</b> ${more.filter(Boolean).join('<u>·</u>')}</span><span class="p" data-noi18n>${esc(e.p || '')}</span></li>`; }).join('') || '<li class="none">No stops or jobs this day</li>'}</ol></section>
        <section class="lb-week"><h2>Driving, last 7 days</h2><div class="lb-bars">${p.week.map((d) => `<button data-go="${d.drive || d.km ? d.day : ''}" class="${d.day === p.day ? 'on' : ''}" ${d.drive || d.km ? '' : 'disabled'}><b>${d.drive ? hm(d.drive) : ''}</b><i style="height:${Math.round(d.drive / max * 100)}%"></i><small data-noi18n>${esc(weekday(d.day, 'short'))}</small></button>`).join('')}</div>
          <p class="lb-sum"><span>Total</span><b>${hm(p.week.reduce((s, d) => s + d.drive, 0))}</b><b>${km(p.week.reduce((s, d) => s + d.km, 0))}</b></p>${p.today && p.rest > 0 ? `<p class="lb-sum"><span>Sleep in</span><b>${hmStr(p.rest * 60)}</b></p>` : ''}</section></div></div>`;
    const list = box.querySelector('.lb-rem'); if (list) list.scrollTop = top;
  }

  async function load() {
    if (busy) return; busy = true;
    try { const r = await fetch(`/api/logbook${full && day != null ? `?day=${day}` : ''}`); const j = await r.json(); if (r.ok) { data = j; if (j.today) day = null; } } catch { /* the next try */ } finally { busy = false; }
  }
  // called every update; draws only when something changed
  async function render(box, opt) {
    if (opt.full !== full) { full = opt.full; day = null; pick = -1; at = 0; }
    if (Date.now() - at > 5000 || opt.force) { at = Date.now(); await load(); }
    const k = JSON.stringify([data, full, pick, box.clientWidth, box.clientHeight, imperial(), document.body.className]); if (k === key && box.querySelector('.lb-paper, .lb-empty')) return; key = k;
    (full ? drawPage : drawPanel)(box);
  }
  function click(e, box) { // on the page: another day, or a remark and its place on the grid
    const g = e.target.closest('[data-go]'), m = e.target.closest('[data-i]');
    if (g) { if (g.dataset.go !== '') { day = Number(g.dataset.go); pick = -1; render(box, { full: true, force: true }); } return; }
    if (m) { const i = Number(m.dataset.i); pick = pick === i ? -1 : i; render(box, { full: true }).then(() => { const l = box.querySelector(`.lb-rem li[data-i="${i}"]`); if (l && e.target.closest('svg')) l.scrollIntoView({ block: 'nearest' }); }); }
  }
  window.LogBook = { render, click };
})();
