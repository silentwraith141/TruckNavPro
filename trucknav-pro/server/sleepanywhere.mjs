// SleepAnywhere by Tommy On-Time Creations (2.13.8): a paid game plugin that opens the game's own rest screen anywhere
// (Ctrl+F8 while stopped). It is never part of the published TruckNav Pro: a personal copy carries the player's own
// purchased files in personal/SleepAnywhere, and Setup installs them. This switches it on and off for each game by
// renaming it in the game's plugins folder (SleepAnywhere_ATS.dll <-> SleepAnywhere_ATS.dll.off), so the game skips
// it. The game only loads plugins when it starts, so a change takes effect the next time you start the game.
// The plugins folder is usually under Program Files: if TruckNav Pro may not rename there, Windows asks for permission
// on the PC.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const NAMES = { ats: 'SleepAnywhere_ATS.dll', ets2: 'SleepAnywhere_ETS2.dll' };
const PS = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const runPs = (args, ms = 20000) => new Promise((ok) => execFile(PS(), ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], { windowsHide: true, timeout: ms }, (e, out) => ok(e ? '' : String(out).trim())));
const enc = (s) => Buffer.from(s, 'utf16le').toString('base64');
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

export function createSleepAnywhere({ home, here, log }) {
  let dirs = null, finding = null;
  // the game folders: the ones typed in Setup (install.json), else found in the Steam libraries
  async function gameDirs() {
    if (dirs) return dirs;
    if (finding) return finding;
    finding = (async () => {
      const out = {};
      try { const j = JSON.parse(fs.readFileSync(path.join(home, 'install.json'), 'utf8')); for (const [k, v] of Object.entries(j.gameDirs || {})) if (NAMES[k] && v) out[k] = v; } catch {}
      if (process.platform === 'win32') for (const g of Object.keys(NAMES)) if (!out[g]) { const d = await runPs(['-File', path.join(here, 'find-game.ps1'), '-Game', g]); if (d) out[g] = d.split(/\r?\n/).pop(); }
      dirs = out; finding = null; return out;
    })();
    return finding;
  }
  const plugDir = (d) => path.join(d, 'bin', 'win_x64', 'plugins');
  function stateOf(g, d) {
    const pd = plugDir(d), n = NAMES[g];
    if (fs.existsSync(path.join(pd, n))) return 'on';
    if (fs.existsSync(path.join(pd, n + '.off'))) return 'off';
    return 'none';
  }
  async function state() {
    const ds = await gameDirs(), games = [];
    for (const [g, d] of Object.entries(ds)) { const st = stateOf(g, d); if (st !== 'none') games.push({ game: g, on: st === 'on' }); }
    return { installed: games.length > 0, on: games.some((x) => x.on), games };
  }
  async function set(on) {
    const ds = await gameDirs(), todo = [];
    for (const [g, d] of Object.entries(ds)) {
      const st = stateOf(g, d); if (st === 'none' || (st === 'on') === on) continue;
      const pd = plugDir(d), n = NAMES[g];
      todo.push(on ? [path.join(pd, n + '.off'), n] : [path.join(pd, n), n + '.off']);
    }
    const left = [];
    for (const [from, to] of todo) {
      try { fs.renameSync(from, path.join(path.dirname(from), to)); log(`SleepAnywhere: ${to}`); }
      catch (e) { if (e.code === 'EPERM' || e.code === 'EACCES') left.push([from, to]); else log('SleepAnywhere: could not switch:', e.message); }
    }
    if (left.length && process.platform === 'win32') { // Program Files: ask Windows for permission (a prompt on the PC)
      const inner = left.map(([from, to]) => `Rename-Item -LiteralPath ${q(from)} -NewName ${q(to)}`).join('; ');
      const outer = `try { Start-Process -FilePath ${q(PS())} -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-EncodedCommand','${enc(inner)}' } catch { exit 1 }`;
      await runPs(['-EncodedCommand', enc(outer)], 120000);
      log(`SleepAnywhere: switched ${on ? 'on' : 'off'} with Windows permission`);
    }
    const s = await state();
    return { ...s, ok: s.games.every((x) => x.on === on) };
  }
  return { state, set };
}
