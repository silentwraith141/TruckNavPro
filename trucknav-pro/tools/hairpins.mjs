// A road that turns straight back on itself (2.15.0): the generator sometimes runs a road on through the junction at its
// end, up to the far side and back down to another of the junction's ends (Jefferson City, US-54 ramp merge: a yellow
// line round the merge's lanes). Where it turns by more than 120 degrees near an end and the
// last piece (under HAIRPIN_M) comes back to the road, that piece is left off.
const HAIRPIN_M = 60, BACK_M = 20;
export function cutHairpins(flat) {
  const n = flat.length / 2; if (n < 3) return [flat];
  const parts = []; let from = 0;
  for (let i = 1; i + 1 < n; i++) {
    const ax = flat[2 * i] - flat[2 * i - 2], ay = flat[2 * i + 1] - flat[2 * i - 1], bx = flat[2 * i + 2] - flat[2 * i], by = flat[2 * i + 3] - flat[2 * i + 1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by); if (la < 0.05 || lb < 0.05) continue;
    if ((ax * bx + ay * by) / (la * lb) < -0.5) { parts.push(flat.slice(2 * from, 2 * i + 2)); from = i; }
  }
  if (!parts.length) return [flat];
  parts.push(flat.slice(2 * from));
  const len = (q) => { let s = 0; for (let i = 2; i < q.length; i += 2) s += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]); return s; };
  // only a piece at either end, and only one whose tip comes back within BACK_M of the rest: a mountain road's
  // switchbacks (short legs in the middle, or a road that turns and carries on somewhere else) stay as they are
  const near = (x, y, qs) => qs.some((q) => { for (let i = 0; i + 3 < q.length; i += 2) { const ax = q[i], ay = q[i + 1], dx = q[i + 2] - ax, dy = q[i + 3] - ay, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)); if (Math.hypot(ax + dx * t - x, ay + dy * t - y) < BACK_M) return true; } return false; });
  const drop = (i) => { const q = parts[i], rest = parts.filter((_, j) => j !== i); if (q.length < 4) return true; if (len(q) >= HAIRPIN_M || len(q) >= Math.max(...rest.map(len))) return false;
    const tx = i === 0 ? q[0] : q[q.length - 2], ty = i === 0 ? q[1] : q[q.length - 1]; return near(tx, ty, rest); };
  const d0 = drop(0), d1 = parts.length > 1 && drop(parts.length - 1);
  const keep = parts.slice(d0 ? 1 : 0, d1 ? parts.length - 1 : parts.length);
  if (keep.length === parts.length) return [flat];
  // what's left joined back up where it wasn't dropped
  const out = [keep[0]]; for (let i = 1; i < keep.length; i++) out[0] = [...out[0], ...keep[i].slice(2)];
  return out;
}
