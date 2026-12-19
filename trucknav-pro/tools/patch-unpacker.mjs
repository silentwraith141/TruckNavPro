#!/usr/bin/env node
// Small changes to the map unpacker: it keeps which way each parking/delivery spot faces (the parking assist needs it),
// and the map probe (water-test.bat) can read the raw map items. Safe to run any number of times.
// usage: node tools/patch-unpacker.mjs <unpacker folder>
import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
// the map probe (water-test.bat) reads the raw sector items, so the sector layout has to be importable
const sp = path.join(dir || '', 'packages', 'clis', 'parser', 'game-files', 'sector-parser.ts');
if (dir && fs.existsSync(sp)) {
  const t = fs.readFileSync(sp, 'utf8');
  if (t.includes('trucknavRawSector')) console.log('patch-unpacker: map probe already prepared');
  else if (t.includes('\nconst Sector = new r.Struct(')) {
    fs.writeFileSync(sp, t + '\n// trucknav: map probe\n// eslint-disable-next-line @typescript-eslint/no-explicit-any\nexport function trucknavRawSector(buffer: Buffer): any {\n  return Sector.decode(new r.DecodeStream(buffer));\n}\n');
    console.log('patch-unpacker: map probe prepared');
  } else console.log('patch-unpacker: sector layout looks different, map probe not prepared');
}
const f = path.join(dir || '', 'packages', 'clis', 'parser', 'game-files', 'prefab-ppd-parser.ts');
if (!dir || !fs.existsSync(f)) { console.log('patch-unpacker: parser not found, skipped'); process.exit(0); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes('/* trucknav: spot rotation */')) { console.log('patch-unpacker: already done'); process.exit(0); }
const re = /spawnPoints:\s*rawPrefab\.spawnPoints\.map\(\s*rp\s*=>\s*\{\s*return\s*\{\s*type:\s*rp\.type,\s*x:\s*rp\.pos\[0\],\s*y:\s*rp\.pos\[2\],\s*\};\s*\}\)/;
if (!re.test(s)) { console.log('patch-unpacker: this unpacker version looks different, skipped (parking spots will have no direction)'); process.exit(0); }
s = s.replace(re, 'spawnPoints: rawPrefab.spawnPoints.map(rp => /* trucknav: spot rotation */ ({ type: rp.type, ...getXYZR(rp.pos, rp.rot) }))');
fs.writeFileSync(f, s);
console.log('patch-unpacker: parking spots will keep their direction');
