// pass an older nav.mjs as the first argument to compare with it
const newTP = (await import('../server/nav.mjs')).trackProgress, oldTP = process.argv[2] ? (await import(new URL(process.argv[2], `file://${process.cwd()}/`).href)).trackProgress : null;
// a route from a list of true curve points (every ~1 m), with road points (nodes) every `every` metres
function mk(curve, every) {
  const arc = [0]; for (let k = 1; k < curve.length; k++) arc.push(arc[k - 1] + Math.hypot(curve[k][0] - curve[k - 1][0], curve[k][1] - curve[k - 1][1]));
  const nodeK = []; for (let k = 0; k < curve.length; k++) if (k === 0 || k === curve.length - 1 || arc[k] - arc[nodeK[nodeK.length - 1]] >= every) nodeK.push(k);
  const n = nodeK.length, xs = new Float64Array(n), ys = new Float64Array(n), cumD = new Float64Array(n), cumT = new Float64Array(n);
  nodeK.forEach((k, i) => { xs[i] = curve[k][0]; ys[i] = curve[k][1]; cumD[i] = arc[k]; cumT[i] = arc[k] / 20; });
  const c = [], s = [], t = []; for (let i = 0; i < n - 1; i++) for (let k = nodeK[i] + 1; k < nodeK[i + 1]; k += 3) { c.push(curve[k][0], curve[k][1]); s.push(i); t.push((arc[k] - cumD[i]) / (cumD[i + 1] - cumD[i])); }
  return () => ({ xs, ys, cumD, cumT, totalD: cumD[n - 1], totalT: cumT[n - 1], draw: { c, s, t }, maneuvers: [{ type: 'arrive', d: cumD[n - 1], i: n - 1 }], progressIdx: 0, offCount: 0, arc, curve });
}
const stats = (name, make, drivePts, trueAlong) => {
  for (const [label, tp] of [...(oldTP ? [['old', oldTP]] : []), ['new', newTP]]) {
    const r = make(); let maxOff = 0, maxErr = 0, arrivedEarly = false;
    drivePts.forEach(([x, y], q) => { const p = tp(r, x, y); maxOff = Math.max(maxOff, p.offset); maxErr = Math.max(maxErr, Math.abs(p.along - trueAlong[q])); if (p.remainD < 45 && r.totalD - trueAlong[q] > 100) arrivedEarly = true; });
    console.log(`  ${label}: largest distance off the route ${maxOff.toFixed(1)} m, largest error in distance along ${maxErr.toFixed(1)} m${arrivedEarly ? ', ARRIVED EARLY' : ''}`);
  }
};
// 1. a long sweeping curve (radius 400 m, 120°), road points every 250 m: driving exactly on the road
{ const R = 400, cur = []; for (let a = 0; a <= 120; a += 0.15) { const r = a * Math.PI / 180; cur.push([R * Math.sin(r), -R + R * Math.cos(r)]); }
  const mkR = mk(cur, 250), r0 = mkR(); console.log('1. Sweeping curve, road points 250 m apart, truck on the road');
  stats('', mkR, cur.filter((_, k) => k % 5 === 0), r0.arc.filter((_, k) => k % 5 === 0)); }
// 2. a route that loops back: 600 m out, U-turn loop, back along a parallel street 25 m away, ending 25 m from the start
{ const cur = []; for (let x = 0; x <= 600; x += 1) cur.push([x, 0]); for (let a = 0; a <= 180; a += 1) { const r = a * Math.PI / 180; cur.push([600 + 12.5 * Math.sin(r), -12.5 + 12.5 * Math.cos(r)]); } for (let x = 600; x >= 0; x -= 1) cur.push([x, -25]);
  const mkR = mk(cur, 100), r0 = mkR(); console.log('2. Route loops back on a street 25 m away (end is 25 m from the start), truck driving out on the side nearer the return street');
  const drive = cur.slice(0, 590).filter((_, k) => k % 5 === 0).map(([x, y]) => [x, y - 14]); // truck 14 m off centre, on the side nearer the other street
  stats('', mkR, drive, r0.arc.slice(0, 590).filter((_, k) => k % 5 === 0)); }
{ const cur = []; for (let x = 0; x <= 600; x += 1) cur.push([x, 0]); for (let a = 0; a <= 180; a += 1) { const r = a * Math.PI / 180; cur.push([600 + 12.5 * Math.sin(r), -12.5 + 12.5 * Math.cos(r)]); } for (let x = 600; x >= 0; x -= 1) cur.push([x, -25]);
  const mkR = mk(cur, 100);
  console.log('3. Same loop, driven all the way to the end (4 m off centre)');
  for (const [label, tp] of [...(oldTP ? [['old', oldTP]] : []), ['new', newTP]]) { const r = mkR(); let arrivedAt = null; cur.forEach(([x, y], k) => { if (k % 4) return; const nx = k < cur.length - 1 ? cur[k + 1] : cur[k - 1]; const p = tp(r, x, y - 4); if (arrivedAt == null && p.remainD < 45) arrivedAt = r.arc[k]; });
    console.log(`  ${label}: arrival triggered ${arrivedAt == null ? 'never' : `${(r.totalD - arrivedAt).toFixed(0)} m before the real end`}`); }
  console.log('4. Turning off onto a side street at 300 m (route goes straight on)');
  for (const [label, tp] of [...(oldTP ? [['old', oldTP]] : []), ['new', newTP]]) { const r = mkR(); for (let x = 0; x <= 300; x += 5) tp(r, x, 0); const offs = []; for (let y = 0; y <= 120; y += 20) offs.push(tp(r, 300, y).offset.toFixed(0)); console.log(`  ${label}: distance off the route as you drive away: ${offs.join(', ')} m`); }
  console.log('5. A route without the drawn curve (rough in-game route)');
  { const r = mkR(); delete r.draw; let ok = true; for (let x = 0; x <= 590; x += 10) { const p = newTP(r, x, 0); if (Math.abs(p.along - x) > 1) ok = false; } console.log(`  new: ${ok ? 'tracks correctly' : 'WRONG'}`); }
}
