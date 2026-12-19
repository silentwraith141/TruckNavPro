// Hitch assist overlay: pops up over the map when you back up to a trailer, closes when you're hooked up.
// Usage: Hitch.update(state.hitch, { imperial: true|false, paint: '#rrggbb' })
// Far away it shows three views (overhead overview, side approach, coupling plan); close in it switches to two close-ups.
// All drawings are our own vector art (web/w900.js for the truck).
(function () {
  const css = `
#hitch { position: fixed; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center; background: rgba(4,7,10,.6);
  backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px); font-family: inherit; }
#hitch.hidden { display: none; }
#hitch .hc { width: min(96vw, 1040px); max-height: calc(100vh - 16px); background: #0b1117; color: #e6ebf0; border-radius: 24px; padding: 14px;
  box-shadow: 0 24px 70px rgba(0,0,0,.6); border: 1px solid rgba(255,255,255,.07); display: flex; flex-direction: column; height: min(calc(100vh - 16px), 700px); box-sizing: border-box; }
#hitch .live { display: flex; flex-direction: column; flex: 1; min-height: 0; }
#hitch .views { display: grid; gap: 12px; flex: 1; min-height: 0; }
#hitch .views.far { grid-template-columns: 0.34fr 0.66fr; grid-template-rows: 1fr 1fr; }
#hitch .views.far .p-over { grid-row: span 2; }
#hitch .views.near { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr; }
#hitch .views.swap { animation: hx-fade .35s ease; }
@keyframes hx-fade { from { opacity: 0; transform: scale(.985); } to { opacity: 1; transform: none; } }
#hitch .pn { position: relative; background: #111a23; border-radius: 16px; overflow: hidden; min-height: 0; }
#hitch .pn h4 { position: absolute; left: 16px; top: 12px; margin: 0; font-size: 17px; font-weight: 700; color: #d4dae1; z-index: 1; }
#hitch .pn svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
#hitch .hx-bar { display: flex; align-items: stretch; gap: 10px; margin-top: 12px; flex: none; }
#hitch .hx-bar .st { flex: 1; background: #111a23; border-radius: 14px; padding: 8px 12px; min-width: 0; }
#hitch .hx-bar small { display: block; color: #7f8b97; font-size: 12px; text-transform: uppercase; letter-spacing: .05em; }
#hitch .hx-bar b { font-size: 21px; font-variant-numeric: tabular-nums; white-space: nowrap; }
#hitch b.h-good { color: #34d17a; } #hitch b.h-warn { color: #f5b13d; } #hitch b.h-bad { color: #ff5a52; }
#hitch .hx-back { width: auto; height: auto; display: block; border: 1px solid rgba(245,177,61,.35); background: #16222c; color: #f1c27a; border-radius: 14px; padding: 0 22px; font-size: 18px; font-weight: 600; font-family: inherit; }
#hitch .hooked { text-align: center; padding: 40px 0 28px; margin: auto; }
#hitch .hooked .ck { width: 96px; height: 96px; border-radius: 50%; background: #1fae5b; display: inline-flex; align-items: center; justify-content: center; }
#hitch .hooked b { display: block; font-size: 30px; margin-top: 14px; }
#hitch .hint { text-align: center; color: #7f8b97; font-size: 14px; margin-top: 10px; }`;
  const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);
  const el = document.createElement('div'); el.id = 'hitch'; el.className = 'hidden'; document.body.appendChild(el);

  let imperial = true, paint = null, mode = null;
  const CYAN = '#4cc3ff', AMBER = '#f5b13d';
  const NEAR_IN = 5.5, NEAR_OUT = 7.0; // metres from fifth wheel to kingpin where the layout swaps (with a little hysteresis)
  const small = (m) => {
    const a = Math.abs(m);
    if (imperial) { const inch = a * 39.37; return inch < 24 ? `${Math.round(inch)} in` : `${(a * 3.28084).toFixed(a < 3 ? 1 : 0)} ft`; }
    return a < 1 ? `${Math.round(a * 100)} cm` : `${a.toFixed(a < 10 ? 1 : 0)} m`;
  };
  const tol = { lat: 0.12, ang: 4, h: 0.12 };
  const cls = (v, ok, warn) => (Math.abs(v) <= ok ? 'h-good' : Math.abs(v) <= warn ? 'h-warn' : 'h-bad');
  const f1 = (v) => v.toFixed(1);

  // eased camera per view so zooming and panning glide instead of jumping
  const cams = {};
  function ease(key, t) {
    const c = cams[key];
    if (!c) { cams[key] = { ...t }; return cams[key]; }
    for (const k of Object.keys(t)) c[k] += (t[k] - c[k]) * (k === 's' && t.s < c.s ? 0.45 : 0.22);
    return c;
  }

  // ---- shared geometry. Truck space: fwd (m, forward from the fifth wheel lock), lat (m, to the right).
  // h.back: kingpin distance behind the lock; h.lateral: + right; h.angle: degrees, + = trailer turned left.
  function rig(h) {
    const a = (h.angle * Math.PI) / 180;
    const K = [-h.back, h.lateral];
    const u = [Math.cos(a), -Math.sin(a)], r = [Math.sin(a), Math.cos(a)];        // trailer front / right in truck space
    const T = (along, side) => [K[0] + u[0] * along + r[0] * side, K[1] + u[1] * along + r[1] * side];
    return { K, T };
  }
  const TR = { front: 0.9, len: 16.15, half: 1.3 };


  // ---- hardware drawings (truck space for the fifth wheel, trailer space for the kingpin)
  function fifthWheelTop(X, s) {
    const P = (pts) => pts.map((q) => X(q).map(f1).join(',')).join(' ');
    const R = 0.62, mouth = Math.PI - Math.asin(0.22 / R);
    const rim = []; for (let i = 0; i <= 40; i++) { const t = mouth - (2 * mouth * i) / 40; rim.push([R * Math.cos(t), R * Math.sin(t)]); }
    const plate = [...rim, [-0.12, -0.06], [-0.07, -0.05], [-0.07, 0.05], [-0.12, 0.06]];
    const w = Math.max(1, s * 0.02);
    let g = '';
    // mounting brackets and pivot pins either side
    for (const sd of [1, -1]) {
      g += `<polygon points="${P([[0.22, sd * 0.6], [0.22, sd * 0.78], [-0.22, sd * 0.78], [-0.22, sd * 0.6]])}" fill="#3d434a" stroke="#22262a" stroke-width="${w}"/>`;
      const c = X([0, sd * 0.69]); g += `<circle cx="${f1(c[0])}" cy="${f1(c[1])}" r="${f1(Math.max(2, 0.06 * s))}" fill="url(#hx-pin)" stroke="#22262a" stroke-width="${w}"/>`;
    }
    // top plate with the slot cut in, ramps either side of the mouth
    g += `<polygon points="${P(plate)}" fill="url(#hx-fw)" stroke="#2a2f34" stroke-width="${Math.max(1.2, s * 0.03)}" stroke-linejoin="round"/>`;
    for (const sd of [1, -1]) g += `<polygon points="${P([[-0.3, sd * 0.24], [-0.6, sd * 0.24], [-0.6, sd * 0.42], [-0.34, sd * 0.5]])}" fill="url(#hx-ramp)" stroke="#2a2f34" stroke-width="${w}"/>`;
    // grease grooves
    for (const rr of [0.48, 0.34]) { const arc = []; for (let i = 0; i <= 24; i++) { const t = 2.45 - (4.9 * i) / 24; arc.push([rr * Math.cos(t), rr * Math.sin(t)]); } g += `<polyline points="${P(arc)}" fill="none" stroke="rgba(0,0,0,.28)" stroke-width="${w}"/>`; }
    // lock jaws closing round the throat
    g += `<polygon points="${P([[0.13, -0.11], [0.13, 0.11], [-0.04, 0.12], [-0.08, 0.05], [-0.08, -0.05], [-0.04, -0.12]])}" fill="url(#hx-jaw)" stroke="#2a2f34" stroke-width="${w}"/>`;
    const th = X([0, 0]); g += `<circle cx="${f1(th[0])}" cy="${f1(th[1])}" r="${f1(Math.max(3, 0.055 * s))}" fill="#15181b"/>`;
    g += `<circle cx="${f1(th[0])}" cy="${f1(th[1])}" r="${f1(Math.max(4, 0.07 * s))}" fill="none" stroke="${CYAN}" stroke-width="2.5"/>`;   // lock centre cue
    return g;
  }
  function kingpinTop(T, X, s) {
    const P = (pts) => pts.map((q) => X(q).map(f1).join(',')).join(' ');
    let g = '';
    // upper coupler (bolster) plate under the trailer nose
    g += `<polygon points="${P([T(0.75, -1.2), T(0.75, 1.2), T(-1.1, 1.2), T(-1.1, -1.2)])}" fill="rgba(48,54,60,.55)" stroke="rgba(160,168,176,.5)" stroke-width="1.5"/>`;
    const k = X(T(0, 0)), sh = X(T(-0.04, 0.04));
    const rc = Math.max(8, 0.1 * s), rp = Math.max(5, 0.055 * s);
    g += `<circle cx="${f1(sh[0])}" cy="${f1(sh[1])}" r="${f1(rc)}" fill="rgba(0,0,0,.45)"/>`;               // shadow
    g += `<circle cx="${f1(k[0])}" cy="${f1(k[1])}" r="${f1(rc)}" fill="url(#hx-collar)" stroke="#2a2f34" stroke-width="1.5"/>`;   // collar
    g += `<circle cx="${f1(k[0])}" cy="${f1(k[1])}" r="${f1(rp)}" fill="url(#hx-pin)" stroke="#4a5058" stroke-width="1"/>`;         // pin
    g += `<circle cx="${f1(k[0])}" cy="${f1(k[1])}" r="${f1(rc + 4)}" fill="none" stroke="${AMBER}" stroke-width="2.5"/>`;          // cue ring
    return g;
  }

  // ---- top-down scene
  function trailerTop(T, X, s) {
    const box = [T(TR.front, -TR.half), T(TR.front, TR.half), T(TR.front - TR.len, TR.half), T(TR.front - TR.len, -TR.half)];
    const P = (pts) => pts.map((q) => X(q).map(f1).join(',')).join(' ');
    let g = `<polygon points="${P(box)}" fill="url(#hx-roof)" stroke="#9aa2ab" stroke-width="${Math.max(1, s * 0.04)}" stroke-linejoin="round"/>`;
    // roof bows and the front bulkhead / rear frame
    for (let a = TR.front - 1.25; a > TR.front - TR.len + 0.4; a -= 1.25) g += `<polyline points="${P([T(a, -TR.half + 0.05), T(a, TR.half - 0.05)])}" stroke="rgba(0,0,0,.22)" stroke-width="${Math.max(1, s * 0.03)}"/>`;
    g += `<polygon points="${P([T(TR.front, -TR.half), T(TR.front, TR.half), T(TR.front - 0.22, TR.half), T(TR.front - 0.22, -TR.half)])}" fill="#b4bbc3"/>`;
    g += `<polygon points="${P([T(TR.front - TR.len + 0.2, -TR.half), T(TR.front - TR.len + 0.2, TR.half), T(TR.front - TR.len, TR.half), T(TR.front - TR.len, -TR.half)])}" fill="#7d858e"/>`;
    return g;
  }
  function topScene(key, h, vw, vh, focus) {
    const { K, T } = rig(h);
    // what to fit: [fwd, lat] points
    let pts;
    if (focus === 'near') pts = [[2.4, -1.5], [2.4, 1.5], [-1.8, -1.5], [-1.8, 1.5], K, T(-3.2, -TR.half), T(-3.2, TR.half), T(TR.front, 0)];
    else pts = [[W900.front, -1.45], [W900.front, 1.45], [W900.rear, 0], K, T(-4, -TR.half), T(-4, TR.half)];
    const f0 = Math.min(...pts.map((p) => p[0])), f1_ = Math.max(...pts.map((p) => p[0]));
    const l0 = Math.min(...pts.map((p) => p[1])), l1 = Math.max(...pts.map((p) => p[1]));
    const pad = focus === 'near' ? 0.6 : 1.4, top = 46;
    const sT = Math.min(vw / (l1 - l0 + pad * 2), (vh - top - 10) / (f1_ - f0 + pad * 2));
    const c = ease(key, { s: sT, fc: (f0 + f1_) / 2, lc: (l0 + l1) / 2 });
    const X = (q) => [vw / 2 + (q[1] - c.lc) * c.s, top + (vh - top) / 2 - (q[0] - c.fc) * c.s];
    let g = '';
    g += W900.top((fw, lt) => X([fw, lt]), c.s, { paint });
    // the trailer turns see-through once its nose is over the truck, so the fifth wheel stays visible underneath
    const over = h.back < W900.front - 1;
    g += `<g opacity="${over ? 0.55 : 1}">${trailerTop(T, X, c.s)}</g>`;
    const fw = X([0, 0]), kp = X(K);
    // realistic fifth wheel and kingpin, drawn above the see-through trailer so you can always line them up
    g += fifthWheelTop(X, c.s);
    g += kingpinTop(T, X, c.s);
    if (focus === 'overview') {
      // ruler from the fifth wheel to the kingpin, a tick every 10 ft (3 m metric), distance in the middle
      const d = Math.hypot(K[0], K[1]), step = imperial ? 3.048 : 3;
      g += `<line x1="${f1(fw[0])}" y1="${f1(fw[1])}" x2="${f1(kp[0])}" y2="${f1(kp[1])}" stroke="#dfe5ea" stroke-width="2"/>`;
      if (d > 0.5) {
        const ux = (kp[0] - fw[0]) / (d * c.s), uy = (kp[1] - fw[1]) / (d * c.s);
        for (let t = step; t < d - 0.4; t += step) { const x = fw[0] + ux * t * c.s, y = fw[1] + uy * t * c.s; g += `<line x1="${f1(x - uy * 7)}" y1="${f1(y + ux * 7)}" x2="${f1(x + uy * 7)}" y2="${f1(y - ux * 7)}" stroke="#dfe5ea" stroke-width="2"/>`; }
        const mx = (fw[0] + kp[0]) / 2, my = (fw[1] + kp[1]) / 2, txt = small(d);
        g += `<rect x="${f1(mx - 34)}" y="${f1(my - 17)}" width="68" height="34" rx="7" fill="#0b1117" opacity=".92"/><text x="${f1(mx)}" y="${f1(my + 7)}" text-anchor="middle" fill="#f2f5f7" font-size="20" font-weight="800">${txt}</text>`;
      }
    } else {
      // dashed path the kingpin should follow straight into the lock
      g += `<line x1="${f1(fw[0])}" y1="${f1(fw[1])}" x2="${f1(fw[0])}" y2="${vh}" stroke="rgba(76,195,255,.35)" stroke-width="2" stroke-dasharray="6 7"/>`;
    }
    if (focus !== 'near') { // zoomed out the hardware is tiny, so mark both with dots
      g += `<circle cx="${f1(fw[0])}" cy="${f1(fw[1])}" r="6" fill="${CYAN}" stroke="#0b1117" stroke-width="2"/><circle cx="${f1(fw[0])}" cy="${f1(fw[1])}" r="13" fill="${CYAN}" opacity=".18"/>`;
      g += `<circle cx="${f1(kp[0])}" cy="${f1(kp[1])}" r="6" fill="${AMBER}" stroke="#0b1117" stroke-width="2"/>`;
    }
    if (focus === 'near') {
      const lat = h.lateral, txt = Math.abs(lat) <= tol.lat ? 'Lined up' : `${small(lat)} ${lat > 0 ? 'right' : 'left'}`;
      g += `<text x="${vw - 16}" y="${vh - 16}" text-anchor="end" fill="${Math.abs(lat) <= tol.lat ? '#34d17a' : AMBER}" font-size="18" font-weight="800">${txt}</text>`;
    }
    return `<svg viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="xMidYMid meet">${DEFS}${g}</svg>`;
  }

  // ---- side scene: truck faces left, trailer on the right (fwd grows to the left)
  function sideScene(key, h, vw, vh, focus) {
    const floor = 1.27 + h.height;                 // trailer plate underside, from the fifth wheel plate top and the height difference
    const kx = -h.back;                            // kingpin along the truck
    const x0 = focus === 'near' ? 1.9 : W900.front + 0.6;          // leftmost fwd shown
    const x1 = focus === 'near' ? kx - 2.6 : kx - 7;              // rightmost
    const u0 = 0, u1 = focus === 'near' ? 2.9 : 4.4, top = 44;
    const sT = Math.min(vw / (x0 - x1), (vh - top - 14) / (u1 - u0));
    const c = ease(key, { s: sT, xc: (x0 + x1) / 2 });
    const groundY = vh - 16;
    const X = (fw, up) => [vw / 2 - (fw - c.xc) * c.s, groundY - up * c.s];
    let g = `<line x1="0" y1="${groundY}" x2="${vw}" y2="${groundY}" stroke="rgba(255,255,255,.08)" stroke-width="2"/>`;
    g += W900.side(X, c.s, { paint, id: key });
    // trailer, side on: van box from 0.9 m ahead of the kingpin, landing gear, upper coupler plate
    const front = kx + TR.front, rear = kx + TR.front - TR.len;
    const P = (pts) => pts.map((q) => X(q[0], q[1]).map(f1).join(',')).join(' ');
    const overS = h.back < W900.front - 1;
    g += `<g opacity="${overS ? 0.6 : 1}">`;
    g += `<polygon points="${P([[front, floor + 0.08], [rear, floor + 0.08], [rear, 4.1], [front, 4.1]])}" fill="url(#hx-van)" stroke="#8c949d" stroke-width="${Math.max(1, c.s * 0.03)}"/>`;
    for (let a = front - 1.2; a > rear + 0.3; a -= 1.2) g += `<polyline points="${P([[a, floor + 0.2], [a, 4.0]])}" stroke="rgba(0,0,0,.16)" stroke-width="${Math.max(1, c.s * 0.025)}"/>`;
    g += `<polygon points="${P([[front, floor], [rear, floor], [rear, floor + 0.12], [front, floor + 0.12]])}" fill="#59616a"/>`;
    g += '</g>';
    const lg = kx - 2.4; // landing gear legs and sand shoes
    const footUp = Math.max(0, floor - 1.27 + 0.05);
    g += `<polygon points="${P([[lg + 0.12, floor], [lg - 0.12, floor], [lg - 0.08, footUp + 0.08], [lg + 0.08, footUp + 0.08]])}" fill="#4a5158"/>`;
    g += `<polygon points="${P([[lg + 0.28, footUp + 0.08], [lg - 0.28, footUp + 0.08], [lg - 0.28, footUp], [lg + 0.28, footUp]])}" fill="#3a4046"/>`;
    g += `<polyline points="${P([[lg, floor - 0.35], [lg + 0.9, floor - 0.02]])}" stroke="#4a5158" stroke-width="${Math.max(1.5, c.s * 0.05)}"/>`;
    // rear tandem when it fits
    for (const a of [rear + 1.3, rear + 2.55]) { const w = X(a, 0.52); g += `<circle cx="${f1(w[0])}" cy="${f1(w[1])}" r="${f1(0.52 * c.s)}" fill="#16181b"/><circle cx="${f1(w[0])}" cy="${f1(w[1])}" r="${f1(0.26 * c.s)}" fill="#7d858e"/>`; }
    const fwp = X(0, 1.27), kp = X(kx, floor);
    { const a = X(-0.66, 1.27), b = X(0.62, 1.17); g += `<rect x="${f1(Math.min(a[0], b[0]))}" y="${f1(a[1])}" width="${f1(Math.abs(b[0] - a[0]))}" height="${f1(b[1] - a[1])}" fill="none" stroke="rgba(76,195,255,.75)" stroke-width="2"/>`; }
    { const pw = Math.max(5, 0.07 * c.s), ph = Math.max(6, 0.09 * c.s), cw = Math.max(9, 0.16 * c.s), chh = Math.max(3, 0.025 * c.s);
      g += `<rect x="${f1(kp[0] - cw / 2)}" y="${f1(kp[1])}" width="${f1(cw)}" height="${f1(chh)}" fill="url(#hx-collar)" stroke="#2a2f34" stroke-width="1"/>`;
      g += `<rect x="${f1(kp[0] - pw / 2)}" y="${f1(kp[1] + chh)}" width="${f1(pw)}" height="${f1(ph)}" rx="${f1(pw * 0.25)}" fill="url(#hx-pinside)" stroke="${AMBER}" stroke-width="1.5"/>`; }
    g += `<line x1="${f1(fwp[0])}" y1="${f1(fwp[1])}" x2="${f1(fwp[0])}" y2="${f1(fwp[1] - 2.2 * c.s)}" stroke="rgba(76,195,255,.3)" stroke-width="2" stroke-dasharray="5 6"/>`;
    g += `<circle cx="${f1(fwp[0])}" cy="${f1(fwp[1])}" r="${focus === 'near' ? 8 : 5}" fill="${CYAN}" stroke="#0b1117" stroke-width="2"/>`;
    if (focus !== 'near') g += `<circle cx="${f1(kp[0])}" cy="${f1(kp[1])}" r="5" fill="${AMBER}" stroke="#0b1117" stroke-width="2"/>`;
    if (focus === 'near') {
      const hh = h.height, ok = Math.abs(hh) <= tol.h;
      g += `<text x="${vw - 16}" y="${vh - 26}" text-anchor="end" fill="${ok ? '#34d17a' : AMBER}" font-size="18" font-weight="800">${ok ? 'Height OK' : `Trailer ${small(hh)} ${hh > 0 ? 'high' : 'low'}`}</text>`;
    }
    return `<svg viewBox="0 0 ${vw} ${vh}" preserveAspectRatio="xMidYMid meet">${DEFS}${g}</svg>`;
  }

  const DEFS = `<defs>
    <linearGradient id="hx-roof" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6c737b"/><stop offset=".5" stop-color="#9ca3ab"/><stop offset="1" stop-color="#666d75"/></linearGradient>
    <linearGradient id="hx-van" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a3aab2"/><stop offset=".6" stop-color="#7c838b"/><stop offset="1" stop-color="#5c636a"/></linearGradient>
    <radialGradient id="hx-fw" cx="42%" cy="38%" r="75%"><stop offset="0" stop-color="#b9bfc6"/><stop offset=".55" stop-color="#7f868e"/><stop offset="1" stop-color="#4d535a"/></radialGradient>
    <linearGradient id="hx-ramp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8c939b"/><stop offset="1" stop-color="#4e545b"/></linearGradient>
    <linearGradient id="hx-jaw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9aa1a8"/><stop offset="1" stop-color="#555b62"/></linearGradient>
    <radialGradient id="hx-collar" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#9ea5ad"/><stop offset="1" stop-color="#4a5057"/></radialGradient>
    <radialGradient id="hx-pin" cx="38%" cy="32%" r="70%"><stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#c9ced4"/><stop offset="1" stop-color="#6b7178"/></radialGradient>
    <linearGradient id="hx-pinside" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6b7178"/><stop offset=".4" stop-color="#eef1f4"/><stop offset="1" stop-color="#5d636a"/></linearGradient></defs>`;

  // ---- layout
  el.innerHTML = `<div class="hc">
    <div class="live"><div class="views"></div>
      <div class="hx-bar">
        <div class="st"><small>Kingpin</small><b class="r-d"></b></div>
        <div class="st"><small>Side to side</small><b class="r-lat"></b></div>
        <div class="st"><small>Trailer angle</small><b class="r-ang"></b></div>
        <div class="st"><small>Height</small><b class="r-h"></b></div>
        <button class="hx-back">Back to map</button>
      </div></div>
    <div class="hooked" style="display:none"><span class="ck"><svg viewBox="0 0 24 24" width="56" height="56"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span><b>Hooked up</b><div class="hint">Back to navigation…</div></div>
  </div>`;
  const q = (c) => el.querySelector(c);
  q(".hx-back").onclick = () => { fetch('/api/hitch/close', { method: 'POST' }); el.classList.add('hidden'); };
  const set = (c, text, klass) => { const n = q(c); n.textContent = text; n.className = c.slice(1) + ' ' + klass; };

  function layout(m) {
    const v = q('.views');
    v.className = `views ${m} swap`;
    v.innerHTML = m === 'far'
      ? `<div class="pn p-over"><h4>Overhead overview</h4><div class="sv"></div></div><div class="pn p-side"><h4>Side approach</h4><div class="sv"></div></div><div class="pn p-plan"><h4>Coupling plan</h4><div class="sv"></div></div>`
      : `<div class="pn p-side"><h4>Side approach</h4><div class="sv"></div></div><div class="pn p-plan"><h4>Coupling plan</h4><div class="sv"></div></div>`;
    for (const k of Object.keys(cams)) delete cams[k];
    setTimeout(() => v.classList.remove('swap'), 400);
  }
  const box = (sel) => { const n = q(sel); const r = n ? n.getBoundingClientRect() : { width: 0, height: 0 }; return [Math.max(200, Math.round(r.width)), Math.max(160, Math.round(r.height))]; };

  function render(h) {
    q('.live').style.display = h.hooked ? 'none' : 'flex';
    q('.hooked').style.display = h.hooked ? '' : 'none';
    if (h.hooked) { mode = null; return; }
    const d = Math.hypot(h.lateral, Math.max(0, h.back));
    const m = mode === 'near' ? (d > NEAR_OUT ? 'far' : 'near') : (d < NEAR_IN ? 'near' : 'far');
    if (m !== mode) { mode = m; layout(m); }
    if (m === 'far') {
      const [ow, oh] = box('.p-over'), [sw2, sh] = box('.p-side'), [pw, ph] = box('.p-plan');
      q('.p-over .sv').innerHTML = topScene('over', h, ow, oh, 'overview');
      q('.p-side .sv').innerHTML = sideScene('sideF', h, sw2, sh, 'far');
      q('.p-plan .sv').innerHTML = topScene('planF', h, pw, ph, 'plan');
    } else {
      const [sw2, sh] = box('.p-side'), [pw, ph] = box('.p-plan');
      q('.p-side .sv').innerHTML = sideScene('sideN', h, sw2, sh, 'near');
      q('.p-plan .sv').innerHTML = topScene('planN', h, pw, ph, 'near');
    }
    set('.r-d', small(Math.max(0, h.back)), cls(Math.max(0, h.back), 0.15, 3));
    set('.r-lat', Math.abs(h.lateral) <= tol.lat ? 'Centered' : `${small(h.lateral)} ${h.lateral > 0 ? 'right' : 'left'}`, cls(h.lateral, tol.lat, 0.35));
    set('.r-ang', Math.abs(h.angle) < 1 ? 'Straight' : `${Math.round(Math.abs(h.angle))}° ${h.angle > 0 ? 'left' : 'right'}`, cls(h.angle, tol.ang, 12));
    set('.r-h', Math.abs(h.height) <= tol.h ? 'OK' : `${small(h.height)} ${h.height > 0 ? 'high' : 'low'}`, cls(h.height, tol.h, 0.25));
  }

  window.Hitch = {
    update(h, opts = {}) {
      if (opts.imperial != null) imperial = opts.imperial;
      if (opts.paint) paint = opts.paint;
      if (!h) { el.classList.add('hidden'); mode = null; return; }
      const wasHidden = el.classList.contains('hidden');
      el.classList.remove('hidden');
      if (wasHidden) mode = null; // fresh layout each time it opens
      render(h);
    },
  };
})();
