// The gauge cluster's messages: a recorded drive gives sane gauges, and the lamps' order is the same in all three places.
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gaugeMsg, lampsOf, LAMPS } from '../server/gauges.mjs';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const ok = (c, what) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`); if (!c) process.exitCode = 1; };
const web = [...read('web/cluster.js').match(/const LAMPS = \[([\s\S]*?)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
ok(web.join() === LAMPS.join(), 'the page and the server name the lamps in the same order');
const ps = read('server/telemetry.ps1');
ok(LAMPS.indexOf('cruise') === 23 && /-lt 24;/.test(ps) && /1608\)\) \{[^}]*-shl 24/.test(ps) && LAMPS[24] === 'diff' && LAMPS[25] === 'liftAxle', 'the reader fills the same 26 lamps');
ok(!gaugeMsg({ connected: false }).ok && !gaugeMsg(null).ok, 'no game: not ok, no numbers');
for (const f of ['ats-columbia-pickup', 'ets2-kavala-road']) {
  const all = zlib.gunzipSync(fs.readFileSync(path.join(root, 'tests/drives', f + '.ndjson.gz'))).toString().split('\n').filter((l) => l.includes('"odometer"')).map((l) => JSON.parse(l.slice(l.indexOf('\t') + 1)));
  const m = all.map((r) => gaugeMsg(r)).filter((q) => q.ok), top = (k) => Math.max(...m.map((q) => q[k]));
  ok(m.length > 100 && m.every((q) => Object.values(q).every((v) => typeof v !== 'number' || Number.isFinite(v))), `${f}: ${m.length} messages, every number is one`);
  ok(top('v') > 3 && top('v') < 45 && top('rpm') > 800 && top('rpm') < 3500 && top('air') > 80 && top('fuel') <= top('fuelCap'), `${f}: speed to ${(top('v') * 3.6).toFixed(0)} km/h, ${top('rpm')} rpm, ${top('volts')} V`);
  ok(m.some((q) => q.lamps & (1 << LAMPS.indexOf('engine'))), `${f}: the engine lamp is worked out for a drive recorded before the lamps`);
}
ok(lampsOf({ lamps: 5 }) === 5, "the reader's own lamps are used when it sends them");
