// Optional extras, each switched in Settings → Features:
// fuel planner, sleep planner, weigh station alerts, speed warning chime, keep the screen awake,
// "update available" notice and the diagnostics report. Uses app.js globals (S, SET, t(), distStr, hmStr, post, toast, say).
(function () {
  const tr_ = (s, v) => (window.t ? window.t(s, v) : s.replace(/\{(\w+)\}/g, (_, k) => (v && v[k] != null ? v[k] : '')));

  // ---------------------------------------------------------------- planner warnings (shown with the other warnings)
  // returns extra warning items: { id, text, red?, act?: { label, target } }
  function plannerWarnings(t, n, ahead) {
    const out = [], tr = t.trip; if (!tr) return out;
    // gs: how much faster game time runs than real time on the road (2.13.8: fixed per game; the game's own scale drops
    // to 3 in towns, which made a long trip look short there and the sleep warning come and go)
    const scale = (t.distScale || 20), gs = t.game === 'ets2' ? 19 : 20;
    // fuel: will the tank reach the end of the route (with a 10 % + 20 km reserve)?
    if (SET.fuelPlan && n && !n.arrived && tr.fuelRange > 0) {
      const sea = (d) => (n.ferries || []).reduce((q, f) => q + (f.dist < d ? f.sea : 0), 0); // no fuel is used on a ferry (2.20.0)
      const need = (n.remainD - sea(n.remainD)) * scale, range = tr.fuelRange * 1000;
      if (range < need * 1.1 + 20000) {
        const gas = ((ahead && ahead.gas) || []).filter((g) => (g.dist - sea(g.dist)) * scale < range * 0.95);
        const pick = gas.length ? gas[gas.length - 1] : null; // the last one you can still reach
        out.push({ id: 'fuelplan', red: range < need * 0.5,
          text: pick ? tr_('Not enough fuel to arrive · fuel up in {d}', { d: distStr(pick.dist) }) : tr_('Not enough fuel to arrive · no fuel stop on the route within range'),
          act: pick ? { label: tr_('Add fuel stop'), target: { kind: 'point', x: pick.x, y: pick.y, label: pick.name || tr_('Fuel stop'), sub: tr_('Fuel') } } : null });
      }
    }
    // sleep: will the rest timer run out before you arrive (game time)?
    if (SET.sleepPlan && n && !n.arrived && tr.restStop != null && tr.restStop > 0) {
      // up to the next ferry only (2.20.0): the crossing gives the hours back, what's after it counts from there
      const sea = n.ferries && n.ferries[0], upTo = sea ? sea.t : n.remainT, arriveMin = upTo * gs / 60;
      if (tr.restStop < arriveMin) {
        const rest = ((ahead && ahead.rest) || []).filter((r) => r.t != null && r.t <= upTo && r.t * gs / 60 < tr.restStop - 10);
        const pick = rest.length ? rest[rest.length - 1] : null; // the furthest truck stop you can reach in time
        out.push({ id: 'sleepplan',
          text: pick ? tr_('Sleep needed before you arrive · truck stop in {d}', { d: distStr(pick.dist) }) : tr_('Sleep needed in {t}, before you arrive', { t: hmStr(tr.restStop * 60) }),
          act: pick ? { label: tr_('Add rest stop'), target: { kind: 'point', x: pick.x, y: pick.y, label: pick.name || tr_('Truck stop'), sub: tr_('Rest') } } : null });
      }
    }
    // weigh stations: a heads-up inside 2 miles / 3 km (game distance)
    if (SET.weighAlerts && ahead && ahead.weigh && ahead.weigh.length) {
      const w = ahead.weigh[0], gd = w.dist * scale; // map meters → game meters
      if (gd < 3200) {
        out.push({ id: 'weigh', text: tr_('Weigh station in {d}', { d: distStr(w.dist) }) });
        const key = `${Math.round(w.x)}_${Math.round(w.y)}`;
        if (weighSaid !== key && window.say && P().voiceNav) { weighSaid = key; say(tr_('Weigh station ahead')); }
      }
    }
    return out;
  }
  let weighSaid = '';

  // ---------------------------------------------------------------- speed warning chime
  let audio = null, overSince = 0, chimed = false;
  function chime() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const now = audio.currentTime;
      for (const [f, at] of [[880, 0], [1175, 0.16]]) {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, now + at);
        g.gain.exponentialRampToValueAtTime(0.25, now + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.22);
        o.connect(g); g.connect(audio.destination); o.start(now + at); o.stop(now + at + 0.25);
      }
    } catch {}
  }
  // called each telemetry update with the shown speed and limit (in your units); returns true when "over"
  function speedCheck(sp, lim) {
    if (!SET.speedWarn || !lim) { overSince = 0; chimed = false; return false; }
    const over = sp > lim + (SET.speedOver || 0);
    if (over) {
      if (!overSince) overSince = Date.now();
      if (SET.speedChime && !chimed && Date.now() - overSince > 1500) { chimed = true; chime(); }
    } else if (sp <= lim + Math.max(0, (SET.speedOver || 0) - 2)) { overSince = 0; chimed = false; }
    return over;
  }

  // ---------------------------------------------------------------- keep the screen awake
  // Wake Lock where the browser allows it (https only); otherwise a tiny silent video loop, which keeps iPads awake over http.
  let lock = null, vid = null;
  async function awake(on) {
    if (on) {
      try { if (navigator.wakeLock && window.isSecureContext) { lock = await navigator.wakeLock.request('screen'); return; } } catch {}
      if (!vid) { vid = document.createElement('video'); vid.src = 'awake.mp4'; vid.muted = true; vid.loop = true; vid.setAttribute('playsinline', ''); vid.setAttribute('muted', ''); vid.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0.01;pointer-events:none;left:0;top:0'; document.body.appendChild(vid); }
      try { await vid.play(); } catch {}
    } else {
      try { if (lock) await lock.release(); } catch {} lock = null;
      if (vid) { vid.pause(); vid.remove(); vid = null; }
    }
  }
  const awakeSync = () => awake(!!SET.keepAwake && document.visibilityState === 'visible');
  document.addEventListener('visibilitychange', () => { if (SET.keepAwake && document.visibilityState === 'visible') awakeSync(); });
  // browsers only start video/audio after a tap: arm on the first one
  document.addEventListener('pointerdown', function first() { document.removeEventListener('pointerdown', first, true); awakeSync(); }, true);

  // ---------------------------------------------------------------- update available
  let upd = null;
  async function checkUpdate(force) {
    if (!SET.updateCheck && !force) { upd = null; return null; }
    try { const r = await fetch('/api/update' + (force ? '?force=1' : '')); upd = await r.json(); } catch { upd = null; }
    updateCard(); return upd;
  }
  setTimeout(() => checkUpdate(false), 4000); setInterval(() => checkUpdate(false), 3600e3);
  // A card with the download right on it (2.20.1), while you stand still: it doesn't cover the map as you drive
  const onPC = /Windows/.test(navigator.userAgent), $u = (id) => document.getElementById(id);
  function updateCard() {
    const box = $u('updcard'); if (!box) return;
    const show = !!(upd && upd.newer && SET.updateCheck && SET.updateDismissed !== upd.latest && S.started && S.tab === 'drive' && !(S.t && Math.abs(S.t.speed || 0) > 1));
    box.classList.toggle('hidden', !show); if (!show || box.dataset.v === upd.latest) return;
    box.dataset.v = upd.latest;
    box.innerHTML = `<b data-noi18n>${esc(tr_('TruckNav Pro {v} is out', { v: upd.latest }))}</b><small data-noi18n>${esc(tr_('You have {v}. Download it, extract it, run TruckNav Pro Setup from it and click Update.', { v: upd.current }))}</small>
      <div class="pin-btns"><button class="btn primary" id="uc-zip">${icon('download', 16)}<span data-noi18n>${esc(onPC ? tr_('Download') : tr_('Download on your PC'))}</span></button><button class="btn" id="uc-new" data-noi18n>${esc(tr_("What's new"))}</button><button class="btn ghost" id="uc-x" data-noi18n>${esc(tr_('Later'))}</button></div>`;
    $u('uc-zip').onclick = () => getUpdate('zip'); $u('uc-new').onclick = () => { if (upd.url) window.open(upd.url, '_blank', 'noopener'); };
    $u('uc-x').onclick = () => { SET.updateDismissed = upd.latest; save(); updateCard(); };
  }
  // on the PC the zip downloads here; an iPad has no use for it, so there it's opened on the PC
  async function getUpdate() {
    if (!upd || !upd.zip) return;
    if (onPC) { window.open(upd.zip, '_blank', 'noopener'); toast(tr_('Downloading. It lands in your Downloads folder.'), 5000); return; }
    let ok = false; try { ok = (await fetch('/api/update/open', { method: 'POST' })).ok; } catch { /* below */ }
    toast(ok ? tr_('The download is open on your PC') : tr_('Could not open it on your PC. Get it from the GitHub page.'), 5000);
  }

  // ---------------------------------------------------------------- diagnostics
  async function diagnostics() {
    const settings = { ...SET }; delete settings.profiles; // the rest is small and has no personal data
    let text = '';
    try { const r = await fetch('/api/diagnostics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ua: navigator.userAgent, settings }) }); text = await r.text(); } catch (e) { text = 'Could not reach TruckNav Pro: ' + e.message; }
    let box = document.getElementById('diag'); if (box) box.remove();
    box = document.createElement('div'); box.id = 'diag';
    box.innerHTML = `<div class="diag-card"><div class="diag-hd"><b>${tr_('Diagnostics')}</b><button class="diag-x" aria-label="${tr_('Close')}">✕</button></div>
      <p>${tr_('Paste this into your bug report on GitHub. It has versions, status and the recent log, but no personal files.')}</p>
      <textarea readonly spellcheck="false"></textarea>
      <div class="diag-bt"><button class="btn primary diag-copy">${tr_('Copy')}</button><a class="btn diag-dl" download="trucknav-diagnostics.txt">${tr_('Download')}</a></div></div>`;
    document.body.appendChild(box);
    const ta = box.querySelector('textarea'); ta.value = text;
    box.querySelector('.diag-dl').href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    box.querySelector('.diag-x').onclick = () => box.remove();
    box.onclick = (e) => { if (e.target === box) box.remove(); };
    box.querySelector('.diag-copy').onclick = async () => {
      let ok = false;
      try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); ok = true; } } catch {}
      if (!ok) { ta.focus(); ta.select(); ta.setSelectionRange(0, text.length); try { ok = document.execCommand('copy'); } catch {} } // http on the iPad: the old way
      if (window.toast) toast(ok ? tr_('Copied') : tr_('Select the text and copy it'));
    };
  }

  // ---------------------------------------------------------------- saved drives and logs (on the PC)
  async function savedFiles() {
    let j = null; try { j = await (await fetch('/api/recorder')).json(); } catch {}
    let box = document.getElementById('diag'); if (box) box.remove();
    box = document.createElement('div'); box.id = 'diag';
    const size = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
    const when = (ms) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const list = (arr, base, cur) => (arr && arr.length ? arr.map((f) => `<a class="saved-row" href="${base}${encodeURIComponent(f.name)}" download="${f.name}"><span><b data-noi18n>${when(f.modified)}</b><small>${size(f.bytes)}${f.name === cur ? ' · ' + tr_('now') : ''}</small></span>${window.icon ? icon('download', 18) : ''}</a>`).join('') : `<p class="note">${tr_('None yet')}</p>`);
    box.innerHTML = `<div class="diag-card"><div class="diag-hd"><b>${tr_('Saved reports, drives and logs')}</b><button class="diag-x" aria-label="${tr_('Close')}">✕</button></div>
      <p>${tr_('These stay on your PC. Attach a report, a drive or a log to a bug report so the problem can be played back.')}</p>
      ${!j ? `<p class="note">${tr_('Could not reach TruckNav Pro')}</p>` : `<h4>${tr_('Problem reports')}</h4>${list(j.reports, '/api/reports/', '')}<h4>${tr_('Drives')}</h4>${list(j.drives, '/api/recordings/', j.recording)}<h4>${tr_('App logs')}</h4>${list(j.logs, '/api/logs/', j.log)}`}</div>`;
    document.body.appendChild(box);
    box.querySelector('.diag-x').onclick = () => box.remove();
    box.onclick = (e) => { if (e.target === box) box.remove(); };
  }

  // ---------------------------------------------------------------- report a problem (2.19.0)
  // One tap: the PC keeps the last 2 minutes of the drive, this picture and the log together (server/report.mjs)
  function picture() {
    const a = document.getElementById('map'), b = document.getElementById('map-ov'); if (!a || !a.width) return null;
    const k = Math.min(1, 1600 / a.width), c = document.createElement('canvas'), bar = 84; c.width = Math.round(a.width * k); c.height = Math.round(a.height * k) + bar;
    const x = c.getContext('2d'); x.fillStyle = '#111'; x.fillRect(0, 0, c.width, c.height); x.drawImage(a, 0, 0, c.width, c.height - bar); if (b && b.width) x.drawImage(b, 0, 0, c.width, c.height - bar);
    const tx = (id) => { const e = document.getElementById(id); return e && e.offsetParent !== null ? e.textContent.trim() : ''; };
    x.fillStyle = '#fff'; x.font = '600 24px sans-serif'; x.fillText([tx('m-dist'), tx('m-text'), tx('m-then-text')].filter(Boolean).join(' · ') || 'No directions showing', 16, c.height - 50, c.width - 32);
    x.fillStyle = '#bbb'; x.font = '20px sans-serif'; x.fillText(`${new Date().toLocaleString()} · ${tx('speed-v')} ${tx('speed-u')} · ${tx('c-info')} · v${PAGE_VER}`, 16, c.height - 18, c.width - 32);
    try { return c.toDataURL('image/jpeg', 0.82); } catch { return null; }
  }
  let repT = 0, repBusy = false;
  async function report() {
    if (repBusy) return; repBusy = true;
    const send = (body) => fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
    const settings = { ...SET, profile: P() }; delete settings.profiles; const n = S.nav, r = S.route;
    let j = null; try { j = await send({ shot: picture(), ua: navigator.userAgent, settings, screen: { size: [innerWidth, innerHeight], view: S.view, truck: S.truck, nav: n, route: r ? { id: r.id, n: r.n, idx: n && n.idx } : null } }); } catch { /* below */ } finally { repBusy = false; }
    if (!j || !j.ok) { toast(tr_('Could not save the report')); return; }
    const box = document.getElementById('reported'), hide = () => box.classList.add('hidden');
    box.innerHTML = `<b>${tr_('Report saved on your PC')}</b><small>${tr_('What was it about? You can skip this.')}</small><div class="rp-row">${['Wrong directions', 'Blue line', 'Road or map', 'Something else'].map((s) => `<button class="btn" data-w="${s}">${tr_(s)}</button>`).join('')}</div>`;
    box.classList.remove('hidden'); clearTimeout(repT); repT = setTimeout(hide, 12000);
    box.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; send({ name: j.name, what: b.dataset.w }).catch(() => {}); clearTimeout(repT); hide(); toast(tr_('Thanks, added to the report')); };
  }

  window.Extras = { updateCard, getUpdate, report, plannerWarnings, speedCheck, awakeSync, checkUpdate, diagnostics, savedFiles, get update() { return upd; } };
})();
