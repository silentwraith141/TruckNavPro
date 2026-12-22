// A* route planner over TruckNav Pro's state graph.
// A "state" is (node, travel direction): state = node*2 + dir.
// Edges come from the game's road network, so one-way roads and
// intersection turn rules are respected.

class Heap {
  constructor(cap = 1 << 16) { this.k = new Float64Array(cap); this.v = new Uint32Array(cap); this.n = 0; }
  push(key, val) {
    if (this.n === this.k.length) { const k = new Float64Array(this.n * 2); k.set(this.k); this.k = k; const v = new Uint32Array(this.n * 2); v.set(this.v); this.v = v; }
    let i = this.n++;
    while (i > 0) { const p = (i - 1) >> 1; if (this.k[p] <= key) break; this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p; }
    this.k[i] = key; this.v[i] = val;
  }
  pop() {
    const top = this.v[0], last = --this.n, lk = this.k[last], lv = this.v[last];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1; if (c >= last) break;
      if (c + 1 < last && this.k[c + 1] < this.k[c]) c++;
      if (this.k[c] >= lk) break;
      this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c;
    }
    this.k[i] = lk; this.v[i] = lv;
    return top;
  }
}

export class Router {
  constructor(md) {
    this.md = md;
    const S = md.N * 2;
    this.g = new Float64Array(S);
    this.prev = new Int32Array(S);
    this.stamp = new Uint32Array(S);
    this.closed = new Uint32Array(S);
    this.gen = 0;
    this.vmax = 36; // m/s, ~80 mph: keeps the heuristic admissible
  }

  // Candidate start states for a truck at (x,y) heading (hx,hy) unit vector.
  // The road you're on (2.12.14): the piece of road (node to node) the truck sits on, going your way, so a route never
  // starts by cutting across to another road that happens to have a node nearer. Returns { e, d, t } or null.
  roadUnder(x, y, hx, hy, maxD = 14, skip = null) {
    const md = this.md; let best = null;
    const hasH = Math.hypot(hx || 0, hy || 0) > 0.5;
    for (const [i] of md.near(x, y, 400).slice(0, 80)) for (let dir = 0; dir < 2; dir++) {
      const s = i * 2 + dir;
      for (let e = md.off[s]; e < md.off[s + 1]; e++) {
        const j = md.to[e] >> 1; if (skip && (skip.has(i) || skip.has(j))) continue;
        const ax = md.x[i], ay = md.y[i], dx = md.x[j] - ax, dy = md.y[j] - ay, L2 = dx * dx + dy * dy; if (L2 < 1) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)), d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
        if (d > maxD) continue;
        const L = Math.sqrt(L2), align = hasH ? (dx * hx + dy * hy) / L : 1;
        if (align < 0.5) continue; // the other way, or a crossing road
        const score = d + (1 - align) * 20;
        if (!best || score < best.score) best = { e, d, t, score, L };
      }
    }
    return best;
  }

  // The road piece the truck is on, as states: prev = its start (behind you), next = its end (ahead), or null (2.13.8).
  // A route found from startStates() starts at `next`; putting `prev` in front makes the route include the piece you're
  // on. On a long straight road the next road point can be hundreds of metres ahead, and a route starting there left you
  // "off route" right away, so it was planned again and again (after a U-turn, or in a truck stop's lot).
  // the piece you're ON, not one that begins a few metres in front of you (2.20.0): coming out of a gate you face the
  // street, and the piece leading away to one side was taken as yours, so the route went that way and turned round
  onPiece(x, y, hx, hy) { const on = this.roadUnder(x, y, hx, hy); return on && on.t <= 0 && on.d > 6 ? null : on; }
  pieceUnder(x, y, hx, hy) {
    const on = this.onPiece(x, y, hx, hy); if (!on) return null;
    const off = this.md.off; let lo = 0, hi = off.length - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (off[mid] <= on.e) lo = mid; else hi = mid - 1; }
    return { prev: lo, next: this.md.to[on.e] };
  }
  // a route's states, with the piece you're on in front when the route starts at its end
  withPiece(states, piece) { return piece && states.length && states[0] === piece.next && states[0] !== piece.prev ? [piece.prev, ...states] : states; }

  startStates(x, y, hx, hy, loose = false) {
    const md = this.md, out = [];
    const on = loose ? null : this.onPiece(x, y, hx, hy);
    if (on) { // start from the end of the piece you're on, the rest of it costs its length
      const sp = md.dur[on.e] > 0 ? md.dist[on.e] / md.dur[on.e] : 15;
      return [[md.to[on.e], (on.L * (1 - on.t)) / Math.max(1, sp)]];
    }
    // road points can be far apart on long straight highways: widen the search if needed
    let cand = md.near(x, y, 120);
    if (cand.length < 4) cand = md.near(x, y, 400);
    if (cand.length < 2) cand = md.near(x, y, 1200);
    for (const [i, d] of cand.slice(0, 40)) {
      for (let dir = 0; dir < 2; dir++) {
        const s = i * 2 + dir;
        const a = md.off[s], b = md.off[s + 1];
        if (a === b) continue;
        // travel bearing of this state = toward its successors
        let vx = 0, vy = 0;
        for (let e = a; e < b; e++) { const j = md.to[e] >> 1; const L = Math.hypot(md.x[j] - md.x[i], md.y[j] - md.y[i]) || 1; vx += (md.x[j] - md.x[i]) / L; vy += (md.y[j] - md.y[i]) / L; }
        const L = Math.hypot(vx, vy) || 1; vx /= L; vy /= L;
        const align = vx * hx + vy * hy; // 1 = same direction
        if (align < 0.45) continue;
        // node behind the truck costs a little extra (we'd have to turn around)
        const ahead = (md.x[i] - x) * hx + (md.y[i] - y) * hy;
        const cost = d / 5 + /* not on a road: the closest one first (2.18.3: it was d / 15, and one across the water could win) */ (1 - align) * 20 + (ahead < -10 ? 30 : 0);
        out.push([s, cost]);
      }
    }
    if (!out.length) {
      // heading unknown / off road: accept any nearby state
      for (const [i, d] of cand.slice(0, 6)) for (let dir = 0; dir < 2; dir++) {
        const s = i * 2 + dir;
        if (md.off[s] !== md.off[s + 1]) out.push([s, d / 15 + 60]);
      }
    }
    return out;
  }

  // targets: Set of node indices. Returns {states:[...], cost} or null.
  search(starts, targets, opts = {}) {
    const md = this.md;
    const gen = ++this.gen;
    const heap = new Heap(opts.heapCap || 1 << 16);
    const useH = !opts.dijkstra && targets.size <= 8;
    // route modes: best = fastest, shortest = least distance, scenic = avoid highways
    const mode = opts.mode || 'best';
    const vmax = mode === 'shortest' ? 1 : this.vmax;
    const tx = [], ty = [];
    for (const t of targets) { tx.push(md.x[t]); ty.push(md.y[t]); }
    const h = (i) => {
      if (!useH) return 0;
      let best = Infinity;
      for (let k = 0; k < tx.length; k++) best = Math.min(best, Math.hypot(md.x[i] - tx[k], md.y[i] - ty[k]));
      return best / vmax;
    };
    for (let [s, c] of starts) {
      if (mode === 'shortest') c *= 15; // start costs are in seconds; shortest mode counts meters
      if (this.stamp[s] === gen && this.g[s] <= c) continue;
      this.stamp[s] = gen; this.g[s] = c; this.prev[s] = -1;
      heap.push(c + h(s >> 1), s);
    }
    let popped = 0;
    const limit = opts.maxPops || 6_000_000;
    while (heap.n) {
      const s = heap.pop();
      if (this.closed[s] === gen) continue;
      this.closed[s] = gen;
      const node = s >> 1;
      if (targets.has(node)) return { states: this.trace(s), cost: this.g[s], target: node };
      if (++popped > limit) break;
      const gs = this.g[s];
      for (let e = md.off[s], b = md.off[s + 1]; e < b; e++) {
        const t = md.to[e];
        if (this.closed[t] === gen) continue;
        let c;
        if (mode === 'shortest') c = md.dist[e] + (md.flags[e] & 1 ? 20000 : 0);
        else {
          c = md.dur[e] + (md.flags[e] & 1 ? 600 : 0);
          if (mode === 'scenic' && md.dur[e] > 0 && md.dist[e] / md.dur[e] >= 22) c *= 1.8; // highway edges cost more
        }
        const ng = gs + c;
        if (this.stamp[t] !== gen || ng < this.g[t]) {
          this.stamp[t] = gen; this.g[t] = ng; this.prev[t] = s;
          heap.push(ng + h(t >> 1), t);
        }
      }
    }
    return null;
  }

  trace(s) {
    const out = [];
    for (let c = s; c !== -1; c = this.prev[c]) out.push(c);
    return out.reverse();
  }

  edgeBetween(s, t) {
    const md = this.md;
    for (let e = md.off[s], b = md.off[s + 1]; e < b; e++) if (md.to[e] === t) return e;
    return -1;
  }
}
