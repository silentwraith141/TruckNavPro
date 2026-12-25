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
  ['leftovertest.mjs', 'Leftover road lines: taken out where the game has the road'],
  ['starttest.mjs', 'Where a route starts (long road pieces, the game route after a U-turn)'],
  ['voicesim.mjs', 'What the voice says on simulated drives (read the output)'],
  ['trtest.mjs', 'New spoken sentences translate'],
  ['bridgetest.mjs', 'Bridges and overpasses, including roads over the middle of a junction'],
  ['hairpintest.mjs', 'Roads that turn straight back on themselves are cut there'],
  ['scenerytest.mjs', 'Hidden roads drawn at highway junctions, hidden town streets left off'],
  ['lanetest.mjs', 'One-way roads line up with the junction lanes they run into'],
  ['gameroadstest.mjs', 'Close-up roads from the game\'s own pieces: lanes, centre gaps, lanes added and dropped'],
  ['surfacetest.mjs', 'Overpasses cross square, small roundabouts keep their island'],
  ['markingtest.mjs', 'Painted lines: lanes, merges, junctions, shoulders, and each country\'s rules'],
  ['routelinetest.mjs', 'The route line sits in the lanes that go your way'],
  ['drylandtest.mjs', 'Land under towns, water kept round bridges'],
  ['i18ntest.mjs', 'Every settings text can be translated, in every language'],
  ['zoomouttest.mjs', 'The zoomed-out map has its roads and its state lines'],
  ['moneytest.mjs', 'The company\'s money: saves, hired drivers, fuel, the live balance'],
  ['logbooktest.mjs', 'The log book\'s duties and remarks, and the problem report'],
  ['gaugestest.mjs', 'The gauge cluster: numbers from a recorded drive, lamps in the same order everywhere'],
  ['pickuptest.mjs', 'Directions stay until the pickup, and the road has no holes there'],
];
const bad = [];
for (const [f, what] of tests) {
  console.log(`\n=== ${what} (${f})`);
  try { const out = execFileSync('node', [dir + f], { encoding: 'utf8' }); process.stdout.write(out); if (/^\s*(FAIL|not ok)\b/m.test(out)) bad.push(f); } catch (e) { bad.push(f); console.log('ERROR', e.stdout || '', e.message); }
}
if (bad.length) { console.log(`\nFAILED: ${bad.join(', ')}`); process.exitCode = 1; } // so a release with a failing test isn't published (2.18.1)
