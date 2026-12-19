// ETAs that learn how you drive.
// Route times come from the speeds TruckNav Pro assumes for each road. While you follow a route, this compares how long
// each stretch really took with how long it was expected to take, separately for fast roads (freeways), main roads
// and slow roads (towns), and keeps a correction factor for each (per game). Breaks are left out: time standing still
// for more than a minute, and the game paused, don't count.
import fs from 'node:fs';
import path from 'node:path';

export const BUCKETS = 3;
export const bucketOf = (speedMs) => (speedMs >= 22 ? 0 : speedMs >= 14 ? 1 : 2); // m/s the route assumes: freeway / main / town
const MIN_EXPECTED = 120;   // seconds of expected driving in a bucket before its factor is used at all
const FULL_EXPECTED = 1800; // ... and before it's trusted fully
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createLearner({ home, log }) {
  const file = path.join(home, 'learned-eta.json');
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { data = {}; }
  const g = (game) => (data[game] ||= { b: Array.from({ length: BUCKETS }, () => [0, 0]), m: 0 });
  let last = null, stillSince = 0, still = 0, dirty = false, lastSave = Date.now();

  function save(force) {
    if (!dirty || (!force && Date.now() - lastSave < 60000)) return;
    try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); dirty = false; lastSave = Date.now(); } catch { /* try later */ }
  }
  // called on every telemetry update while a route is followed: along = metres along the route, speedMs = the speed
  // the route assumes at this point, truckSpeed = real speed (m/s)
  function tick({ game, along, routeId, assumed, truckSpeed, paused, onRoute }) {
    const now = Date.now();
    if (!game || paused || !onRoute) { last = null; still = 0; return; }
    if (truckSpeed < 0.5) { if (!stillSince) stillSince = now; } else stillSince = 0;
    const onBreak = stillSince && now - stillSince > 60000;
    if (onBreak) still = 0;
    if (!last || last.routeId !== routeId || onBreak) { last = { routeId, along, t: now }; return; }
    const dt = (now - last.t) / 1000, dd = along - last.along;
    last = { routeId, along, t: now };
    if (dt <= 0 || dt > 3 || dd < 0 || dd > 80 * dt || !(assumed > 0.5)) return; // jumps, reroutes, teleports
    const b = g(game).b[bucketOf(assumed)];
    // standing still: held back until you move again, and dropped if it turned out to be a break (over a minute)
    if (truckSpeed < 0.5) { still += dt; return; }
    if (still > 0) { if (still <= 60) b[1] += still; still = 0; }
    b[0] += dd / assumed; b[1] += dt; g(game).m += dd; dirty = true;
    save(false);
  }
  // correction factor for a bucket (1 = as assumed, 1.2 = you take 20% longer)
  function factor(game, bucket) {
    const b = data[game] && data[game].b[bucket]; if (!b || b[0] < MIN_EXPECTED) return 1;
    const raw = clamp(b[1] / b[0], 0.6, 1.8), w = Math.min(1, b[0] / FULL_EXPECTED);
    return 1 + (raw - 1) * w;
  }
  return {
    tick, factor, save: () => save(true),
    summary: (game) => {
      const d = data[game]; if (!d) return { km: 0 };
      return { km: Math.round(d.m / 100) / 10, f: Array.from({ length: BUCKETS }, (_, i) => +factor(game, i).toFixed(3)) };
    },
    reset: (game) => { if (game) delete data[game]; else data = {}; dirty = true; save(true); log && log('learned driving speeds cleared'); },
  };
}
