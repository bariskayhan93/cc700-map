// CCWB way-back file, format 4 (3 Dec): the page writes it and the unit reads it (firmware/wayback/wayback.c).
// Little-endian. The version 3 encoder and decoder are frozen in tools/wayback_v3_ref.mjs (host only).
// No graph search here: encode takes a model from wayback_tree.mjs.
import {thinKeep, TOL_M} from './wayback_thin.js';

const HEADER = 64;
const SENTINEL_KEY = 0xFFFFFFFF;
const LAT_U_Q16 = 11673;      // Q16 units per 1e-7 degree of latitude (16 units per metre)

// Integer frame of the file. points: list of [lat, lon]. Origin is below the smallest node by a margin. mid (format 4):
// the longitude scale comes from the middle latitude of the points, not from the origin (half the scale error on long
// north-south routes).
export function makeFrame(points, {mid = false} = {}) {
  if (!points.length) throw new Error('frame needs at least one point');
  let minLat = Infinity, minLon = Infinity, maxLat = -Infinity;
  for (const [la, lo] of points) {
    minLat = Math.min(minLat, Math.round(la * 1e7));
    maxLat = Math.max(maxLat, Math.round(la * 1e7));
    minLon = Math.min(minLon, Math.round(lo * 1e7));
  }
  const lat0E7 = minLat - 30000, lon0E7 = minLon - 50000;
  const latU = LAT_U_Q16, scaleLat = mid ? Math.round((minLat + maxLat) / 2) : lat0E7;
  const lonU = Math.round(LAT_U_Q16 * Math.cos(scaleLat / 1e7 * Math.PI / 180));
  const latE = Math.round(65536 * 65536 / latU);
  const lonE = Math.round(65536 * 65536 / lonU);
  const toUnits = ([la, lo]) => {
    const dLat = Math.round(la * 1e7) - lat0E7, dLon = Math.round(lo * 1e7) - lon0E7;
    return [Math.floor(dLon * lonU / 65536), Math.floor(dLat * latU / 65536)];
  };
  const toE7 = (X, Y) => [lat0E7 + Math.floor(Y * latE / 65536), lon0E7 + Math.floor(X * lonE / 65536)];
  return {lat0E7, lon0E7, latU, lonU, latE, lonE, toUnits, toE7};
}

// Format 4 (3 Dec, docs/current/way-back-format4-design-2026-12-03.md): 256 m cells with varint bodies. Little-endian.
// Header 64 B: "CCWB", u16 version 4, u16 flags 0, route id (16 B), lat0E7, lon0E7, latU, lonU (middle latitude), latE,
// lonE, cell count, node count, extra count, body bytes. Directory: one 8 B record per occupied cell (key (row << 16) |
// column of 4,096-unit cells, body offset from the first body), then the sentinel (0xFFFFFFFF, body bytes). Body (LEB128
// varints, zigzag for signed values): node count, first global node index; per node in chain order (a node is followed
// by its next node where possible): dx, dy (stored units of 1/8 m from the previous node, the first from the cell corner), head
// (bits 0-1: 0 = route node, 1 = next is the following node of the body, 2 = a reference follows; bit 2: grey flag of the
// piece to next; bits 3 and up: the ride distance in 2 m steps as a zigzag delta from the previous node of the body, the
// first node from 0), then the reference (local index * 9 + neighbour cell (dy + 1) * 3 + dx + 1); extra count; when it
// is not 0: first global extra index, then per extra: (local index of end a) * 8 + flags (bit 0 grey, bit 1 toA, bit 2
// toB), the reference of end b, the length in 0.1 m; last a check byte: the byte sum of the body plus key + (key >> 16)
// plus the byte sum of the 64 header bytes is 0 mod 256 (a changed byte of the header or of one body fails the read).
// The 2 m thinning (js/wayback_thin.js) runs before the layout. A value that does not fit gives an error with the field
// name ("does not fit version 4: <field>"); the page then steps down the reach.
export const V4 = {SHIFT: 12, BODY_MAX: 2048, ENTRIES: 512, REF: 9, PIECE: 1700, STEPS_MAX: 0xFFFF, LEN_MAX: 0xFFFF};
const fit4 = field => { throw new Error('node does not fit version 4: ' + field); };
function putVar(out, v) {
  if (!(Number.isInteger(v) && v >= 0 && v <= 0xFFFFFFFF)) throw new Error('varint out of range');
  while (v >= 0x80) { out.push((v & 0x7F) | 0x80); v = Math.floor(v / 128); }
  out.push(v);
}
const zig = v => (v < 0 ? -2 * v - 1 : 2 * v);

// opts.frame: 'mid' (format 4) or 'origin' (the version 3 frame: host equality tests only). opts.tolM: thinning.
// opts.trim (13 Dec): a cell over 512 entries or 2,048 B gives up its least useful data instead of failing the whole
// reach: first the extras with the largest route distance, then the nodes with the largest route distance together with
// every node whose next chain passes through them (no chain may end in a gap). opts.report gets .trimmed {nodes, extras}.
export function encodeWaybackV4(model, routeId, flagOf, {frame: frameKind = 'mid', tolM = TOL_M, context = null, trim = false, report = null} = {}) {
  if (typeof flagOf !== 'function') throw new Error('encodeWaybackV4 needs flagOf: there is no default grey flag');
  if (!(routeId instanceof Uint8Array) || routeId.length !== 16) throw new Error('route id must be 16 bytes');
  const N0 = model.nodes.length;
  if (!N0) throw new Error('model has no nodes');
  const frame = makeFrame(model.nodes.map(n => n.point), {mid: frameKind === 'mid'});
  const U = model.nodes.map(n => frame.toUnits(n.point));
  U.forEach(([X, Y]) => { if (X < 0 || X >= 0x1000000) fit4('x'); if (Y < 0 || Y >= 0x1000000) fit4('y'); });
  const far = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) > V4.PIECE;
  const X = new Int32Array(N0), Y = new Int32Array(N0), nx = new Int32Array(N0).fill(-1), steps = new Int32Array(N0), grey = new Uint8Array(N0);
  model.nodes.forEach((n, i) => {
    X[i] = U[i][0] >>> 1; Y[i] = U[i][1] >>> 1;
    const s = Math.round(Math.round(n.dist * 10) / 20);
    if (!(s >= 0 && s <= V4.STEPS_MAX)) fit4('dist');
    steps[i] = s;
    if (n.next >= 0) {
      if (far(U[i], U[n.next])) fit4('piece');
      nx[i] = n.next; grey[i] = flagOf(U[i], U[n.next]) ? 1 : 0;
    }
  });
  const ex0 = model.extras.map(e => {
    if (far(U[e.a], U[e.b])) fit4('extra piece');
    const lenDm = Math.round(e.meters * 10);
    if (!(lenDm >= 0 && lenDm <= V4.LEN_MAX)) fit4('extra length');
    return {a: e.a, b: e.b, lenDm, flags: (flagOf(U[e.a], U[e.b]) ? 1 : 0) | (e.toA ? 2 : 0) | (e.toB ? 4 : 0)};
  });
  const keep = thinKeep(X, Y, nx, grey, ex0.flatMap(e => [e.a, e.b]), tolM);
  const kept = [];
  for (let i = 0; i < N0; i++) if (keep[i]) kept.push(i);
  const kNext = i => { let j = nx[i]; while (j >= 0 && !keep[j]) j = nx[j]; return j; };
  const keyOf = i => ((Y[i] >> 11) << 16) | (X[i] >> 11);
  // Check each final (thinned, quantised) street once. Dropping an uncovered
  // suffix must drop all its predecessors, never turn a gap into a route node.
  if (context) {
    const {xy, inside, drawn} = context;
    const points = [];
    for (const i of kept) points[i] = xy(frame.toE7(X[i]*2, Y[i]*2).map(x => x/1e7));
    const covered = (a,b) => drawn(points[a],points[b]) && inside(points[a],points[b]);
    const good = new Int8Array(N0), stack = [];
    for (const i of kept) {
      let j = i;
      while (!good[j] && nx[j] >= 0) {
        good[j] = -1;
        stack.push(j);
        j = kNext(j);
      }
      if (nx[j] < 0) good[j] = 1;
      while (stack.length) {
        const a = stack.pop();
        good[a] = good[j] === 1 && covered(a,j) ? 1 : -1;
        j = a;
      }
    }
    // A clipped forward path must fall back to ordinary recovery, including
    // the entrance (an extra piece) and the original return near that end.
    for (const [i,a] of model.forwardStarts ?? [])
      if (good[i] !== 1 || !covered(a,i)) throw Error('forward link lost coverage');
    let n = 0;
    for (const i of kept) if (good[i] === 1) kept[n++] = i;
    kept.length = n;
    n = 0;
    for (const e of ex0) if (good[e.a] === 1 && good[e.b] === 1 && covered(e.a,e.b)) ex0[n++] = e;
    ex0.length = n;
    if (!n && !kept.some(i => nx[i] >= 0)) throw Error('no covered way-back street');
  }
  // cells in key order; in a cell the nodes in chain order: a node is followed by its next node where possible. 3 Dec: the
  // other order (a node after its next) gives the version 3 visit order at shared nodes more often, but 4 % more bytes.
  const layout = () => {
  const over = [];
  const byKey = new Map();
  for (const i of kept) { const k = keyOf(i); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(i); }
  const keys = [...byKey.keys()].sort((a, b) => a - b);
  if (keys.length >= 1 << 22) fit4('cell count');
  const gOf = new Int32Array(N0).fill(-1), cellOf = new Map(), localOf = new Int32Array(N0);
  let g = 0;
  const cells = keys.map(k => {
    const list = byKey.get(k), inCell = new Set(list), indeg = new Map(), seen = new Set(), order = [];
    for (const i of list) { const j = kNext(i); if (j >= 0 && inCell.has(j)) indeg.set(j, (indeg.get(j) || 0) + 1); }
    const follow = s => { for (let c = s; c >= 0 && inCell.has(c) && !seen.has(c); c = kNext(c)) { seen.add(c); order.push(c); } };
    for (const i of list) if (!indeg.get(i)) follow(i);
    for (const i of list) follow(i);
    order.forEach((i, l) => { gOf[i] = g + l; localOf[i] = l; });
    const c = {key: k, nodes: order, g0: g, extras: []};
    g += order.length; cellOf.set(k, c);
    return c;
  });
  for (const e of ex0) cellOf.get(keyOf(e.a)).extras.push(e);
  let xg = 0;
  const ref = (fromKey, j) => {
    const k = keyOf(j), dx = (k & 0xFFFF) - (fromKey & 0xFFFF), dy = (k >>> 16) - (fromKey >>> 16);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) fit4('next');
    return localOf[j] * V4.REF + (dy + 1) * 3 + dx + 1;
  };
  const bodies = cells.map(c => {
    const out = [], cx = (c.key & 0xFFFF) << 11, cy = (c.key >>> 16) << 11;
    c.extras.sort((p, q) => (gOf[p.a] - gOf[q.a]) || (gOf[p.b] - gOf[q.b]));
    if (c.nodes.length + c.extras.length > V4.ENTRIES) { if (!trim) fit4('cell entries'); over.push({c, excess: c.nodes.length + c.extras.length - V4.ENTRIES}); }
    putVar(out, c.nodes.length); putVar(out, c.g0);
    let px = cx, py = cy;
    c.nodes.forEach((i, l) => {
      putVar(out, zig(X[i] - px)); putVar(out, zig(Y[i] - py)); px = X[i]; py = Y[i];
      const j = kNext(i), kind = j < 0 ? 0 : (l + 1 < c.nodes.length && c.nodes[l + 1] === j) ? 1 : 2;
      const dd = steps[i] - (l ? steps[c.nodes[l - 1]] : 0);
      putVar(out, kind | (j >= 0 && grey[i] ? 4 : 0) | zig(dd) * 8);
      if (kind === 2) putVar(out, ref(c.key, j));
    });
    putVar(out, c.extras.length);
    if (c.extras.length) putVar(out, xg);
    for (const e of c.extras) { putVar(out, localOf[e.a] * 8 + e.flags); putVar(out, ref(c.key, e.b)); putVar(out, e.lenDm); }
    xg += c.extras.length;
    out.push(0);                                         // the check byte, set below (it needs the header sum)
    if (out.length > V4.BODY_MAX) { if (!trim) fit4('cell body'); over.push({c, excess: Math.ceil((out.length - V4.BODY_MAX) / 4)}); }
    return out;
  });
  return {cells, bodies, g, xg, over};
  };
  let out = layout(), trimmedNodes = 0, trimmedExtras = 0;
  while (out.over.length) {
    const drop = new Uint8Array(N0), dropEx = new Set();
    for (const {c, excess} of out.over) {
      const n = Math.max(1, excess);
      if (c.extras.length) {
        c.extras.slice().sort((p, q) => Math.max(steps[q.a], steps[q.b]) - Math.max(steps[p.a], steps[p.b])).slice(0, n).forEach(e => dropEx.add(e));
      } else {
        c.nodes.filter(i => kNext(i) >= 0).sort((p, q) => steps[q] - steps[p]).slice(0, n).forEach(i => { drop[i] = 1; });
      }
    }
    if (!dropEx.size && !drop.some(Boolean)) fit4('cell entries');   // only route nodes left in a full cell
    // close under predecessors: a node whose next chain reaches a dropped node is dropped too
    const state = new Int8Array(N0);   // 0 unknown, 1 keep, -1 drop
    for (const i of kept) {
      const path = [];
      let j = i;
      while (j >= 0 && !state[j] && !drop[j]) { path.push(j); j = kNext(j); }
      const v = j >= 0 && (drop[j] || state[j] === -1) ? -1 : 1;
      if (j >= 0 && drop[j]) state[j] = -1;
      for (const k of path) state[k] = v;
    }
    let n = 0;
    for (const i of kept) if (state[i] === 1) kept[n++] = i; else trimmedNodes++;
    kept.length = n;
    n = 0;
    for (const e of ex0) if (!dropEx.has(e) && state[e.a] === 1 && state[e.b] === 1) ex0[n++] = e; else trimmedExtras++;
    ex0.length = n;
    if (!kept.length) fit4('trim left no node');
    out = layout();
  }
  const {cells, bodies, g, xg} = out;
  const bodyBytes = bodies.reduce((s, b) => s + b.length, 0), C = cells.length;
  const bytes = new Uint8Array(HEADER + 8 * (C + 1) + bodyBytes), dv = new DataView(bytes.buffer);
  bytes.set([0x43, 0x43, 0x57, 0x42], 0);
  dv.setUint16(4, 4, true);
  bytes.set(routeId, 8);
  [frame.lat0E7, frame.lon0E7, frame.latU, frame.lonU, frame.latE, frame.lonE, C, g, xg, bodyBytes].forEach((v, i) => dv.setUint32(24 + 4 * i, v >>> 0, true));
  let off = 0, at = HEADER + 8 * (C + 1);
  cells.forEach((c, i) => { dv.setUint32(HEADER + 8 * i, c.key, true); dv.setUint32(HEADER + 8 * i + 4, off, true); bytes.set(bodies[i], at + off); off += bodies[i].length; });
  dv.setUint32(HEADER + 8 * C, SENTINEL_KEY, true); dv.setUint32(HEADER + 8 * C + 4, bodyBytes, true);
  let hsum = 0;
  for (let i = 0; i < HEADER; i++) hsum += bytes[i];
  off = 0;
  cells.forEach((c, i) => {
    const n = bodies[i].length;
    let sum = c.key + (c.key >>> 16) + hsum;
    for (let j = 0; j < n - 1; j++) sum += bodies[i][j];
    bytes[at + off + n - 1] = (256 - (sum & 255)) & 255;
    off += n;
  });
  if (report) report.trimmed = {nodes: trimmedNodes, extras: trimmedExtras};
  return bytes;
}

// Format 4 decoder (tests and tools). {header, cells: [{key, g0, n, x0, ne, bytes}], nodes: [{x, y, next, distM, grey}],
// extras: [{a, b, lenDm, grey, toA, toB}]} with global indices; x, y in units of 1/16 m. Throws on any bad field.
export function decodeWaybackV4(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  if (b.length < HEADER) throw new Error('file is shorter than the header');
  if (b[0] !== 0x43 || b[1] !== 0x43 || b[2] !== 0x57 || b[3] !== 0x42) throw new Error('bad magic');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), u32 = o => dv.getUint32(o, true);
  if (dv.getUint16(4, true) !== 4) throw new Error(`unsupported version ${dv.getUint16(4, true)}`);
  if (dv.getUint16(6, true)) throw new Error('unknown flags');
  const header = {version: 4, routeId: b.slice(8, 24), lat0E7: dv.getInt32(24, true), lon0E7: dv.getInt32(28, true), latU: u32(32), lonU: u32(36),
    latE: u32(40), lonE: u32(44), cellCount: u32(48), nodeCount: u32(52), extraCount: u32(56), bodyBytes: u32(60)};
  const C = header.cellCount, base = HEADER + 8 * (C + 1);
  if (b.length !== base + header.bodyBytes) throw new Error('file size does not match the sections');
  if (u32(HEADER + 8 * C) !== SENTINEL_KEY || u32(HEADER + 8 * C + 4) !== header.bodyBytes) throw new Error('bad sentinel');
  const cells = [], keyAt = new Map(), nodes = new Array(header.nodeCount), extras = new Array(header.extraCount);
  let hsum = 0;
  for (let i = 0; i < HEADER; i++) hsum += b[i];
  for (let i = 0; i < C; i++) { const key = u32(HEADER + 8 * i); if (i && key <= cells[i - 1].key) throw new Error('keys not sorted'); keyAt.set(key, i); cells.push({key, off: u32(HEADER + 8 * i + 4), end: u32(HEADER + 8 * i + 12)}); }
  const raw = [];
  for (const c of cells) {
    if (c.end < c.off || c.end > header.bodyBytes || c.end - c.off > V4.BODY_MAX) throw new Error('bad body offset');
    const p = b.subarray(base + c.off, base + c.end);
    let at = 0, sum = c.key + (c.key >>> 16) + hsum;
    for (const v of p) sum += v;
    if (sum & 255) throw new Error('body check');
    const end = p.length - 1;
    const v = () => { let x = 0, s = 0, ch; do { if (at >= end || s > 28) throw new Error('cut body'); ch = p[at++]; x += (ch & 0x7F) * 2 ** s; s += 7; } while (ch & 0x80); return x; };
    const uz = z => (z & 1 ? -(z + 1) / 2 : z / 2);
    c.n = v(); c.g0 = v();
    if (c.g0 + c.n > header.nodeCount) throw new Error('node index out of range');
    let x = (c.key & 0xFFFF) << 11, y = (c.key >>> 16) << 11, d = 0;
    const loc = [];
    for (let l = 0; l < c.n; l++) {
      x += uz(v()); y += uz(v());
      if ((x >> 11) !== (c.key & 0xFFFF) || (y >> 11) !== (c.key >>> 16)) throw new Error('node outside its cell');
      const head = v(), kind = head & 3; let r = -1;
      d += uz(Math.floor(head / 8));
      if (d < 0 || d > V4.STEPS_MAX) throw new Error('distance out of range');
      if (kind === 1) r = (l + 1) * V4.REF + 4; else if (kind === 2) r = v(); else if (kind !== 0) throw new Error('bad next kind');
      if (kind === 0 && (head & 4)) throw new Error('grey flag without next');
      loc.push({x: 2 * x, y: 2 * y, r, distM: 2 * d, grey: (head >> 2) & 1});
    }
    c.ne = v(); c.x0 = c.ne ? v() : 0;
    if (c.x0 + c.ne > header.extraCount || c.n + c.ne > V4.ENTRIES) throw new Error('extra index out of range');
    const ex = [];
    for (let j = 0; j < c.ne; j++) { const fa = v(), r = v(), lenDm = v(); if ((fa >> 3) >= c.n) throw new Error('extra end out of range'); ex.push({a: c.g0 + (fa >> 3), r, lenDm, grey: fa & 1, toA: !!(fa & 2), toB: !!(fa & 4)}); }
    if (at !== end) throw new Error('body length');
    raw.push({c, loc, ex});
  }
  const resolve = (c, r) => {
    const nb = r % V4.REF, l = (r - nb) / V4.REF, k = (((c.key >>> 16) + Math.floor(nb / 3) - 1) << 16) | ((c.key & 0xFFFF) + nb % 3 - 1), t = keyAt.get(k >>> 0);
    if (t === undefined || l >= cells[t].n) throw new Error('reference out of range');
    return cells[t].g0 + l;
  };
  for (const {c, loc, ex} of raw) {
    loc.forEach((n, l) => { nodes[c.g0 + l] = {x: n.x, y: n.y, next: n.r < 0 ? -1 : resolve(c, n.r), distM: n.distM, grey: n.grey}; });
    ex.forEach((e, j) => { extras[c.x0 + j] = {a: e.a, b: resolve(c, e.r), lenDm: e.lenDm, grey: e.grey, toA: e.toA, toB: e.toB}; });
  }
  if (nodes.some(n => !n) || extras.some(e => !e)) throw new Error('index gap');
  return {header, cells, nodes, extras};
}
