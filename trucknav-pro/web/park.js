// Parking assist overlay: at the delivery, the truck, trailer and drop-off spot from above.
// Pops up near the destination with a trailer hooked up; closes by itself when the job is delivered.
// Usage: Park.update(state.park, { imperial: true|false, paint: '#rrggbb' })
// Far from the spot it shows three views (overhead overview, rear approach, spot plan); close in, two close-ups.
// The picture stays fixed on the spot (spot pointing up); truck and trailer are drawn where the game says they are.
(function () {
  const css = `
#park { position: fixed; inset: 0; z-index: 41; display: flex; align-items: center; justify-content: center; background: rgba(4,7,10,.6);
  backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px); font-family: inherit; }
#park.hidden { display: none; }
#park .pk { width: min(96vw, 1040px); height: min(calc(100vh - 16px), 700px); box-sizing: border-box; background: #0b1117; color: #e6ebf0; border-radius: 24px; padding: 14px;
  box-shadow: 0 24px 70px rgba(0,0,0,.6); border: 1px solid rgba(255,255,255,.07); display: flex; flex-direction: column; }
#park .live { display: flex; flex-direction: column; flex: 1; min-height: 0; }
#park .views { display: grid; gap: 12px; flex: 1; min-height: 0; }
#park .views.far { grid-template-columns: 0.4fr 0.6fr; grid-template-rows: 1fr 1fr; }
#park .views.far .p-over { grid-row: span 2; }
#park .views.near { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr; }
#park .views.swap { animation: pk-fade .35s ease; }
@keyframes pk-fade { from { opacity: 0; transform: scale(.985); } to { opacity: 1; transform: none; } }
#park .pn { position: relative; background: #111a23; border-radius: 16px; overflow: hidden; min-height: 0; }
#park .pn h4 { position: absolute; left: 16px; top: 12px; margin: 0; font-size: 17px; font-weight: 700; color: #d4dae1; z-index: 1; }
#park .pn svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
#park .pk-bar { display: flex; align-items: stretch; gap: 10px; margin-top: 12px; flex: none; }
#park .pk-bar .st { flex: 1; background: #111a23; border-radius: 14px; padding: 8px 12px; min-width: 0; }
#park .pk-bar small { display: block; color: #7f8b97; font-size: 12px; text-transform: uppercase; letter-spacing: .05em; }
#park .pk-bar b { font-size: 21px; font-variant-numeric: tabular-nums; white-space: nowrap; }
#park b.p-good { color: #34d17a; } #park b.p-warn { color: #f5b13d; } #park b.p-bad { color: #ff5a52; }
#park .pk-back { width: auto; height: auto; display: block; border: 1px solid rgba(245,177,61,.35); background: #16222c; color: #f1c27a; border-radius: 14px; padding: 0 22px; font-size: 18px; font-weight: 600; font-family: inherit; }
#park .done { text-align: center; padding: 40px 0 28px; margin: auto; }
#park .done .ck { width: 96px; height: 96px; border-radius: 50%; background: #1fae5b; display: inline-flex; align-items: center; justify-content: center; }
#park .done b { display: block; font-size: 30px; margin-top: 14px; }
#park .hint { text-align: center; color: #7f8b97; font-size: 14px; margin-top: 10px; }`;
  const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);
  const el = document.createElement('div'); el.id = 'park'; el.className = 'hidden'; document.body.appendChild(el);

  let imperial = true, paint = null, mode = null, frame = null;
  const GREEN = '#34d17a', BLUE = '#5b9bff', AMBER = '#f5b13d';
  const NEAR_IN = 5.5, NEAR_OUT = 7.0;                     // metres from trailer middle to spot middle where the layout swaps
  const SPOT_L = 16.5, SPOT_W = 3.8;
  const T = Math.PI * 2, W = (h, lx, lz) => [lx * Math.cos(h * T) + lz * Math.sin(h * T), -lx * Math.sin(h * T) + lz * Math.cos(h * T)];
  const len = (m) => { const a = Math.abs(m); if (imperial) { const ft = a * 3.28084; return ft < 10 ? `${ft.toFixed(1)} ft` : `${Math.round(ft)} ft`; } return a < 10 ? `${a.toFixed(1)} m` : `${Math.round(a)} m`; };
  const cls = (v, ok, warn) => (v == null ? '' : Math.abs(v) <= ok ? 'p-good' : Math.abs(v) <= warn ? 'p-warn' : 'p-bad');
  const f1 = (v) => v.toFixed(1);

  const cams = {};
  function ease(key, t) {
    const c = cams[key];
    if (!c) { cams[key] = { ...t }; return cams[key]; }
    for (const k of Object.keys(t)) c[k] += (t[k] - c[k]) * (k === 's' && t.s < c.s ? 0.45 : 0.22);
    return c;
  }

  // ---- geometry in "spot space": a = along the spot (+ towards the end the truck is on), l = across (+ right on screen)
  function geom(p) {
    const tr = p.trailer, tk = p.truck, sp = p.spot;
    const tFront = W(tr.h, 0, -1), tRight = W(tr.h, 1, 0), kFront = W(tk.h, 0, -1), kRight = W(tk.h, 1, 0);
    const key = `${sp.x.toFixed(1)},${sp.y.toFixed(1)}`;
    if (!frame || frame.key !== key) {
      let ang;
      if (sp.rot != null) { ang = sp.rot; if (Math.cos(ang) * tFront[0] + Math.sin(ang) * tFront[1] < 0) ang += Math.PI; }
      else ang = Math.atan2(kFront[1], kFront[0]);
      frame = { key, ang };
    }
    const u = [Math.cos(frame.ang), Math.sin(frame.ang)], r = [-u[1], u[0]];
    const S = (w) => { const dx = w[0] - sp.x, dy = w[1] - sp.y; return [dx * u[0] + dy * u[1], dx * r[0] + dy * r[1]]; };   // world -> [a, l]
    const tf = tr.front ?? 0.9;
    const trailerAt = (along, side) => S([tr.kx + tFront[0] * along + tRight[0] * side, tr.ky + tFront[1] * along + tRight[1] * side]);
    const truckAt = (fw, lt) => S([tk.fx + kFront[0] * fw + kRight[0] * lt, tk.fy + kFront[1] * fw + kRight[1] * lt]);
    const corners = [trailerAt(tf, -1.3), trailerAt(tf, 1.3), trailerAt(tf - tr.len, 1.3), trailerAt(tf - tr.len, -1.3)];
    const mid = trailerAt(tf - tr.len / 2, 0), rearMid = trailerAt(tf - tr.len, 0);
    const others = (p.others || []).map((o) => ({ c: S([o.x, o.y]), rot: o.rot == null ? null : o.rot - frame.ang, i: o.i }));
    const spotRot = sp.rot == null ? null : 0;
    // how far the back of the trailer still has to go, and the room on each side (only with a known spot direction)
    let toEnd = null, gapL = null, gapR = null;
    if (spotRot != null) {
      const rearA = Math.min(corners[2][0], corners[3][0]);
      toEnd = rearA + SPOT_L / 2;                               // > 0: still short of the far end of the spot
      const ls = corners.map((c) => c[1]);
      gapL = Math.min(...ls) + SPOT_W / 2; gapR = SPOT_W / 2 - Math.max(...ls);
    }
    let bend = (Math.atan2(kFront[1], kFront[0]) - Math.atan2(tFront[1], tFront[0])) * 180 / Math.PI; bend = ((bend + 540) % 360) - 180;
    return { tr, tf, trailerAt, truckAt, corners, mid, rearMid, others, spotRot, toEnd, gapL, gapR, bend };
  }

  const DEFS = `<defs><linearGradient id="pk-roof" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6c737b"/><stop offset=".5" stop-color="#9ca3ab"/><stop offset="1" stop-color="#666d75"/></linearGradient></defs>`;

  // one scene renderer; `fit` lists [a, l] points to keep in view, `focus` picks the overlays
  function scene(key, p, G, vw, vh, fit, focus) {
    const pad = focus === 'plan' ? 2.0 : 1.2, top = 46;
    const a0 = Math.min(...fit.map((q) => q[0])), a1 = Math.max(...fit.map((q) => q[0]));
    const l0 = Math.min(...fit.map((q) => q[1])), l1 = Math.max(...fit.map((q) => q[1]));
    const sT = Math.min(vw / (l1 - l0 + pad * 2), (vh - top - 12) / (a1 - a0 + pad * 2));
    const c = ease(key, { s: sT, ac: (a0 + a1) / 2, lc: (l0 + l1) / 2 });
    const X = (q) => [vw / 2 + (q[1] - c.lc) * c.s, top + (vh - top) / 2 - (q[0] - c.ac) * c.s];
    const P = (pts) => pts.map((q) => X(q).map(f1).join(',')).join(' ');
    const rect = (ca, cl, rot, L, Wd) => { const ua = Math.cos(rot), ul = Math.sin(rot); const va = -ul, vl = ua; return [[ca + ua * L / 2 + va * Wd / 2, cl + ul * L / 2 + vl * Wd / 2], [ca + ua * L / 2 - va * Wd / 2, cl + ul * L / 2 - vl * Wd / 2], [ca - ua * L / 2 - va * Wd / 2, cl - ul * L / 2 - vl * Wd / 2], [ca - ua * L / 2 + va * Wd / 2, cl - ul * L / 2 + vl * Wd / 2]]; };
    const ok = p.inSpot;
    let g = '';
    // other spots, then the target spot with its centre line and far-end bar
    for (const o of G.others) if (o.rot != null) g += `<polygon data-i="${o.i}" points="${P(rect(o.c[0], o.c[1], o.rot, SPOT_L, SPOT_W))}" fill="rgba(255,255,255,.04)" stroke="rgba(255,255,255,.25)" stroke-width="1.5" stroke-dasharray="6 6" style="cursor:pointer"/>`;
    if (G.spotRot != null) {
      g += `<polygon points="${P(rect(0, 0, 0, SPOT_L, SPOT_W))}" fill="${ok ? 'rgba(52,209,122,.22)' : 'rgba(52,209,122,.09)'}" stroke="${GREEN}" stroke-width="3" ${ok ? '' : 'stroke-dasharray="10 7"'}/>`;
      g += `<polyline points="${P([[SPOT_L / 2, 0], [-SPOT_L / 2, 0]])}" stroke="rgba(52,209,122,.4)" stroke-width="2" stroke-dasharray="4 7"/>`;
      g += `<polyline points="${P([[-SPOT_L / 2, -SPOT_W / 2], [-SPOT_L / 2, SPOT_W / 2]])}" stroke="${GREEN}" stroke-width="5" stroke-linecap="round"/>`;
    } else {
      const cc = X([0, 0]); g += `<circle cx="${f1(cc[0])}" cy="${f1(cc[1])}" r="${f1(6 * c.s)}" fill="rgba(52,209,122,.09)" stroke="${GREEN}" stroke-width="3" stroke-dasharray="10 7"/>`;
    }
    // truck under the trailer nose; the trailer is see-through so the spot lines show through it
    g += W900.top((fw, lt) => X(G.truckAt(fw, lt)), c.s, { paint });
    const tb = G.tf - G.tr.len;
    for (const along of [tb + 1.3, tb + 2.55]) for (const side of [-1.0, 1.0]) g += `<polygon points="${P([G.trailerAt(along + 0.5, side - 0.3), G.trailerAt(along + 0.5, side + 0.3), G.trailerAt(along - 0.5, side + 0.3), G.trailerAt(along - 0.5, side - 0.3)])}" fill="rgba(20,22,25,.7)"/>`;
    g += `<polygon points="${P(G.corners)}" fill="url(#pk-roof)" opacity=".72" stroke="#b4bcc5" stroke-width="2" stroke-linejoin="round"/>`;
    for (let a = G.tf - 1.25; a > tb + 0.4; a -= 1.25) g += `<polyline points="${P([G.trailerAt(a, -1.25), G.trailerAt(a, 1.25)])}" stroke="rgba(0,0,0,.2)" stroke-width="1"/>`;
    g += `<polyline points="${P([G.trailerAt(tb + 0.1, -1.3), G.trailerAt(tb + 0.1, 1.3)])}" stroke="${BLUE}" stroke-width="4" stroke-linecap="round"/>`;   // rear doors
    // the spot lines again on top, thin, so they stay visible over the trailer
    if (G.spotRot != null) g += `<polygon points="${P(rect(0, 0, 0, SPOT_L, SPOT_W))}" fill="none" stroke="rgba(52,209,122,.85)" stroke-width="1.5"/>`;
    const m = X(G.mid), sc = X([0, 0]), col = ok ? GREEN : p.dist < 6 ? AMBER : BLUE;
    if (focus === 'overview') {
      // ruler from the trailer middle to the spot middle, a tick every 10 ft (3 m metric)
      const d = Math.hypot(G.mid[0], G.mid[1]), step = imperial ? 3.048 : 3;
      g += `<line x1="${f1(m[0])}" y1="${f1(m[1])}" x2="${f1(sc[0])}" y2="${f1(sc[1])}" stroke="#dfe5ea" stroke-width="2"/>`;
      if (d > 0.5) {
        const ux = (sc[0] - m[0]) / (d * c.s), uy = (sc[1] - m[1]) / (d * c.s);
        for (let t = step; t < d - 0.4; t += step) { const x = m[0] + ux * t * c.s, y = m[1] + uy * t * c.s; g += `<line x1="${f1(x - uy * 7)}" y1="${f1(y + ux * 7)}" x2="${f1(x + uy * 7)}" y2="${f1(y - ux * 7)}" stroke="#dfe5ea" stroke-width="2"/>`; }
        const mx = (m[0] + sc[0]) / 2, my = (m[1] + sc[1]) / 2;
        g += `<rect x="${f1(mx - 34)}" y="${f1(my - 17)}" width="68" height="34" rx="7" fill="#0b1117" opacity=".92"/><text x="${f1(mx)}" y="${f1(my + 7)}" text-anchor="middle" fill="#f2f5f7" font-size="20" font-weight="800">${len(d)}</text>`;
      }
    } else {
      g += `<line x1="${f1(m[0])}" y1="${f1(m[1])}" x2="${f1(sc[0])}" y2="${f1(sc[1])}" stroke="${col}" stroke-width="3" stroke-dasharray="6 6"/>`;
    }
    g += `<circle cx="${f1(m[0])}" cy="${f1(m[1])}" r="7" fill="${col}" stroke="#0b1117" stroke-width="2"/><circle cx="${f1(sc[0])}" cy="${f1(sc[1])}" r="7" fill="none" stroke="${GREEN}" stroke-width="3"/>`;
    if (focus === 'rear' && G.toEnd != null) {
      // distance still to go from the trailer's back to the end of the spot
      const rm = X(G.rearMid), endY = X([-SPOT_L / 2, G.rearMid[1]]);
      const near = Math.abs(G.toEnd) < 0.5, t = G.toEnd < 0 ? `${len(G.toEnd)} past the end` : near ? 'At the end' : `${len(G.toEnd)} to the end`;
      g += `<line x1="${f1(rm[0])}" y1="${f1(rm[1])}" x2="${f1(rm[0])}" y2="${f1(endY[1])}" stroke="${near ? GREEN : AMBER}" stroke-width="3"/>`;
      g += `<text x="${vw - 16}" y="${vh - 16}" text-anchor="end" fill="${near ? GREEN : G.toEnd < 0 ? '#ff5a52' : AMBER}" font-size="18" font-weight="800">${t}</text>`;
    }
    if (focus === 'plan' && G.others.length) g += `<text x="16" y="${vh - 16}" fill="#7f8b97" font-size="14" font-weight="600">Wrong spot? Tap the one the game wants.</text>`;
    if (focus === 'overview' && !p.calibrated) g += `<text x="16" y="${vh - 16}" fill="#7f8b97" font-size="13" font-weight="600">Learns the game's exact spot from your first delivery</text>`;
    if (focus === 'plan-near' && G.gapL != null) {
      const okL = G.gapL > 0.15, okR = G.gapR > 0.15;
      g += `<text x="16" y="${vh - 16}" fill="${okL ? GREEN : '#ff5a52'}" font-size="18" font-weight="800">◀ ${len(Math.max(0, G.gapL))}</text>`;
      g += `<text x="${vw - 16}" y="${vh - 16}" text-anchor="end" fill="${okR ? GREEN : '#ff5a52'}" font-size="18" font-weight="800">${len(Math.max(0, G.gapR))} ▶</text>`;
    }
    return `<svg viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="xMidYMid meet">${DEFS}${g}</svg>`;
  }

  // ---- layout
  el.innerHTML = `<div class="pk">
    <div class="live"><div class="views"></div>
      <div class="pk-bar">
        <div class="st"><small>To the spot</small><b class="r-d"></b></div>
        <div class="st"><small>Angle</small><b class="r-a"></b></div>
        <div class="st"><small>Side to side</small><b class="r-l"></b></div>
        <div class="st"><small>Truck–trailer bend</small><b class="r-b"></b></div>
        <button class="pk-back">Back to map</button>
      </div></div>
    <div class="done" style="display:none"><span class="ck"><svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg></span><b>Delivered</b><div class="hint">Back to navigation…</div></div>
  </div>`;
  const q = (c) => el.querySelector(c);
  el.addEventListener('pointerdown', (e) => { // tap a spot to make it the target (on touch-down: the picture redraws several times a second)
    const t = e.target.closest && e.target.closest('[data-i]'); if (!t) return;
    fetch('/api/park/spot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ i: Number(t.dataset.i) }) });
    frame = null; for (const k of Object.keys(cams)) delete cams[k];
  });
  q('.pk-back').onclick = () => { fetch('/api/park/close', { method: 'POST' }); el.classList.add('hidden'); };
  const set = (c, text, klass) => { const n = q(c); n.textContent = text; n.className = c.slice(1) + ' ' + klass; };

  function layout(m) {
    const v = q('.views');
    v.className = `views ${m} swap`;
    v.innerHTML = m === 'far'
      ? `<div class="pn p-over"><h4>Overhead overview</h4><div class="sv"></div></div><div class="pn p-rear"><h4>Rear approach</h4><div class="sv"></div></div><div class="pn p-plan"><h4>Spot plan</h4><div class="sv"></div></div>`
      : `<div class="pn p-rear"><h4>Rear end</h4><div class="sv"></div></div><div class="pn p-plan"><h4>Spot plan</h4><div class="sv"></div></div>`;
    for (const k of Object.keys(cams)) delete cams[k];
    setTimeout(() => v.classList.remove('swap'), 400);
  }
  const box = (sel) => { const n = q(sel); const r = n ? n.getBoundingClientRect() : { width: 0, height: 0 }; return [Math.max(200, Math.round(r.width)), Math.max(160, Math.round(r.height))]; };

  function render(p) {
    q('.live').style.display = p.done ? 'none' : 'flex';
    q('.done').style.display = p.done ? '' : 'none';
    if (p.done) { mode = null; return; }
    const G = geom(p);
    const d = Math.hypot(G.mid[0], G.mid[1]);
    const m = mode === 'near' ? (d > NEAR_OUT ? 'far' : 'near') : (d < NEAR_IN ? 'near' : 'far');
    if (m !== mode) { mode = m; layout(m); }
    // what each view keeps in frame (spot space [along, across])
    const spotBox = [[SPOT_L / 2, -SPOT_W / 2], [-SPOT_L / 2, SPOT_W / 2]];
    const truckBox = [G.truckAt(W900.front, -1.4), G.truckAt(W900.front, 1.4), G.truckAt(W900.rear, 0)];
    const rearBox = [G.rearMid, G.corners[2], G.corners[3], G.trailerAt(G.tf - G.tr.len + 5, 0), [-SPOT_L / 2 - 1, -SPOT_W / 2], [-SPOT_L / 2 - 1, SPOT_W / 2]];
    if (m === 'far') {
      const [ow, oh] = box('.p-over'), [rw, rh] = box('.p-rear'), [pw, ph] = box('.p-plan');
      q('.p-over .sv').innerHTML = scene('over', p, G, ow, oh, [...spotBox, ...G.corners, ...truckBox], 'overview');
      q('.p-rear .sv').innerHTML = scene('rearF', p, G, rw, rh, rearBox, 'rear');
      q('.p-plan .sv').innerHTML = scene('planF', p, G, pw, ph, [...spotBox, ...G.corners, ...truckBox, ...G.others.map((o) => o.c)], 'plan');
    } else {
      const [rw, rh] = box('.p-rear'), [pw, ph] = box('.p-plan');
      q('.p-rear .sv').innerHTML = scene('rearN', p, G, rw, rh, rearBox, 'rear');
      q('.p-plan .sv').innerHTML = scene('planN', p, G, pw, ph, [...spotBox, ...G.corners], 'plan-near');
    }
    set('.r-d', len(p.dist), cls(p.dist, 2, 6));
    set('.r-a', p.angle == null ? '—' : Math.abs(p.angle) < 1 ? 'Straight' : `${Math.abs(p.angle).toFixed(0)}° ${p.angle > 0 ? 'right' : 'left'}`, cls(p.angle, 3, 10));
    set('.r-l', p.lateral == null ? '—' : Math.abs(p.lateral) < 0.15 ? 'Centered' : `${len(p.lateral)} ${p.lateral > 0 ? 'right' : 'left'}`, cls(p.lateral, 0.4, 1.2));
    set('.r-b', Math.abs(G.bend) < 1 ? 'Straight' : `${Math.abs(G.bend).toFixed(0)}°`, Math.abs(G.bend) < 15 ? 'p-good' : Math.abs(G.bend) < 35 ? 'p-warn' : 'p-bad');
  }

  window.Park = {
    update(p, o = {}) {
      imperial = o.imperial !== false; if (o.paint) paint = o.paint;
      if (!p) { el.classList.add('hidden'); mode = null; frame = null; return; }
      const wasHidden = el.classList.contains('hidden');
      el.classList.remove('hidden');
      if (wasHidden) mode = null;
      render(p);
    },
  };
})();
