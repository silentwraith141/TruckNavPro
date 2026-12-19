import https from 'node:https';
// Now playing + controls for the dashboard's music card.
// On Windows it runs media.ps1 (Windows media controls: Spotify desktop app or any player).
// With --sim it plays a fake playlist so the dashboard can be tested.
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

// friendly player name from the Windows app id
export function appName(id, pref, startName, album, artist) {
  const s = String(id || '') + ' ' + String(startName || '');
  if (/spotify/i.test(s)) return 'Spotify';
  if (/AppleMusic|AppleInc\.|itunes/i.test(s)) return 'Apple Music';
  if (/youtube/i.test(s)) return 'YouTube Music';
  const browser = /chrome|msedge|firefox|brave|opera|vivaldi/i.exec(String(id || ''));
  if (browser) { // a browser: music with album info is YouTube Music (plain videos have none); else name the browser
    if (album) return 'YouTube Music';
    if (artist) return 'YouTube';                 // a video: YouTube passes the channel name, no album
    if (pref === 'youtube') return 'YouTube Music';
    return { chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', brave: 'Brave', opera: 'Opera', vivaldi: 'Vivaldi' }[browser[0].toLowerCase()];
  }
  if (startName) return String(startName).slice(0, 30);       // the name Windows shows in the Start menu
  if (/^[A-Z0-9]{20,}$/.test(String(id || ''))) return 'Music';  // a random id with no known name
  return String(id || '').split('!').pop().replace(/\.exe$/i, '').replace(/^.*\./, '') || 'Music';
}
export function createMedia({ here, sim, log }) {
  const m = { state: { available: false }, art: null, artType: 'image/png', artKey: '', proc: null, simList: null, changed: () => {} };

  if (sim) {
    const list = [
      { title: 'Midnight Interstate', artist: 'The Long Haulers', album: 'Mile Markers', dur: 214 },
      { title: 'Desert Overdrive', artist: 'Route 66 Revival', album: 'Open Road', dur: 187 },
      { title: 'Chrome & Diesel', artist: 'Big Rig Radio', album: 'Night Shift', dur: 243 },
    ];
    const S = { i: 0, pos: 37, playing: true };
    const tick = () => {
      if (S.playing) S.pos += 1;
      if (S.pos >= list[S.i].dur) { S.i = (S.i + 1) % list.length; S.pos = 0; }
      const t = list[S.i];
      // two players in the simulator so the app buttons can be tried: Spotify and YouTube Music (in Chrome)
      const yt = m.pref === 'id:Chrome.SIM' || m.pref === 'youtube';
      const srcs = [{ id: 'Spotify.exe', name: 'Spotify', playing: !yt && S.playing }, { id: 'Chrome.SIM', name: 'YouTube Music', playing: yt && S.playing }];
      m.state = { available: true, app: yt ? 'YouTube Music' : 'Spotify', appId: yt ? 'Chrome.SIM' : 'Spotify.exe', srcs, srcSig: yt ? 'y' : 's', ...t, playing: S.playing, pos: S.pos, canNext: true, canPrev: true, key: `${S.i}`, at: Date.now() };
      m.artKey = `${S.i}`;
    };
    // simple generated cover so the card has art in testing
    const hues = [200, 18, 280];
    m.artFor = () => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hues[S.i]},70%,55%)"/><stop offset="1" stop-color="hsl(${hues[S.i] + 40},70%,25%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="150" cy="150" r="70" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="10"/></svg>`);
    m.artType = 'image/svg+xml';
    m.command = (c) => {
      if (c === 'toggle') S.playing = !S.playing;
      if (c === 'play') S.playing = true;
      if (c === 'pause') S.playing = false;
      if (c === 'next') { S.i = (S.i + 1) % list.length; S.pos = 0; }
      if (c === 'prev') { if (S.pos > 3) S.pos = 0; else { S.i = (S.i + list.length - 1) % list.length; S.pos = 0; } }
      tick(); m.changed();
      return true;
    };
    tick(); setInterval(tick, 1000);
    m.setSource = (v) => { m.pref = v; tick(); m.changed(); };
    return m;
  }

  if (process.platform !== 'win32') { m.command = () => false; m.setSource = (v) => { m.pref = v; }; return m; }

  const cmdFile = path.join(os.tmpdir(), `trucknav-media-cmd-${process.pid}.txt`);
  const prefFile = path.join(os.tmpdir(), `trucknav-media-pref-${process.pid}.txt`);
  try { fs.writeFileSync(prefFile, m.pref || 'auto'); } catch {}
  let seenApp = '', whyLogged = '';
  // Backup covers from Apple's free public music search (itunes.apple.com/search), by artist + title. Cached per song.
  const coverCache = new Map();
  async function lookupCover(st, key) {
    const q = `${st.artist || ''} ${st.title || ''}`.replace(/\s*[([](official|lyric|audio|video|explicit|hd|4k)[^)\]]*[)\]]/gi, '').trim();
    if (!q || coverCache.has(q)) { const c = coverCache.get(q); if (c && m.state.key === key) setCover(c, key, 'cache'); return; }
    coverCache.set(q, null);
    try {
      const hit = JSON.parse((await getUrl(`https://itunes.apple.com/search?media=music&entity=song&limit=1&term=${encodeURIComponent(q)}`)).toString('utf8')).results?.[0];
      const url = hit && hit.artworkUrl100 && hit.artworkUrl100.replace(/100x100bb/, '600x600bb');
      if (!url) { log(`music: no cover found online for "${q}"`); return; }
      const img = await getUrl(url);
      if (img.length < 100) return;
      coverCache.set(q, img); if (coverCache.size > 200) coverCache.delete(coverCache.keys().next().value);
      if (m.state.key === key && m.artSong !== key) { setCover(img, key, 'online'); log(`music: cover for "${q}" found online`); }
    } catch (e) { log('music: online cover lookup failed:', e.message + (e.cause ? ` (${e.cause.code || e.cause.message})` : '')); }
  }
  // download: fetch first; if that fails, Node's https client over IPv4 (gets around IPv6 / DNS quirks), with the real reason
  async function getUrl(url) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); }
    catch (e1) {
      const why1 = e1.cause ? (e1.cause.code || e1.cause.message) : e1.message;
      return await new Promise((ok, bad) => {
        const req = https.get(url, { family: 4, timeout: 8000, headers: { 'User-Agent': 'TruckNavPro' } }, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); getUrl(res.headers.location).then(ok, bad); return; }
          if (res.statusCode !== 200) { res.resume(); bad(new Error(`HTTP ${res.statusCode} (first try: ${why1})`)); return; }
          const parts = []; res.on('data', (d) => parts.push(d)); res.on('end', () => ok(Buffer.concat(parts)));
        });
        req.on('timeout', () => req.destroy(new Error('timed out')));
        req.on('error', (e2) => bad(new Error(`${e2.code || e2.message} (first try: ${why1})`)));
      });
    }
  }
  function setCover(img, key) { m.art = img; m.artSong = key; m.artType = img[0] === 0xff ? 'image/jpeg' : 'image/png'; m.artKey = `${key}#${(m.artVer = (m.artVer || 0) + 1)}`; m.changed(); }
  const start = () => {
    try { fs.unlinkSync(cmdFile); } catch {}
    const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'media.ps1'), '-CmdFile', cmdFile, '-PrefFile', prefFile],
      { windowsHide: true, env: { ...process.env, TNP_PARENT_PID: String(process.pid) } });
    m.proc = ps;
    let buf = '';
    ps.stdout.setEncoding('utf8');
    ps.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        try {
          const r = JSON.parse(line);
          if (r.ready) { log('music: reader started (Windows media controls)'); continue; }
          if (r.error) { log('music:', r.error); m.state = { available: false, error: r.error }; continue; }
          if (r.art !== undefined) {
            if (!r.art) { // the player gave no cover (yet): look it up by artist + title instead
              if (r.why && r.why !== m.artWhy) { m.artWhy = r.why; log('music: no album art from the player:', r.why); }
              if (m.state.key === r.key && m.state.app !== 'YouTube') lookupCover(m.state, r.key); // videos: no song lookup
              continue;
            }
            m.art = Buffer.from(r.art, 'base64'); m.artKey = `${r.key || ''}#${(m.artVer = (m.artVer || 0) + 1)}`; m.artSong = r.key;
            m.artType = m.art[0] === 0xff ? 'image/jpeg' : m.art[0] === 0x52 ? 'image/webp' : 'image/png';
            m.changed(); continue;
          }
          if (r.none) {
            if (r.why && r.why !== whyLogged) { whyLogged = r.why; log('music: could not read what is playing:', r.why); }
            if (seenApp) { seenApp = ''; log('music: nothing playing'); }
            m.state = { available: true, none: true }; m.changed(); continue;
          }
          if (r.app !== seenApp) { seenApp = r.app; log(`music: now playing from ${r.app}`); }
          const was = m.state.key, wasPlaying = m.state.playing, wasSrcs = m.state.srcSig;
          const srcs = (Array.isArray(r.srcs) ? r.srcs : []).map((x) => ({ id: x.id, name: appName(x.id, m.pref, x.name, x.album, x.artist), playing: !!x.playing }));
          const srcSig = srcs.map((x) => `${x.id}:${x.name}`).join('|');
          if (was !== r.key && m.artSong && m.artSong !== r.key) { m.art = null; m.artSong = null; m.artKey = `none#${(m.artVer = (m.artVer || 0) + 1)}`; }
          m.state = { available: true, ...r, srcs, srcSig, appId: r.app, app: appName(r.app, m.pref, r.appName, r.album, r.artist), at: Date.now() };
          if (was !== r.key || wasPlaying !== r.playing || wasSrcs !== srcSig) m.changed();
        } catch { /* partial line */ }
      }
    });
    ps.stderr.on('data', (d) => log('music reader:', String(d).trim().slice(0, 200)));
    ps.on('exit', (c) => { m.proc = null; if (c !== 1) setTimeout(start, 5000); else log('music: not available on this PC'); });
  };
  start();
  m.setSource = (v) => { m.pref = v; try { fs.writeFileSync(prefFile, v); } catch {} };
  m.command = (c) => {
    if (!m.proc || !['toggle', 'play', 'pause', 'next', 'prev'].includes(c)) return false;
    try { fs.appendFileSync(cmdFile, c + '\n'); } catch { return false; }
    return true;
  };
  return m;
}
