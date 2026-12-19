// Where TruckNav Pro keeps things you don't want to lose when you replace the app folder:
// your built maps (data), the map unpacker (unpacker) and its temporary files (work).
//
//   %LOCALAPPDATA%\TruckNavPro\data | unpacker | work
//
// Older versions kept them inside the app folder. migrate() moves them over once, so after this
// you can delete or overwrite the whole TruckNav Pro folder with a new zip.
//
// From a .bat:  node tools\storage.mjs home      -> prints the storage folder (after migrating)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HOME = process.env.TRUCKNAV_HOME
  || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'TruckNavPro');
export const DATA = path.join(HOME, 'data');
export const UNPACKER = path.join(HOME, 'unpacker');
export const WORK = path.join(HOME, 'work');

const hasMaps = (dir) => fs.existsSync(dir) && fs.readdirSync(dir).some((g) => fs.existsSync(path.join(dir, g, 'meta.json')));

function moveDir(from, to, log) {
  try { fs.renameSync(from, to); return true; }            // same drive: instant
  catch {
    try { fs.cpSync(from, to, { recursive: true }); fs.rmSync(from, { recursive: true, force: true }); return true; }
    catch (e) { log(`could not move ${from} -> ${to}: ${e.message}`); return false; }
  }
}

export function migrate(log = () => {}) {
  fs.mkdirSync(HOME, { recursive: true });
  // maps: move each game that isn't in the new place yet
  const oldData = path.join(APP, 'data');
  if (fs.existsSync(oldData) && path.resolve(oldData) !== path.resolve(DATA)) {
    fs.mkdirSync(DATA, { recursive: true });
    for (const g of fs.readdirSync(oldData)) {
      const from = path.join(oldData, g), to = path.join(DATA, g);
      if (!fs.existsSync(path.join(from, 'meta.json'))) continue;
      if (fs.existsSync(path.join(to, 'meta.json'))) continue;
      if (moveDir(from, to, log)) log(`moved your ${g.toUpperCase()} map to ${to}`);
    }
    try { if (!fs.readdirSync(oldData).length) fs.rmdirSync(oldData); } catch {}
  }
  // unpacker and work folders
  for (const [name, to] of [['unpacker', UNPACKER], ['work', WORK]]) {
    const from = path.join(APP, name);
    if (fs.existsSync(from) && !fs.existsSync(to) && path.resolve(from) !== path.resolve(to)) {
      if (moveDir(from, to, log)) log(`moved the ${name} folder to ${to}`);
    }
  }
  return { HOME, DATA, UNPACKER, WORK, hasMaps: hasMaps(DATA) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = migrate((m) => console.error(`[TruckNav Pro] ${m}`));
  const what = process.argv[2] || 'home';
  if (what === 'home') console.log(r.HOME);
  else if (what === 'hasmaps') { console.log(r.hasMaps ? 'yes' : 'no'); }
}
