// Dashboard layout (CarPlay style): dock on the left, map pane, and cards on the right
// (music on top, job below). Tap any card, or the expand button on the map, to make it full screen.
// Uses the app's globals from app.js (S, SET, $, icon, esc, distStr, hmStr, clock, imperial, setTab, resize, post…).
(function () {
  const body = document.body;
  let mode = 'dash';           // dash | map | music | job | gauges | money | log | settings
  let money = null, moneyKey = '';
  let media = null, mediaAt = 0, artKey = null;
  document.addEventListener('click', (e) => { // music app buttons
    const b = e.target.closest && e.target.closest('#cp-music .mu-src'); if (!b) return;
    e.stopPropagation();
    SET.musicPick = 'id:' + b.dataset.src; save(); // saving sends the choice to the PC
    b.parentNode.querySelectorAll('.mu-src').forEach((x) => x.classList.toggle('on', x === b));
  }, true);

  const active = () => SET.layout === 'dash' || (SET.layout !== 'classic' && innerWidth >= 900);

  // ---- home screen panels: which ones show, in what order (Settings live in SET.panels)
  const PANELS = {
    music: { el: 'cp-music', title: 'Music', icon: 'music', desc: 'What\'s playing, with play / pause / skip' },
    job: { el: 'cp-job', title: 'Current job', icon: 'box', desc: 'Where to, pay, cargo, deadline' },
    money: { el: 'cp-money', title: 'Company', icon: 'landmark', desc: 'Bank balance and this week\'s income' },
    log: { el: 'cp-log', title: 'Log Book', icon: 'notebook-pen', desc: 'Your driving day on a driver\'s log' },
    truck: { el: 'cp-truck', title: 'Vehicle', icon: 'truck', desc: 'Fuel, range, odometer and wear' },
    gauges: { el: 'cp-gauges', title: 'Gauges', icon: 'gauge', desc: 'Speed, engine, fuel, air, temperatures' },
    map: { el: 'mappane', title: 'Map', icon: 'map', desc: 'The navigation map (left side)', fixed: true },
  };
  const panelList = () => {
    if (!Array.isArray(SET.panels)) return ['map', 'music', 'job', 'money'];
    const p = SET.panels.filter((k) => PANELS[k]);
    return SET.panelsV >= 2 || p.includes('map') ? p : ['map', ...p]; // lists saved before the map was a panel keep the map
  };
  // map size: 'h' = half the screen, 'm' = normal (about 5/8), 'l' = 3/4 (then every other panel is Small, in one column)
  const mapSize = () => (panelList().includes('map') && (SET.mapSize === 'h' || SET.mapSize === 'l') ? SET.mapSize : 'm');
  const forcedSmall = () => mapSize() === 'l';
  const sizeOf = (k) => { if (forcedSmall()) return 's'; const v = (SET.panelSizes || {})[k]; return v === 's' || v === 'l' ? v : 'm'; };
  const cardList = () => panelList().filter((k) => !PANELS[k].fixed); // the panels in the right column, in order
  let editing = false;
  function arrange() {
    const list = panelList(), cards = cardList();
    for (const [k, p] of Object.entries(PANELS)) {
      const el = $(p.el), on = list.includes(k), i = cards.indexOf(k);
      if (!p.fixed) { el.classList.toggle('off', !on); el.style.order = i < 0 ? 50 : i; }
      let ed = el.querySelector(':scope > .cp-ed');
      if (editing && on) {
        if (!ed) { ed = document.createElement('div'); ed.className = 'cp-ed'; el.appendChild(ed); }
        ed.innerHTML = p.fixed ? `<b>${p.title}</b><div class="cp-ed-row"><button class="sw" data-k="${k}" title="Move the map to the other side">${icon('arrow-left-right', 24)}</button><button class="rm" data-k="${k}" title="Remove">${icon('x', 26)}</button></div>`
            + `<div class="cp-sz">${[['h', 'Half'], ['m', 'Normal'], ['l', '3/4']].map(([v, t]) => `<button class="msz${mapSize() === v ? ' on' : ''}" data-k="${k}" data-sz="${v}" title="Map size: ${t}">${t}</button>`).join('')}</div>`
            + (mapSize() === 'l' ? '<small class="cp-ed-note">Other panels are Small while the map is 3/4</small>' : '')
          : `<b>${p.title}</b><div class="cp-ed-row"><button class="up" data-k="${k}" title="Move earlier" ${i === 0 ? 'disabled' : ''}>${icon('chevron-up', 26)}</button><button class="rm" data-k="${k}" title="Remove">${icon('x', 26)}</button><button class="dn" data-k="${k}" title="Move later" ${i === cards.length - 1 ? 'disabled' : ''}>${icon('chevron-down', 26)}</button></div>`
            + (forcedSmall() ? '' : `<div class="cp-sz">${[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']].map(([v, t]) => `<button class="sz${sizeOf(k) === v ? ' on' : ''}" data-k="${k}" data-sz="${v}" title="${t}">${t}</button>`).join('')}</div>`);
      } else if (ed) ed.remove();
    }
    // no map on the home screen: the panels fill the screen, two per row
    // the panel grid. Sizes are relative: Small = 1 cell, Medium = 2 cells side by side, Large = 2 x 2.
    // Beside the map the grid is 2 cells wide (Medium = the full width); with no map, or under it in portrait, 4 wide.
    const nomap = !list.includes('map'), portrait = innerHeight > innerWidth, ms = mapSize();
    const cols = nomap || portrait ? 4 : ms === 'l' ? 1 : 2;
    body.style.setProperty('--pw', ms === 'h' ? '.5' : ms === 'l' ? '.25' : '.38');
    body.classList.toggle('cp-nomap', nomap);
    body.classList.toggle('cp-mapright', !nomap && !portrait && SET.mapSide === 'right');
    body.classList.toggle('cp-grid', true);
    const occ = [], put = (w, h) => { // first free spot, top to bottom, left to right (gaps get filled)
      for (let r = 0; ; r++) for (let c = 0; c + w <= cols; c++) {
        let ok = true; for (let i = 0; i < h && ok; i++) for (let j = 0; j < w && ok; j++) if (occ[r + i] && occ[r + i][c + j]) ok = false;
        if (ok) { for (let i = 0; i < h; i++) { occ[r + i] ||= []; for (let j = 0; j < w; j++) occ[r + i][c + j] = 1; } return [r, c]; }
      }
    };
    for (const k of cards) {
      const el = $(PANELS[k].el), sz = sizeOf(k), w = sz === 's' ? 1 : 2, h = sz === 'l' ? 2 : 1, [r, c] = put(w, h);
      el.style.gridArea = `${r + 1} / ${c + 1} / span ${h} / span ${w}`;
      el.dataset.size = sz;
    }
    const rows = Math.max(1, occ.length), side = $('side');
    side.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    side.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr)) auto`;
    $('cp-edit').style.gridArea = `${rows + 1} / 1 / span 1 / span ${cols}`;
    const psh = ms === 'h' ? '50%' : ms === 'l' ? '25%' : rows <= 1 ? '34%' : rows === 2 ? '50%' : '60%';
    body.style.setProperty('--psh', psh);
    body.classList.toggle('cp-editing', editing);
    $('cp-editbtn').innerHTML = editing ? `${icon('check', 18)}Done` : `${icon('settings-2', 18)}Edit`;
    $('cp-editbtn').classList.toggle('on', editing);
    $('cp-addbtn').innerHTML = `${icon('plus', 18)}Add`;
    $('cp-addbtn').classList.toggle('hidden', Object.keys(PANELS).every((k) => list.includes(k)));
  }
  const setPanels = (list) => { SET.panels = list; SET.panelsV = 2; save(); arrange(); resize(); renderAll(); };
  $('cp-editbtn').onclick = () => { editing = !editing; arrange(); if (!editing) renderAll(); };
  // edit buttons on the panels (and on the map). Handled on pointerdown: the map takes the pointer for dragging, so no click would arrive
  const edHit = (e) => e.target.closest && e.target.closest('.cp-ed');
  for (const ev of ['click', 'pointerup', 'mousedown', 'touchstart']) document.addEventListener(ev, (e) => { if (edHit(e)) { e.stopPropagation(); if (ev !== 'touchstart') e.preventDefault(); } }, true);
  document.addEventListener('pointerdown', (e) => {
    if (!edHit(e)) return;
    e.stopPropagation(); e.preventDefault();
    const b = e.target.closest('.cp-ed button'); if (!b || b.disabled) return;
    const k = b.dataset.k, list = panelList().slice(), cards = cardList(), i = cards.indexOf(k);
    if (b.classList.contains('msz')) { SET.mapSize = b.dataset.sz; setPanels(list); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); return; }
    if (b.classList.contains('sz')) { SET.panelSizes = { ...(SET.panelSizes || {}), [k]: b.dataset.sz }; setPanels(list); return; }
    if (b.classList.contains('sw')) { SET.mapSide = SET.mapSide === 'right' ? 'left' : 'right'; setPanels(list); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); return; }
    if (b.classList.contains('rm')) { setPanels(list.filter((x) => x !== k)); return; }
    const j = b.classList.contains('up') ? i - 1 : b.classList.contains('dn') ? i + 1 : -1;
    if (j < 0 || j >= cards.length) return;
    [cards[i], cards[j]] = [cards[j], cards[i]];
    setPanels([...list.filter((x) => PANELS[x].fixed), ...cards]);
  }, true);
  function openAdd() {
    const list = panelList(), add = Object.entries(PANELS).filter(([k]) => !list.includes(k));
    $('cp-sheet').querySelector('.cps-list').innerHTML = add.length ? add.map(([k, p]) => `<button data-k="${k}">${icon(p.icon, 26)}<span><b>${p.title}</b><small>${p.desc}</small></span></button>`).join('') : '<div class="none">All panels are on the home screen.</div>';
    $('cp-sheet').querySelector('.cps-x').innerHTML = icon('x', 22);
    $('cp-sheet').classList.remove('hidden');
  }
  $('cp-addbtn').onclick = openAdd;
  $('cp-sheet').onclick = (e) => {
    const b = e.target.closest('.cps-list button[data-k]');
    if (b) setPanels([...panelList(), b.dataset.k]);
    if (b || e.target.closest('.cps-x') || e.target === $('cp-sheet')) $('cp-sheet').classList.add('hidden');
  };
  // Fit: every home panel picks the roomiest layout that fits its height: '' > h-s > h-xs > h-xxs.
  // Starts from a guess by height, then steps down while anything spills out of the card.
  const FIT = ['', 'h-s', 'h-xs', 'h-xxs'];
  const spills = (card) => {
    const cb = card.getBoundingClientRect(), bottom = cb.bottom - 6, right = cb.right - 4;
    for (const el of card.querySelectorAll(':scope > *, :scope > * > *, .mu-txt > *, .gg-dial')) {
      if (el.classList.contains('cp-ed') || el.offsetParent === null) continue;
      const r = el.getBoundingClientRect(); if (!r.height) continue;
      if (r.bottom > bottom + 0.5 || r.right > right + 0.5) return true;
      if (el.scrollHeight > el.clientHeight + 3 && getComputedStyle(el).overflowY === 'hidden' && !el.matches('.mu-title, .mu-artist, .mu-album, .mu-art, .cj-route *, .gg-svg')) return true;
    }
    return false;
  };
  let fitBusy = false;
  function fit() {
    if (fitBusy) return; fitBusy = true;
    try {
      for (const k of Object.keys(PANELS)) {
        const card = $(PANELS[k].el); if (PANELS[k].fixed || !card) continue;
        const on = body.classList.contains('cp-dash') && !card.classList.contains('off') && !card.classList.contains('full');
        let lv = 0;
        if (on) {
          card.classList.toggle('w-n', card.clientWidth < 300); // narrow (a Small panel beside the map)
          const h = card.clientHeight;
          lv = h < 120 ? 3 : h < 175 ? 2 : h < 250 ? 1 : 0;
          const set = (n) => { for (const c of FIT) if (c) card.classList.toggle(c, c === FIT[n]); };
          set(lv);
          while (lv < 3 && spills(card)) set(++lv);
        } else { for (const c of FIT) if (c) card.classList.remove(c); card.classList.remove('w-n'); }
        card.dataset.fit = FIT[lv] || 'full';
      }
    } finally { fitBusy = false; }
  }
  let fitT = 0; const fitSoon = () => { clearTimeout(fitT); fitT = setTimeout(fit, 60); };
  window.addEventListener('resize', () => { arrange(); fitSoon(); });
  if (window.ResizeObserver) { const ro = new ResizeObserver(fitSoon); for (const p of Object.values(PANELS)) if (!p.fixed && $(p.el)) ro.observe($(p.el)); }
  window.__fit = fit;
  function renderAll() { renderJob(); renderMusic(true); moneyKey = ''; renderMoney(); renderTruck(); renderGauges(); renderLog(); fitSoon(); }
  function renderLog() {
    const el = $('cp-log'); if (!body.classList.contains('cp') || editing || (mode !== 'log' && (mode !== 'dash' || el.classList.contains('off')))) return;
    LogBook.render(el, { full: mode === 'log' });
  }
  function renderGauges() {
    const el = $('cp-gauges');
    if (!body.classList.contains('cp') || editing || (mode !== 'gauges' && el.classList.contains('off'))) return;
    const roomy = el.clientHeight >= 300 && el.clientWidth >= 340; // a Large panel has room for every dial
    Gauges.render(el, S.t, { compact: mode !== 'gauges' && !roomy, imperial: imperial() });
  }

  function apply() {
    const on = active();
    body.classList.toggle('cp', on);
    for (const m of ['dash', 'map', 'music', 'job', 'gauges', 'money', 'log', 'settings']) body.classList.toggle('cp-' + m, on && mode === m);
    $('dock').classList.toggle('hidden', !on);
    $('side').classList.toggle('hidden', !on || !(mode === 'dash' || mode === 'music' || mode === 'money' || mode === 'gauges' || mode === 'log'));
    $('tabs').classList.toggle('hidden', on);
    $('h-expand').classList.toggle('hidden', !on || !(mode === 'dash' || mode === 'map'));
    $('h-expand').innerHTML = icon(mode === 'map' ? 'shrink' : 'expand', 22);
    document.querySelector('#trip h1').textContent = on && mode === 'job' ? 'Job & truck' : 'Trip';
    document.querySelectorAll('#dock .dk').forEach((b) => b.classList.toggle('on', b.dataset.cp === mode));
    $('cp-music').classList.toggle('full', on && mode === 'music');
    $('cp-money').classList.toggle('full', on && mode === 'money');
    $('cp-log').classList.toggle('full', on && mode === 'log');
    $('cp-gauges').classList.toggle('full', on && mode === 'gauges');
    if (on) {
      const tab = mode === 'job' ? 'trip' : mode === 'settings' ? 'settings' : 'drive';
      if (S.tab !== tab) setTab(tab);
    }
    arrange(); resize();
    renderAll();
  }

  function go(m) { mode = m; apply(); }

  // ---------------------------------------------------------------- dock
  document.querySelectorAll('#dock .dk').forEach((b) => (b.onclick = () => go(b.dataset.cp)));
  $('h-expand').onclick = () => go(mode === 'map' ? 'dash' : 'map');
  $('cp-music').addEventListener('click', (e) => { if (editing || e.target.closest('.mu-btn')) return; if (mode === 'dash') go('music'); });
  $('cp-job').addEventListener('click', () => { if (!editing && mode === 'dash') go('job'); });
  $('cp-truck').addEventListener('click', () => { if (!editing && mode === 'dash') go('job'); });
  $('cp-log').addEventListener('click', (e) => { if (editing) return; if (mode === 'dash') go('log'); else LogBook.click(e, $('cp-log')); });
  $('cp-gauges').addEventListener('click', () => { if (!editing && mode === 'dash') go('gauges'); });
  $('cp-money').addEventListener('click', (e) => { if (editing || e.target.closest('input,button,form')) return; if (mode === 'dash') go('money'); });
  // the classic tab bar can still change tabs: keep the dock in step
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { mode = t.dataset.tab === 'trip' ? 'job' : t.dataset.tab === 'settings' ? 'settings' : 'dash'; }));

  function tickClock() {
    $('dock-clock').textContent = clock(new Date()).replace(/ (AM|PM)$/, '');
    const t = S.t;
    if (t && t.ok && t.time) {
      const d = new Date(Date.UTC(2020, 0, 1, 0, t.time % 1440));
      const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
      let h = d.getUTCHours(), mi = String(d.getUTCMinutes()).padStart(2, '0');
      const hh = imperial() ? `${h % 12 || 12}:${mi}` : `${String(h).padStart(2, '0')}:${mi}`;
      $('dock-game').innerHTML = `<small>GAME</small>${days[Math.floor(t.time / 1440) % 7]}<br>${hh}`;
    } else $('dock-game').innerHTML = '';
  }

  // ---------------------------------------------------------------- music
  const mu = (c) => $('cp-music').querySelector(c);
  const fmtT = (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z" fill="currentColor"/></svg>';
  $('cp-music').querySelectorAll('.mu-btn').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    if (b.dataset.cmd === 'toggle' && media) { media.playing = !media.playing; renderMusic(true); } // feels instant; corrected by the next update
    post('/api/media/cmd', { cmd: b.dataset.cmd });
  }));

  function renderMusic(full) {
    const m = media;
    const none = !m || !m.available || m.none || !m.title;
    mu('.mu-empty').classList.toggle('hidden', !none);
    for (const c of ['.mu-main', '.mu-prog', '.mu-ctl']) mu(c).classList.toggle('hidden', none);
    if (none) {
      mu('.mu-empty small').textContent = m && m.error ? m.error : m && m.available ? 'Play something in Spotify, Apple Music or YouTube Music on your PC.' : 'Music works with Spotify, Apple Music or YouTube Music on your gaming PC.';
      return;
    }
    const pos = m.playing ? m.pos + (Date.now() - mediaAt) / 1000 : m.pos;
    mu('.mu-bar i').style.width = m.dur > 0 ? `${Math.min(100, pos / m.dur * 100)}%` : '0%';
    mu('.mu-pos').textContent = fmtT(Math.min(pos, m.dur || pos));
    mu('.mu-dur').textContent = m.dur > 0 ? `-${fmtT(m.dur - pos)}` : '';
    if (!full) return;
    mu('.mu-app').textContent = m.app || '';
    const appColor = (n) => ({ 'YouTube Music': '#ff2a3d', YouTube: '#ff2a3d', Spotify: '#1ed760', 'Apple Music': '#fa2d48' })[n] || 'var(--theme)';
    mu('.mu-app').style.color = appColor(m.app);
    { // one button per open music app; the card stays on the one you pick
      const srcs = Array.isArray(m.srcs) ? m.srcs : [], box = mu('.mu-srcs');
      box.classList.toggle('hidden', srcs.length < 2);
      if (srcs.length >= 2) {
        const seen = {};
        box.innerHTML = srcs.map((x) => { const n = seen[x.name] = (seen[x.name] || 0) + 1; const label = n > 1 ? `${x.name} ${n}` : x.name;
          return `<button class="mu-src${x.id === m.appId ? ' on' : ''}${x.playing ? ' live' : ''}" data-src="${esc(x.id)}" style="--src-c:${appColor(x.name)}"><i></i>${esc(label)}</button>`; }).join('');
      }
    }
    mu('.mu-title').textContent = m.title;
    mu('.mu-artist').textContent = m.artist || '';
    mu('.mu-album').textContent = m.album || '';
    mu('.mu-play').innerHTML = m.playing ? PAUSE : PLAY;
    if (m.artKey !== artKey) {
      artKey = m.artKey;
      const img = mu('.mu-art img');
      if (m.hasArt) { img.onload = () => mu('.mu-art').classList.add('has'); img.onerror = () => mu('.mu-art').classList.remove('has'); img.src = `/api/media/art?k=${encodeURIComponent(artKey || '')}`; }
      else mu('.mu-art').classList.remove('has');
    }
  }

  // ---------------------------------------------------------------- job card
  function renderJob() {
    const box = $('cp-job'), t = S.t, n = S.nav;
    if (!body.classList.contains('cp') || editing) return;
    if (!t || !t.ok) { box.innerHTML = `<div class="cj-hd">${icon('box', 18)}<span>Job</span></div><div class="cj-empty"><b>Game offline</b><small>Start the game to see your job.</small></div>`; return; }
    const job = t.job, tr = t.trip || {};
    const fuelPct = tr.fuelCap ? Math.round(tr.fuel / tr.fuelCap * 100) : 0;
    const restMin = tr.restStop;
    if (!job) {
      box.innerHTML = `<div class="cj-hd">${icon('compass', 18)}<span>Free roam</span></div>
        <div class="cj-empty"><b>No active delivery</b><small>Take a job in the game and it shows up here.</small></div>
        <div class="cj-grid"><div><small>Fuel</small><b>${fuelPct}<span class="u">%</span></b></div><div><small>Range</small><b>${tr.fuelRange ? distStr(tr.fuelRange * 1000, true) : '—'}</b></div><div><small>Sleep in</small><b>${restMin != null ? hmStr(Math.max(0, restMin) * 60) : '—'}</b></div></div>`;
      return;
    }
    const left = job.due ? (job.due - t.time) * 60 : null;
    const onRoute = n && n.jobRoute;
    const total = onRoute ? n.totalD : 0, done = total ? Math.max(0, Math.min(100, Math.round((1 - n.remainD / total) * 100))) : 0;
    const mass = imperial() ? `${Math.round(job.mass * 2.20462).toLocaleString('en-US')}<span class="u">lb</span>` : `${(job.mass / 1000).toFixed(1)}<span class="u">t</span>`;
    const late = left != null && left < 0, tight = !late && onRoute && left != null && (n.remainT * (t.scale >= 8 ? t.scale : 20) + (n.ferryMin || 0) * 60) > left * 0.9;
    box.innerHTML = `<div class="cj-hd">${icon('box', 18)}<span>${job.special ? 'Special transport' : 'Current job'}</span><b class="cj-pay">${S.game === 'ets2' ? '€' : '$'}${Number(job.income || 0).toLocaleString('en-US')}</b></div>
      <div class="cj-route">
        <div class="end"><b>${esc(job.srcCity || '—')}</b><small>${esc(job.srcComp || '')}</small></div>
        <div class="mid"><div class="track"><i style="width:${done}%"></i></div><small>${onRoute ? distStr(n.remainD) : t.gameNav && t.gameNav.dist > 0 ? distStr(t.gameNav.dist, true) : ''}</small></div>
        <div class="end r"><b>${esc(job.city)}</b><small>${esc(job.comp)}</small></div>
      </div>
      <div class="cj-cargo">${icon('package', 16)}<span>${esc(job.cargo || 'Cargo')}</span><span class="dot"></span><span>${mass}</span>${job.damage > 0.005 ? `<span class="dot"></span><span class="${job.damage > 0.05 ? 'bad' : ''}">${Math.round(job.damage * 100)}% damage</span>` : ''}</div>
      <div class="cj-grid">
        <div><small>Arrive (real)</small><b>${onRoute ? clock(new Date(Date.now() + n.remainT * 1000)) : '—'}</b></div>
        <div><small>Drive time</small><b>${onRoute ? hmStr(n.remainT) : '—'}</b></div>
        <div><small>Deadline</small><b class="${late ? 'bad' : tight ? 'tight' : ''}">${left == null ? '—' : late ? 'Late' : hmStr(left)}</b></div>
        <div><small>Fuel</small><b class="${fuelPct < 15 ? 'bad' : fuelPct < 30 ? 'tight' : ''}">${fuelPct}<span class="u">%</span></b></div>
        <div><small>Range</small><b>${tr.fuelRange ? distStr(tr.fuelRange * 1000, true) : '—'}</b></div>
        <div><small>Sleep in</small><b class="${restMin != null && restMin < 90 ? 'tight' : ''}">${restMin != null ? hmStr(Math.max(0, restMin) * 60) : '—'}</b></div>
      </div>`;
  }

  // ---------------------------------------------------------------- vehicle
  function ring(v, label) { // wear as a small ring: green -> amber -> red
    const p = Math.max(0, Math.min(1, v || 0)), c = p < 0.1 ? '#22c55e' : p < 0.3 ? '#f5b13d' : '#ef4444', r = 18, L = 2 * Math.PI * r;
    return `<div><svg class="ring" viewBox="0 0 46 46"><circle cx="23" cy="23" r="${r}" fill="none" stroke="rgba(127,127,127,.25)" stroke-width="5"/><circle cx="23" cy="23" r="${r}" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${(L * p).toFixed(1)} ${L.toFixed(1)}" transform="rotate(-90 23 23)"/><text x="23" y="27.5" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor">${Math.round(p * 100)}</text></svg><small>${label}</small></div>`;
  }
  function renderTruck() {
    const box = $('cp-truck'), t = S.t;
    if (!body.classList.contains('cp') || editing || box.classList.contains('off')) return;
    if (!t || !t.ok) { box.innerHTML = `<div class="vh-hd">${icon('truck', 18)}<span>Vehicle</span></div><div class="cj-empty"><b>Game offline</b><small>Start the game to see your truck.</small></div>`; return; }
    const tr = t.trip || {}, w = tr.wear || {};
    const pct = tr.fuelCap ? Math.round(tr.fuel / tr.fuelCap * 100) : 0;
    const vol = (l) => (imperial() ? `${Math.round(l * 0.264172)}<span class="u">gal</span>` : `${Math.round(l)}<span class="u">L</span>`);
    const avg = tr.fuelAvg > 0 ? (imperial() ? `${(1 / (tr.fuelAvg * 0.264172 / 0.621371)).toFixed(1)}<span class="u">mpg</span>` : `${(tr.fuelAvg * 100).toFixed(1)}<span class="u">L/100</span>`) : '—';
    const odo = imperial() ? `${Math.round(tr.odometer * 0.621371).toLocaleString('en-US')}<span class="u">mi</span>` : `${Math.round(tr.odometer).toLocaleString('en-US')}<span class="u">km</span>`;
    const cruise = tr.cruise > 0.5 ? (imperial() ? `${Math.round(tr.cruise * 2.23694)}<span class="u">mph</span>` : `${Math.round(tr.cruise * 3.6)}<span class="u">km/h</span>`) : 'Off';
    box.innerHTML = `<div class="vh-hd">${icon('truck', 18)}<span>Vehicle</span><b class="vh-name">${esc([tr.brand, tr.truck].filter(Boolean).join(' ') || 'Your truck')}</b></div>
      <div class="vh-fuel">${icon('fuel', 20)}<div class="bar"><i class="${pct < 15 ? 'low' : pct < 30 ? 'mid' : ''}" style="width:${pct}%"></i></div><b>${pct}%</b></div>
      <div class="vh-grid">
        <div><small>Fuel</small><b>${vol(tr.fuel || 0)}</b></div>
        <div><small>Range</small><b>${tr.fuelRange ? distStr(tr.fuelRange * 1000, true) : '—'}</b></div>
        <div><small>Average</small><b>${avg}</b></div>
        <div><small>Cruise</small><b>${cruise}</b></div>
        <div><small>Odometer</small><b>${odo}</b></div>
        <div><small>Sleep in</small><b>${tr.restStop != null ? hmStr(Math.max(0, tr.restStop) * 60) : '—'}</b></div>
      </div>
      <div class="vh-wear">${ring(w.engine, 'Engine')}${ring(w.transmission, 'Gearbox')}${ring(w.cabin, 'Cab')}${ring(w.chassis, 'Chassis')}${ring(w.wheels, 'Wheels')}</div>`;
  }

  // ---------------------------------------------------------------- company finances
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function renderMoney() {
    if (editing) return;
    const box = $('cp-money'); if (!body.classList.contains('cp')) return;
    const m = money, full = mode === 'money';
    const key = JSON.stringify([m, full, S.game]);
    if (key === moneyKey || box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    moneyKey = key;
    const cur = S.game === 'ets2' ? '€' : '$', fmt = (v) => (v < 0 ? '-' : '') + cur + Math.abs(Math.round(v)).toLocaleString('en-US');
    if (!m) { box.innerHTML = `<div class="cj-hd">${icon('landmark', 18)}<span>Company</span></div><div class="cm-empty"><b>Game offline</b><small>Start the game to see your company's money.</small></div>`; return; }
    const w = m.week, max = Math.max(1, ...m.days.map((d) => Math.max(d.income, d.expenses)));
    const bars = m.days.map((d, i) => `<div class="cm-day${i === 6 ? ' today' : ''}"><div class="cm-bars"><i class="in" style="height:${(d.income / max) * 100}%"></i><i class="out" style="height:${(d.expenses / max) * 100}%"></i></div><small>${i === 6 ? 'Today' : DAYS[d.wd]}</small></div>`).join('');
    const bal = m.balance == null ? `<button class="cm-setbal">Set balance</button>` : `<b class="cm-bal">${fmt(m.balance)}</b>`;
    let h = `<div class="cj-hd">${icon('landmark', 18)}<span>Company</span>${m.sample ? '<em class="cm-sample">sample</em>' : ''}</div>
      <div class="cm-top"><div>${bal}<small>Bank balance</small></div><div class="r"><b class="pos">${fmt(w.income)}</b><small>Earned, last 7 game days</small></div></div>
      <div class="cm-chart">${bars}</div>
      <div class="cm-stats"><div><small>Deliveries</small><b>${w.deliveries}</b></div><div><small>Expenses</small><b class="neg">${fmt(-w.expenses)}</b></div><div><small>Net</small><b class="${w.net >= 0 ? 'pos' : 'neg'}">${fmt(w.net)}</b></div></div>`;
    if (full) {
      const kinds = { fuel: 'Fuel', toll: 'Tolls', fined: 'Fines', ferry: 'Ferries', train: 'Trains', cancelled: 'Cancelled jobs', crew: 'Hired drivers: wages, fuel, upkeep', other: 'Repairs, purchases and other' };
      const exp = Object.entries(w.byKind).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="cm-row"><span>${kinds[k] || k}</span><b class="neg">${fmt(-v)}</b></div>`).join('') || '<div class="cm-row"><span>No expenses yet</span></div>';
      const recent = m.recent.map((e) => `<div class="cm-row"><span>${esc(e.label)}${e.n ? ` <small>${esc(e.n)}</small>` : ''}</span><b class="${e.a >= 0 ? 'pos' : 'neg'}">${e.a >= 0 ? '+' : ''}${fmt(e.a)}</b></div>`).join('') || '<div class="cm-row"><span>Payments show up here as they happen.</span></div>';
      const srcText = { live: 'Live from the game.', save: m.saveAt ? `From your game save at ${clock(new Date(m.saveAt))}, plus your payments since then. The game saves by itself every few minutes.` : 'From your last game save, plus payments since then.', manual: 'Set by you, then kept up to date from every payment the game reports.', sample: 'Sample numbers in the test version.' }[m.src] || (m.saveNote === 'unreadable' ? 'Your last save could not be read. Save once more in the game, or type the balance in below.' : 'No save found yet. Save once in the game (F6 is a quick save), or type the balance in below.');
      const c = m.crew, crew = m.hired ? `<div class="cm-crew"><h4>Hired drivers, last 7 days</h4><div class="cm-stats"><div><small>Drivers</small><b>${m.hired}</b></div><div><small>Trips</small><b>${c.trips}</b></div><div><small>Earned</small><b class="pos">${fmt(c.income)}</b></div><div><small>Cost</small><b class="neg">${fmt(-c.costs)}</b></div><div><small>Left over</small><b class="${c.net >= 0 ? 'pos' : 'neg'}">${fmt(c.net)}</b></div></div></div>` : '';
      const pend = m.pending ? `<div class="cm-row"><span>Since your last save <small>drivers, repairs or purchases</small></span><b class="${m.pending >= 0 ? 'pos' : 'neg'}">${m.pending >= 0 ? '+' : ''}${fmt(m.pending)}</b></div>` : '';
      h += `${crew}<div class="cm-cols"><div><h4>Expenses, last 7 days</h4>${exp}</div><div><h4>Latest payments</h4>${pend}${recent}</div></div>
        <div class="cm-bal-src"><small>${srcText}</small>
        ${m.src === 'live' || m.src === 'save' || m.sample ? '' : `<form class="cm-form"><input type="number" inputmode="numeric" placeholder="Bank balance, e.g. 15796" value="${m.src === 'manual' ? Math.round(m.balance) : ''}"><button class="btn primary">Save</button></form>`}</div>`;
    }
    box.innerHTML = h;
    const sb = box.querySelector('.cm-setbal'); if (sb) sb.onclick = (e) => { e.stopPropagation(); go('money'); setTimeout(() => { const i = $('cp-money').querySelector('input'); if (i) i.focus(); }, 50); };
    const f = box.querySelector('.cm-form');
    if (f) f.onsubmit = (e) => { e.preventDefault(); const v = f.querySelector('input').value.trim(); post('/api/money/balance', { balance: v === '' ? null : Number(v) }); f.querySelector('input').blur(); moneyKey = ''; };
  }

  // ---------------------------------------------------------------- hooks
  window.CP = {
    update(m) {
      if (m.media) {
        const prevKey = media && media.key, prevPlay = media && media.playing;
        media = m.media; mediaAt = Date.now();
        renderMusic(prevKey !== media.key || prevPlay !== media.playing || true);
      }
      renderJob(); renderTruck(); renderGauges(); renderLog();
      money = m.money || null; renderMoney();
    },
    relayout: apply,
  };
  addEventListener('resize', () => { const was = body.classList.contains('cp'); if (was !== active()) apply(); });
  // the Routes / Stops / Nearby panel opens just below the turn card, however tall the card is
  const topB = () => {
    const top = $('top'), mp = $('mappane'); if (!top || !mp) return;
    const base = mp.getBoundingClientRect().top; let b = 0;
    for (const c of top.children) { if (c.id === 'turnlist' || c.offsetParent === null) continue; b = Math.max(b, c.getBoundingClientRect().bottom - base); }
    mp.style.setProperty('--top-b', `${Math.round(b || 96)}px`);
  };
  document.addEventListener('click', () => setTimeout(topB, 0), true);
  let fitN = 0;
  setInterval(() => { tickClock(); topB(); if (media && media.playing) renderMusic(false); if (++fitN % 2 === 0) fit(); if (fitN % 10 === 0) renderLog(); }, 500); // re-fit as content changes (a job starts, app buttons appear)
  tickClock();
  apply();
})();
