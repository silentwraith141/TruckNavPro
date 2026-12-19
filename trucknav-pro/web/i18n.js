// Translations. The language is: your choice in Settings → General, else the one picked in TruckNav Pro Setup,
// else the browser's. Files: web/i18n/<code>.json, { "English text": "translation" }.
// A key may hold {placeholders}: "Low fuel · {d} left" also matches "Low fuel · 12 mi left", and the captured parts are
// translated too when they are known phrases ("In {d}, {turn}" → "In 2 miles, turn left").
// The page is translated as it's drawn (text and title / placeholder / aria-label), so most screens need no code
// changes. Things that aren't fixed text — song titles, city and company names — simply don't match and stay as they are.
// Shared by the app (web/) and Setup's window (setup/ui.html), which serves the same files.
(function () {
  const LANGS = { en: 'English', de: 'Deutsch', fr: 'Français', es: 'Español', it: 'Italiano', pl: 'Polski', nl: 'Nederlands', 'pt-BR': 'Português (Brasil)' };
  const VOICE = { en: 'en', de: 'de', fr: 'fr', es: 'es', it: 'it', pl: 'pl', nl: 'nl', 'pt-BR': 'pt' };
  const base = (document.currentScript && document.currentScript.dataset.base) || '';
  const getSync = (url) => { try { const x = new XMLHttpRequest(); x.open('GET', url, false); x.send(); return x.status === 200 ? x.responseText : null; } catch { return null; } };
  const norm = (l) => { if (!l) return ''; if (LANGS[l]) return l; const s = String(l).toLowerCase(); if (s.startsWith('pt')) return 'pt-BR'; const two = s.slice(0, 2); return LANGS[two] ? two : ''; };

  let saved = ''; try { saved = (JSON.parse(localStorage.getItem('tnp.settings') || '{}') || {}).lang || ''; } catch {}
  let installed = ''; if (!window.TNP_NO_CONFIG) try { installed = (JSON.parse(getSync(base + 'api/config') || '{}') || {}).lang || ''; } catch {}
  const browser = (navigator.languages || [navigator.language]).map(norm).find(Boolean) || 'en';
  const lang = norm(saved) || norm(installed) || browser || 'en';

  const exact = new Map(), lower = new Map(), patterns = [], raw = new Map();
  if (lang !== 'en') {
    let dict = {}; try { dict = JSON.parse(getSync(`${base}i18n/${lang}.json`) || '{}'); } catch {}
    for (const [k, v] of Object.entries(dict)) {
      if (!v || k.startsWith('_')) continue;
      raw.set(k, v);
      if (k.includes('{')) {
        // what each placeholder may hold: {n} {p} numbers, {d} {t} a distance or time (has a digit), {v} {c} a version, others anything
        const kind = { n: '([\\d.,]+%?)', p: '([\\d.,]+%?)', d: '([^:]*?(?:\\d|mile|kilomet)[^:]*?)', t: '([^:]*?\\d[^:]*?)', v: '([\\w.\\-]+)', c: '([\\w.\\-]+)', k: '(\\S+(?: \\S+)?)' };
        const names = []; const src = '^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{(\w+)\\?\}/g, (_, n) => { names.push(n); return kind[n] || '(.+?)'; }) + '$';
        patterns.push({ re: new RegExp(src), names, to: v, len: k.length });
      } else { exact.set(k, v); lower.set(k.toLowerCase(), v); }
    }
    patterns.sort((a, b) => b.len - a.len); // most specific first
  }
  const numeric = /^[\s\d.,:%+\-–—·/×°'"$€£¥()]*(mi|km|m|ft|h|min|s|mph|km\/h|kg|t|lb|psi|bar|V|°F|°C|rpm|L|gal)?[\s\d.,:%]*$/i;

  function tr(text, depth = 0) {
    if (lang === 'en' || text == null) return text;
    const s = String(text); const core = s.trim(); if (!core || numeric.test(core) || depth > 3) return s;
    const lead = s.slice(0, s.indexOf(core)), tail = s.slice(s.indexOf(core) + core.length);
    let out = exact.get(core);
    if (out == null) { const lw = lower.get(core.toLowerCase()); if (lw != null) out = /^[a-z]/.test(core) ? lw.replace(/^./, (c) => c.toLowerCase()) : lw; }
    // an instruction inside a sentence starts lowercase ("In 2 miles, turn left onto …"): match it as a sentence start
    const cap = /^[a-z]/.test(core) ? core[0].toUpperCase() + core.slice(1) : null;
    if (out == null) for (const p of patterns) {
      let m = p.re.exec(core), low = false;
      if (!m && cap) { m = p.re.exec(cap); low = !!m; }
      if (!m) continue;
      const vals = {}; p.names.forEach((n, i) => { vals[n] = tr(m[i + 1], depth + 1); });
      out = p.to.replace(/\{(\w+)\}/g, (_, n) => (vals[n] != null ? vals[n] : ''));
      if (low && lang !== 'de') out = out.replace(/^./, (c) => c.toLowerCase()); // German keeps its capitals
      break;
    }
    return out == null ? s : lead + out + tail;
  }
  // t("Low fuel · {d} left", { d }) for code that builds text: translate the template, then fill it in
  function t(key, vars) {
    let s = lang === 'en' ? key : (raw.get(key) ?? key);
    if (vars) s = s.replace(/\{(\w+)\}/g, (_, n) => (vars[n] != null ? vars[n] : ''));
    return s;
  }

  // translate the page as it changes
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const skip = (el) => el && el.closest && el.closest('[data-noi18n], script, style, textarea, canvas, .mu-title, .mu-artist, .mu-album');
  function doText(node) {
    const v = node.nodeValue; if (!v || !v.trim()) return;
    if (node.__tnpOut === v) return; // already ours
    if (skip(node.parentElement)) return;
    const o = tr(v); if (o !== v) { node.__tnpOut = o; node.nodeValue = o; }
  }
  function doEl(el) {
    if (el.nodeType !== 1 || skip(el)) return;
    for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const o = tr(v); if (o !== v) el.setAttribute(a, o); } }
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === 3) doText(n);
      else if (!skip(n)) for (const a of ATTRS) { const v = n.getAttribute(a); if (v) { const o = tr(v); if (o !== v) n.setAttribute(a, o); } }
    }
  }
  function startObserver() {
    if (lang === 'en' || !document.body) return;
    doEl(document.body);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') { const v = m.target.getAttribute(m.attributeName); if (v && !skip(m.target)) { const o = tr(v); if (o !== v) m.target.setAttribute(m.attributeName, o); } }
        else for (const n of m.addedNodes) n.nodeType === 3 ? doText(n) : doEl(n);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver); else startObserver();
  document.documentElement.lang = lang;

  window.t = t;
  window.I18N = { lang, LANGS, voiceLang: VOICE[lang] || 'en', tr, installed: norm(installed), browser };
})();
