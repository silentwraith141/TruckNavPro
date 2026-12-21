// Runs every logic test (no game, no map, no browser needed). From the repository root: node tests/run-all.mjs
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dir = path.dirname(fileURLToPath(import.meta.url)) + path.sep; // works on Windows too
const tests = [
  ['turntest.mjs', 'Turn instructions at 22 junction layouts'],
  ['ringtest.mjs', 'Roundabouts built from road pieces (and look-alikes)'],
  ['fixtest.mjs', 'Turns near the destination, one-piece roundabouts, arcs, U-turn junctions'],
  ['sidetest.mjs', 'Which side the destination is on'],
  ['yardtest.mjs', 'Yard outline and the turn out of the gate'],
  ['tracktest.mjs', 'Following the truck along the route (curves, loops, leaving the route)'],
  ['reroutetest.mjs', 'Rerouting after a wrong turn, and the game\'s route with a stop added in game'],
  ['plannertest.mjs', 'Sleep planner after you sleep, in towns and on the highway'],
  ['ferrytest.mjs', 'Ferries: take the ferry, the crossing, and the far port'],
  ['starttest.mjs', 'Where a route starts (long road pieces, the game route after a U-turn)'],
  ['voicesim.mjs', 'What the voice says on simulated drives (read the output)'],
  ['trtest.mjs', 'New spoken sentences translate'],
  ['i18ntest.mjs', 'Every settings text can be translated, in every language'],
];
for (const [f, what] of tests) {
  console.log(`\n=== ${what} (${f})`);
  try { process.stdout.write(execFileSync('node', [dir + f], { encoding: 'utf8' })); } catch (e) { console.log('ERROR', e.stdout || '', e.message); }
}
