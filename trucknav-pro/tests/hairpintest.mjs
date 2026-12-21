// Roads that turn straight back on themselves are cut there (tools/hairpins.mjs, 2.15.0)
import { cutHairpins } from '../tools/hairpins.mjs';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL: ' + m); } };
// Jefferson City US-54 ramp: up through the merge, then 41 m back down to another of its ends
const jc = [16524.5, 2116, 16579, 2013.5, 16584.5, 2000.5, 16600.5, 1961.5, 16595.5, 2003];
const p = cutHairpins(jc); ok(p.length === 1 && p[0].length === 8 && p[0][6] === 16600.5, 'the piece back down is left off');
const s = [0, 0, 50, 0, 100, 10, 150, 30]; ok(cutHairpins(s).length === 1 && cutHairpins(s)[0] === s, 'a road that bends is left alone');
const u = [0, 0, 100, 0, 100.5, 0.5, 0, 1]; ok(cutHairpins(u)[0] === u, 'two long legs: left alone');
const sw = [0, 0, 200, 0, 200, 30, 170, 30, 170, 60, 400, 60]; ok(cutHairpins(sw)[0] === sw, 'a switchback with short legs in the middle: left alone');
const away = [0, 0, 300, 0, 260, 40]; ok(cutHairpins(away)[0] === away, 'a short end piece that turns off elsewhere: left alone');
console.log(bad ? `${bad} failed` : 'all hairpin checks passed'); process.exit(bad ? 1 : 0);
