// Study (13 Dec review): what the access, barrier and map-coverage rules remove from Way Back.
// usage: node --max-old-space-size=10000 tools/access_loss_study.mjs region.osm.pbf cacheDir out.json a.gpx [b.gpx ...]
// Per GPX: the page pipeline (loadOSM -> buildRoute -> far map) at 3 km, then Way Back variants (rows[].context):
//   none (before 13 Dec), inside (reach corridor only), full (corridor + drawn street, 13 Dec), pre (rule applied to the
//   graph before the tree), far+ (far map with the exact outer edge), far+svc (+ hidden service roads count as drawn),
//   far+band (+ no drawn test within 500 m), all (far+svc + pre), bar+fix / kerb+fix / gate+fix (far+svc + barriers passable).
// Since 12562aa js/far_map.js is exact at the edge, so far+ equals full; EXACT_FAR is a no-op kept for old runs. Policies: cur, nocond (conditional keys ignored), smart.
// Metric: rider samples every 10 m on ways the far map may draw, 30 m .. 3 km from the route; covered = a stored Way Back
// piece within 15 m (the unit search radius). Host only; not a device or ride test.
import fs from 'node:fs';
import path from 'node:path';
import {buildRoute} from '../js/route.js';
import {loadOSM} from '../js/osm.js';
import {nodeRegion} from './region_node.mjs';
import {cc27Flags} from '../js/cc27_file.js';
import {waybackSource, waybackFromSnapshot, routeIdentity} from '../js/wayback.js';
import {buildTransitionGraph} from '../js/recovery_transitions.js';
import {bikeWay, bikeWayPolicy} from '../js/recovery_graph.js';
import {farSection, readFar, buildFarCells, encodeFar, FAR} from '../js/far_map.js';
import {readFile} from '../js/preview.js';
import {corridor} from '../js/wayback_coverage.js';
import {makeFrame} from '../js/wayback_format.js';
import {mapContext} from '../js/wayback_coverage.js';
import {decodeWaybackV4} from '../js/wayback_format.js';
import {REACH, MinHeap} from '../js/wayback_tree.js';

const [, , pbf, cacheDir, outFile, ...gpxFiles] = process.argv;
fs.mkdirSync(cacheDir, {recursive: true});
const store = {get: async k => { try { return JSON.parse(fs.readFileSync(path.join(cacheDir, k + '.json'))); } catch {} },
  put: async (k, v) => fs.writeFileSync(path.join(cacheDir, k + '.json'), JSON.stringify(v))};
const region = await nodeRegion(pbf);

// ---- policies -------------------------------------------------------------------------------------------------
const COND = /^(access|vehicle|bicycle|oneway)(:[^:]+)*:conditional$/;
const OPEN = new Set(['yes', 'designated', 'official', 'permissive']);
const condValues = v => String(v).split(';').map(s => s.split('@')[0].trim()).filter(Boolean);
const strip = t => Object.fromEntries(Object.entries(t).filter(([k]) => !COND.test(k)));
// smart: a conditional that only opens a way is ignored; a conditional oneway is applied always (the safe
// direction); a conditional closure of access/vehicle is ignored when an unconditional bicycle tag opens the way
// (the mode tag is more specific); any other conditional closure removes the way (as 13 Dec).
function smart(t) {
  const keys = Object.keys(t).filter(k => COND.test(k));
  if (!keys.length) return bikeWayPolicy(t);
  const base = strip(t);
  for (const k of keys) {
    const vals = condValues(t[k]);
    if (k.startsWith('oneway')) {
      const v = vals.find(x => ['yes', '-1', '1', 'true'].includes(x));
      if (v && !base['oneway:bicycle']) base[k.replace(':conditional', '')] = v;
      continue;
    }
    if (vals.every(v => OPEN.has(v))) continue;
    if (!k.startsWith('bicycle') && OPEN.has(t.bicycle)) continue;
    return {reason: 'conditional-access'};
  }
  return bikeWayPolicy(base);
}
const POLICIES = {cur: bikeWayPolicy, nocond: t => bikeWayPolicy(strip(t)), smart};
const motor = p => t => t.motorroad && t.motorroad !== 'no' ? {reason: 'motorroad'} : p(t);

// ---- geometry -------------------------------------------------------------------------------------------------
const R = 6371008.8, rad = Math.PI / 180;
function local(lat0) {
  const kx = R * rad * Math.cos(lat0 * rad), ky = R * rad;
  return (lat, lon) => [lon * kx, lat * ky];
}
function segGrid(segs, size = 50) {
  const g = new Map();
  for (const s of segs) {
    const [a, b, c, d] = s;
    for (let x = Math.floor(Math.min(a, c) / size); x <= Math.floor(Math.max(a, c) / size); x++)
      for (let y = Math.floor(Math.min(b, d) / size); y <= Math.floor(Math.max(b, d) / size); y++) {
        const k = x + ',' + y; if (!g.has(k)) g.set(k, []); g.get(k).push(s);
      }
  }
  return (p, r) => {
    let best = Infinity;
    for (let x = Math.floor((p[0] - r) / size); x <= Math.floor((p[0] + r) / size); x++)
      for (let y = Math.floor((p[1] - r) / size); y <= Math.floor((p[1] + r) / size); y++)
        for (const [a, b, c, d] of g.get(x + ',' + y) ?? []) {
          const u = c - a, v = d - b, f = Math.max(0, Math.min(1, ((p[0] - a) * u + (p[1] - b) * v) / (u * u + v * v || 1)));
          best = Math.min(best, Math.hypot(p[0] - a - u * f, p[1] - b - v * f));
        }
    return best;
  };
}

function decodedSegments(bytes, xy) {
  const {header: h, nodes, extras} = decodeWaybackV4(bytes);
  const ll = n => [(h.lat0E7 + Math.floor(n.y * h.latE / 65536)) / 1e7, (h.lon0E7 + Math.floor(n.x * h.lonE / 65536)) / 1e7];
  const P = nodes.map(n => xy(...ll(n)));
  const segs = [];
  nodes.forEach((n, i) => { if (n.next >= 0) segs.push([...P[i], ...P[n.next]]); });
  for (const e of extras) segs.push([...P[e.a], ...P[e.b]]);
  return {segs, nodes: nodes.length, extras: extras.length};
}

// Node has no DOMParser: a small GPX reader (track or route points, heights, waypoints).
function parseGPX(text, name) {
  const attr = (s, a) => parseFloat(new RegExp(a + '="([^"]+)"').exec(s)?.[1]);
  const pts = [], wpts = [];
  for (const m of text.matchAll(/<(trkpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g)) {
    const e = /<ele>([^<]+)<\/ele>/.exec(m[4] ?? '');
    pts.push([attr(m[2], 'lat'), attr(m[2], 'lon'), e ? parseFloat(e[1]) : null]);
  }
  for (const m of text.matchAll(/<wpt\b([^>]*?)(\/>|>([\s\S]*?)<\/wpt>)/g))
    wpts.push({lat: attr(m[1], 'lat'), lon: attr(m[1], 'lon'), name: (/<name>([^<]*)<\/name>/.exec(m[3] ?? '')?.[1] ?? '').trim()});
  return {name, pts, wpts};
}

// ---- why the 'full' context drops a Way Back segment ----------------------------------------------------------
// Per raw model segment (node -> next): own = inside && drawn. A node is kept only when its own segment and every
// segment to the route pass (the encoder rule). Reasons for an own failure: outside the corridor; drawn only before
// the far-map fit (fit); drawn nowhere (none: then the highway of the nearest snapshot way, and the route distance).
function farLinesOf(bytes) {
  const L = [];
  for (const {items} of readFar(bytes).cells) for (const {cls, pts} of items) if (cls >= FAR.MAIN && cls <= FAR.PATH) L.push(pts.map(([x, y]) => [x / 16, y / 16]));
  return L;
}
function diagnose(model, ctx, {src, cells, air, routeFile, xy, toRoute}) {
  const detail = [];
  for (const block of readFile(routeFile).blocks) for (const e of block)
    if (e.points && [5, 6, 7, 8, 10].includes(e.style & 15)) detail.push([e.center, ...e.points].map(ctx.xy));
  const [s, wl, n, e] = src.bbox, frame = makeFrame([[s, wl], [n, e]]), node = new Map(src.snapshot.nodes.map(x => [x.id, x.point]));
  const ways = src.snapshot.ways.map(x => ({tags: x.tags, pts: x.nodes.map(id => node.get(id)).filter(Boolean)}));
  for (const l of cells.far.waterLines) ways.push({tags: l.tags, pts: l.pts});
  const unfit = buildFarCells({ways, areas: [], route: src.route.map(r => r.point), frame, reachM: air});
  let unfitBytes = null;
  try { unfitBytes = encodeFar(unfit, {pixCap: 1e15, ptCap: 1e15, fillCap: 1e15}, frame); } catch (err) { console.log('unfit far:', err.message); }
  const inDetail = corridor(detail, 10), inUnfit = unfitBytes ? corridor(farLinesOf(unfitBytes), 10) : () => false;
  // nearest snapshot way (tags) for 'none'
  const wsegs = [];
  for (const w of ways) if (w.tags.highway) for (let i = 1; i < w.pts.length; i++) wsegs.push([...xy(...w.pts[i - 1]), ...xy(...w.pts[i]), w.tags]);
  const g = new Map(), size = 50;
  for (const sg of wsegs) { const k = Math.floor((sg[0] + sg[2]) / 2 / size) + ',' + Math.floor((sg[1] + sg[3]) / 2 / size); if (!g.has(k)) g.set(k, []); g.get(k).push(sg); }
  const tagsAt = p => { let best = null, bd = 3;
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (const [a, b, c, d, t] of g.get((Math.floor(p[0] / size) + x) + ',' + (Math.floor(p[1] / size) + y)) ?? []) {
      const u = c - a, v = d - b, f = Math.max(0, Math.min(1, ((p[0] - a) * u + (p[1] - b) * v) / (u * u + v * v || 1))), dd = Math.hypot(p[0] - a - u * f, p[1] - b - v * f);
      if (dd < bd) { bd = dd; best = t; } }
    return best; };
  const N = model.nodes.length, own = new Int8Array(N), why = new Array(N), len = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const nd = model.nodes[i]; if (nd.next < 0) { own[i] = 1; continue; }
    const pa = nd.point, pb = model.nodes[nd.next].point, a = ctx.xy(pa), b = ctx.xy(pb);
    len[i] = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (!ctx.inside(a, b)) { why[i] = 'outside'; continue; }
    if (ctx.drawn(a, b)) { own[i] = 1; continue; }
    why[i] = inUnfit(a, b) ? 'fit' : inDetail(a, b) ? 'detail-partial' : 'none';
  }
  const good = new Int8Array(N).fill(-1);   // -1 unknown
  const ok = i => { const st = []; let j = i; while (good[j] < 0 && model.nodes[j].next >= 0 && own[j]) { st.push(j); j = model.nodes[j].next; }
    const v = good[j] >= 0 ? good[j] : (own[j] && model.nodes[j].next < 0 ? 1 : 0); good[j] = v; for (const k of st) good[k] = v; return v; };
  const out = {nodes: N, kept: 0, ownFail: {}, cascade: 0, cascadeM: 0, noneHighway: {}, noneBand: {}, noneNear: {}, ownFailM: {}};
  for (let i = 0; i < N; i++) {
    if (ok(i)) { out.kept++; continue; }
    if (why[i]) { out.ownFail[why[i]] = (out.ownFail[why[i]] ?? 0) + 1; out.ownFailM[why[i]] = Math.round((out.ownFailM[why[i]] ?? 0) + len[i]); }
    else { out.cascade++; out.cascadeM += len[i]; }
    if (why[i] === 'none') {
      const p = xy(...model.nodes[i].point), t = tagsAt(p), d = toRoute(p, air + 500);
      const h = t ? t.highway + (t.bicycle ? '/bicycle=' + t.bicycle : '') : '?';
      out.noneHighway[h] = (out.noneHighway[h] ?? 0) + 1;
      const band = d <= 300 ? '0-300' : d <= 500 ? '300-500' : d <= 1000 ? '500-1000' : d <= 2000 ? '1-2k' : 'k' + Math.floor(d / 100) / 10;
      if (d <= 500) out.noneNear[h] = (out.noneNear[h] ?? 0) + 1;
      out.noneBand[band] = (out.noneBand[band] ?? 0) + 1;
    }
  }
  out.cascadeM = Math.round(out.cascadeM);
  out.noneHighway = Object.fromEntries(Object.entries(out.noneHighway).sort((a, b) => b[1] - a[1]).slice(0, 15));
  return out;
}

// pre: remove graph edges that fail the context before the tree is built, so upstream nodes find another drawn path.
function preFilter(graph, ctx) {
  const pt = new Map(graph.nodes.map(n => [n.id, n.point]));
  return {...graph, edges: graph.edges.filter(e => { const a = ctx.xy(pt.get(e.from)), b = ctx.xy(pt.get(e.to)); return ctx.inside(a, b) && ctx.drawn(a, b); })};
}

// ---- one route ------------------------------------------------------------------------------------------------
const nameImage = t => { const w = Math.min(400, 7 * [...t].length + 4), st = Math.ceil(w / 4), p = new Uint8Array(40 + st * 16).fill(0xff, 40); p.fill(0, 0, 40); p[4] = 8; new DataView(p.buffer).setUint32(16, w, true); new DataView(p.buffer).setUint32(20, 16, true); const o = new Uint8Array(2 + p.length); new DataView(o.buffer).setUint16(0, p.length, true); o.set(p, 2); return o; };
const layers = {names: true, signals: true, stops: true, trams: true, rough: true, paths: true, details: true, lanes: true};

async function study(file) {
  const gpx = parseGPX(fs.readFileSync(file, 'utf8'), path.basename(file));
  const o = await loadOSM(gpx.pts, null, store, {coverageMeters: 1000, waybackMeters: 3200, region});
  const r = buildRoute(gpx, o.lines, {speedKmh: 18, id: 'study', label: gpx.name, title: gpx.name, nameImage, areas: o.areas, water: o.water,
    rails: o.rails, green: o.green, wlines: o.wlines, navigationLines: o.navigationLines, trams: o.trams, signals: o.signals, stops: o.stops,
    landmarks: o.landmarks || [], map: {...layers, blockFlags: cc27Flags({})}});
  const cells = o.waybackCells, reach = 'line3k', air = REACH[reach].air;
  const src = await waybackSource(r.file, {reach, cells});
  let tf = performance.now();
  const far = farSection(src, cells.far, undefined, air);
  console.log('farMs', Math.round(performance.now() - tf));
  const ctxFull = mapContext(r.file, far.bytes, src.route, air);
  const ctxInside = {...ctxFull, drawn: () => true};
  // far+: the far map drawn past the true reach (its chamfer distance overestimates; 8 % covers the measured gap);
  // Way Back stays inside the true 3 km corridor. svc: hidden service roads (detail map 'short' and < 50 m) count as drawn.
  globalThis.EXACT_FAR = true; tf = performance.now();
  const farPlus = farSection(src, cells.far, undefined, air);
  console.log('farExactMs', Math.round(performance.now() - tf)); globalThis.EXACT_FAR = false;
  const ctxPlus = mapContext(r.file, farPlus.bytes, src.route, air);
  const ctxFarPlus = {...ctxPlus, inside: ctxFull.inside};
  const svcNode = new Map(src.snapshot.nodes.map(x => [x.id, x.point])), svcLines = [];
  for (const w of src.snapshot.ways) if (w.tags.highway === 'service') svcLines.push(w.nodes.map(id => svcNode.get(id)).filter(Boolean).map(p => ctxFull.xy(p)));
  const svc = corridor(svcLines, 10);
  const ctxFarSvc = {...ctxFarPlus, drawn: (a, b) => ctxPlus.drawn(a, b) || svc(a, b)};
  const band500 = corridor([src.route.map(q => ctxFull.xy(q.point))], 500);
  const ctxBand = {...ctxFarPlus, drawn: (a, b) => ctxPlus.drawn(a, b) || band500(a, b)};
  const xy = local(gpx.pts[0][0]);

  // route distance field
  const routeSegs = [];
  for (let i = 1; i < src.route.length; i++) routeSegs.push([...xy(...src.route[i - 1].point), ...xy(...src.route[i].point)]);
  const toRoute = segGrid(routeSegs, 250);

  // census of navigation ways within the reach
  const census = {ways: 0, km: 0, cond: {}, condKm: 0, condWays: 0, bicycle: {}, directional: 0, condSamples: 0};
  const samples = [];   // {p, cond}
  for (const w of cells.ways) {
    const t = w.tags, P = w.pts.map(p => xy(...p));
    let near = false, len = 0;
    for (let i = 0; i < P.length; i++) { if (!near && toRoute(P[i], air) <= air) near = true; if (i) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); }
    if (!near || !t.highway) continue;
    census.ways++; census.km += len / 1000;
    const ck = Object.keys(t).filter(k => COND.test(k));
    if (ck.length) {
      census.condWays++; census.condKm += len / 1000;
      for (const k of ck) { const key = k + '=' + condValues(t[k]).join('|'); census.cond[key] = (census.cond[key] ?? 0) + 1; }
    }
    if (t.bicycle) census.bicycle[t.bicycle] = (census.bicycle[t.bicycle] ?? 0) + 1;
    if (Object.keys(t).some(k => /^(bicycle|vehicle|access):(forward|backward)$/.test(k))) census.directional++;
    if (bikeWay(t) === null) continue;
    for (let i = 1; i < P.length; i++) {
      const [a, b] = [P[i - 1], P[i]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10));
      for (let k = 0; k < n; k++) {
        const p = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], d = toRoute(p, air);
        if (d > 30 && d <= air) samples.push({p, cond: ck.length > 0, d, t, w});
      }
    }
  }
  census.condSamples = samples.filter(s => s.cond).length;

  const id = await routeIdentity(r.file), rows = [];
  let baseModel, uncovered, barrierCensus;
  for (const [pname, policy] of Object.entries(POLICIES)) {
    const graph = buildTransitionGraph(src.snapshot, {wayPolicy: motor(policy), unsupportedRestrictions: 'keep'});
    const variants = [['none', null, graph], ['inside', ctxInside, graph], ['full', ctxFull, graph]];
    if (pname === 'cur') {
      // bar: OSM default access for bicycles at bollards, cycle barriers, entrances and flush/lowered kerbs (no bicycle tag);
      // gates and lift gates stay blocked (may be locked). Census of blocked nodes first.
      const nodeTags = new Map(src.snapshot.nodes.map(n => [n.id, n.tags ?? {}]));
      const blocked = {};
      for (const b of graph.blockedNodes ?? []) { const t = nodeTags.get(b.node) ?? {}; const k = b.reason + ' ' + (t.barrier ?? '-') + (t.kerb ? ':' + t.kerb : ''); blocked[k] = (blocked[k] ?? 0) + 1; }
      barrierCensus = Object.fromEntries(Object.entries(blocked).sort((a, b) => b[1] - a[1]).slice(0, 20));
      const PASS = t => !t.bicycle && !Object.keys(t).some(k => /^(access|vehicle|bicycle):|conditional/.test(k)) && !['no', 'private'].includes(t.access) &&
        (['bollard', 'cycle_barrier', 'entrance'].includes(t.barrier) || (t.barrier === 'kerb' && ['lowered', 'flush', 'no'].includes(t.kerb)));
      const snap2 = {...src.snapshot, nodes: src.snapshot.nodes.map(n => n.tags && PASS(n.tags) ? {...n, tags: {...n.tags, bicycle: 'yes'}} : n)};
      let g2 = null;
      try { g2 = buildTransitionGraph(snap2, {wayPolicy: motor(policy), unsupportedRestrictions: 'keep'}); } catch (err) { console.log('bar graph:', err.message); }
      if (g2) variants.push(['bar+fix', ctxFarSvc, g2]);
      const PASS2 = t => PASS(t) || (!t.bicycle && !['no', 'private'].includes(t.access) && !Object.keys(t).some(k => /^(access|vehicle|bicycle):|conditional/.test(k)) && t.barrier === 'kerb');
      const PASS3 = t => PASS2(t) || (!t.bicycle && !['no', 'private'].includes(t.access) && !Object.keys(t).some(k => /^(access|vehicle|bicycle):|conditional/.test(k)) && ['gate', 'lift_gate', 'swing_gate'].includes(t.barrier));
      for (const [name, rule] of [['kerb+fix', PASS2], ['gate+fix', PASS3]]) {
        const sn = {...src.snapshot, nodes: src.snapshot.nodes.map(n => n.tags && rule(n.tags) ? {...n, tags: {...n.tags, bicycle: 'yes'}} : n)};
        variants.push([name, ctxFarSvc, buildTransitionGraph(sn, {wayPolicy: motor(policy), unsupportedRestrictions: 'keep'})]);
      }
    }
    if (pname === 'cur') variants.push(['pre', ctxFull, preFilter(graph, ctxFull)], ['far+', ctxFarPlus, graph],
      ['far+svc', ctxFarSvc, graph], ['far+band', ctxBand, graph], ['all', ctxFarSvc, preFilter(graph, ctxFarSvc)]);
    for (const [cname, context, g] of variants) {
      const made = waybackFromSnapshot(src.snapshot, src.route, id, {reach, routeBytes: r.file, context}, g);
      if (!made) { rows.push({policy: pname, context: cname, nofit: true}); console.log(path.basename(file), pname, cname, 'DOES NOT FIT format 4 at 3 km'); continue; }
      if (pname === 'cur' && cname === 'none') baseModel = made.model;
      const d = decodedSegments(made.bytes, xy), near = segGrid(d.segs);
      let cov = 0, covCond = 0;
      const band = {b1: [0, 0], b2: [0, 0], b3: [0, 0]};
      for (const s of samples) {
        const ok = near(s.p, 15) <= 15, bk = s.d <= 1000 ? 'b1' : s.d <= 2000 ? 'b2' : 'b3';
        band[bk][1]++; if (ok) { cov++; band[bk][0]++; if (s.cond) covCond++; }
      }
      if (pname === 'cur' && cname === 'none') {
        const why = {};
        for (const smp of samples) if (smp.d <= 1000 && near(smp.p, 15) > 15) {
          const pol = motor(bikeWayPolicy)(smp.t), k = (pol.reason ?? 'graph-ok-no-piece') + ' ' + smp.t.highway + (smp.t.service ? ':' + smp.t.service : '') + (smp.t.bicycle ? '/b=' + smp.t.bicycle : '') + (smp.t.oneway ? '/ow=' + smp.t.oneway : '');
          why[k] = (why[k] ?? 0) + 1;
        }
        // probe: why does an admitted way get no stored piece?
        const gNodes = new Set(graph.nodes.map(n => n.id)), eKey = new Set(graph.edges.map(e => e.from + '>' + e.to));
        const snapWays = new Set(src.snapshot.ways.map(x => x.id)), navWays = new Set(src.snapshot.navigationSource.ways.map(x => x.id));
        const mPts = new Set(made.model.nodes.map(n => n.point[0].toFixed(7) + ',' + n.point[1].toFixed(7)));
        const probe = {};
        const seen = new Set();
        for (const smp of samples) if (smp.d <= 1000 && near(smp.p, 15) > 15 && !seen.has(smp.w.id)) {
          seen.add(smp.w.id); const w = smp.w;
          const inSnap = snapWays.has(w.id), inNav = navWays.has(w.id), nodesIn = w.nodes.filter(id => gNodes.has(id)).length;
          let edgesIn = 0; for (let i = 1; i < w.nodes.length; i++) if (eKey.has(w.nodes[i - 1] + '>' + w.nodes[i]) || eKey.has(w.nodes[i] + '>' + w.nodes[i - 1])) edgesIn++;
          const inModel = w.pts.filter(q => mPts.has((+q[0]).toFixed(7) + ',' + (+q[1]).toFixed(7))).length;
          const k = `snap=${inSnap} nav=${inNav} nodes=${nodesIn ? (nodesIn === w.nodes.length ? 'all' : 'some') : 'none'} edges=${edgesIn ? (edgesIn === w.nodes.length - 1 ? 'all' : 'some') : 'none'} model=${inModel ? 'some' : 'none'}`;
          probe[k] = (probe[k] ?? 0) + 1;
        }
        console.log('probe', JSON.stringify(probe));
        // reverse Dijkstra from route nodes: A = all edges; B = with the exit rule of the tree
        const idx = new Map(graph.nodes.map((n, i) => [n.id, i])), NN = graph.nodes.length;
        const P2 = graph.nodes.map(n => xy(...n.point));
        const inE = Array.from({length: NN}, () => []), adm = new Uint8Array(NN);
        for (const e of graph.edges) { const u = idx.get(e.from), v = idx.get(e.to); if (u === undefined || v === undefined) continue; inE[v].push([u, e.meters, !!e.exit]); if (!e.exit) adm[u] = adm[v] = 1; }
        const run = rule => { const D = new Float64Array(NN).fill(Infinity), H = new MinHeap(); const push = (d, i) => H.push(d, i);
          for (let i = 0; i < NN; i++) if (toRoute(P2[i], 20) <= 8) { D[i] = 0; push(0, i); }
          while (H.size) { const [d, v] = H.pop();
            if (d > D[v]) continue; for (const [u, m, ex] of inE[v]) { if (rule && ex && adm[u]) continue; const nd = d + m; if (nd < D[u]) { D[u] = nd; push(nd, u); } } }
          return D; };
        console.log('dijkstra start'); const DA = run(false), DB = run(true); console.log('dijkstra done');
        const cause = {};
        for (const smp of samples) if (smp.d <= 1000 && near(smp.p, 15) > 15) {
          const ids = smp.w.nodes.map(id => idx.get(id)).filter(i => i !== undefined);
          if (!ids.length) { cause['no-graph-node'] = (cause['no-graph-node'] ?? 0) + 1; continue; }
          const a = Math.min(...ids.map(i => DA[i])), b = Math.min(...ids.map(i => DB[i]));
          const k = a === Infinity ? 'disconnected' : b === Infinity ? 'exit-rule' : b > 6000 ? 'ride>6km' : 'reachable(other)';
          cause[k] = (cause[k] ?? 0) + 1;
        }
        console.log('cause', JSON.stringify(cause));
        uncovered = Object.fromEntries(Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 25));
      }
      rows.push({policy: pname, context: cname, bytes: made.bytes.length, farBytes: cname.startsWith('far') || cname === 'all' ? farPlus.bytes.length : far.bytes.length, nodes: d.nodes, extras: d.extras,
        covered: cov, coveredPct: +(100 * cov / samples.length).toFixed(2), coveredCond: covCond,
        bands: Object.fromEntries(Object.entries(band).map(([k, [a, n]]) => [k, +(100 * a / (n || 1)).toFixed(1)]))});
      console.log(path.basename(file), pname, cname, rows.at(-1).bytes, rows.at(-1).coveredPct, rows.at(-1).bands);
    }
  }
  const farCells = readFar(far.bytes).cells.length;
  const diagnosis = diagnose(baseModel, ctxFull, {src, cells, air, routeFile: r.file, xy, toRoute});
  return {route: path.basename(file), km: +(r.distance / 1000).toFixed(1), samples: samples.length, farRemovedLines: far.removedLines,
    farRemovedAreas: far.removedAreas, farCells, routeBytes: r.file.length, farBytes: far.bytes.length, census, diagnosis, uncovered, barrierCensus, rows};
}

const out = [];
for (const f of gpxFiles) {
  const t = Date.now();
  try { out.push(await study(f)); }
  catch (e) { console.log(path.basename(f), 'FAILED', e.message); out.push({route: path.basename(f), error: e.message}); }
  console.log(path.basename(f), 'done in', Math.round((Date.now() - t) / 1000), 's');
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
}
