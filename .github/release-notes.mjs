// The text of a GitHub release: the top of RELEASE_NOTES.md (what it is, how to install) and what's new since the last release.
// node .github/release-notes.mjs <version> [last released version]
import fs from 'node:fs';
const [version, last] = process.argv.slice(2).map((v) => v.replace(/^v/, ''));
const text = fs.readFileSync(new URL('../trucknav-pro/RELEASE_NOTES.md', import.meta.url), 'utf8').replace(/\r/g, '');
const [top, ...parts] = text.split(/^(?=## New in )/m);
const num = (v) => v.split('.').map(Number), newer = (a, b) => { const p = num(a), q = num(b); for (let i = 0; i < 3; i++) if ((p[i] || 0) !== (q[i] || 0)) return (p[i] || 0) > (q[i] || 0); return false; };
const all = parts.map((t) => ({ v: (/^## New in ([\d.]+\d)/.exec(t) || [])[1], t })).filter((s) => s.v && !newer(s.v, version));
if (!all.length || all[0].v !== version) { console.error(`RELEASE_NOTES.md has no "## New in ${version}" at the top`); process.exit(1); }
const pick = last ? all.filter((s) => newer(s.v, last)) : all.slice(0, 2);
process.stdout.write((top + pick.map((s) => s.t).join('')).trimEnd() + '\n');
