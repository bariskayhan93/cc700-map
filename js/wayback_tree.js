// Way-back street tree model (tree A): for each street node, the next node toward the route
// and the ride distance to the route. Extra pieces join stored nodes that tree A does not link.
// Pure computation: no file IO. Distances are metres.
import {hav} from './geo.js';

const SPLIT_M = 100;        // edges longer than this get new nodes
const SAMPLE_M = 5;         // route samples for the route-node test
const ROUTE_NEAR_M = 8;     // a graph node this close to a sample is on the route
const AIR_SAMPLE_M = 25;    // route samples for the straight-line test
// Reach (cc27): the straight-line limit and the ride limit (two times the air limit). ride1500: study tools only.
export const REACH = {line1k: {air: 1000, ride: 2000}, line2k: {air: 2000, ride: 4000}, line3k: {air: 3000, ride: 6000}};
const GRID_M = 50;          // grid cell for route samples (larger than ROUTE_NEAR_M)

export class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(d, v) {
    const a = this.a; a.push([d, v]);
    let i = a.length - 1;
    while (i > 0) { const q = (i - 1) >> 1; if (a[q][0] <= a[i][0]) break; [a[q], a[i]] = [a[i], a[q]]; i = q; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

// Route samples every `stepM` metres. g = route distance in metres.
export function routeSamples(route, stepM) {
  const out = [];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    const L = (b.progress - a.progress) / 100;
    const n = Math.max(1, Math.ceil(L / stepM));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({point: [a.point[0] + (b.point[0] - a.point[0]) * t, a.point[1] + (b.point[1] - a.point[1]) * t],
        g: (a.progress + (b.progress - a.progress) * t) / 100});
    }
  }
  const last = route.at(-1);
  out.push({point: last.point.slice(), g: last.progress / 100});
  return out;
}

// Splits edges longer than SPLIT_M. Both directions of an edge pair share the same new nodes.
export function splitGraph(graph, pts) {
  const index = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const edges = [], chains = new Map();
  for (const e of graph.edges) {
    const iu = index.get(e.from), iv = index.get(e.to);
    if (iu === undefined || iv === undefined) throw new Error('edge names a missing node');
    if (iu === iv) continue;
    const m = e.meters;
    const x = e.exit ? {exit: true} : {};
    if (m <= SPLIT_M) { edges.push({u: iu, v: iv, m, ...x}); continue; }
    const lo = Math.min(iu, iv), hi = Math.max(iu, iv), key = lo + '|' + hi;
    let chain = chains.get(key);
    if (!chain) {
      const k = Math.ceil(m / SPLIT_M);
      chain = [lo];
      for (let j = 1; j < k; j++) {
        const t = j / k;
        pts.push([pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t]);
        chain.push(pts.length - 1);
      }
      chain.push(hi);
      chains.set(key, chain);
    }
    const seq = iu === lo ? chain : [...chain].reverse();
    const piece = m / (chain.length - 1);
    for (let j = 0; j + 1 < seq.length; j++) edges.push({u: seq[j], v: seq[j + 1], m: piece, ...x});
  }
  return {edges, index};
}

// Counts the stored nodes whose next chain does not end at a route node. Returns {open, maxSteps}: open chains, and
// the longest chain that ends. 30 Nov: the forward exception lists (version 1, forward mode) are retired.
export function forwardChainsOpen(model) {
  const N = model.nodes.length;
  let open = 0, maxSteps = 0;
  for (let n = 0; n < N; n++) {
    let y = n, steps = 0, ok = false;
    for (; steps <= N; steps++) {
      if (model.nodes[y].next === -1) { ok = true; break; }
      y = model.nodes[y].next;
    }
    if (ok) maxSteps = Math.max(maxSteps, steps); else open++;
  }
  return {open, maxSteps};
}

// A fixed direction is safe to scope only to an isolated connector. Never
// redirect a shared branch or change either anchor's ordinary route guidance.
function forwardLinks(graph, pts, anchors, onRoute, out, incoming, keep, next, dist, limit, context) {
  const starts = new Map();
  if (!context || !graph.sourceComplete || graph.issues?.length || graph.turnRules?.length ||
      graph.restrictionAudit?.some(r => r.status === 'unsupported-ignored')) return {starts};
  const visit = i => anchors.get(i);
  // Require a connected approach / departure following the ordered trace.
  const follows = (edges, i, sign) => edges.some(e => {
    const j = sign < 0 ? e.u : e.v;
    return !e.exit && e.m >= 8 && onRoute[j]?.some(g => Math.abs(g - visit(i) - sign * e.m) <= 4);
  });
  if (!anchors.size) return {starts};
  for (const [a, start] of anchors) {
    if (!follows(incoming[a], a, -1)) continue;
    for (const first of out[a]) {
      const path = [];
      let e = first, length = 0;
      while (e && !e.exit && e.m > 0 && keep[e.v] && (length += e.m) <= limit) {
        const {u,v} = e;
        path.push(e);
        if (onRoute[v]) {
          // A shorter ride plus remaining route wins even at the entrance.
          // Bound skipped progress too, to avoid shortcuts across long loops.
          const gain = visit(v) - start;
          if (!(gain >= length && gain <= limit) || path.length < 2 || !follows(out[v], v, 1)) break;
          if (!path.every(({u,v}) => {
            const p = context.xy(pts[u]), q = context.xy(pts[v]);
            return context.inside(p,q) && context.drawn(p,q);
          })) break;
          let remaining = 0;
          for (let k = path.length - 1; k > 0; k--) {
            const step = path[k];
            next[step.u] = step.v;
            dist[step.u] = remaining += step.m;
          }
          starts.set(first.v, a);
          break;
        }
        if (out[v].length !== 2 || incoming[v].length !== 2 ||
            !out[v].some(r => r.v === u && !r.exit)) break;
        e = out[v].find(r => r.v !== u);
        if (!e || !incoming[v].some(r => r.u === e.v && !r.exit)) break;
      }
    }
  }
  // At shared junctions leave both trees untouched. Only bias the connecting
  // piece when even at its earlier end the later exit wins to the target.
  // Validate both suffixes, excluding exit-only links and repeated visits.
  function terminal(i) {
    while (next[i] >= 0) {
      if (!out[i].some(e => e.v === next[i] && !e.exit)) return -1;
      i = next[i];
    }
    return i;
  }
  function prefer(u,v,m) {
    if (next[u] < 0 || next[v] < 0 || m + dist[v] > limit) return false;
    const a = terminal(u), b = terminal(v);
    if (!anchors.has(a) || !anchors.has(b) || visit(b) - visit(a) > limit ||
        onRoute[b][0] - onRoute[a].at(-1) <= Math.max(0, m + dist[v] - dist[u])) return false;
    const p = context.xy(pts[u]), q = context.xy(pts[v]);
    return follows(incoming[a], a, -1) && follows(out[b], b, 1) &&
      context.inside(p,q) && context.drawn(p,q);
  }
  return {starts, prefer};
}

export function buildWaybackModel(graph, route, {reach = 'line2k', forward = false, context = null} = {}) {
  if (!REACH[reach] && reach !== 'ride1500') throw new Error(`unknown reach ${reach}`);
  if (!Array.isArray(route) || route.length < 2) throw new Error('route needs two points');
  const R = REACH[reach] ? REACH[reach].ride : 1500, AIR = REACH[reach] ? REACH[reach].air : REACH.line2k.air;
  const pts = graph.nodes.map(n => n.point.slice());
  const graphNodes = graph.nodes.length;
  const {edges, index} = splitGraph(graph, pts);
  const N = pts.length;
  const K = Math.cos(route[0].point[0] * Math.PI / 180);
  const xy = q => [q[1] * 111320 * K, q[0] * 111320];

  // Route samples, grid and route nodes.
  const samples = routeSamples(route, SAMPLE_M);
  const cellKey = (cx, cy) => cx + ',' + cy;
  const grid = new Map();
  for (const s of samples) {
    const [x, y] = xy(s.point), k = cellKey(Math.floor(x / GRID_M), Math.floor(y / GRID_M));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(s);
  }
  const onRoute = new Array(N).fill(null);
  let routeNodes = 0;
  const anchors = new Map();
  for (let i = 0; i < N; i++) {
    const [x, y] = xy(pts[i]), cx = Math.floor(x / GRID_M), cy = Math.floor(y / GRID_M);
    const g = [];
    let nearest = Infinity, at;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const s of grid.get(cellKey(cx + dx, cy + dy)) ?? []) {
        const d = hav(pts[i], s.point);
        if (d <= ROUTE_NEAR_M) g.push(s.g);
        if (forward && d < nearest) { nearest = d; at = s.g; }
      }
    }
    if (g.length) { onRoute[i] = g.sort((a, b) => a - b); routeNodes++; }
    if (i < graphNodes && nearest <= 2 && g.at(-1) - g[0] <= 20) anchors.set(i, at);
  }

  // Tree A: reversed shortest search from all route nodes.
  const outAdj = Array.from({length: N}, () => []), inAdj = Array.from({length: N}, () => []);
  for (const e of edges) { outAdj[e.u].push(e); inAdj[e.v].push(e); }
  const dist = new Float64Array(N).fill(Infinity), next = new Int32Array(N).fill(-1);
  const heap = new MinHeap();
  // Exit edges (23 Nov): a node with an admitted edge never takes its next over an exit edge.
  const admitted = new Uint8Array(N);
  for (const e of edges) if (!e.exit) admitted[e.u] = admitted[e.v] = 1;
  for (let i = 0; i < N; i++) if (onRoute[i]) { dist[i] = 0; heap.push(0, i); }
  while (heap.size) {
    const [d, v] = heap.pop();
    if (d > dist[v]) continue;
    for (const e of inAdj[v]) {
      if (e.exit && admitted[e.u]) continue;
      const nd = d + e.m;
      if (nd < dist[e.u]) { dist[e.u] = nd; next[e.u] = v; heap.push(nd, e.u); }
    }
  }

  // Only membership in the air radius matters. A matching sample must be in
  // the same radius-wide cell or one of its eight neighbours.
  const airGrid = new Map();
  for (const sample of routeSamples(route, AIR_SAMPLE_M)) {
    const point = xy(sample.point);
    const key = cellKey(Math.floor(point[0] / AIR), Math.floor(point[1] / AIR));
    if (!airGrid.has(key)) airGrid.set(key, []);
    airGrid.get(key).push(point);
  }
  const withinAir = i => {
    const [x, y] = xy(pts[i]), cx = Math.floor(x / AIR), cy = Math.floor(y / AIR);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const samples = airGrid.get(cellKey(cx + dx, cy + dy));
      if (samples?.some(([sx, sy]) => (sx - x) ** 2 + (sy - y) ** 2 <= AIR * AIR)) return true;
    }
    return false;
  };

  // Stored set, then the next chain of each stored node.
  const keep = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (dist[i] === Infinity) continue;
    if (reach === 'ride1500') { if (dist[i] <= R) keep[i] = 1; }
    else if (dist[i] <= R && withinAir(i)) keep[i] = 1;
  }
  const seeds = Array.from(keep);
  const chainDone = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!seeds[i]) continue;
    let x = i;
    while (x !== -1 && !chainDone[x]) { chainDone[x] = 1; keep[x] = 1; x = next[x]; }
  }
  const {starts, prefer} = forwardLinks(graph, pts, anchors, onRoute, outAdj, inAdj, keep, next, dist, R, context);
  const kept = [], newIndex = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (keep[i]) { newIndex[i] = kept.length; kept.push(i); }
  const nodes = kept.map(i => ({
    point: pts[i],
    next: next[i] >= 0 ? newIndex[next[i]] : -1,
    dist: dist[i],
    progress: onRoute[i] ?? [],
  }));

  // Extra pieces: stored pairs with an edge, that tree A does not link.
  // Exit edges (25 Nov): tree A never takes a street node's next over an exit edge, so an extra piece must not give that
  // ride either. A direction with only exit edges loses its end bit when its ride is shorter than the tree distance of
  // its start node; a piece with no end left is not stored (the core has no case for it). Without this the core sends a
  // rider at a street node into the track (rural lab file: 98 piece ends, up to 2,085 m shorter than the tree).
  const meterOf = new Map(), admittedDir = new Set();
  for (const e of edges) {
    const k = e.u + '>' + e.v, m0 = meterOf.get(k);
    if (m0 === undefined || e.m < m0) meterOf.set(k, e.m);
    if (!e.exit) admittedDir.add(k);
  }
  const shortcut = (x, y, m) => m !== undefined && !admittedDir.has(x + '>' + y) && m + dist[y] < dist[x];
  let exitEnds = 0, exitDropped = 0;
  const extras = [], pairSeen = new Set();
  for (const e of edges) {
    const u = e.u, v = e.v;
    if (!keep[u] || !keep[v]) continue;
    const a = Math.min(u, v), b = Math.max(u, v), pk = a + '|' + b;
    if (pairSeen.has(pk)) continue;
    pairSeen.add(pk);
    if (next[u] === v || next[v] === u) continue;
    const ab = meterOf.get(a + '>' + b), ba = meterOf.get(b + '>' + a);
    const cutB = shortcut(a, b, ab), cutA = shortcut(b, a, ba);
    let toA = ba !== undefined && !cutA && starts.get(b) !== a;
    let toB = ab !== undefined && !cutB && starts.get(a) !== b;
    let forwardBridge = false;
    if (prefer && toA && toB && admittedDir.has(a + '>' + b) && admittedDir.has(b + '>' + a)) {
      if (prefer(a,b,ab)) toA = false;
      else if (prefer(b,a,ba)) toB = false;
      forwardBridge = !toA || !toB;
    }
    exitEnds += cutA + cutB;
    if (!toA && !toB) { exitDropped++; continue; }
    extras.push({a: newIndex[a], b: newIndex[b], meters: Math.min(ab ?? Infinity, ba ?? Infinity), toA, toB, ...(forwardBridge ? {forwardBridge} : {})});
  }
  extras.sort((p, q) => p.a - q.a || p.b - q.b);

  const stats = {graphNodes, splitNodes: N - graphNodes, routeNodes, stored: kept.length, extras: extras.length, exitEnds, exitDropped, noWay: 0, noWayInside2km: 0};
  for (let i = 0; i < graphNodes; i++) if (dist[i] === Infinity) { stats.noWay++; if (withinAir(i)) stats.noWayInside2km++; }

  const model = {nodes, extras, stats};
  if (starts.size) {
    model.forwardStarts = new Map([...starts].map(([i,a]) => [newIndex[i],newIndex[a]]));
  }
  if (prefer) {
    const count = starts.size + extras.filter(e => e.forwardBridge).length;
    if (count) stats.forwardLinks = count;
  }
  return model;
}
