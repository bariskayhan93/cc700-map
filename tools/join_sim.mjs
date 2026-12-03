// Join behaviour study (3 Dec, deliverable 2 of docs/current/way-back-format4-design-2026-12-03.md).
// Simulates off-route episodes on the real street graph and scores the way-back join of the current tree (version 3)
// and of the candidates: (a) join index + exit progress drop, (b) window trees, (c) heading match, (e) mixed window
// tree (one record per node, generation only). Host only. Prints totals only (no coordinates).
// usage: node tools/join_sim.mjs cache.json [--episodes N] [--seed S] [--c-core] [--windows 5000,10000,20000]
//   cache.json: from tools/join_sim_build.mjs (private, scratch only).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {routeSamples, buildWaybackModel, REACH} from '../js/wayback_tree.js';
import {encodeWaybackV3} from '../js/wayback_format.js';
import {thinWayback} from '../js/wayback_thin.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const CACHE = args[0], EPISODES = +opt('--episodes', 300), SEED = +opt('--seed', 1), C_CORE = args.includes('--c-core');
const WINDOWS = opt('--windows', '5000,10000,20000').split(',').map(Number);
const BIN_M = +opt('--bin', 250), SLACK_M = +opt('--slack', 100);          // window trees: bin of local progress, seeds from bin start - slack
const DROP_SLACK_M = 200;                                  // candidate (a): drop targets behind exit - slack
const OFF_M = 30, ON_M = 20, OFF_FIXES = 5;                // simulated stock off-route decision
const BEHIND_M = 30, BEHIND_FAR_M = 300, SKIP_M = 2000;

let rs = SEED >>> 0;
const rnd = () => { rs = (rs + 0x6D2B79F5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const uni = (a, b) => a + (b - a) * rnd();
const pick = a => a[Math.floor(rnd() * a.length)];

class Heap { constructor() { this.k = []; this.v = []; } get size() { return this.k.length; }
  push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i > 0) { const q = (i - 1) >> 1; if (K[q] <= k) break; K[i] = K[q]; V[i] = V[q]; i = q; } K[i] = k; V[i] = v; }
  pop() { const K = this.k, V = this.v, top = [K[0], V[0]], lk = K.pop(), lv = V.pop(); if (K.length) { let i = 0; const n = K.length; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i, mk = lk; if (l < n && K[l] < mk) { m = l; mk = K[l]; } if (r < n && K[r] < mk) m = r; if (m === i) break; K[i] = K[m]; V[i] = V[m]; i = m; } K[i] = lk; V[i] = lv; } return top; } }

// ---------- graph preparation (the split graph and tree A of js/wayback_tree.js, copied so the indexes are known) ----------
function splitGraph(graph, pts) {
  const index = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const edges = [], chains = new Map();
  for (const e of graph.edges) {
    const iu = index.get(e.from), iv = index.get(e.to);
    if (iu === iv) continue;
    const m = e.meters, x = e.exit ? {exit: true} : {};
    if (m <= 100) { edges.push({u: iu, v: iv, m, ...x}); continue; }
    const lo = Math.min(iu, iv), hi = Math.max(iu, iv), key = lo + '|' + hi;
    let chain = chains.get(key);
    if (!chain) {
      const k = Math.ceil(m / 100); chain = [lo];
      for (let j = 1; j < k; j++) { const t = j / k; pts.push([pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t]); chain.push(pts.length - 1); }
      chain.push(hi); chains.set(key, chain);
    }
    const seq = iu === lo ? chain : [...chain].reverse(), piece = m / (chain.length - 1);
    for (let j = 0; j + 1 < seq.length; j++) edges.push({u: seq[j], v: seq[j + 1], m: piece, ...x});
  }
  return edges;
}

function prepare(cache) {
  const route = cache.route, reach = cache.reach, R = REACH[reach].ride, AIR = REACH[reach].air;
  const pts = cache.graph.nodes.map(n => n.point.slice());
  const edges = splitGraph(cache.graph, pts), N = pts.length;
  const K = Math.cos(route[0].point[0] * Math.PI / 180);
  const X = new Float64Array(N), Y = new Float64Array(N);
  for (let i = 0; i < N; i++) { X[i] = pts[i][1] * 111320 * K; Y[i] = pts[i][0] * 111320; }
  const toXY = q => [q[1] * 111320 * K, q[0] * 111320], toLL = (x, y) => [y / 111320, x / (111320 * K)];
  const samples = routeSamples(route, 5).map(s => { const [x, y] = toXY(s.point); return {x, y, g: s.g}; });
  const L = samples.at(-1).g;
  // grid of samples, 50 m
  const sg = new Map(), key = (a, b) => a * 100003 + b;
  samples.forEach((s, i) => { const k = key(Math.floor(s.x / 50), Math.floor(s.y / 50)); if (!sg.has(k)) sg.set(k, []); sg.get(k).push(i); });
  // nearest route samples to a point: {d, visits[]} (visits: g of samples within d + 25 m, clustered at 100 m)
  // coarse grid (500 m) of every fifth sample for points far from the route
  const cg = new Map();
  samples.forEach((s, i) => { if (i % 5) return; const k = key(Math.floor(s.x / 500), Math.floor(s.y / 500)); if (!cg.has(k)) cg.set(k, []); cg.get(k).push(i); });
  const ringSearch = (grid, C, x, y, maxR, found) => {
    const cx = Math.floor(x / C), cy = Math.floor(y / C); let best = Infinity;
    for (let r = 0; r * C <= maxR + C; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        for (const i of grid.get(key(cx + dx, cy + dy)) ?? []) { const d = Math.hypot(samples[i].x - x, samples[i].y - y); found.push([d, samples[i].g]); if (d < best) best = d; }
      }
      if (best + 25 < (r - 1) * C) break;
    }
    return best;
  };
  const nearRoute = (x, y, maxR = 4000) => {
    let found = [], best = ringSearch(sg, 50, x, y, Math.min(maxR, 300), found);
    if (best > 250 && maxR > 300) { found = []; best = ringSearch(cg, 500, x, y, maxR, found); }
    if (best === Infinity) return {d: Infinity, visits: []};
    const gs = found.filter(f => f[0] <= best + 25).map(f => f[1]).sort((a, b) => a - b), visits = [];
    for (const g of gs) if (!visits.length || g - visits.at(-1).hi > 100) visits.push({lo: g, hi: g}); else visits.at(-1).hi = g;
    return {d: best, visits: visits.map(v => (v.lo + v.hi) / 2)};
  };
  // route nodes (as the library: a sample within 8 m), visits clustered at 60 m
  const visits = new Array(N).fill(null);
  for (let i = 0; i < N; i++) {
    const cx = Math.floor(X[i] / 50), cy = Math.floor(Y[i] / 50), gs = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const s of sg.get(key(cx + dx, cy + dy)) ?? []) if (Math.hypot(samples[s].x - X[i], samples[s].y - Y[i]) <= 8) gs.push(samples[s].g);
    if (!gs.length) continue;
    gs.sort((a, b) => a - b); const v = [];
    for (const g of gs) if (!v.length || g - v.at(-1).hi > 60) v.push({lo: g, hi: g}); else v.at(-1).hi = g;
    visits[i] = v.map(q => (q.lo + q.hi) / 2);
  }
  const outAdj = Array.from({length: N}, () => []), inAdj = Array.from({length: N}, () => []);
  for (const e of edges) { outAdj[e.u].push(e); inAdj[e.v].push(e); }
  const admitted = new Uint8Array(N);
  for (const e of edges) if (!e.exit) admitted[e.u] = admitted[e.v] = 1;
  // node grid, 50 m
  const ng = new Map();
  for (let i = 0; i < N; i++) { const k = key(Math.floor(X[i] / 50), Math.floor(Y[i] / 50)); if (!ng.has(k)) ng.set(k, []); ng.get(k).push(i); }
  const P = {route, reach, R, AIR, N, pts, edges, X, Y, toXY, toLL, samples, L, nearRoute, visits, outAdj, inAdj, admitted, ng, key, K};
  // tree A with the library, and the stored seeds of the library (dist <= R and in the air reach)
  P.modelA = buildWaybackModel(cache.graph, route, {reach});
  const ptKey = (p) => p[0] + ',' + p[1], idx = new Map(); for (let i = 0; i < N; i++) idx.set(ptKey(pts[i]), i);
  P.keptA = P.modelA.nodes.map(n => { const i = idx.get(ptKey(n.point)); if (i === undefined) throw new Error('model node not in the split graph'); return i; });
  const tA = reverseTree(P, i => visits[i] ? 0 : undefined, Infinity);
  P.distA = tA.dist; P.nextA = tA.next;
  // check: the copied tree gives the next of the library model
  let bad = 0; P.modelA.nodes.forEach((n, j) => { const i = P.keptA[j], nx = n.next < 0 ? -1 : P.keptA[n.next]; if (nx !== P.nextA[i]) bad++; });
  P.treeCheck = {stored: P.keptA.length, nextDiffer: bad};
  return P;
}

// Reverse shortest tree to a seed set. seedCost(i): undefined or a start cost. Exit edge rule of the library.
function reverseTree(P, seedCost, cutoff, need = null) {
  const N = P.N, dist = new Float64Array(N).fill(Infinity), next = new Int32Array(N).fill(-1), h = new Heap();
  for (let i = 0; i < N; i++) { const c = seedCost(i); if (c !== undefined) { dist[i] = c; h.push(c, i); } }
  let left = need ? need.size : -1;
  const done = need ? new Uint8Array(N) : null;
  while (h.size) {
    const [d, v] = h.pop();
    if (d > dist[v]) continue;
    if (d > cutoff) break;
    if (need && !done[v]) { done[v] = 1; if (need.has(v) && --left === 0) break; }
    for (const e of P.inAdj[v]) {
      if (e.exit && P.admitted[e.u]) continue;
      const nd = d + e.m;
      if (nd < dist[e.u]) { dist[e.u] = nd; next[e.u] = v; h.push(nd, e.u); }
    }
  }
  return {dist, next};
}

// ---------- window trees: one reverse tree per bin of local progress ----------
function windowTrees(P, W) {
  const t0 = Date.now(), N = P.N, R = P.R;
  // local progress of each node that tree A reaches within R * 1.5: the earliest visit of the nearest route point by air
  const loc = new Float64Array(N).fill(NaN);
  let multi = 0, counted = 0;
  for (let i = 0; i < N; i++) {
    if (!(P.distA[i] <= R * 1.5)) continue;
    if (P.visits[i]) { loc[i] = P.visits[i][0]; continue; }
    const nr = P.nearRoute(P.X[i], P.Y[i]); if (!nr.visits.length) continue;
    loc[i] = nr.visits[0]; counted++; if (nr.visits.length > 1) multi++;
  }
  const bins = new Map();
  for (let i = 0; i < N; i++) if (!Number.isNaN(loc[i])) { const b = Math.floor(loc[i] / BIN_M); if (!bins.has(b)) bins.set(b, []); bins.get(b).push(i); }
  const nextW = new Int32Array(N).fill(-2), distW = new Float64Array(N).fill(Infinity), tgtW = new Int32Array(N).fill(-1);
  let records = 0, noSeed = 0;
  const seedKeep = new Uint8Array(N); for (const i of P.keptA) seedKeep[i] = 1;
  for (const [b, owned] of bins) {
    const lo = b * BIN_M - SLACK_M, hi = b * BIN_M + W;
    const need = new Set(owned);
    const t = reverseTree(P, i => P.visits[i] && P.visits[i].some(v => v >= lo && v <= hi) ? 0 : undefined, R, need);
    const chain = new Set();
    for (const i of owned) {
      if (t.dist[i] > R) { noSeed += seedKeep[i]; continue; }
      nextW[i] = t.next[i]; distW[i] = t.dist[i];
      let x = i, s = 0; while (t.next[x] >= 0 && s++ < 100000) { if (seedKeep[i]) chain.add(x); x = t.next[x]; }
      if (seedKeep[i]) chain.add(x);
      tgtW[i] = x;
    }
    records += chain.size;
  }
  return {loc, nextW, distW, tgtW, records, noSeed, multiShare: counted ? multi / counted : 0, seconds: (Date.now() - t0) / 1000};
}

// Mixed window tree (candidate e): one record per node, next of the node's own bin; chains are checked and repaired.
function mixedModel(P, WT) {
  const N = P.N, R = P.R, next = new Int32Array(N);
  for (let i = 0; i < N; i++) next[i] = WT.nextW[i] >= -1 && WT.distW[i] <= R ? WT.nextW[i] : P.nextA[i];
  for (let i = 0; i < N; i++) if (P.visits[i]) next[i] = -1;
  let repairs = 0, rounds = 0;
  const dist = new Float64Array(N);
  const mOf = new Map(); for (const e of P.edges) { const k = e.u * 4194304 + e.v; if (!mOf.has(k) || e.m < mOf.get(k)) mOf.set(k, e.m); }
  const em = (u, v) => mOf.get(u * 4194304 + v);
  for (;;) {
    rounds++;
    const state = new Uint8Array(N); dist.fill(NaN); let changed = 0;   // 0 new, 1 on stack, 2 done
    for (let s = 0; s < N; s++) {
      if (state[s]) continue;
      const stack = []; let x = s;
      while (x >= 0 && state[x] === 0) { state[x] = 1; stack.push(x); x = next[x]; }
      if (x >= 0 && state[x] === 1) {   // cycle: the nodes from x back to tree A
        const at = stack.indexOf(x); for (let j = at; j < stack.length; j++) { if (next[stack[j]] !== P.nextA[stack[j]]) { next[stack[j]] = P.nextA[stack[j]]; changed++; } }
        for (const y of stack) state[y] = 0; s--; continue;
      }
      let d = x < 0 ? 0 : dist[x];
      for (let j = stack.length - 1; j >= 0; j--) { const y = stack[j]; d = next[y] < 0 ? 0 : d + em(y, next[y]); dist[y] = d; state[y] = 2; }
    }
    for (let i = 0; i < N; i++) if (dist[i] > R && P.distA[i] <= R && next[i] !== P.nextA[i]) { next[i] = P.nextA[i]; changed++; }
    repairs += changed;
    if (!changed || rounds > 50) break;
  }
  return {next, dist, repairs, rounds};
}

// Stored model in the shape of js/wayback_tree.js (nodes, extras) from next and dist over split indexes.
function storeModel(P, next, dist) {
  const N = P.N, keep = new Uint8Array(N), done = new Uint8Array(N);
  // the stored nodes of the library (seeds and their tree A chains), then the chains of the new next
  for (const s of P.keptA) keep[s] = 1;
  for (let s = 0; s < N; s++) if (keep[s]) { let x = s; while (x !== -1 && !done[x]) { done[x] = 1; keep[x] = 1; x = next[x]; } }
  const kept = [], ni = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (keep[i]) { ni[i] = kept.length; kept.push(i); }
  const nodes = kept.map(i => ({point: P.pts[i], next: next[i] >= 0 ? ni[next[i]] : -1, dist: dist[i], progress: P.visits[i] ?? []}));
  const meterOf = new Map(), adm = new Set();
  for (const e of P.edges) { const k = e.u + '>' + e.v, m0 = meterOf.get(k); if (m0 === undefined || e.m < m0) meterOf.set(k, e.m); if (!e.exit) adm.add(k); }
  const cut = (x, y, m) => m !== undefined && !adm.has(x + '>' + y) && m + dist[y] < dist[x];
  const extras = [], seen = new Set();
  for (const e of P.edges) {
    const u = e.u, v = e.v; if (!keep[u] || !keep[v]) continue;
    const a = Math.min(u, v), b = Math.max(u, v), pk = a + '|' + b; if (seen.has(pk)) continue; seen.add(pk);
    if (next[u] === v || next[v] === u) continue;
    const ab = meterOf.get(a + '>' + b), ba = meterOf.get(b + '>' + a);
    const toA = ba !== undefined && !cut(b, a, ba), toB = ab !== undefined && !cut(a, b, ab);
    if (!toA && !toB) continue;
    extras.push({a: ni[a], b: ni[b], meters: Math.min(ab ?? Infinity, ba ?? Infinity), toA, toB});
  }
  extras.sort((p, q) => p.a - q.a || p.b - q.b);
  return {nodes, extras, kept, stats: {stored: kept.length, extras: extras.length}};
}

// ---------- JS model of the core (WB_TIE + WB_BONUS), over split indexes ----------
// V: {next, dist, target(i) -> route node, extras (split idx a, b), kept}
function makeVariant(P, name, kept, next, dist, extrasSplit, targetOf) {
  const pieces = [];
  for (const i of kept) if (next[i] >= 0) pieces.push({kind: 1, a: i, b: next[i], da: dist[i], db: dist[next[i]], len: dist[i] - dist[next[i]], bits: 2});
  for (const e of extrasSplit) pieces.push({kind: 2, a: e.a, b: e.b, da: dist[e.a], db: dist[e.b], len: e.meters, bits: (e.toA ? 1 : 0) | (e.toB ? 2 : 0)});
  const grid = new Map(), C = 32;
  pieces.forEach((p, id) => {
    p.id = id; const x0 = Math.min(P.X[p.a], P.X[p.b]), x1 = Math.max(P.X[p.a], P.X[p.b]), y0 = Math.min(P.Y[p.a], P.Y[p.b]), y1 = Math.max(P.Y[p.a], P.Y[p.b]);
    for (let cx = Math.floor(x0 / C); cx <= Math.floor(x1 / C); cx++) for (let cy = Math.floor(y0 / C); cy <= Math.floor(y1 / C); cy++) { const k = P.key(cx, cy); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(id); }
  });
  const memo = new Map();
  const tgt = targetOf ?? (i => { if (memo.has(i)) return memo.get(i); let x = i, s = 0; while (next[x] >= 0 && s++ < 1e6) x = next[x]; memo.set(i, x); return x; });
  return {name, pieces, grid, C, tgt, dist};
}

function nearPieces(P, V, x, y, r) {
  const out = new Set(), C = V.C;
  for (let cx = Math.floor((x - r) / C); cx <= Math.floor((x + r) / C); cx++) for (let cy = Math.floor((y - r) / C); cy <= Math.floor((y + r) / C); cy++) for (const id of V.grid.get(P.key(cx, cy)) ?? []) out.add(id);
  return out;
}

// One fix. st: {keep, keepT}. o: {dropBelow (exit - slack) | null, heading (rad) | null}. Returns {line, ride, target, piece}.
function coreFix(P, V, fx, st, t, o = {}) {
  const keep = st.keep !== null && t - st.keepT <= 5 ? st.keep : null;
  let best = null;
  for (const id of nearPieces(P, V, fx.x, fx.y, 20)) {
    const p = V.pieces[id], ax = P.X[p.a], ay = P.Y[p.a], bx = P.X[p.b], by = P.Y[p.b];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let tt = l2 > 0 ? ((fx.x - ax) * dx + (fx.y - ay) * dy) / l2 : 0; tt = Math.max(0, Math.min(1, tt));
    const d0 = Math.hypot(ax + dx * tt - fx.x, ay + dy * tt - fx.y), same = keep === id;
    if (d0 > (same ? 20 : 15)) continue;
    // ends: tree piece goes to b; extra piece to the cheaper allowed end
    const ends = [];
    if (p.kind === 1) ends.push({end: p.b, ride: p.db + p.len * (1 - tt), dir: [dx, dy]});
    else { if (p.bits & 1) ends.push({end: p.a, ride: p.len * tt + p.da, dir: [-dx, -dy]}); if (p.bits & 2) ends.push({end: p.b, ride: p.len * (1 - tt) + p.db, dir: [dx, dy]}); }
    let cand = ends;
    if (o.dropBelow != null) cand = ends.filter(e => { const v = P.visits[V.tgt(e.end)]; return v && v.some(g => g >= o.dropBelow); });
    if (!cand.length) continue;
    let e = cand.reduce((m, q) => q.ride < m.ride ? q : m);
    let d = d0 + (same ? 0 : 5);
    if (o.heading != null && Math.hypot(e.dir[0], e.dir[1]) > 0) {
      const ang = Math.acos(Math.max(-1, Math.min(1, (e.dir[0] * Math.sin(o.heading) + e.dir[1] * Math.cos(o.heading)) / Math.hypot(e.dir[0], e.dir[1]))));
      if (ang > 100 * Math.PI / 180) d += 8;
    }
    if (!best || d + 2 < best.d || (d <= best.d + 2 && e.ride < best.ride)) best = {d, ride: e.ride, end: e.end, id};
  }
  if (!best && o.prefer && o.dropBelow != null) return coreFix(P, V, fx, st, t, {heading: o.heading});
  if (!best) { st.keep = null; return {line: false}; }
  st.keep = best.id; st.keepT = t;
  return {line: true, ride: best.ride, target: V.tgt(best.end), piece: best.id};
}

// ---------- episodes ----------
function sp(P, start, isTarget, avoid, cutoff = 6000) {
  const dist = new Map([[start, 0]]), prev = new Map(), h = new Heap(); h.push(0, start);
  while (h.size) {
    const [d, v] = h.pop(); if (d > dist.get(v)) continue; if (d > cutoff) return null;
    if (v !== start && isTarget(v)) { const p = [v]; let x = v; while (prev.has(x)) { x = prev.get(x); p.push(x); } return p.reverse(); }
    for (const e of P.outAdj[v]) { if (avoid && avoid(e.v) && !isTarget(e.v)) continue; const nd = d + e.m; if (nd < (dist.get(e.v) ?? Infinity)) { dist.set(e.v, nd); prev.set(e.v, v); h.push(nd, e.v); } }
  }
  return null;
}
const ang = (ax, ay, bx, by) => { const c = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1); return Math.acos(Math.max(-1, Math.min(1, c))); };
function sampleAt(P, g) { let lo = 0, hi = P.samples.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (P.samples[m].g < g) lo = m + 1; else hi = m; } return P.samples[lo]; }
function routeDir(P, g) { const a = sampleAt(P, Math.max(0, g - 25)), b = sampleAt(P, Math.min(P.L, g + 25)); return [b.x - a.x, b.y - a.y]; }

function walk(P, start, prevNode, Lm, mode, E) {
  const path = [start], seen = new Set([start]); let s = 0, x = start, px = prevNode;
  while (s < Lm) {
    const opts = P.outAdj[x].filter(e => !P.visits[e.v] && !seen.has(e.v));
    if (!opts.length) break;
    let e;
    const inDir = [P.X[x] - P.X[px], P.Y[x] - P.Y[px]];
    if (mode === 'parallel') {
      const nr = P.nearRoute(P.X[x], P.Y[x], 1500), g = nr.visits.find(v => v >= E - 300) ?? E, rd = routeDir(P, g);
      const sc = opts.map(o => ({o, c: Math.cos(ang(P.X[o.v] - P.X[x], P.Y[o.v] - P.Y[x], rd[0], rd[1])), d: P.nearRoute(P.X[o.v], P.Y[o.v], 1500).d}));
      const ok = sc.filter(q => q.c > 0.3 && q.d < 400); if (!ok.length) break;
      e = ok.reduce((m, q) => q.c > m.c ? q : m).o;
    } else {
      const sc = opts.map(o => ({o, a: ang(P.X[o.v] - P.X[x], P.Y[o.v] - P.Y[x], inDir[0], inDir[1])}));
      e = (mode === 'straight' || rnd() < 0.7) ? sc.reduce((m, q) => q.a < m.a ? q : m).o : pick(sc).o;
      if (mode === 'straight' && ang(P.X[e.v] - P.X[x], P.Y[e.v] - P.Y[x], inDir[0], inDir[1]) > 0.6) break;
    }
    px = x; x = e.v; path.push(x); seen.add(x); s += e.m;
  }
  return {path, s};
}

function makeEpisode(P, type, J, E) {
  const isRoute = i => !!P.visits[i];
  const fwd = (lo, hi) => i => P.visits[i] && P.visits[i].some(v => v >= lo && v <= hi);
  const ahead = P.samples.length ? sampleAt(P, Math.min(P.L, E + 20)) : null;
  const before = sampleAt(P, Math.max(0, E - 20));
  const prevXY = [before.x, before.y];
  const offN = P.outAdj[J].filter(e => !isRoute(e.v));
  if (!offN.length) return null;
  // a virtual previous node for the walk direction: the route direction into J
  const pv = {x: prevXY[0], y: prevXY[1]};
  const mk = (path, segs) => ({type, J, E, path, off: segs ?? []});
  const XY = P;
  const fakePrev = (() => { let best = -1, bd = Infinity; for (const e of P.inAdj[J]) { const d = Math.hypot(P.X[e.u] - pv.x, P.Y[e.u] - pv.y); if (d < bd) { bd = d; best = e.u; } } return best >= 0 ? best : J; })();
  if (type === 'parallel' || type === 'wrong') {
    const first = type === 'parallel' ? offN.reduce((m, e) => { const rd = routeDir(P, E); const c = Math.cos(ang(P.X[e.v] - P.X[J], P.Y[e.v] - P.Y[J], rd[0], rd[1])); return c > m.c ? {e, c} : m; }, {e: offN[0], c: -2}).e : pick(offN);
    const w = walk(P, first.v, J, type === 'parallel' ? uni(300, 1500) : uni(400, 2500), type === 'parallel' ? 'parallel' : 'random', E);
    if (w.s < 150) return null;
    const back = sp(P, w.path.at(-1), fwd(E + 50, E + 5000), isRoute, 8000); if (!back) return null;
    return mk([J, ...w.path, ...back.slice(1)]);
  }
  if (type === 'missed') {
    const din = [P.X[J] - P.X[fakePrev], P.Y[J] - P.Y[fakePrev]], rout = routeDir(P, E + 25);
    if (ang(din[0], din[1], rout[0], rout[1]) < 0.8) return null;   // the route turns at J
    const st = offN.map(e => ({e, a: ang(P.X[e.v] - P.X[J], P.Y[e.v] - P.Y[J], din[0], din[1])})).reduce((m, q) => q.a < m.a ? q : m);
    if (st.a > 0.5) return null;
    const w = walk(P, st.e.v, J, uni(150, 600), 'straight', E);
    if (w.s < 100) return null;
    const back = sp(P, w.path.at(-1), i => i === J, null, 3000); if (!back) return null;
    return mk([J, ...w.path, ...back.slice(1)]);
  }
  if (type === 'closure') {
    const lo = E + uni(300, 700), path = sp(P, J, fwd(lo, lo + 1000), isRoute, 6000);
    if (!path || path.length < 3) return null;
    return mk(path);
  }
  if (type === 'offgraph') {
    const w = walk(P, pick(offN).v, J, uni(50, 200), 'random', E);
    const x = w.path.at(-1), cx = Math.floor(P.X[x] / 50), cy = Math.floor(P.Y[x] / 50), cands = [];
    for (let dx = -5; dx <= 5; dx++) for (let dy = -5; dy <= 5; dy++) for (const y of P.ng.get(P.key(cx + dx, cy + dy)) ?? []) {
      const a = Math.hypot(P.X[y] - P.X[x], P.Y[y] - P.Y[x]); if (a >= 80 && a <= 250 && !isRoute(y) && P.outAdj[y].length) cands.push([y, a]);
    }
    for (let k = 0; k < 12 && cands.length; k++) {
      const [y, a] = pick(cands), g = sp(P, x, i => i === y, null, a * 2.5);
      if (g) continue;   // a street path exists that is not much longer: not a field crossing
      const back = sp(P, y, fwd(E + 50, E + 5000), isRoute, 8000); if (!back) continue;
      const path = [J, ...w.path, ...back];
      return mk(path, [w.path.length]);   // straight piece from path[w.path.length] to path[w.path.length + 1]
    }
    return null;
  }
  return null;
}

// Track at 1 Hz with GPS noise along the episode path. Starts 150 m before J on the route.
function track(P, ep) {
  const poly = [];
  for (let g = Math.max(0, ep.E - 150); g < ep.E; g += 5) { const s = sampleAt(P, g); poly.push({x: s.x, y: s.y, node: -1}); }
  ep.path.forEach((n, k) => poly.push({x: P.X[n], y: P.Y[n], node: n, k}));
  const v0 = uni(15, 30) / 3.6, sigma = uni(3, 8), a = Math.exp(-1 / 8), b = Math.sqrt(1 - a * a);
  const cum = [0]; for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y));
  const total = cum.at(-1);
  // slow at sharp turns, stop 3 s at the U turn
  const turnAt = [];
  for (let i = 1; i + 1 < poly.length; i++) { const an = ang(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y, poly[i + 1].x - poly[i].x, poly[i + 1].y - poly[i].y); if (an > 1) turnAt.push([cum[i], an]); }
  const gap = rnd() < 0.35 ? {at: uni(0.2, 0.8), len: Math.round(uni(6, 15))} : null;
  const fixes = []; let s = 0, t = 0, ex = 0, ey = 0, seg = 1;
  while (s < total) {
    while (seg < poly.length - 1 && cum[seg] < s) seg++;
    const i0 = seg - 1, f = cum[seg] > cum[i0] ? (s - cum[i0]) / (cum[seg] - cum[i0]) : 0;
    const x = poly[i0].x + (poly[seg].x - poly[i0].x) * f, y = poly[i0].y + (poly[seg].y - poly[i0].y) * f;
    const hd = Math.atan2(poly[seg].x - poly[i0].x, poly[seg].y - poly[i0].y);
    ex = a * ex + b * sigma * gauss(); ey = a * ey + b * sigma * gauss();
    const nextNode = poly.slice(seg).find(q => q.node >= 0);
    const inGap = gap && t >= Math.round(gap.at * total / v0) && t < Math.round(gap.at * total / v0) + gap.len;
    if (!inGap) fixes.push({t, x: x + ex, y: y + ey, tx: x, ty: y, heading: hd + gauss() * 10 * Math.PI / 180, speed: v0, s, nextNode: nextNode ? nextNode.node : ep.path.at(-1), toNext: nextNode ? cum[poly.indexOf(nextNode)] - s : 0});
    let v = v0 * (0.9 + 0.2 * rnd());
    for (const [c, an] of turnAt) if (Math.abs(c - s) < 10) v = Math.min(v, an > 2.5 ? 0.5 : 10 / 3.6);
    s += v; t++;
    if (t > 3600) break;
  }
  return {fixes, sigma, gap: !!gap};
}

// Off-route decision on the noisy fixes, the exit progress the unit would hold, and its failures.
function offRoute(P, ep, tr, loopShared) {
  let off = false, cnt = 0, onCnt = 0, commitFix = -1;
  for (let i = 0; i < tr.fixes.length; i++) {
    const f = tr.fixes[i], d = P.nearRoute(f.x, f.y, 200).d;
    if (!off) { cnt = d > OFF_M ? cnt + 1 : 0; if (cnt >= OFF_FIXES) { off = true; if (commitFix < 0) commitFix = i; } }
    else { onCnt = d < ON_M ? onCnt + 1 : 0; if (onCnt >= 3) { off = false; cnt = 0; } }
    if (off) f.off = true;
  }
  // exit progress on the unit: the route point nearest the last fix before the commit, on the visit of the ordered match
  let exitDev = null, trusted = false, fail = 'none';
  if (commitFix >= 0) {
    const lastOn = tr.fixes[Math.max(0, commitFix - OFF_FIXES)], nr = P.nearRoute(lastOn.x, lastOn.y, 300);
    const gapBefore = commitFix > 0 && tr.fixes.slice(Math.max(0, commitFix - OFF_FIXES - 1), commitFix + 1).some((f, k, a) => k && f.t - a[k - 1].t > 5);
    if (gapBefore || !nr.visits.length) fail = 'gap';
    else {
      let v = nr.visits.reduce((m, g) => Math.abs(g - ep.E) < Math.abs(m - ep.E) ? g : m);
      const others = nr.visits.filter(g => Math.abs(g - v) > 200);
      if (others.length && rnd() < 0.5) { v = pick(others); fail = 'shared'; }
      if (loopShared && rnd() < 0.5) { v = Math.max(...nr.visits, v); fail = v !== ep.E ? 'startfinish' : fail; }
      exitDev = v; trusted = true;
    }
  }
  return {exitDev, trusted, fail, commitFix};
}

// ---------- scoring ----------
function idealCosts(P, ep, need) {
  const E = ep.E;
  const t = reverseTree(P, i => { const v = P.visits[i]; if (!v) return undefined; let c; for (const g of v) if (g <= E + SKIP_M) { const q = Math.max(0, E - g); c = c === undefined ? q : Math.min(c, q); } return c; }, 12000, need);
  return t.dist;
}
const bestVisit = (vs, E) => { const up = vs.filter(g => g >= E - BEHIND_M); return up.length ? Math.min(...up) : Math.max(...vs); };

function newScore() { return {fixes: 0, line: 0, behind: 0, behindFar: 0, skip: 0, jumps: 0, rideJumps: 0, blinks: 0, extra: [], epBehind: 0, eps: 0, unknownTarget: 0, behindRider: 0, behindCostly: 0}; }
function scoreEpisode(P, sc, ep, tr, outs, ideal) {
  let prev = null, lastLineK = -10, runBehind = 0, epBad = false, offK = 0;
  if (!ep.along) { let A = ep.E; ep.along = tr.fixes.map(f => { if (ep.type !== 'missed') { const v = P.nearRoute(f.tx, f.ty, 1500).visits.filter(g => g >= ep.E - 300 && g <= ep.E + 6000); if (v.length) { const g = v.reduce((m, q) => Math.abs(q - A) < Math.abs(m - A) ? q : m); A = Math.max(A, g); } } return A; }); }
  sc.eps++;
  tr.fixes.forEach((f, k) => {
    if (!f.off) return;
    const o = outs[k]; offK++; sc.fixes++;
    if (!o || !o.line) { prev = prev && {...prev, gapAt: prev.gapAt ?? k}; runBehind = 0; return; }
    sc.line++;
    if (prev && prev.gapAt != null && k - prev.gapAt <= 3 && lastLineK >= 0) sc.blinks++;
    const vs = P.visits[o.target];
    if (!vs) { sc.unknownTarget++; prev = {o, k}; lastLineK = k; return; }
    const bv = bestVisit(vs, ep.E);
    const behind = bv < ep.E - BEHIND_M;
    if (behind) sc.behind++;
    if (bv < ep.E - BEHIND_FAR_M) sc.behindFar++;
    if (bv > ep.E + SKIP_M) sc.skip++;
    if (bv < ep.along[k] - 50) sc.behindRider++;
    runBehind = behind ? runBehind + 1 : 0; if (runBehind >= 5) epBad = true;
    if (prev && prev.gapAt == null && f.t - tr.fixes[prev.k].t <= 2) {
      if (Math.hypot(P.X[o.target] - P.X[prev.o.target], P.Y[o.target] - P.Y[prev.o.target]) > 100) sc.jumps++;
      if (Math.abs(o.ride - prev.o.ride) > 100) sc.rideJumps++;
    }
    const id = ideal[f.nextNode];
    if (Number.isFinite(id) && bv <= ep.E + SKIP_M) { const x = Math.max(0, o.ride + Math.min(3000, Math.max(0, ep.E - bv)) - (id + f.toNext)); sc.extra.push(x); if (behind && x > 100) sc.behindCostly++; }
    prev = {o, k}; lastLineK = k;
  });
  if (epBad) sc.epBehind++;
}
function summary(sc) {
  const e = sc.extra.slice().sort((a, b) => a - b), q = p => e.length ? Math.round(e[Math.min(e.length - 1, Math.floor(p * e.length))]) : null;
  const pct = (a, b) => b ? +(100 * a / b).toFixed(1) : 0;
  return {fixes: sc.fixes, linePct: pct(sc.line, sc.fixes), behindPct: pct(sc.behind, sc.line), behindFarPct: pct(sc.behindFar, sc.line), behindRiderPct: pct(sc.behindRider, sc.line), behindCostlyPct: pct(sc.behindCostly, sc.line), skipPct: pct(sc.skip, sc.line),
    jumpsPer1k: +(1000 * sc.jumps / Math.max(1, sc.line)).toFixed(1), rideJumpsPer1k: +(1000 * sc.rideJumps / Math.max(1, sc.line)).toFixed(1), blinksPer1k: +(1000 * sc.blinks / Math.max(1, sc.fixes)).toFixed(1),
    extraP50: q(0.5), extraP90: q(0.9), extraMean: e.length ? Math.round(e.reduce((a, b) => a + b, 0) / e.length) : null, extraOver200Pct: pct(e.filter(x => x > 200).length, e.length),
    episodesBehind5s: pct(sc.epBehind, sc.eps), episodes: sc.eps, unknownTarget: sc.unknownTarget};
}

// ---------- C core (version 3 file) ----------
function cCore(fileBytes, routeIdHex, episodes) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'join-sim-'));
  try {
    const exe = path.join(work, 'host'), file = path.join(work, 'f.ccwb');
    execFileSync('cc', ['-std=c11', '-O2', '-Wall', '-Wno-unused-function', '-DWB_V3REF', '-I', path.join(root, 'tools/wayback_v3'), '-I', path.join(root, 'firmware/wayback'), '-I', path.join(root, 'tools'), path.join(root, 'tools/join_sim_host.c'), '-o', exe]);
    fs.writeFileSync(file, fileBytes);
    const lines = [];
    for (const {fixes, toLL} of episodes) { lines.push('R'); for (const f of fixes) { const [la, lo] = toLL(f.x, f.y); lines.push(`${f.t} ${Math.round(la * 1e7)} ${Math.round(lo * 1e7)}`); } }
    const out = execFileSync(exe, [file, routeIdHex], {input: lines.join('\n') + '\n', maxBuffer: 1 << 30, encoding: 'utf8'}).split('\n').filter(Boolean);
    return out.map(l => l.split(' ').map(Number));
  } finally { fs.rmSync(work, {recursive: true, force: true}); }
}

// ---------- main ----------
const t0 = Date.now();
const cache = JSON.parse(fs.readFileSync(CACHE));
const P = prepare(cache);
const log = m => console.error(`[${Math.round((Date.now() - t0) / 1000)} s] ${m}`);
log('prepared ' + JSON.stringify(P.treeCheck));
const report = {route: cache.name, reach: cache.reach, routeKm: +(P.L / 1000).toFixed(1), seed: SEED, treeCheck: P.treeCheck};
// route facts: nodes with visits more than 200 m apart (shared streets), shared start and finish
let sharedNodes = 0; for (let i = 0; i < P.N; i++) if (P.visits[i] && P.visits[i].at(-1) - P.visits[i][0] > 200) sharedNodes++;
const routeNodes = P.visits.filter(Boolean).length;
const loopShared = Math.hypot(P.samples[0].x - P.samples.at(-1).x, P.samples[0].y - P.samples.at(-1).y) < 300;
report.routeFacts = {routeNodes, sharedNodes, loopSharedStartFinish: loopShared};

// junction list
const junctions = [];
for (let i = 0; i < P.N; i++) if (P.visits[i] && P.outAdj[i].some(e => !P.visits[e.v])) for (const v of P.visits[i]) junctions.push([i, v]);
const shared = junctions.filter(([i]) => P.visits[i].at(-1) - P.visits[i][0] > 200);
const nearSF = junctions.filter(([, v]) => v < 1500 || v > P.L - 1500);
const plan = [];
const types = ['parallel', 'wrong', 'missed', 'closure', 'offgraph'];
const nBase = Math.round(EPISODES * 0.7), nShared = Math.round(EPISODES * 0.18), nSF = loopShared ? EPISODES - nBase - nShared : 0;
for (let k = 0; k < nBase; k++) plan.push({set: 'base', type: types[k % types.length], pool: junctions});
for (let k = 0; k < nShared && shared.length; k++) plan.push({set: 'shared', type: types[k % 4], pool: shared});
for (let k = 0; k < nSF && nearSF.length; k++) plan.push({set: 'startfinish', type: types[k % 4], pool: nearSF});
const episodes = [];
for (const pl of plan) {
  for (let tries = 0; tries < 200; tries++) {
    const [J, E] = pick(pl.pool);
    if (E < 200 && pl.set !== 'startfinish') continue;
    const ep = makeEpisode(P, pl.type, J, E); if (!ep) continue;
    const tr = track(P, ep);
    const sfShared = loopShared && (E < 1500 || E > P.L - 1500);
    const ex = offRoute(P, ep, tr, sfShared);
    if (!tr.fixes.some(f => f.off)) continue;
    episodes.push({...ep, set: pl.set, tr, ex}); break;
  }
}
report.episodes = {total: episodes.length, byType: {}, bySet: {}, offFixes: 0, gaps: episodes.filter(e => e.tr.gap).length,
  exitFail: {}, meanOffFixes: 0};
for (const e of episodes) { report.episodes.byType[e.type] = (report.episodes.byType[e.type] ?? 0) + 1; report.episodes.bySet[e.set] = (report.episodes.bySet[e.set] ?? 0) + 1;
  report.episodes.exitFail[e.ex.fail] = (report.episodes.exitFail[e.ex.fail] ?? 0) + 1; report.episodes.offFixes += e.tr.fixes.filter(f => f.off).length; }
report.episodes.meanOffFixes = Math.round(report.episodes.offFixes / Math.max(1, episodes.length));

log('episodes ' + episodes.length);
// ideal costs per episode
for (const e of episodes) e.ideal = idealCosts(P, e, new Set(e.tr.fixes.filter(f => f.off).map(f => f.nextNode)));

// variants
const VA = makeVariant(P, 'current', P.keptA, P.nextA, P.distA, P.modelA.extras.map(x => ({a: P.keptA[x.a], b: P.keptA[x.b], meters: x.meters, toA: x.toA, toB: x.toB})));
const runs = [];   // [name, V, opts(ep, fix) -> o]
runs.push(['current (v3 tree, TIE+BONUS)', VA, () => ({})]);
runs.push(['(a) drop behind exit-200, unit exit realistic', VA, (ep) => ({dropBelow: ep.ex.trusted ? ep.ex.exitDev - DROP_SLACK_M : null})]);
runs.push(['(a*) drop behind exit-200, exit always right', VA, (ep) => ({dropBelow: ep.E - DROP_SLACK_M})]);
runs.push(['(a2) prefer ahead of exit-200, else tree line, exit realistic', VA, (ep) => ({dropBelow: ep.ex.trusted ? ep.ex.exitDev - DROP_SLACK_M : null, prefer: true})]);
runs.push(['(c) heading 8 m, speed >= 3 m/s', VA, (ep, f) => ({heading: f.speed >= 3 ? f.heading : null})]);
const bytes = {};
const flag0 = () => 0;
const idHex = cache.routeId, id = Uint8Array.from(Buffer.from(idHex, 'hex'));
bytes.current_v3 = thinWayback(encodeWaybackV3(P.modelA, id, flag0)).length;
bytes.current_v3_unthinned_nodes = P.modelA.nodes.length;
// join index cost (a): nodes whose join differs from the join of their next (route node next or no next), per model
{ let heads = 0; for (const n of P.modelA.nodes) if (n.next < 0 || P.modelA.nodes[n.next].next < 0) heads++; bytes.a_joinHeads = heads; }
const windowRes = {};
const cVariants = [['current', Buffer.from(cache.wayback, 'base64'), VA]];
for (const W of WINDOWS) {
  log('window ' + W);
  const WT = windowTrees(P, W);
  log('window trees done');
  const MM = mixedModel(P, WT);
  const model = storeModel(P, MM.next, MM.dist);
  let enc = null, encErr = null; try { enc = thinWayback(encodeWaybackV3({nodes: model.nodes, extras: model.extras}, id, flag0)); } catch (err) { encErr = err.message; }
  const extrasSplit = model.extras.map(x => ({a: model.kept[x.a], b: model.kept[x.b], meters: x.meters, toA: x.toA, toB: x.toB}));
  const VE = makeVariant(P, 'e' + W, model.kept, MM.next, MM.dist, extrasSplit);
  // (b): first piece as (e), target and ride of the node's own window tree (consistent chain, duplicated records)
  const nextB = new Int32Array(P.N), distB = new Float64Array(P.N), tgtB = new Int32Array(P.N);
  for (let i = 0; i < P.N; i++) { const ok = WT.distW[i] <= P.R && WT.nextW[i] >= -1; nextB[i] = P.visits[i] ? -1 : ok ? WT.nextW[i] : P.nextA[i]; distB[i] = P.visits[i] ? 0 : ok ? WT.distW[i] : P.distA[i]; tgtB[i] = P.visits[i] ? i : ok ? WT.tgtW[i] : -1; }
  const memoA = new Map(), tgtA = i => { if (memoA.has(i)) return memoA.get(i); let x = i; while (P.nextA[x] >= 0) x = P.nextA[x]; memoA.set(i, x); return x; };
  const VB = makeVariant(P, 'b' + W, model.kept, nextB, distB, extrasSplit, i => tgtB[i] >= 0 ? tgtB[i] : tgtA(i));
  // tree pieces of VB: ride db must be the window tree dist of the next node in the same tree: dist[i] - m
  for (const p of VB.pieces) if (p.kind === 1) { p.db = Math.max(0, distB[p.a] - Math.hypot(P.X[p.a] - P.X[p.b], P.Y[p.a] - P.Y[p.b])); p.len = distB[p.a] - p.db; }
  runs.push([`(e) mixed window ${W / 1000} km, one record/node`, VE, () => ({})]);
  runs.push([`(b) window trees ${W / 1000} km, own tree per node`, VB, () => ({})]);
  runs.push([`(e)+(c) mixed ${W / 1000} km + heading`, VE, (ep, f) => ({heading: f.speed >= 3 ? f.heading : null})]);
  windowRes[W] = {buildSeconds: +WT.seconds.toFixed(1), multiVisitLocalShare: +WT.multiShare.toFixed(3), noSeedNodes: WT.noSeed, repairs: MM.repairs, repairRounds: MM.rounds,
    e_stored: model.nodes.length, e_extras: model.extras.length, e_bytesV3: enc ? enc.length : null, e_encodeError: encErr, e_growthPct: enc ? +(100 * (enc.length / bytes.current_v3 - 1)).toFixed(1) : null,
    b_records: WT.records, b_recordRatio: +(WT.records / P.keptA.length).toFixed(2)};
  if (enc && C_CORE) cVariants.push(['e' + W, enc, VE]);
}
report.windows = windowRes; report.bytes = bytes;

report.results = {};
log('scoring');
for (const [name, V, of] of runs) {
  const all = newScore(), by = {};
  for (const ep of episodes) {
    const st = {keep: null, keepT: -100}, outs = ep.tr.fixes.map(f => f.off ? coreFix(P, V, f, st, f.t, of(ep, f)) : null);
    scoreEpisode(P, all, ep, ep.tr, outs, ep.ideal);
    const k = ep.set === 'base' ? ep.type : ep.set; by[k] ??= newScore(); scoreEpisode(P, by[k], ep, ep.tr, outs, ep.ideal);
  }
  report.results[name] = {all: summary(all), by: Object.fromEntries(Object.entries(by).map(([k, s]) => [k, (({linePct, behindPct, behindFarPct, behindRiderPct, behindCostlyPct, skipPct, jumpsPer1k, extraP90, extraOver200Pct}) => ({linePct, behindPct, behindFarPct, behindRiderPct, behindCostlyPct, skipPct, jumpsPer1k, extraP90, extraOver200Pct}))(summary(s))]))};
}

// C core on the version 3 files, and agreement with the JS model
log('c core');
if (C_CORE) {
  report.cCore = {};
  // route nodes near a point (the end of the drawn line) -> split index
  const nearestRouteNode = (x, y) => { const cx = Math.floor(x / 50), cy = Math.floor(y / 50); let b = -1, bd = 15; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const i of P.ng.get(P.key(cx + dx, cy + dy)) ?? []) if (P.visits[i]) { const d = Math.hypot(P.X[i] - x, P.Y[i] - y); if (d < bd) { bd = d; b = i; } } return b; };
  for (const [nm, fileBytes, V] of cVariants) {
    const offEps = episodes.map(ep => ({fixes: ep.tr.fixes.filter(f => f.off), toLL: P.toLL}));
    const res = cCore(Buffer.from(fileBytes), idHex, offEps);
    let r = 0; const all = newScore(); let agreeState = 0, agreeTarget = 0, agreeRide = 0, both = 0, n = 0;
    for (const ep of episodes) {
      const st = {keep: null, keepT: -100};
      const outs = ep.tr.fixes.map(f => {
        if (!f.off) return null;
        const [state, dm, , la, lo] = res[r++]; n++;
        const js = coreFix(P, V, f, st, f.t, {});
        if (state !== 1) { if (!js.line) agreeState++; return {line: false}; }
        const [x, y] = P.toXY([la / 1e7, lo / 1e7]), tgt = nearestRouteNode(x, y);
        if (js.line) { agreeState++; both++; if (tgt === js.target || (tgt >= 0 && Math.hypot(P.X[tgt] - P.X[js.target], P.Y[tgt] - P.Y[js.target]) < 20)) agreeTarget++; if (Math.abs(js.ride - dm / 10) <= 10) agreeRide++; }
        return {line: true, ride: dm / 10, target: tgt >= 0 ? tgt : null};
      });
      scoreEpisode(P, all, ep, ep.tr, outs.map(o => o && o.line && o.target == null ? {line: true, ride: o.ride, target: -1} : o), ep.ideal);
    }
    report.cCore[nm] = {...summary(all), agreeStatePct: +(100 * agreeState / n).toFixed(1), agreeTargetPct: +(100 * agreeTarget / Math.max(1, both)).toFixed(1), agreeRidePct: +(100 * agreeRide / Math.max(1, both)).toFixed(1)};
  }
}
report.seconds = Math.round((Date.now() - t0) / 1000);
console.log(JSON.stringify(report, null, 1));
