import fs from 'node:fs'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url';
const web = fileURLToPath(new URL('../web/', import.meta.url)); // works on Windows too (2.14.5)
for (const lang of ['de', 'fr', 'nl']) {
  const ctx = { window: {}, document: { currentScript: null, documentElement: {}, addEventListener() {}, querySelectorAll: () => [] }, navigator: { languages: [lang] },
    localStorage: { getItem: () => null }, MutationObserver: function () { this.observe = () => {}; }, console,
    XMLHttpRequest: function () { let u; this.open = (_, x) => { u = x; }; this.send = () => { const f = web + u; this.status = fs.existsSync(f) ? 200 : 404; this.responseText = this.status === 200 ? fs.readFileSync(f, 'utf8') : ''; }; } };
  ctx.window = ctx; ctx.TNP_NO_CONFIG = true; vm.createContext(ctx);
  try { vm.runInContext(fs.readFileSync(web + 'i18n.js', 'utf8'), ctx); } catch (e) { console.log('load error', e.message); }
  const tr = ctx.I18N && ctx.I18N.tr; if (!tr) { console.log('no I18N.tr'); continue; }
  console.log(`== ${lang}`);
  for (const s of ['At the roundabout, turn right onto I 70 East', 'In 5 miles, at the roundabout, turn left', 'Exit the roundabout onto Main St', 'Exit the roundabout',
    'Your destination is on the right', 'In half a mile, your destination is on the left', 'At the roundabout, take the 2nd exit onto Main St', 'Turn right, then turn right', 'In 500 meters, take the ferry to Heraklion', 'Take the ferry to Patras'])
    console.log(`  ${s}  →  ${tr(s)}`);
}
