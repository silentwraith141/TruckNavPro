// Close-up roads from the game's own road pieces (tools/gameroads.mjs, 2.16.0)
import { gameRoads, halfGap, laneShift, lookClass, shiftRight, measureGaps } from '../tools/gameroads.mjs';
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const lane = (k, n) => Array(n).fill('traffic_lane.road.' + k), look = (l, r, extra = {}) => ({ name: '', lanesLeft: lane('divided', l), lanesRight: lane('divided', r), shoulderSpaceLeft: 0.5, shoulderSpaceRight: 1.2, ...extra });
// where the lanes sit
ok(laneShift(0, 1) === -2.25 && laneShift(0, 3) === -2.25, 'a 1- or 3-lane one-way road sits half a lane left of its line');
ok(laneShift(0, 2) === 0 && laneShift(2, 2) === 0, 'a 2-lane one-way road and a two-way road sit on it');
ok(laneShift(1, 0) === 2.25, 'lanes against the line: the other side');
ok(halfGap(look(2, 2, { offset: 5.5 })) === 5.5, 'the centre gap is the look\'s own');
ok(halfGap(look(2, 2, { name: 'us 2-1-2 country 1' })) === 2.25, '"2-1-2": a turn lane in the middle');
ok(halfGap(look(3, 2, { name: 'us 2-1-2 city ai1 0' })) === 0, '"2-1-2" with the turn lane counted already: no gap');
const q = shiftRight([0, 0, 0, -10], 2); ok(Math.abs(q[0] - 2) < 1e-9 && Math.abs(q[2] - 2) < 1e-9, 'driving north, right is east');
// road types
ok(lookClass(look(0, 2)) === 1 && lookClass({ lanesLeft: [], lanesRight: lane('motorway', 2) }) === 0 && lookClass({ lanesLeft: [], lanesRight: lane('freeway.low_density', 2) }) === 0, 'highways of both games are known');
ok(lookClass({ lanesLeft: ['traffic_lane.no_vehicles.dirt'], lanesRight: ['traffic_lane.no_vehicles.dirt'] }) === 2, 'a dirt road is a road');
ok(lookClass({ lanesLeft: [], lanesRight: ['traffic_lane.rail.train'] }) === null, 'rail is not');
// a merge: 2 lanes become 3 (US-54 at Jefferson City): each piece keeps its own lanes
const nodes = new Map(); for (let i = 0; i < 8; i++) nodes.set('n' + i, { x: i * 100, y: 0, rotation: 0 });
const looks = new Map([['two', look(0, 2)], ['three', look(0, 3)], ['narrow', look(1, 1)]]);
const R = (a, b, l, hidden = false) => ({ startNodeUid: 'n' + a, endNodeUid: 'n' + b, look: l, hidden, length: 100 });
{ const g = gameRoads({ roads: [R(0, 1, 'two'), R(1, 2, 'two'), R(2, 3, 'three'), R(3, 4, 'three', true)], nodes, looks });
  ok(g.length === 2, 'pieces of one kind that carry on become one line, a new lane count starts a new one');
  const a = g.find((r) => r.props.right === 2), b = g.find((r) => r.props.right === 3);
  ok(a && a.pts[0] === 0 && a.pts[a.pts.length - 2] === 200, 'the 2-lane stretch runs over both its pieces'); ok(b && b.shift === -2.25 && b.pts[b.pts.length - 2] === 300, 'the 3-lane stretch has 3 lanes, and stops before the road you can\'t drive on'); }
// a road type that doesn't follow the rule is measured at its junctions
{ const ends = []; for (const i of [0, 1, 2, 3]) ends.push(i * 100, 1.25, i * 100, -1.25);
  const m = measureGaps({ roads: [R(0, 1, 'narrow'), R(2, 3, 'narrow')], nodes, looks, laneEnds: ends }); ok(m.get('narrow') === -2, 'a narrow dirt road: lanes 2.5 m apart, 5 m wide');
  const fit = []; for (const i of [0, 1, 2, 3]) fit.push(i * 100, 2.25, i * 100, -2.25); ok(measureGaps({ roads: [R(0, 1, 'narrow'), R(2, 3, 'narrow')], nodes, looks, laneEnds: fit }).size === 0, 'one that fits is left alone'); }
console.log(bad ? `${bad} FAILED` : 'all game road checks passed'); process.exit(bad ? 1 : 0);
