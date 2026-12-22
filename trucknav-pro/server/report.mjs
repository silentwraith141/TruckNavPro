// "Report a problem" (2.19.0): one tap saves what just happened as one zip in <home>/reports: the last 2 minutes of the
// drive (it plays back exactly: server.mjs --replay), a picture of the screen, the status and recent log, and the map
// around the truck. It stays on this PC until you send it to someone.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const KEEP = 20, WINDOW = 120000, RE = /^report-[\d_-]+\.zip$/;
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
// a plain zip: [[name, Buffer], ...]
export function zip(files, d = new Date()) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const out = [], dir = []; let at = 0;
  for (const [name, raw] of files) {
    const n = Buffer.from(name), store = /\.(gz|jpg)$/.test(name), body = store ? raw : zlib.deflateRawSync(raw), h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(store ? 0 : 8, 4); h.writeUInt16LE(time, 6); h.writeUInt16LE(date, 8); h.writeUInt32LE(crc(raw), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(n.length, 22);
    out.push(Buffer.from('PK\x03\x04', 'latin1'), h, n, body);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10); dir.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, tail, n);
    at += 30 + n.length + body.length;
  }
  const c = Buffer.concat(dir), e = Buffer.alloc(18); e.writeUInt16LE(files.length, 4); e.writeUInt16LE(files.length, 6); e.writeUInt32LE(c.length, 8); e.writeUInt32LE(at, 12);
  return Buffer.concat([...out, c, Buffer.from('PK\x05\x06', 'latin1'), e]);
}

export function createReports({ home, log }) {
  const dir = path.join(home, 'reports');
  const ring = []; let route = null, turn = null, last = null; // the game sends its route only when it changes: keep the one before the window
  function line(text, now = Date.now()) {
    ring.push([now, text]);
    while (ring.length && ring[0][0] < now - WINDOW) { const [, l] = ring.shift(); if (l.includes('"groute"')) route = l; else if (l.includes('"gnext"')) turn = l; }
  }
  function drive() {
    if (!ring.length) return null;
    const t0 = ring[0][0], rows = ring.map(([t, l]) => `${t - t0}\t${l}`), first = ring.find(([, l]) => l.includes('"sdk"')); // the truck first, then the route it had
    return zlib.gzipSync([...(first && (route || turn) ? [`0\t${first[1]}`] : []), ...[route, turn].filter(Boolean).map((l) => `0\t${l}`), ...rows].join('\n') + '\n');
  }
  const write = (r) => fs.writeFileSync(path.join(dir, r.name), zip([['what.txt', Buffer.from(r.what || 'Not said')], ...r.files], r.at));
  // shot: a data: URL of the screen; info: text; map: gzip or null
  function save({ shot, info, map, screen }) {
    fs.mkdirSync(dir, { recursive: true });
    const at = new Date(), p = (n) => String(n).padStart(2, '0'), name = `report-${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}_${p(at.getHours())}-${p(at.getMinutes())}-${p(at.getSeconds())}.zip`;
    const files = [], d = drive(), m = typeof shot === 'string' && shot.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
    if (d) files.push(['drive.ndjson.gz', d]); if (m) files.push(['screen.jpg', Buffer.from(m[1], 'base64')]);
    if (screen) files.push(['screen.json', Buffer.from(JSON.stringify(screen, null, 1))]);
    files.push(['info.txt', Buffer.from(info || '')]); if (map) files.push(['map-sample.json.gz', map]);
    last = { name, files, what: '', at }; write(last);
    try { const all = fs.readdirSync(dir).filter((f) => RE.test(f)).sort(); for (const f of all.slice(0, Math.max(0, all.length - KEEP))) fs.unlinkSync(path.join(dir, f)); } catch { /* in use */ }
    log(`problem report saved: ${name}`);
    return { ok: true, name, seconds: ring.length ? Math.round((ring[ring.length - 1][0] - ring[0][0]) / 1000) : 0 };
  }
  // what it was about, tapped after it was saved
  function say(name, what) { if (!last || last.name !== name) return false; last.what = String(what || '').slice(0, 500); write(last); log(`problem report: ${last.what}`); return true; }
  return { line, save, say,
    list: () => { try { return fs.readdirSync(dir).filter((f) => RE.test(f)).sort().reverse().map((f) => { const st = fs.statSync(path.join(dir, f)); return { name: f, bytes: st.size, modified: st.mtimeMs }; }); } catch { return []; } },
    path: (n) => (typeof n === 'string' && RE.test(n) && fs.existsSync(path.join(dir, n)) ? path.join(dir, n) : null) };
}
