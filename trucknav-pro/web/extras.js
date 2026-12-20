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
      const need = n.remainD * scale, range = tr.fuelRange * 1000;
      if (range < need * 1.1 + 20000) {
        const gas = ((ahead && ahead.gas) || []).filter((g) => g.dist * scale < range * 0.95);
        const pick = gas.length ? gas[gas.length - 1] : null; // the last one you can still reach
        out.push({ id: 'fuelplan', red: range < need * 0.5,
          text: pick ? tr_('Not enough fuel to arrive · fuel up in {d}', { d: distStr(pick.dist) }) : tr_('Not enough fuel to arrive · no fuel stop on the route within range'),
          act: pick ? { label: tr_('Add fuel stop'), target: { kind: 'point', x: pick.x, y: pick.y, label: pick.name || tr_('Fuel stop'), sub: tr_('Fuel') } } : null });
      }
    }
    // sleep: will the rest timer run out before you arrive (game time)?
    if (SET.sleepPlan && n && !n.arrived && tr.restStop != null && tr.restStop > 0) {
      const arriveMin = n.remainT * gs / 60;
      if (tr.restStop < arriveMin) {
        const rest = ((ahead && ahead.rest) || []).filter((r) => r.t != null && r.t * gs / 60 < tr.restStop - 10);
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
    if (upd && upd.newer && SET.updateDismissed !== upd.latest && !force && window.toast) toast(tr_('TruckNav Pro {v} is out · see Settings → Features', { v: upd.latest }), 7000);
    return upd;
  }
  setTimeout(() => checkUpdate(false), 4000);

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
    box.innerHTML = `<div class="diag-card"><div class="diag-hd"><b>${tr_('Saved drives and logs')}</b><button class="diag-x" aria-label="${tr_('Close')}">✕</button></div>
      <p>${tr_('These stay on your PC. Attach a drive or a log to a bug report so the problem can be played back.')}</p>
      ${!j ? `<p class="note">${tr_('Could not reach TruckNav Pro')}</p>` : `<h4>${tr_('Drives')}</h4>${list(j.drives, '/api/recordings/', j.recording)}<h4>${tr_('App logs')}</h4>${list(j.logs, '/api/logs/', j.log)}`}</div>`;
    document.body.appendChild(box);
    box.querySelector('.diag-x').onclick = () => box.remove();
    box.onclick = (e) => { if (e.target === box) box.remove(); };
  }

  window.Extras = { plannerWarnings, speedCheck, awakeSync, checkUpdate, diagnostics, savedFiles, get update() { return upd; } };
})();
