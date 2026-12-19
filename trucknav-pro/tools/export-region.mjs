#!/usr/bin/env node
// Makes a small copy of your built map around one place (default: Columbia, MO, 100 miles),
// to send to Claude for the browser test version. usage: node tools/export-region.mjs [lon,lat] [miles] [game]
import path from 'node:path';
import os from 'node:os';
import { DATA } from './storage.mjs';
import { cutRegion, regionCircle } from './cut-region.mjs';
import { readFootprints } from './buildings.mjs';
import { HOME } from './storage.mjs';
const [ll = '-92.334,38.952', miles = '100', game = 'ats'] = process.argv.slice(2);
const [lon, lat] = ll.split(',').map(Number);
const out = path.join(process.env.TNP_DESKTOP || path.join(os.homedir(), 'Desktop'), `TruckNav Pro test map ${game}`);
const c = regionCircle(game, lon, lat, Number(miles));
const fp = path.join(HOME, 'work', game, 'gen', `${game}-footprints.geojson`);
const buildings = await readFootprints(fp, game, c.inside);
if (!buildings.length) console.log('(no building footprints found - the test map will have no buildings)');
cutRegion(path.join(DATA, game), out, { lon, lat, miles: Number(miles), buildings });
console.log('Saved to', out);
