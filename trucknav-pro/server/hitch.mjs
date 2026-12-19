// Hitch assist: where the trailer's kingpin is compared with the truck's fifth wheel.
// Uses the trailer data of the standard SCS telemetry plugin (scs-telemetry.dll).
//
// Coordinates: world x = east, z = south. A vehicle's own space has -z = forward, x = right.
// Headings are 0..1 turns, 0 = north, counter-clockwise.

const TAU = Math.PI * 2;
// vehicle space (lx, lz) -> world offset
const toWorld = (h, lx, lz) => { const a = h * TAU, c = Math.cos(a), s = Math.sin(a); return [lx * c + lz * s, -lx * s + lz * c]; };
// world offset -> vehicle space
const toLocal = (h, wx, wz) => { const a = h * TAU, c = Math.cos(a), s = Math.sin(a); return [wx * c - wz * s, wx * s + wz * c]; };
const wrap = (d) => { while (d > 180) d -= 360; while (d < -180) d += 360; return d; };

const SHOW_WITHIN = 35;   // m from fifth wheel to kingpin: open the panel
const HIDE_BEYOND = 45;   // m: close it again (a bit further, so it doesn't flicker)
const MAX_SPEED = 6;      // m/s (~13 mph): only when manoeuvring
const HOOKED_SHOW_MS = 3500;

export function createHitch() {
  return { show: false, hookedAt: 0, dismissed: false, wasAttached: false, seen: false, data: null };
}

// raw: one telemetry line. Returns the state to send to the app (or null when hidden).
export function updateHitch(st, raw, log) {
  const trs = Array.isArray(raw.tr) ? raw.tr : [];
  // The game lists a whole trailer combination (trailer, dolly, second trailer...) in slots 0, 1, 2...: "attached" on
  // slot 0 means hooked to the truck, on the others it means hooked to the unit in front. So only slot 0 counts, and
  // only slot 0's kingpin is the one to back under.
  const front = frontTrailer(trs);
  if (trs.length && !st.seen) { st.seen = true; log && log(`hitch assist: game reports ${trs.length} trailer unit(s), front one ${front && front[0] ? 'hooked to the truck' : 'not hooked'}`); }
  const anyAttached = !!(front && front[0]);
  const now = Date.now();

  // just hooked up: show a short "Hooked up" and then go back to the map
  if (anyAttached && !st.wasAttached) log && log(`hitch: front trailer hooked to the truck${st.show ? ' (with hitch assist open)' : ''}`);
  if (!anyAttached && st.wasAttached) log && log('hitch: trailer unhooked');
  if (anyAttached && !st.wasAttached && st.show) { st.hookedAt = now; st.data = { ...(st.data || {}), hooked: true }; }
  st.wasAttached = anyAttached;
  if (st.hookedAt) {
    if (now - st.hookedAt < HOOKED_SHOW_MS) return st.data;
    st.hookedAt = 0; st.show = false; st.data = null;
  }
  if (anyAttached) st.dismissed = false; // closed by hand: open again for the next trailer
  if (anyAttached || !raw.sdk || raw.paused) { st.show = false; st.data = null; return null; }

  // truck fifth wheel in the world
  const hT = raw.h || 0, hook = raw.hook || [0, 0, 0];
  const [fwx, fwz] = toWorld(hT, hook[0], hook[2]);
  const F = { x: raw.x + fwx, y: (raw.ty || 0) + hook[1], z: raw.y + fwz };

  // the front trailer's kingpin
  let best = null;
  for (const t of front ? [front] : []) {
    const [, x, y, z, h, kx, ky, kz, slot] = t;
    const [kwx, kwz] = toWorld(h, kx, kz);
    const K = { x: x + kwx, y: y + ky, z: z + kwz };
    const d = Math.hypot(K.x - F.x, K.z - F.z);
    if (!best || d < best.d) best = { d, K, h, slot };
  }
  if (!best || best.d > HIDE_BEYOND) st.dismissed = false; // drove away: reset
  if (!best) { st.show = false; st.data = null; return null; }
  const key = `${best.slot}:${Math.round(best.K.x / 5)}:${Math.round(best.K.z / 5)}`;
  const speed = Math.abs(raw.speed || 0);
  if (st.show ? best.d > HIDE_BEYOND : best.d > SHOW_WITHIN || speed > MAX_SPEED) { st.show = false; st.data = null; return null; }
  if (st.dismissed) return null;
  if (!st.show) log && log(`hitch assist opened: kingpin ${best.d.toFixed(1)} m away`);
  st.show = true;

  // kingpin as seen from the fifth wheel, in the truck's own space
  const [lx, lz] = toLocal(hT, best.K.x - F.x, best.K.z - F.z);
  st.data = {
    key,
    dist: +best.d.toFixed(2),
    lateral: +lx.toFixed(3),            // + = kingpin is to the right of the fifth wheel
    back: +lz.toFixed(3),               // + = kingpin is behind the fifth wheel (still to reverse)
    angle: +wrap((best.h - hT) * 360).toFixed(1), // trailer heading vs truck heading, + = trailer turned left (CCW)
    height: +(best.K.y - F.y).toFixed(3), // + = kingpin higher than the fifth wheel
    reversing: (raw.speed || 0) < -0.05,
    hooked: false,
  };
  return st.data;
}

// the front unit of the trailer combination (slot 0; older plugins: the first listed)
export function frontTrailer(trs) { return (trs || []).find((t) => t && t[8] === 0) || (trs || [])[0] || null; }

export function dismissHitch(st) { st.dismissed = true; st.show = false; st.data = null; }
