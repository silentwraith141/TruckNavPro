// The gauge cluster page (web/cluster.html): one small message for every line from the telemetry reader, so the needles
// move at the reader's full rate (about 10 a second) instead of the main app's 5.
// The dashboard lamps come from the telemetry plugin as one number, a bit for each lamp (telemetry.ps1, "lamps").
export const LAMPS = ['park', 'jake', 'airWarn', 'airEmerg', 'fuelWarn', 'defWarn', 'oilWarn', 'waterWarn', 'voltWarn', 'electric', 'engine', 'wipers',
  'blinkL', 'blinkR', 'bulbL', 'bulbR', 'parkLights', 'low', 'high', 'beacon', 'brake', 'reverse', 'hazard', 'cruise', 'diff', 'liftAxle'];
const n = (v, d = 1) => (Number.isFinite(v) ? +v.toFixed(d) : 0);

export function lampsOf(r) {
  if (Number.isInteger(r.lamps)) return r.lamps;
  // a drive recorded before the lamps were read: only what the numbers say
  let b = 0; const on = (k, c) => { if (c) b |= 1 << LAMPS.indexOf(k); };
  const run = r.rpm > 300;
  on('electric', r.sdk); on('engine', run); on('cruise', r.cruise > 0);
  on('airWarn', r.airWarn > 0 && r.airP < r.airWarn); on('airEmerg', r.airEmerg > 0 && r.airP < r.airEmerg);
  on('fuelWarn', r.fuelCap > 0 && r.fuel / r.fuelCap < (r.fuelWarnF || 0.15)); on('oilWarn', run && r.oilP < r.oilPWarn);
  on('waterWarn', r.waterWarn > 0 && r.waterT > r.waterWarn); on('voltWarn', r.voltsWarn > 0 && r.volts < r.voltsWarn);
  return b;
}
// r = a line from the reader, nav = { type, mod, angle, exitNo, road, m (map metres to it), left (map metres to the end), min, scale } or null
export function gaugeMsg(r, nav = null) {
  if (!r || !r.connected || !r.sdk) return { ok: false };
  return {
    ok: true, game: r.game === 1 ? 'ets2' : 'ats', paused: !!r.paused, lamps: lampsOf(r) >>> 0,
    v: n(Math.abs(r.speed || 0), 2), lim: n(r.limit, 2), cruise: n(r.cruise, 2), rpm: n(r.rpm, 0), rpmMax: n(r.rpmMax, 0), gear: r.gear | 0,
    air: n(r.airP), airW: n(r.airWarn), airE: n(r.airEmerg), oil: n(r.oilP), oilW: n(r.oilPWarn), oilT: n(r.oilT), water: n(r.waterT), waterW: n(r.waterWarn),
    volts: n(r.volts, 2), voltsW: n(r.voltsWarn, 2), fuel: n(r.fuel), fuelCap: n(r.fuelCap), fuelW: n(r.fuelWarnF, 2), range: n(r.fuelRange, 0),
    odo: n(r.odometer), time: r.time || 0, rest: Number.isFinite(r.restStop) ? r.restStop : null, retarder: r.retarder | 0, nav,
  };
}
