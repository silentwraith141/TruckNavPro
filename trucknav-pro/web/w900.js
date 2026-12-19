/* Kenworth W900-style tractor (raised sleeper), drawn in SVG from measured real-world proportions.
   Truck space in metres: fwd = forward from the fifth wheel (centre of the drive tandem), lat = to the right, up = from the ground.
   Key sizes: bumper 8.13 m ahead of the fifth wheel, frame ends 1.69 m behind it (9.8 m overall); steer axle 7.3 m ahead
   (0.8 m behind the bumper); drive axles at +0.76 / -0.67; tires 1.05 m across; hood 2.0 m from windshield to grille,
   hood top 2.2 m, cab roof 2.8 m, sleeper roof 3.5 m, stacks 4.35 m; 2.6 m across the fenders, sleeper 2.56 m wide.
   W900.top(map, px, {paint}) and W900.side(map, px, {paint, id}) return SVG; map turns truck space into screen pixels,
   px = pixels per metre. */
(() => {
  const CHROME = '#d5dbe2', CHROME_D = '#8d969f', TIRE = '#141619', GLASS = '#1d2a38', FRAME = '#262a2f';
  const DEF_PAINT = '#b3121b';
  const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); const ch = (v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))); return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join(''); };
  const paintOf = (o) => (/^#[0-9a-f]{6}$/i.test(o.paint || '') ? o.paint : DEF_PAINT);

  // rounded rectangle a0..a1 x b0..b1 with corner radius r, as [a, b] points
  function rr(a0, a1, b0, b1, r = 0) {
    r = Math.min(r, (a1 - a0) / 2, (b1 - b0) / 2);
    if (r <= 0.001) return [[a1, b0], [a1, b1], [a0, b1], [a0, b0]];
    const pts = [], arc = (ca, cb, t0) => { for (let i = 0; i <= 4; i++) { const t = t0 + (i / 4) * (Math.PI / 2); pts.push([ca + Math.cos(t) * r, cb + Math.sin(t) * r]); } };
    arc(a1 - r, b1 - r, 0); arc(a0 + r, b1 - r, Math.PI / 2); arc(a0 + r, b0 + r, Math.PI); arc(a1 - r, b0 + r, Math.PI * 1.5);
    return pts;
  }
  const circ = (a, b, r, n = 14) => Array.from({ length: n }, (_, i) => [a + Math.cos((i / n) * Math.PI * 2) * r, b + Math.sin((i / n) * Math.PI * 2) * r]);

  function kit(map, px) {
    const P = (pts) => pts.map((q) => map(q[0], q[1]).map((v) => v.toFixed(1)).join(',')).join(' ');
    const sw = Math.max(1, px * 0.035), lw = Math.max(1, px * 0.022);
    return {
      P, sw, lw,
      poly: (pts, fill, stroke = 'none', w = sw) => `<polygon points="${P(pts)}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round"/>`,
      line: (pts, stroke, w = lw) => `<polyline points="${P(pts)}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`,
      dot: (a, b, r, fill, stroke = 'none', w = sw) => { const c = map(a, b); return `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="${(r * px).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`; },
    };
  }

  // ---------------- top view (fwd, lat)
  function top(map, px, o = {}) {
    const PAINT = paintOf(o), HI = shade(PAINT, 0.18), EDGE = shade(PAINT, -0.5), TRIM = shade(PAINT, 0.55);
    const { poly, line, lw } = kit(map, px);
    const both = (fn) => fn(1) + fn(-1);
    let g = '';
    // frame rails with cross members, drive tandem with duals, quarter fenders
    g += poly(rr(-1.69, 7.95, -0.4, 0.4, 0.04), FRAME);
    for (const f of [-1.6, -0.05, 1.4, 2.3]) g += line([[f, -0.38], [f, 0.38]], '#3a3f45', Math.max(1, px * 0.06));
    for (const ax of [0.76, -0.67]) g += both((s) => poly(rr(ax - 0.53, ax + 0.53, s > 0 ? 0.43 : -1.27, s > 0 ? 1.27 : -0.43, 0.12), TIRE)
      + line([[ax - 0.5, s * 0.85], [ax + 0.5, s * 0.85]], '#24282c', Math.max(1, px * 0.03)));
    g += both((s) => poly(rr(-1.25, 1.35, s > 0 ? 1.13 : -1.3, s > 0 ? 1.3 : -1.13, 0.08), CHROME_D));
    g += poly([[-1.69, -1.25], [-1.6, -1.25], [-1.6, 1.25], [-1.69, 1.25]], '#30353b');                 // flap hanger
    // fifth wheel with its slot
    g += poly(circ(0, 0, 0.62, 18), '#3b4148', '#626b74');
    g += poly([[0, -0.09], [0, 0.09], [-0.64, 0.2], [-0.64, -0.2]], '#1b1e22');
    // fuel tanks under the sleeper, steps/battery boxes under the cab
    g += both((s) => poly(rr(2.5, 4.45, s > 0 ? 0.78 : -1.28, s > 0 ? 1.28 : -0.78, 0.25), CHROME, CHROME_D));
    g += both((s) => poly(rr(4.95, 5.98, s > 0 ? 0.9 : -1.2, s > 0 ? 1.2 : -0.9, 0.06), CHROME_D));
    // raised sleeper: wider than the cab, rounded front corners tapering towards the cab
    g += poly(rr(2.54, 4.46, -1.28, 1.28, 0.32).map((q) => (q[0] > 4.0 ? [q[0], q[1] * (1 - (q[0] - 4.0) * 0.18)] : q)), PAINT, EDGE);
    g += poly(rr(2.75, 4.05, -1.02, 1.02, 0.25), HI);
    // cab with split windshield and chrome visor
    g += poly(rr(4.9, 6.03, -1.08, 1.08, 0.16), PAINT, EDGE);
    g += poly(rr(4.98, 5.7, -0.9, 0.9, 0.12), HI);
    g += poly(rr(5.72, 6.0, -0.98, 0.98, 0.07), GLASS) + line([[5.72, 0], [6.0, 0]], PAINT, Math.max(1, px * 0.06));
    g += poly(rr(5.95, 6.1, -1.06, 1.06, 0.04), CHROME, CHROME_D);
    // stacks just behind the cab, west coast mirrors on the doors
    g += both((s) => poly(circ(4.66, s * 1.18, 0.13), CHROME, CHROME_D));
    g += both((s) => line([[5.95, s * 1.05], [5.98, s * 1.4]], CHROME_D, Math.max(1, px * 0.05)) + poly(rr(5.88, 6.08, s > 0 ? 1.34 : -1.52, s > 0 ? 1.52 : -1.34, 0.04), CHROME, CHROME_D));
    // round air cleaners at the cowl
    g += both((s) => poly(circ(6.18, s * 0.98, 0.22), CHROME, CHROME_D));
    // front fenders (wide at the axle, tucking in at the cowl), steer tires under them
    g += both((s) => poly(rr(6.78, 7.82, s > 0 ? 0.9 : -1.2, s > 0 ? 1.2 : -0.9, 0.1), TIRE));
    g += both((s) => poly([[6.05, s * 0.5], [6.25, s * 0.93], [6.6, s * 1.2], [7.2, s * 1.3], [7.75, s * 1.28], [8.0, s * 1.18], [8.02, s * 0.75]], PAINT, EDGE));
    // hood: wider at the grille than at the cowl
    g += poly([[6.03, -0.45], [6.03, 0.45], [7.98, 0.78], [7.98, -0.78]], PAINT, EDGE);
    g += poly([[6.12, -0.28], [6.12, 0.28], [7.9, 0.5], [7.9, -0.5]], HI);
    g += line([[6.05, 0], [7.96, 0]], EDGE, lw);
    g += line([[6.1, -0.38], [7.95, -0.66]], TRIM, lw) + line([[6.1, 0.38], [7.95, 0.66]], TRIM, lw);
    // grille, bumper
    g += poly(rr(7.96, 8.05, -0.62, 0.62, 0.02), CHROME);
    g += poly(rr(8.02, 8.13, -1.3, 1.3, 0.05), CHROME, CHROME_D);
    return g;
  }

  // ---------------- side view (fwd, up); the truck faces whichever way map() puts +fwd
  function side(map, px, o = {}) {
    const PAINT = paintOf(o), id = o.id || 'w9s', EDGE = shade(PAINT, -0.55), TRIM = shade(PAINT, 0.55);
    const { P, poly, line, dot, lw } = kit(map, px);
    const sr = (f0, f1, u0, u1, r) => rr(u0, u1, f0, f1, r).map(([u, f]) => [f, u]);
    const defs = `<defs><linearGradient id="${id}-p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(PAINT, 0.3)}"/><stop offset=".45" stop-color="${PAINT}"/><stop offset="1" stop-color="${shade(PAINT, -0.45)}"/></linearGradient>
      <linearGradient id="${id}-c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef2f6"/><stop offset=".5" stop-color="#a9b1ba"/><stop offset="1" stop-color="#5f676f"/></linearGradient>
      <radialGradient id="${id}-t"><stop offset=".6" stop-color="#2a2e33"/><stop offset=".92" stop-color="#141619"/><stop offset="1" stop-color="#0c0d0f"/></radialGradient></defs>`;
    const pnt = `url(#${id}-p)`, chr = `url(#${id}-c)`, tire = `url(#${id}-t)`;
    const R = 0.525;
    const wheel = (f) => {
      let w = dot(f, R, R, tire) + dot(f, R, 0.33, chr, '#59616a') + dot(f, R, 0.14, '#9aa2ab', '#4a5158');
      for (let i = 0; i < 10; i++) { const t = (i / 10) * Math.PI * 2; w += dot(f + Math.cos(t) * 0.22, R + Math.sin(t) * 0.22, 0.022, '#4a5158'); }
      return w;
    };
    let g = defs;
    // chassis
    g += poly([[-1.69, 0.82], [7.95, 0.82], [7.95, 1.05], [-1.69, 1.05]], FRAME);
    g += poly([[-1.66, 0.18], [-1.52, 0.18], [-1.52, 0.95], [-1.66, 0.95]], pnt, EDGE);                     // mud flap
    g += poly([[-1.66, 0.18], [-1.52, 0.18], [-1.52, 0.28], [-1.66, 0.28]], chr);
    g += wheel(0.76) + wheel(-0.67);
    g += poly([[-1.3, 1.05], [-1.18, 1.2], [1.28, 1.2], [1.4, 1.05]], chr, '#59616a');                       // quarter fenders
    g += poly([[-0.5, 1.05], [-0.38, 1.17], [0.38, 1.17], [0.5, 1.05]], '#50575f');                          // fifth wheel mount
    g += poly([[-0.66, 1.17], [0.62, 1.17], [0.62, 1.27], [-0.66, 1.27]], chr, '#4a5158');                  // fifth wheel plate
    g += poly([[1.95, 1.05], [2.54, 1.05], [2.54, 1.32], [1.95, 1.32]], '#30353b');                           // deck plate / tool box
    // raised sleeper: roof rises in a curve from the cab roof
    g += poly([[2.54, 1.05], [4.46, 1.05], [4.46, 3.1], [4.38, 3.3], [4.24, 3.44], [4.08, 3.5], [2.7, 3.5], [2.54, 3.4]], pnt, EDGE);
    g += line([[2.72, 3.44], [4.05, 3.44], [4.2, 3.38]], shade(PAINT, 0.35), lw * 1.4);
    g += poly(sr(2.62, 3.5, 2.98, 3.32, 0.06), GLASS);                                                        // upper bunk window
    g += `<polygon points="${P(sr(3.12, 3.92, 1.15, 2.62, 0.12))}" fill="none" stroke="${EDGE}" stroke-width="${lw}"/>`;   // sleeper door
    g += poly(sr(3.24, 3.8, 1.98, 2.48, 0.08), GLASS);
    g += line([[2.64, 1.2], [4.36, 1.2], [4.36, 3.06], [4.18, 3.36], [2.64, 3.36], [2.64, 1.2]], TRIM);      // pinstripe
    // fuel tanks under the sleeper, chrome steps/battery box under the cab door
    g += poly(sr(2.5, 4.45, 0.25, 1.0, 0.34), chr, '#59616a');
    g += line([[2.72, 0.33], [2.72, 0.92]], '#6d757e') + line([[4.23, 0.33], [4.23, 0.92]], '#6d757e');
    g += poly([[4.95, 0.28], [5.98, 0.28], [5.98, 1.0], [4.95, 1.0]], chr, '#59616a');
    g += line([[4.98, 0.52], [5.95, 0.52]], '#6d757e') + line([[4.98, 0.76], [5.95, 0.76]], '#6d757e');
    // cab: short, with slanted windshield, door + window, chrome visor and marker lights
    g += poly([[4.9, 1.05], [6.03, 1.05], [6.03, 2.22], [5.92, 2.8], [4.9, 2.8]], pnt, EDGE);
    g += poly([[5.14, 1.94], [5.86, 1.94], [5.78, 2.68], [5.14, 2.68]], GLASS);
    g += line([[5.0, 1.12], [5.95, 1.12], [5.95, 2.72], [5.0, 2.72], [5.0, 1.12]], EDGE);                    // door
    g += line([[5.08, 1.22], [5.88, 1.22], [5.88, 1.84], [5.08, 1.84], [5.08, 1.22]], TRIM);                // door pinstripe
    g += poly([[5.55, 2.8], [6.08, 2.8], [6.12, 2.92], [5.55, 2.92]], chr, '#59616a');
    for (const f of [5.66, 5.8, 5.94]) g += dot(f, 2.95, 0.03, '#ffb340');
    // stack just behind the cab, bent back at the top
    g += poly([[4.56, 0.95], [4.76, 0.95], [4.76, 4.08], [4.7, 4.25], [4.6, 4.35], [4.5, 4.33], [4.56, 4.18]], chr, '#59616a');
    // mirror on its arms
    g += line([[5.95, 2.2], [6.18, 2.2]], '#8d969f', lw * 1.4) + line([[5.95, 2.6], [6.18, 2.6]], '#8d969f', lw * 1.4);
    g += poly(sr(6.12, 6.24, 2.02, 2.78, 0.04), chr, '#59616a');
    // hood: 2 m long, top nearly level, hood sides come down to the fender line
    g += poly([[6.03, 1.32], [6.03, 2.22], [7.8, 2.14], [7.94, 2.08], [7.97, 1.95], [7.97, 1.32]], pnt, EDGE);
    g += line([[6.15, 2.15], [7.8, 2.08]], shade(PAINT, 0.4), lw * 1.2);
    g += line([[6.2, 1.9], [7.7, 1.84]], TRIM);
    // round air cleaner at the cowl
    g += poly(sr(6.05, 6.5, 1.42, 2.02, 0.1), chr, '#59616a');
    g += line([[6.07, 1.72], [6.48, 1.72]], '#6d757e');
    // tall chrome grille shell with bars
    g += poly([[7.95, 0.99], [8.06, 0.99], [8.07, 2.16], [7.95, 2.12]], chr, '#59616a');
    for (let u = 1.1; u < 2.05; u += 0.11) g += line([[7.97, u], [8.05, u]], '#7d868f', Math.max(1, px * 0.012));
    // steer wheel sits right under the front of the hood
    g += wheel(7.3);
    { // front fender: arch over the steer tire, a short skirt behind it
      const C = [7.3, R], arc = (r, a0, a1, n = 16) => Array.from({ length: n + 1 }, (_, i) => { const t = a0 + ((a1 - a0) * i) / n; return [C[0] - Math.cos(t) * r, C[1] + Math.sin(t) * r]; });
      const inner = arc(0.64, Math.PI - 0.08, 0.32);
      g += poly([[6.1, 1.05], [6.12, 1.34], [7.97, 1.34], [8.0, 1.0], [7.99, 0.78], ...inner, [6.56, 0.5], [6.42, 0.46], [6.24, 0.52], [6.12, 0.75]], pnt, EDGE);
      g += `<polyline points="${P(arc(0.76, 0.35, Math.PI - 0.2))}" fill="none" stroke="${shade(PAINT, 0.35)}" stroke-width="${lw}"/>`;
    }
    g += poly([[7.8, 1.06], [7.98, 1.06], [7.98, 1.26], [7.8, 1.26]], '#f4f0d0', '#59616a');                  // headlight
    g += poly([[8.0, 0.27], [8.13, 0.27], [8.13, 0.99], [8.0, 0.99]], chr, '#59616a');                        // chrome bumper
    return g;
  }

  window.W900 = { top, side, front: 8.13, rear: -1.69, half: 1.52 };
})();
