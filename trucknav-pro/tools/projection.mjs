// Converts the lon/lat coordinates in the unpacker's GeoJSON back into game
// coordinates (x = east, y = south, in game meters), so the whole app works in
// the same coordinate system the game's telemetry uses.
// Constants come from each game's def/climate.sii (spherical Lambert conformal conic).

const R = 6370997;
const DEG = Math.PI / 180;
const LEN_DEG = (R * Math.PI) / 180;

const DEFS = {
  ats: { p1: 33, p2: 45, lat0: 39, lon0: -96, factor: [-0.00017706234, 0.000176689948], offset: [0, 0] },
  ets2: { p1: 37, p2: 65, lat0: 50, lon0: 15, factor: [-0.000171570875, 0.0001729241463], offset: [16660, 4150] },
};

function lcc(def) {
  const f1 = def.p1 * DEG, f2 = def.p2 * DEG, f0 = def.lat0 * DEG;
  const t = (f) => Math.tan(Math.PI / 4 + f / 2);
  const n = Math.log(Math.cos(f1) / Math.cos(f2)) / Math.log(t(f2) / t(f1));
  const F = (Math.cos(f1) * Math.pow(t(f1), n)) / n;
  const rho0 = (R * F) / Math.pow(t(f0), n);
  return {
    forward(lon, lat) {
      const rho = (R * F) / Math.pow(t(lat * DEG), n);
      const th = n * (lon - def.lon0) * DEG;
      return [rho * Math.sin(th), rho0 - rho * Math.cos(th)];
    },
    inverse(x, y) {
      const yy = rho0 - y;
      let rho = Math.sign(n) * Math.sqrt(x * x + yy * yy);
      const th = Math.atan2(Math.sign(n) * x, Math.sign(n) * yy);
      const lat = 2 * Math.atan(Math.pow((R * F) / rho, 1 / n)) - Math.PI / 2;
      return [def.lon0 + th / n / DEG, lat / DEG];
    },
  };
}
const PROJ = { ats: lcc(DEFS.ats), ets2: lcc(DEFS.ets2) };

const UK = 0.75, CALAIS = [-31100, -5500];
const isUkSector = (sx, sy) => sx <= -8 && sy <= -2 && !(sx === -8 && sy === -2) && sy >= -14;

export function toGame(game, lon, lat) {
  const d = DEFS[game];
  const u = PROJ[game].forward(lon, lat);
  let x = u[0] / d.factor[1] / LEN_DEG;
  let y = u[1] / d.factor[0] / LEN_DEG;
  if (game === 'ets2') {
    const xu = x / UK - CALAIS[0] / 2 + d.offset[0];
    const yu = y / UK - CALAIS[1] / 2 + d.offset[1];
    if (isUkSector(Math.floor(xu / 4000), Math.floor(yu / 4000))) {
      x = x / UK - CALAIS[0] / 2;
      y = y / UK - CALAIS[1] / 2;
    }
    x += d.offset[0]; y += d.offset[1];
  }
  return [x, y];
}

// Only needed for tests / synthetic data.
export function toLonLat(game, x, y) {
  const d = DEFS[game];
  if (game === 'ets2') {
    const sx = Math.floor(x / 4000), sy = Math.floor(y / 4000);
    x -= d.offset[0]; y -= d.offset[1];
    if (isUkSector(sx, sy)) { x = (x + CALAIS[0] / 2) * UK; y = (y + CALAIS[1] / 2) * UK; }
  }
  return PROJ[game].inverse(x * d.factor[1] * LEN_DEG, y * d.factor[0] * LEN_DEG);
}
