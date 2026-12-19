// Drive recorder and saved app log.
//
// Drive recorder: every line the telemetry reader sends (truck position, speed, job, trailers, the in-game route) is
// saved, gzipped, to <home>/recordings/drive-<date>.ndjson.gz while the game is connected. One file per drive (a new
// file after 2 minutes without the game, or after 3 hours), the newest KEEP_DRIVES are kept. Each line is
// "<ms since start>\t<the reader's JSON line>", so a drive can be played back exactly (server.mjs --replay <file>).
//
// Saved app log: every log line also goes to <home>/logs/session-<date>.log; the newest KEEP_LOGS sessions are kept.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const KEEP_DRIVES = 5, KEEP_LOGS = 10;
const NEW_FILE_GAP_MS = 2 * 60 * 1000, MAX_FILE_MS = 3 * 3600 * 1000;
const stamp = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
};
function prune(dir, re, keep) {
  try {
    const files = fs.readdirSync(dir).filter((f) => re.test(f)).sort(); // names sort by date
    for (const f of files.slice(0, Math.max(0, files.length - keep))) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* in use */ } }
  } catch { /* no folder yet */ }
}
function listDir(dir, re) {
  try {
    return fs.readdirSync(dir).filter((f) => re.test(f)).sort().reverse()
      .map((f) => { const st = fs.statSync(path.join(dir, f)); return { name: f, bytes: st.size, modified: st.mtimeMs }; });
  } catch { return []; }
}
const safeName = (name, re) => (typeof name === 'string' && re.test(name) && !name.includes('/') && !name.includes('\\') ? name : null);

// ---------------------------------------------------------------- drive recorder
const DRIVE_RE = /^drive-[\d_-]+\.ndjson\.gz$/;
export function createRecorder({ home, log }) {
  const dir = path.join(home, 'recordings');
  const cfgFile = path.join(home, 'recorder.json');
  let on = true;
  try { const c = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); if (typeof c.on === 'boolean') on = c.on; } catch { /* default on */ }
  let cur = null; // { gz, out, name, t0, last }
  let flushTimer = null;

  function close(why) {
    if (!cur) return;
    const c = cur; cur = null;
    try { c.gz.end(); } catch { /* already closed */ }
    log && log(`drive recorder: saved ${c.name}${why ? ` (${why})` : ''}`);
  }
  function open(now = Date.now()) {
    fs.mkdirSync(dir, { recursive: true });
    const name = `drive-${stamp()}.ndjson.gz`;
    const out = fs.createWriteStream(path.join(dir, name));
    const gz = zlib.createGzip({ level: 6 });
    gz.pipe(out);
    out.on('error', (e) => { log && log('drive recorder: cannot write', e.message); if (cur && cur.out === out) cur = null; });
    cur = { gz, out, name, t0: now, last: now };
    prune(dir, DRIVE_RE, KEEP_DRIVES);
    log && log(`drive recorder: recording ${name}`);
    if (!flushTimer) flushTimer = setInterval(() => { if (cur) cur.gz.flush(); if (cur && Date.now() - cur.last > NEW_FILE_GAP_MS) close('game closed'); }, 5000);
    if (flushTimer.unref) flushTimer.unref();
  }
  // one line from the telemetry reader; only lines with the game running are kept
  function write(line, connected) {
    if (!on) return;
    const now = Date.now();
    if (!connected) return; // waiting-for-the-game lines aren't worth keeping
    if (cur && (now - cur.last > NEW_FILE_GAP_MS || now - cur.t0 > MAX_FILE_MS)) close(now - cur.t0 > MAX_FILE_MS ? '3 hours' : 'new drive');
    if (!cur) open(now);
    if (!cur) return;
    cur.last = now;
    cur.gz.write(`${now - cur.t0}\t${line}\n`);
  }
  function setOn(v) {
    on = !!v;
    try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(cfgFile, JSON.stringify({ on })); } catch { /* not saved */ }
    if (!on) close('recorder turned off');
    log && log(`drive recorder ${on ? 'on' : 'off'}`);
  }
  return {
    get on() { return on; }, setOn, write, close,
    get current() { return cur ? cur.name : null; },
    list: () => listDir(dir, DRIVE_RE),
    path: (name) => { const n = safeName(name, DRIVE_RE); return n && fs.existsSync(path.join(dir, n)) ? path.join(dir, n) : null; },
  };
}

// ---------------------------------------------------------------- saved app log
const LOG_RE = /^session-[\d_-]+\.log$/;
export function createLogStore({ home }) {
  const dir = path.join(home, 'logs');
  let out = null, name = null;
  try {
    fs.mkdirSync(dir, { recursive: true });
    name = `session-${stamp()}.log`;
    out = fs.createWriteStream(path.join(dir, name), { flags: 'a' });
    out.on('error', () => { out = null; });
    prune(dir, LOG_RE, KEEP_LOGS);
  } catch { out = null; }
  return {
    write: (line) => { if (out) out.write(line + '\r\n'); },
    get current() { return name; },
    list: () => listDir(dir, LOG_RE),
    path: (n) => { const s = safeName(n, LOG_RE); return s && fs.existsSync(path.join(dir, s)) ? path.join(dir, s) : null; },
  };
}

// ---------------------------------------------------------------- replay
// Plays a recorded drive back: onLine(jsonLine) is called with the same timing as when it was recorded
// (speed > 1 plays faster). Files cut off mid-drive (the app was closed) play up to where they end.
export async function replay(file, { speed = 1, onLine, onEnd, log, loop = false } = {}) {
  const rows = [];
  const raw = fs.readFileSync(file);
  let text;
  try { text = zlib.gunzipSync(raw, { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('utf8'); } catch { text = raw.toString('utf8'); }
  for (const l of text.split('\n')) { const i = l.indexOf('\t'); if (i > 0) { const t = Number(l.slice(0, i)); if (Number.isFinite(t)) rows.push([t, l.slice(i + 1)]); } }
  log && log(`replay: ${path.basename(file)}, ${rows.length} lines, ${Math.round((rows.length ? rows[rows.length - 1][0] : 0) / 60000)} min, speed x${speed}`);
  const state = { stopped: false, at: 0, rows: rows.length };
  const run = () => {
    let i = 0; const start = Date.now();
    const tick = () => {
      if (state.stopped) return;
      const now = (Date.now() - start) * speed;
      while (i < rows.length && rows[i][0] <= now) { onLine(rows[i][1]); i++; }
      state.at = i;
      if (i >= rows.length) { if (loop) return run(); log && log('replay: finished'); onEnd && onEnd(); return; }
      setTimeout(tick, Math.max(5, Math.min(200, (rows[i][0] - now) / speed)));
    };
    tick();
  };
  run();
  return { stop: () => { state.stopped = true; }, state };
}
