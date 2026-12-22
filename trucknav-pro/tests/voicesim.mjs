// Runs the app's own voice functions (pulled out of web/app.js) on simulated drives and prints what would be said.
import fs from 'node:fs'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url';
const src = fs.readFileSync(process.argv[2] || fileURLToPath(new URL('../web/app.js', import.meta.url)), 'utf8').split('\n');
const NAMES = ['spokenDist', 'sayRoad', 'ORD', 'rbOff', 'exitText', 'maneuverText', 'say', 'laneHint', 'VOICE_FORGET_MS', 'turnKey', 'voiceStage', 'voiceSaid', 'ringExit', 'NOW_TYPES', 'voiceTick', 'hookWaiting', 'HOLD_M', 'holdTurn'];
let code = '';
for (const nm of NAMES) {
  const i = src.findIndex((l) => l.startsWith(`function ${nm}(`) || l.startsWith(`const ${nm} =`) || l.startsWith(`const ${nm}=`));
  if (i < 0) continue;
  let j = i + 1; while (j < src.length && !/^(function |const |let |var |\/\/|async function )/.test(src[j]) && src[j] !== '') j++;
  code += src.slice(i, j).join('\n') + '\n';
}
const said = [];
const ctx = { console, Math, Date: { now: () => 1.7e12 + ctx.__now }, Map, Set, __now: 0,
  S: { spoken: new Map(), t: { speed: 10, distScale: 20 }, nav: null, route: null }, SET: {}, P: () => ({ voiceNav: true, turnNav: true }),
  voiceReady: true, speaksHere: () => true, pickVoice: () => null, splitScripts: (t) => [[t, null]], foreignVoice: () => null, voiceLang: () => 'en', imperial: () => true, lanesNow: () => '',
  speechSynthesis: { speak: (u) => said.push(`${(ctx.__now / 1000).toFixed(0).padStart(4)}s  ${u.text}`), cancel() {} },
  watchVoice() {}, SpeechSynthesisUtterance: function (t) { this.text = t; }, window: { speechSynthesis: {} } };
vm.createContext(ctx); vm.runInContext(code + '\nthis.voiceTick = voiceTick; this.holdTurn = holdTurn;', ctx);
// a straight route along x; maneuvers at distances d. Drive it with a speed profile (m/s by distance), 4 updates a second.
function drive(maneuvers, speedAt, opts = {}) {
  const { from = 0, to, label = 'Dest', t0 = 0 } = opts;
  const ms = maneuvers.map((m) => ({ mod: '', angle: m.type === 'turn' ? 90 : 0, x: m.d, y: 0, ...m }));
  ctx.S.route = { label, maneuvers: ms };
  let along = from, now = t0;
  while (along < to) {
    const v = speedAt(along); ctx.S.t = { speed: v, distScale: 20 }; ctx.__now = now;
    const next = ms.find((m) => m.d > along + 5) || ms[ms.length - 1];
    const after = ms.find((m) => m.d > next.d + 1);
    ctx.S.nav = { label, next: { ...next, dist: Math.max(0, next.d - along) }, then: after && after.d - next.d < 400 ? after : null, arrived: next.type === 'arrive' && next.d - along < 10, inYard: !!(opts.yardUntil && along < opts.yardUntil) };
    ctx.S.nav.along = along; ctx.holdTurn(); ctx.voiceTick();
    along += v * 0.25; now += 250;
  }
  return now;
}
const out = (title) => { console.log(`\n## ${title}`); console.log(said.splice(0).join('\n') || '   (nothing said)'); ctx.S.spoken.clear(); ctx.S.spokenSeen?.clear(); ctx.S.spokenAt?.clear(); };
// A: two right turns 15 s apart in town (different streets, same words)
drive([{ type: 'turn', mod: 'right', d: 600 }, { type: 'turn', mod: 'right', d: 800 }, { type: 'arrive', d: 3000 }], () => 12, { to: 900 });
out('A. Two right turns close together');
// B: the same junction again a few minutes later (e.g. pickup, then back out for the delivery)
ctx.S.spoken.clear(); ctx.S.spokenSeen?.clear();
let t = drive([{ type: 'turn', mod: 'left', d: 500 }, { type: 'arrive', d: 5000 }], () => 12, { to: 560, label: 'Same' });
drive([{ type: 'turn', mod: 'left', d: 500 }, { type: 'arrive', d: 5000 }], () => 12, { to: 560, label: 'Same', t0: t + 300000 });
out('B. Same junction, passed again 5 minutes later (same destination name)');
// C: highway turn: 27 m/s, braking hard to 8 m/s over the last 400 m
drive([{ type: 'turn', mod: 'right', d: 4000 }, { type: 'arrive', d: 9000 }], (a) => (a < 3600 ? 27 : Math.max(8, 27 - (a - 3600) * 0.05)), { to: 4050, label: 'Hwy' });
out('C. Highway, then braking hard for a right turn');
// D: roundabout, 2nd exit, ring 90 m long
drive([{ type: 'roundabout', mod: 'right', exitNo: 2, len: 90, road: 'Main St', d: 700 }, { type: 'arrive', d: 4000 }], () => 9, { to: 820, label: 'RB' });
out('D. Roundabout, 2nd exit (90 m ring)');
// E: roundabout without an exit number in the map data
drive([{ type: 'roundabout', mod: 'right', exitNo: 0, len: 60, d: 500 }, { type: 'arrive', d: 4000 }], () => 9, { to: 580, label: 'RB2' });
out('E. Roundabout, exit number unknown');
// F: arriving, destination on the right
drive([{ type: 'arrive', side: 'right', d: 1500 }], (a) => (a < 1200 ? 20 : 8), { to: 1480, label: 'Yard' });
out('F. Destination on the right');
// G: missed it, rerouted round the block, back at the same junction a minute later (same destination)
ctx.S.spoken.clear(); ctx.S.spokenSeen?.clear();
t = drive([{ type: 'turn', mod: 'right', d: 400 }, { type: 'arrive', d: 5000 }], () => 10, { to: 420, label: 'Loop' });
drive([{ type: 'turn', mod: 'right', d: 400 }, { type: 'arrive', d: 5000 }], () => 10, { to: 420, label: 'Loop', t0: t + 60000 });
out('G. Same junction again 1 minute later (rerouted round the block)');
// H: a quick right-left in town, 120 m apart, steady 10 m/s
drive([{ type: 'turn', mod: 'right', d: 500 }, { type: 'turn', mod: 'left', d: 620 }, { type: 'arrive', d: 4000 }], () => 10, { to: 700, label: 'Town' });
out('H. Right then left 120 m apart, steady town speed');

// I: big anticlockwise roundabout, 3rd exit (ring 250 m)
drive([{ type: 'roundabout', mod: 'left', exitNo: 3, len: 250, road: 'A 4', d: 700, cw: false }, { type: 'arrive', d: 4000 }], () => 9, { to: 990, label: 'RB3' });
out('I. Anticlockwise roundabout, 3rd exit, 250 m round');
drive([{ type: 'roundabout', mod: 'right', exitNo: 3, len: 250, d: 700, cw: true }, { type: 'arrive', d: 4000 }], () => 9, { to: 990, label: 'RB3uk' });
out('J. Clockwise (UK) roundabout, 3rd exit');
// K: a right turn 100 m after leaving the yard (in the yard until 60 m)
drive([{ type: 'turn', mod: 'left', d: 40 }, { type: 'turn', mod: 'right', d: 400 }, { type: 'arrive', d: 4000 }], () => 6, { to: 420, label: 'Yard', yardUntil: 60 });
out('K. Starting in a yard (a turn inside it, then out onto the road)');
