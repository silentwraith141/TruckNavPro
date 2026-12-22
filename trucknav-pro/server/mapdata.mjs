// Loads a game's TruckNav Pro data (route.bin + places.json) and offers spatial lookups.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export class MapData {
  constructor(dir) {
    this.dir = dir;
    this.meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    this.game = this.meta.game;
    const buf = fs.readFileSync(path.join(dir, 'route.bin'));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const h = new Uint32Array(ab, 0, 4);
    if (h[0] !== 0x52474e56) throw new Error('route.bin: bad header');
    const N = (this.N = h[2]), E = (this.E = h[3]);
    let o = 16;
    const take = (Type, n) => { const a = new Type(ab, o, n); o += n * Type.BYTES_PER_ELEMENT; return a; };
    this.x = take(Float32Array, N);
    this.y = take(Float32Array, N);
    this.off = take(Uint32Array, 2 * N + 1);
    this.to = take(Uint32Array, E);
    this.dist = take(Float32Array, E);
    this.dur = take(Float32Array, E);
    this.flags = new Uint8Array(ab, o, E); o += E;
    // version 2 maps also store each node's direction (radians): lets routes follow the real road curves
    this.rot = h[1] >= 2 && ab.byteLength >= o + ((4 - (E % 4)) % 4) + N * 4 ? new Float32Array(ab, o + ((4 - (E % 4)) % 4), N) : null;
    this.places = JSON.parse(fs.readFileSync(path.join(dir, 'places.json'), 'utf8'));
    // lane guidance (maps built by TruckNav Pro 2.3+): "entry_exit" node pair -> lanes
    this.lanes = new Map();
    try {
      const gz = path.join(dir, 'lanes.json.gz'), plain = path.join(dir, 'lanes.json');
      const txt = fs.existsSync(gz) ? zlib.gunzipSync(fs.readFileSync(gz)).toString('utf8') : fs.existsSync(plain) ? fs.readFileSync(plain, 'utf8') : '{}';
      this.lanes = new Map(Object.entries(JSON.parse(txt)));
    } catch {}
    // roundabouts (maps from 2.12.11): "entry_exit" node pair -> [exit number, x, y, x, y, ...] around the ring
    this.rb = new Map();
    try { const f = path.join(dir, 'rb.json.gz'); if (fs.existsSync(f)) this.rb = new Map(Object.entries(JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')))); } catch {}
    this.ports = loadPorts(dir, this.game);
    this.companyByKey = new Map();
    for (const c of this.places.companies) this.companyByKey.set(`${c.t}@${c.city}`, c);
    this.cityByToken = new Map(this.places.cities.map((c) => [c.token ?? c.t, c]));
    this.buildGrid();
    // road number signs ("shields") on a grid, to name the road a route is on
    this.shieldGrid = new Map();
    for (const [x, y, tok] of this.places.shields || []) {
      const name = roadName(tok); if (!name) continue;
      const k = `${Math.floor(x / 200)}_${Math.floor(y / 200)}`; if (!this.shieldGrid.has(k)) this.shieldGrid.set(k, []);
      this.shieldGrid.get(k).push([x, y, name]);
    }
    // exit signs with numbers ([x, y, number, direction, toward, [shield tokens]]) on a 200 m grid
    this.exitGrid = new Map();
    for (const e of this.places.exits || []) {
      const k = `${Math.floor(e[0] / 200)}_${Math.floor(e[1] / 200)}`; if (!this.exitGrid.has(k)) this.exitGrid.set(k, []);
      this.exitGrid.get(k).push(e);
    }
  }
  // exit signs within r metres of (x, y)
  exitsNear(x, y, r = 50) {
    const out = [], gx = Math.floor(x / 200), gy = Math.floor(y / 200);
    for (let i = gx - 1; i <= gx + 1; i++) for (let j = gy - 1; j <= gy + 1; j++) for (const e of this.exitGrid.get(`${i}_${j}`) || []) if ((e[0] - x) ** 2 + (e[1] - y) ** 2 <= r * r) out.push(e);
    return out;
  }

  // the road sign closest to (x, y) within r metres: its road name, or null
  roadNear(x, y, r = 60) {
    let best = null, bd = r * r;
    const gx = Math.floor(x / 200), gy = Math.floor(y / 200);
    for (let i = gx - 1; i <= gx + 1; i++) for (let j = gy - 1; j <= gy + 1; j++) for (const s of this.shieldGrid.get(`${i}_${j}`) || []) { const d = (s[0] - x) ** 2 + (s[1] - y) ** 2; if (d < bd) { bd = d; best = s[2]; } }
    return best;
  }

  // the ferry (or train) from the port nearest (x0, y0) to the one nearest (x1, y1): { from, to, price, min, train }, or null
  crossing(x0, y0, x1, y1, r = 900) {
    let best = null, bd = r;
    for (const p of this.ports) { const a = Math.hypot(p.x - x0, p.y - y0); if (a >= bd) continue; for (const c of p.to) { const d = Math.max(a, Math.hypot(c.x - x1, c.y - y1)); if (d < bd) { bd = d; best = { from: p.n, to: c.n, price: c.price, min: c.min, train: p.train }; } } }
    return best;
  }
  // the port a map icon stands for, with every crossing from there
  portNear(x, y, r = 400) {
    let best = null, bd = r;
    for (const p of this.ports) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    if (!best) return null; // a big port has a quay for each boat, side by side: together they're one port
    return { n: best.n, to: this.ports.filter((p) => p === best || (p.n === best.n && !p.train === !best.train && Math.hypot(p.x - best.x, p.y - best.y) < 600)).flatMap((p) => p.to) };
  }

  buildGrid() {
    const C = (this.cell = 250);
    const grid = new Map();
    for (let i = 0; i < this.N; i++) {
      // only nodes that can be driven from
      if (this.off[2 * i + 2] === this.off[2 * i]) continue;
      const k = `${Math.floor(this.x[i] / C)}_${Math.floor(this.y[i] / C)}`;
      let a = grid.get(k);
      if (!a) grid.set(k, (a = []));
      a.push(i);
    }
    this.grid = grid;
  }

  // nodes within radius r of (x,y)
  near(x, y, r) {
    const C = this.cell, out = [];
    const cx0 = Math.floor((x - r) / C), cx1 = Math.floor((x + r) / C);
    const cy0 = Math.floor((y - r) / C), cy1 = Math.floor((y + r) / C);
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
      const a = this.grid.get(`${cx}_${cy}`);
      if (!a) continue;
      for (const i of a) {
        const d = Math.hypot(this.x[i] - x, this.y[i] - y);
        if (d <= r) out.push([i, d]);
      }
    }
    return out.sort((a, b) => a[1] - b[1]);
  }

  nearest(x, y, maxR = 5000) {
    for (let r = 100; r <= maxR; r *= 2) {
      const n = this.near(x, y, r);
      if (n.length) return n[0][0];
    }
    return -1;
  }
}

// Ferry and train crossings with the game's own price and time (2.20.0). A map built before 2.20.0 has no ferries.json:
// it's made from the unpacked game files, which stay on the PC after a map build. Without either there's just no detail.
export function loadPorts(dir, game) {
  const file = path.join(dir, 'ferries.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const src = path.join(dir, '..', '..', 'work', game, 'parsed', game === 'ets2' ? 'europe-ferries.json' : 'usa-ferries.json');
  let ports; try { ports = portsFrom(JSON.parse(fs.readFileSync(src, 'utf8'))); } catch { return []; }
  try { fs.writeFileSync(file, JSON.stringify(ports)); } catch {}
  return ports;
}
export function portsFrom(list) {
  return list.map((p) => ({ n: p.name, x: Math.round(p.x), y: Math.round(p.y), train: !!p.train, to: (p.connections || []).map((c) => ({ n: c.name, x: Math.round(c.x), y: Math.round(c.y), price: c.price || 0, min: c.time || 0 })) })).filter((p) => p.to.length);
}

// Road sign icon -> road name. The game names these icons after the road ("i_70", "us63", "mo_740", "e45", "a1"...).
const STATES = { al: 'AL', ar: 'AR', az: 'AZ', ca: 'CA', co: 'CO', ia: 'IA', id: 'ID', il: 'IL', ks: 'KS', la: 'LA', mo: 'MO', mt: 'MT', nd: 'ND', ne: 'NE', nm: 'NM', nv: 'NV', ok: 'OK', or: 'OR', sd: 'SD', tx: 'TX', ut: 'UT', wa: 'WA', wy: 'WY', mn: 'MN', wi: 'WI', ms: 'MS', tn: 'TN', ky: 'KY', ga: 'GA', fl: 'FL', in: 'IN', mi: 'MI', oh: 'OH', ab: 'AB', bc: 'BC', sk: 'SK', mb: 'MB' };
export function roadName(tok) {
  const t = String(tok || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  let m;
  if ((m = t.match(/^(?:i|is|ih|int|interstate)_?(\d{1,3})(?:_.*)?$/))) return `I-${+m[1]}`;
  if ((m = t.match(/^(?:us|usa|ush)_?(\d{1,3})[a-z]?(?:_.*)?$/))) return `US-${+m[1]}`;
  if ((m = t.match(/^([a-z]{2})_?(?:sh_?|hwy_?|sr_?)?(\d{1,4})[a-z]?(?:_.*)?$/)) && STATES[m[1]]) return `${STATES[m[1]]}-${+m[2]}`;
  if ((m = t.match(/^(e|a|m|n|d|b|s|r|l)_?(\d{1,4})(?:_.*)?$/))) return `${m[1].toUpperCase()}${+m[2]}`; // European style: E45, A1, M6...
  return null;
}
