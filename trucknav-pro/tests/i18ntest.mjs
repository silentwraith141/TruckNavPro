// Every label on the Settings screens can be translated (2.14.5). Two checks:
//  1. each text in web/i18n/_keys.json has a translation in every language file;
//  2. the fixed texts in the app's settings code (row / navRow / pcRow titles and notes, section headings, the search
//     box and its "no match" note) are listed in _keys.json, so a new setting can't stay English-only unnoticed.
// Texts built from values (${...}) are skipped. Names that stay the same in every language go in KEEP.
// When it fails: add the text to _keys.json and to every web/i18n/<lang>.json, then run it again.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const i18n = path.join(web, 'i18n');
const KEEP = new Set(['SleepAnywhere', 'TruckNav Pro', 'Spotify', 'Apple Music', 'YouTube', 'SimHub', 'MOZA Pit House']);
const keys = JSON.parse(fs.readFileSync(path.join(i18n, '_keys.json'), 'utf8'));
const keySet = new Set(keys);
const problems = [];

// 1. every language has every key
const langs = fs.readdirSync(i18n).filter((f) => f.endsWith('.json') && f !== '_keys.json');
for (const f of langs) {
  const d = JSON.parse(fs.readFileSync(path.join(i18n, f), 'utf8'));
  for (const k of keys) if (!d[k]) problems.push(`${f}: no translation for "${k}"`);
}

// 2. settings texts in the code are in _keys.json
const str = (n) => `(['"])((?:\\\\.|(?!\\${n}).)*?)\\${n}`; // a quoted string; group n is the quote, n+1 the text
const patterns = [
  [new RegExp(`\\brow\\(\\s*${str(1)}\\s*,\\s*${str(3)}`, 'g'), [2, 4]],
  [new RegExp(`\\bnavRow\\([^,]+,[^,]+,\\s*${str(1)}\\s*,\\s*${str(3)}`, 'g'), [2, 4]],
  [new RegExp(`\\bpcRow\\([^,]+,\\s*${str(1)}\\s*,\\s*${str(3)}`, 'g'), [2, 4]],
  [/<h3>([^<$]+)<\/h3>/g, [1]],
  [/placeholder="([^"$]+)"/g, [1]],
  [/<p class="note">([^<$]+)<\/p>/g, [1]],
];
const unescape = (s) => s.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
let checked = 0;
for (const f of fs.readdirSync(web).filter((x) => x.endsWith('.js'))) {
  const src = fs.readFileSync(path.join(web, f), 'utf8');
  for (const [re, groups] of patterns) for (const m of src.matchAll(re)) for (const g of groups) {
    const v = m[g] && unescape(m[g]);
    if (!v || v.includes('${') || !/[A-Za-z]{2}/.test(v) || KEEP.has(v)) continue;
    checked++;
    if (!keySet.has(v)) problems.push(`${f}: "${v}" is not in web/i18n/_keys.json`);
  }
}

if (problems.length) {
  console.log(`${problems.length} text(s) can't be translated yet:`);
  for (const p of problems) console.log('  - ' + p);
  process.exit(1);
}
console.log(`${keys.length} texts in ${langs.length} languages, ${checked} settings texts checked: all passed`);
