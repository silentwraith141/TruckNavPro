// Reads what the company panel needs from a save (game.sii): the bank balance, the game's clock, what fuel has cost and
// every hired driver's log. Only reads, never writes. Saves come as plain text, or in the game's binary form, usually
// encrypted; all three are read here, so nothing has to be changed in the game (2.19.0).
// The format is the one documented by the SII_Decrypt project (github.com/TheLazyTomcat/SII_Decrypt); own code.
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const KEY = Buffer.from('2a5fcb1791d22fb60245b3d8369ed0b2c27371563fbf1f3c9edf6b11825a5d0a', 'hex'); // the same in every copy of the game
const WANT = { economy: ['bank', 'player', 'game_time', 'total_fuel_litres', 'total_fuel_price'], bank: ['money_account'], player: ['drivers'],
  driver_ai: ['hometown', 'current_city', 'profit_log', 'experience_points'], profit_log: ['stats_data'],
  profit_log_entry: ['revenue', 'wage', 'maintenance', 'fuel', 'distance', 'distance_on_job', 'cargo', 'source_city', 'destination_city', 'timestamp_day'] };

// encrypted: 'ScsC', 32 bytes checksum, 16 bytes start value, 4 bytes size, then AES-256, then deflate
export function unpack(buf) {
  if (buf.toString('latin1', 0, 4) !== 'ScsC') return buf;
  const d = crypto.createDecipheriv('aes-256-cbc', KEY, buf.subarray(36, 52)); d.setAutoPadding(false); // the zlib stream knows where it ends
  const body = buf.subarray(56); return zlib.inflateSync(Buffer.concat([d.update(body.subarray(0, body.length - body.length % 16)), d.final()]));
}
const CH = '0123456789abcdefghijklmnopqrstuvwxyz_';
function token(v) { v &= 0x7fffffffffffffffn; let s = ''; while (v) { s += CH[Number(v % 38n) - 1] || ''; v /= 38n; } return s; }

function readBinary(b) {
  let p = 8; const ver = b.readUInt32LE(4), types = new Map(), units = new Map(); if (ver < 1 || ver > 3) throw new Error(`save format ${ver} is not known`);
  const u32 = () => { const v = b.readUInt32LE(p); p += 4; return v; }, str = () => { const n = u32(), s = b.toString('utf8', p, p + n); p += n; if (p > b.length) throw new Error('cut off'); return s; };
  const id = () => { const n = b[p++]; if (n === 255) { const v = b.readBigUInt64LE(p); p += 8; return `_${v.toString(16)}`; } const a = []; for (let i = 0; i < n; i++) { a.push(token(b.readBigUInt64LE(p))); p += 8; } return a.join('.'); };
  const SIZE = { 5: 4, 7: 8, 9: 12, 0x11: 12, 0x17: 16, 0x19: ver === 1 ? 28 : 32, 0x25: 4, 0x27: 4, 0x29: 2, 0x2b: 2, 0x2f: 4, 0x31: 8, 0x33: 8, 0x35: 1, 0x37: 4 };
  const one = (t, keep) => {
    if (t === 1) return str(); if (t === 0x39 || t === 0x3b || t === 0x3d) return id(); if (t === 3) { const v = b.readBigUInt64LE(p); p += 8; return keep ? token(v) : ''; }
    const n = SIZE[t]; if (!n) throw new Error(`value type ${t.toString(16)} is not known`); const q = p; p += n; if (!keep) return null;
    switch (t) { case 5: return b.readFloatLE(q); case 0x25: return b.readInt32LE(q); case 0x27: case 0x2f: case 0x37: return b.readUInt32LE(q); case 0x29: return b.readInt16LE(q); case 0x2b: return b.readUInt16LE(q); case 0x31: return Number(b.readBigInt64LE(q)); case 0x33: return Number(b.readBigUInt64LE(q)); case 0x35: return b[q] !== 0; default: return null; }
  };
  const lists = new Set([2, 4, 6, 8, 0xa, 0x12, 0x18, 0x1a, 0x26, 0x28, 0x2a, 0x2c, 0x32, 0x34, 0x36, 0x38, 0x3a, 0x3c, 0x3e]);
  while (p + 4 <= b.length) {
    const kind = u32();
    if (kind === 0) {
      if (!b[p++]) break; const n = u32(), name = str(), f = [];
      for (;;) { const t = u32(); if (!t) break; const fn = str(); if (t === 0x37 || t === 0x38) { let k = u32(); while (k--) { p += 4; str(); } } f.push([t, fn]); }
      types.set(n, { name, f, want: WANT[name] ? new Set(WANT[name]) : null }); continue;
    }
    const T = types.get(kind); if (!T) throw new Error('unknown block'); const uid = id(), o = T.want ? { type: T.name } : null;
    for (const [t, fn] of T.f) {
      const keep = !!(o && T.want.has(fn)); let v;
      if (lists.has(t)) { let n = u32(); const e = t - 1, sz = SIZE[e]; if (!keep && sz) { p += n * sz; continue; } v = []; while (n--) { const q = one(e, keep); if (keep) v.push(q); } } else v = one(t, keep);
      if (keep) o[fn] = v;
    }
    if (o) units.set(uid, o);
  }
  return units;
}
function readText(s) {
  const units = new Map(); let o = null, want = null;
  const val = (v) => { v = v.trim(); if (v[0] === '"') return v.slice(1, -1); if (v[0] === '&') { const b = Buffer.alloc(4); b.writeUInt32BE(parseInt(v.slice(1), 16) >>> 0); return b.readFloatBE(0); } if (v === 'true' || v === 'false') return v === 'true'; if (v === 'null') return ''; return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v; };
  for (const line of s.split('\n')) {
    if (o) {
      const l = line.trim(); if (l === '}') { o = null; continue; } const i = l.indexOf(':'); if (i < 0) continue; let k = l.slice(0, i); const j = k.indexOf('['); if (j > 0) k = k.slice(0, j); if (!want.has(k)) continue;
      const v = val(l.slice(i + 1)); if (j > 0) { if (!Array.isArray(o[k])) o[k] = []; o[k].push(v); } else o[k] = v;
    } else { const m = /^\s*([a-z_]+)\s*:\s*(\S+)\s*\{/.exec(line); if (m && WANT[m[1]]) { o = { type: m[1] }; want = new Set(WANT[m[1]]); units.set(m[2], o); } }
  }
  return units;
}

// { money, time (game minutes), fuelPrice (per litre) or 0, drivers: [{ id, home, jobs: [{ d, r, c, km, g, f, t }] }] }: r earned, c what it cost you
export function readSave(buf) {
  const b = unpack(buf), head = b.toString('latin1', 0, 4), U = head === 'BSII' ? readBinary(b) : head === 'SiiN' ? readText(b.toString('utf8')) : null; if (!U) throw new Error('not a save');
  let eco = null; for (const u of U.values()) if (u.type === 'economy') eco = u; const bank = eco && U.get(eco.bank), pl = eco && U.get(eco.player); if (!bank || !Number.isFinite(bank.money_account)) throw new Error('no bank in it');
  const n = (v) => (Number.isFinite(v) ? v : 0), drivers = [];
  for (const id of Array.isArray(pl && pl.drivers) ? pl.drivers : []) {
    const u = U.get(id); if (!u || u.type !== 'driver_ai') continue; const L = U.get(u.profit_log), jobs = [];
    for (const k of Array.isArray(L && L.stats_data) ? L.stats_data : []) { const e = U.get(k); if (e) jobs.push({ d: n(e.timestamp_day), r: n(e.revenue), c: n(e.wage) + n(e.maintenance) + n(e.fuel), km: n(e.distance), g: e.cargo || '', f: e.source_city || '', t: e.destination_city || '' }); }
    drivers.push({ id, home: u.hometown || u.current_city || '', jobs });
  }
  return { money: bank.money_account, time: n(eco.game_time), fuelPrice: eco.total_fuel_litres > 50 ? n(eco.total_fuel_price) / eco.total_fuel_litres : 0, drivers };
}
// on its own thread: a big save takes a moment, and the directions mustn't wait for it
export function readSaveFile(file) {
  return new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { saveFile: file } }); w.once('message', (m) => { m.error ? no(new Error(m.error)) : ok(m); w.terminate(); }); w.once('error', no); });
}
if (!isMainThread && workerData && workerData.saveFile) { try { parentPort.postMessage(readSave(fs.readFileSync(workerData.saveFile))); } catch (e) { parentPort.postMessage({ error: e.message }); } }
