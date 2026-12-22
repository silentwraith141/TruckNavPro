// Button box / wheel / keyboard controls: runs controls.ps1 (Windows), keeps the assignments in controls.json,
// and turns a press into an action. Music actions run here (once, however many screens are open);
// the rest are sent to the screens. The simulator offers /api/sim/press instead of real controllers.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const ACTIONS = [
  // [id, where it runs]
  ['zoom_in', 'screen'], ['zoom_out', 'screen'], ['auto_zoom', 'screen'], ['follow', 'screen'], ['overview', 'screen'],
  ['view3d', 'screen'], ['north_up', 'screen'], ['voice', 'screen'], ['repeat', 'screen'],
  ['scr_dash', 'screen'], ['scr_map', 'screen'], ['scr_gauges', 'screen'], ['scr_music', 'screen'], ['scr_job', 'screen'], ['scr_log', 'screen'], ['report', 'screen'],
  ['music_play', 'pc'], ['music_next', 'pc'], ['music_prev', 'pc'],
];
const IDS = new Set(ACTIONS.map((a) => a[0]));

export function createControls({ home, here, sim, log, onAction, onMusic }) {
  const file = path.join(home, 'controls.json');
  let cfg = { enabled: true, binds: {} };
  try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); if (c && typeof c === 'object') cfg = { enabled: c.enabled !== false, binds: c.binds || {} }; } catch {}
  const save = () => { try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(file, JSON.stringify(cfg, null, 1)); } catch (e) { log('controls: could not save:', e.message); } };
  let proc = null, devices = [], many = [], learning = null, lastPress = null, restartT = null;

  const sameInput = (a, b) => (a.key != null ? a.key === b.key : a.dev === b.dev && a.b === b.b);
  const label = (inp) => (inp.key != null ? `Key ${inp.name}` : `${inp.name} · ${inp.b > 100 ? ['hat up', 'hat right', 'hat down', 'hat left'][inp.b - 101] : 'button ' + inp.b}`);
  const watchedKeys = () => [...new Set(Object.values(cfg.binds).flat().filter((i) => i.key != null).map((i) => i.key))];
  const tell = (line) => { try { if (proc && proc.stdin.writable) proc.stdin.write(line + '\n'); } catch {} };

  function press(inp) {
    lastPress = { ...inp, label: label(inp), at: Date.now() };
    if (learning) { const l = learning; learning = null; tell('learn 0'); l(inp); return; }
    if (!cfg.enabled) return;
    for (const [action, list] of Object.entries(cfg.binds)) {
      if (!list.some((b) => sameInput(b, inp))) continue;
      if (action.startsWith('music_')) onMusic({ music_play: 'toggle', music_next: 'next', music_prev: 'prev' }[action]);
      else onAction(action);
    }
  }

  function start() {
    if (sim || process.platform !== 'win32' || proc) return;
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    proc = spawn(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'controls.ps1'), '-ParentPid', String(process.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = '';
    proc.stdout.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.t === 'devs') {
          devices = m.list || []; const nb = Array.isArray(m.nb) ? m.nb : [];
          many = devices.filter((_, k) => nb[k] > 32);
          log(`controls: ${devices.length ? devices.map((d, k) => (nb[k] ? `${d} (${nb[k]} buttons)` : d)).join(', ') : 'no game controllers found'}`);
        }
        else if (m.t === 'btn') press({ dev: m.dev, name: m.name, b: m.b });
        else if (m.t === 'key') press({ key: m.vk, name: m.name });
      }
    });
    proc.stderr.on('data', (d) => log('controls:', String(d).trim().split('\n')[0]));
    proc.on('exit', (code) => { proc = null; if (cfg.enabled) { clearTimeout(restartT); restartT = setTimeout(start, 5000); } if (code) log(`controls: reader stopped (${code})`); });
    tell('keys ' + watchedKeys().join(','));
  }
  function stop() { clearTimeout(restartT); if (proc) { tell('quit'); const p = proc; proc = null; setTimeout(() => { try { p.kill(); } catch {} }, 800); } }

  if (cfg.enabled) start();

  return {
    state() {
      return { enabled: cfg.enabled, available: sim || process.platform === 'win32', devices, many, actions: ACTIONS.map((a) => a[0]),
        binds: Object.fromEntries(Object.entries(cfg.binds).map(([k, v]) => [k, v.map((i) => ({ ...i, label: label(i) }))])), learning: !!learning };
    },
    setEnabled(on) { cfg.enabled = !!on; save(); if (on) start(); else stop(); },
    // waits for the next press (up to 10 s) and assigns it to the action
    learn(action) {
      if (!IDS.has(action)) return Promise.resolve({ error: 'Unknown action' });
      if (!cfg.enabled) { cfg.enabled = true; save(); }
      start();
      return new Promise((ok) => {
        const t = setTimeout(() => { if (learning === done) { learning = null; tell('learn 0'); } ok({ error: 'No button was pressed' }); }, 10000);
        function done(inp) {
          clearTimeout(t);
          for (const k of Object.keys(cfg.binds)) cfg.binds[k] = cfg.binds[k].filter((b) => !sameInput(b, inp)); // one action per button
          (cfg.binds[action] ||= []).push(inp);
          for (const k of Object.keys(cfg.binds)) if (!cfg.binds[k].length) delete cfg.binds[k];
          save(); tell('keys ' + watchedKeys().join(','));
          log(`controls: ${label(inp)} → ${action}`);
          ok({ ok: true, label: label(inp) });
        }
        learning = done; tell('learn 1');
      });
    },
    clear(action) { delete cfg.binds[action]; save(); tell('keys ' + watchedKeys().join(',')); return { ok: true }; },
    simPress(inp) { press(inp); },
    lastPress: () => lastPress,
    stop,
  };
}
