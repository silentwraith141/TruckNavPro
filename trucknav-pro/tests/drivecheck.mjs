// The drive check (2.19.0): plays saved drives through the app before a release and compares what it did with the last
// good result, so a fixed problem can't come back unnoticed. It needs built maps, so it runs on a PC that has them:
//
//   node tests/drivecheck.mjs --data <maps folder>            check; when it's fine, write tests/drivecheck.json
//   node tests/drivecheck.mjs --data <maps> --accept          this result is the new good one (after looking at it)
//   node tests/drivecheck.mjs --data <maps> --drives <folder> --only   just look at other drives (recordings, reports)
//   node tests/drivecheck.mjs --verify                        was this exact code checked? (the release asks this)
//
// Without --data it uses the maps TruckNav Pro built on this PC.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), app = path.join(here, '..'), RESULT = path.join(here, 'drivecheck.json');
const has = (k) => process.argv.includes(`--${k}`), opt = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };

// the code that decides where you're sent and what's drawn
function codeHash() {
  const h = crypto.createHash('sha256'), files = [...fs.readdirSync(path.join(app, 'server')).filter((f) => f.endsWith('.mjs')).sort().map((f) => `server/${f}`), 'web/app.js'];
  for (const f of files) h.update(f).update(fs.readFileSync(path.join(app, f), 'utf8').replace(/\r/g, '')); return h.digest('hex').slice(0, 16);
}
const old = fs.existsSync(RESULT) ? JSON.parse(fs.readFileSync(RESULT, 'utf8')) : null;
if (has('verify')) {
  if (old && old.code === codeHash()) { console.log(`ok   drives checked with this code: ${Object.keys(old.drives).length}`); process.exit(0); }
  console.log('FAIL the drives were not checked with this code. Run: node tests/drivecheck.mjs --data <maps folder>'); process.exit(1);
}
const data = path.resolve(opt('data', path.join(process.env.LOCALAPPDATA || os.homedir(), 'TruckNavPro', 'data'))), dir = path.resolve(opt('drives', path.join(here, 'drives')));
if (!fs.existsSync(data)) { console.log(`No maps in ${data}. Give their folder with --data`); process.exit(1); }
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ndjson.gz')).sort(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tnp-check-'));
let port = 18100;
const play = (f) => new Promise((ok) => {
  const out = path.join(tmp, `${f}.json`), p = spawn(process.execPath, ['--import', pathToFileURL(path.join(here, 'drivecheck', 'clock.mjs')).href, path.join(app, 'server', 'server.mjs'), '--data', data, '--replay', path.join(dir, f), '--home', path.join(tmp, f), '--port', String(++port), '--app', app, '--out', out], { stdio: ['ignore', has('log') ? 'inherit' : 'ignore', 'inherit'], env: { ...process.env, DRIVE_LOG: has('log') ? '1' : '' } });
  const t = setTimeout(() => p.kill(), 30 * 60000); p.on('exit', () => { clearTimeout(t); ok(fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null); });
});
// [what, how much worse still passes, more is better]
const RULES = [['reroutes', 0], ['noLine', 5], ['stuck', 5], ['gap', 0], ['wrongSide', 3], ['hitch', 0, true], ['delivered', 0, true], ['arrived', 0, true]];
const res = {}, bad = []; let i = 0;
await Promise.all(Array.from({ length: Math.min(files.length, Math.max(1, os.cpus().length)) }, async () => {
  while (i < files.length) {
    const f = files[i++], t0 = Date.now(), r = await play(f), was = old && old.drives[f]; if (!r) { bad.push(`${f}: it didn't finish`); console.log(`FAIL ${f}: it didn't finish`); continue; }
    const { where, errors, ...n } = r; res[f] = n; const w = was && !has('only') ? RULES.filter(([k, tol, up]) => (up ? n[k] < (was[k] || 0) : n[k] > (was[k] || 0) + tol)).map(([k]) => `${k} ${was[k]} → ${n[k]}`) : []; if (errors.length) w.push(`error: ${errors[0]}`);
    if (w.length) bad.push(`${f}: ${w.join(', ')}`);
    console.log(`${w.length ? 'FAIL' : 'ok  '} ${f} (${Math.round((Date.now() - t0) / 1000)} s): ${n.minutes} min, ${n.reroutes} reroutes, ${n.wrongSide} of ${n.points} points on the wrong side, ${n.gap} gaps, ${n.stuck} s with a turn behind you, hitch helper ${n.hitch}x, ${n.delivered} delivered${w.length ? `\n     ${w.join('\n     ')}` : ''}`);
    if (w.length || has('only') || has('where')) for (const q of where) console.log(`       ${Math.floor(q.at / 60)}:${String(q.at % 60).padStart(2, '0')}  ${q.what}${q.s > 1 ? ` for ${q.s} s` : ''}  at ${q.x}, ${q.y}`);
  }
}));
fs.rmSync(tmp, { recursive: true, force: true });
if (has('only')) process.exit(0);
if (bad.length && !has('accept')) { console.log(`\nFAILED: ${bad.length} of ${files.length} drives are worse than before`); process.exit(1); }
const drives = {}; for (const f of files) if (res[f]) drives[f] = has('accept') || !old || !old.drives[f] ? res[f] : Object.fromEntries(Object.entries(res[f]).map(([k, v]) => [k, v])); // a better result becomes the one to beat
fs.writeFileSync(RESULT, JSON.stringify({ code: codeHash(), version: JSON.parse(fs.readFileSync(path.join(app, 'version.json'), 'utf8')).version, drives }, null, 1) + '\n'); console.log(`\nAll ${files.length} drives are fine: tests/drivecheck.json written`);
