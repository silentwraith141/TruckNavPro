// TruckNav Pro map probe: a one-time look inside your game's map files for water and bridges.
// It writes a short report (what the ground, roads and models are made of) and a list of places that look like
// water, so we can tell whether a water layer can be built from the game itself. It changes nothing.
// Run by water-test.bat (copied into the map unpacker's parser folder and run there with tsx).
// usage: npx tsx packages/clis/parser/trucknav-probe.ts <game folder> <output folder>
import { ItemType } from '@truckermudgeon/map/constants';
import fs from 'fs';
import path from 'path';
import { CombinedEntries } from './game-files/combined-entries';
import { ScsArchive } from './game-files/scs-archive';
// exported by TruckNav's tools/patch-unpacker.mjs
import { trucknavRawSector } from './game-files/sector-parser';

const [gameDir, outDir] = process.argv.slice(2);
if (!gameDir || !outDir) {
  console.log('usage: trucknav-probe.ts <game folder> <output folder>');
  process.exit(1);
}
const WATER = /water|river|lake|pond|sea|ocean|wave|swamp|marsh|creek|shore|beach|bay|harbo/i;
const BRIDGE = /bridge|brdg|brid|viad|overp|flyov|deck|pillar|pier/i;

const required = new Set(['base.scs', 'base_map.scs', 'base_share.scs', 'core.scs', 'def.scs', 'locale.scs', 'version.scs']);
const archives = fs
  .readdirSync(gameDir)
  .filter(f => f.endsWith('.scs') && (required.has(f) || f.startsWith('dlc')))
  .map(f => new ScsArchive(path.join(gameDir, f), f));
const entries = new CombinedEntries(archives);
const mapDir = entries.directories.get('map');
if (!mapDir) throw new Error('no map folder in the game files');
const mbd = mapDir.files.find(f => f.endsWith('.mbd'));
if (!mbd) throw new Error('no .mbd file');
const map = mbd.replace(/\.mbd$/, '');
const sectorDir = entries.directories.get(`map/${map}`);
if (!sectorDir) throw new Error('no sector folder');

type Tally = Map<string, number>;
const tally = (t: Tally, k: unknown, n = 1) => {
  if (k === undefined || k === null || k === '') return;
  const s = String(k);
  t.set(s, (t.get(s) ?? 0) + n);
};
const T = {
  itemTypes: new Map() as Tally,
  sectorFileKinds: new Map() as Tally,
  terrainMaterials: new Map() as Tally, // number of quad cells
  terrainProfiles: new Map() as Tally,
  terrainEdges: new Map() as Tally,
  bezierMaterials: new Map() as Tally,
  models: new Map() as Tally,
  roadRailings: new Map() as Tally,
  roadEdges: new Map() as Tally,
  roadProfiles: new Map() as Tally,
  roadTemplates: new Map() as Tally,
  roadMaterials: new Map() as Tally,
  roadLooks: new Map() as Tally,
  roadFlags: new Map() as Tally,
};
const spots: string[] = ['kind,name,x,y,height'];
let sectors = 0, failed = 0;

for (const f of sectorDir.files) tally(T.sectorFileKinds, path.extname(f) || f);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function visit(it: any) {
  const type = it.version as number;
  tally(T.itemTypes, ItemType[type] ?? type);
  const pos = it.pos ?? [0, 0, 0];
  const spot = (kind: string, name: string) => {
    if (spots.length < 200000) spots.push(`${kind},${name},${Math.round(pos[0])},${Math.round(pos[2])},${Math.round(pos[1])}`);
  };
  if (type === ItemType.Terrain) {
    for (const q of [it.rightQuad, it.leftQuad]) {
      if (!q) continue;
      const cells = Math.max(1, (q.sizeX || 0) * (q.sizeY || 0));
      for (const m of q.materials ?? []) {
        tally(T.terrainMaterials, m.token, cells);
        if (WATER.test(String(m.token))) spot('terrain', m.token);
      }
    }
    for (const t of it.terrains ?? []) {
      tally(T.terrainProfiles, t.profile);
      if (WATER.test(String(t.profile))) spot('terrain-profile', t.profile);
    }
    tally(T.terrainEdges, it.rightEdge);
    tally(T.terrainEdges, it.leftEdge);
  } else if (type === ItemType.BezierPatch) {
    for (const m of it.quadInfo?.materials ?? []) {
      tally(T.bezierMaterials, m.token);
      if (WATER.test(String(m.token))) spot('patch', m.token);
    }
  } else if (type === ItemType.Model) {
    tally(T.models, it.token);
    if (WATER.test(String(it.token))) spot('model', it.token);
    if (BRIDGE.test(String(it.token))) spot('bridge-model', it.token);
  } else if (type === ItemType.Road) {
    tally(T.roadLooks, it.roadLook);
    tally(T.roadMaterials, it.material);
    for (const r of it.railings ?? []) { tally(T.roadRailings, r.rightRailing); tally(T.roadRailings, r.leftRailing); }
    for (const k of ['rightEdgeRight', 'rightEdgeLeft', 'leftEdgeRight', 'leftEdgeLeft']) tally(T.roadEdges, it[k]);
    tally(T.roadProfiles, it.rightProfile); tally(T.roadProfiles, it.leftProfile);
    for (const k of ['rightTemplateVariant', 'leftTemplateVariant', 'rightTemplateLook', 'leftTemplateLook']) tally(T.roadTemplates, it[k]);
    const flags = (it.flags >>> 0).toString(16);
    tally(T.roadFlags, flags);
    const names = [it.material, it.rightProfile, it.leftProfile, it.rightEdgeRight, it.leftEdgeLeft, ...(it.railings ?? []).flatMap((r: { rightRailing: string; leftRailing: string }) => [r.rightRailing, r.leftRailing])].map(String);
    const b = names.find(n => BRIDGE.test(n));
    if (b) spot('bridge-road', b);
  } else if (type === ItemType.Compound) {
    for (const c of it.childItems ?? []) visit(c);
  }
}

const files = sectorDir.files.filter(f => f.endsWith('.base') || f.endsWith('.aux'));
console.log(`Reading ${files.length} map sector files (a few minutes)...`);
for (const f of files) {
  const e = entries.files.get(`map/${map}/${f}`);
  if (!e) continue;
  try {
    const sector = trucknavRawSector(e.read());
    for (const it of sector.items) visit(it);
    sectors++;
  } catch {
    failed++;
  }
  if (sectors % 500 === 0) console.log(`  ${sectors} of ${files.length}`);
}

const top = (t: Tally, n: number, re?: RegExp) =>
  [...t.entries()]
    .filter(([k]) => !re || re.test(k))
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => `  ${v}\t${k}`)
    .join('\n') || '  (none)';
const report = [
  `TruckNav Pro map probe, ${new Date().toISOString()}`,
  `map: ${map}, sectors read: ${sectors}, failed: ${failed}, archives: ${archives.map(a => a.scsSource).join(' ')}`,
  `\n== files in the sector folder\n${top(T.sectorFileKinds, 30)}`,
  `\n== item types\n${top(T.itemTypes, 60)}`,
  `\n== ground materials that look like water\n${top(T.terrainMaterials, 80, WATER)}`,
  `\n== ground materials (most used)\n${top(T.terrainMaterials, 120)}`,
  `\n== ground profiles that look like water\n${top(T.terrainProfiles, 60, WATER)}`,
  `\n== ground profiles (most used)\n${top(T.terrainProfiles, 80)}`,
  `\n== ground edges\n${top(T.terrainEdges, 60)}`,
  `\n== patch materials\n${top(T.bezierMaterials, 60)}`,
  `\n== models that look like water\n${top(T.models, 80, WATER)}`,
  `\n== models that look like bridges\n${top(T.models, 120, BRIDGE)}`,
  `\n== models (most used)\n${top(T.models, 80)}`,
  `\n== road railings\n${top(T.roadRailings, 100)}`,
  `\n== road edges\n${top(T.roadEdges, 100)}`,
  `\n== road profiles\n${top(T.roadProfiles, 60)}`,
  `\n== road templates\n${top(T.roadTemplates, 60)}`,
  `\n== road materials\n${top(T.roadMaterials, 60)}`,
  `\n== road looks\n${top(T.roadLooks, 80)}`,
  `\n== road flags\n${top(T.roadFlags, 40)}`,
  `\nplaces listed in the spots file: ${spots.length - 1}`,
].join('\n');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'TruckNav map probe.txt'), report);
fs.writeFileSync(path.join(outDir, 'TruckNav map probe spots.csv'), spots.join('\n'));
console.log(report.split('\n').slice(0, 3).join('\n'));
console.log(`\nSaved "TruckNav map probe.txt" and "TruckNav map probe spots.csv" in ${outDir}`);
