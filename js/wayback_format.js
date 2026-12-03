// CCWB file format, version 3 (cc27), for the way-back street tree. Little-endian, u24 is three bytes. The unit reads
// version 3 only (firmware/wayback/wayback.c); 30 Nov: the version 1 encoder, the exception lists and the version 1
// and 2 decoder are retired. Layout: 64-byte header; cells (cell_count + 1 records, last is the sentinel); nodes;
// extra pieces.
// No graph search here: encode takes a model from wayback_tree.mjs.

const HEADER = 64;
const NONE24 = 0xFFFFFF;
const SENTINEL_KEY = 0xFFFFFFFF;
const LAT_U_Q16 = 11673;      // Q16 units per 1e-7 degree of latitude (16 units per metre)
const MAX_PIECE_UNITS = 1700;  // longest tree edge or extra piece, per axis
const MAX_LEN_DM_V3 = 0x1FFF;  // extra piece length field: 13 bits of 0.1 m (bit 13 is the grey flag)
const MAX_DIST_M_V3 = 8190;    // version 3 node distance: 12 bits of 2 m steps (cc27)

const cellKeyOf = ([X, Y]) => ((Y >> 11) << 16) | (X >> 11);
import {thinKeep, TOL_M} from './wayback_thin.js';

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

function putU24(b, off, v) { b[off] = v & 0xFF; b[off + 1] = (v >>> 8) & 0xFF; b[off + 2] = (v >>> 16) & 0xFF; }
function getU24(b, off) { return b[off] | (b[off + 1] << 8) | (b[off + 2] << 16); }

// Layout: frame, node order by cell, distance and next fields, extras and cells.
function layout(model) {
  const N = model.nodes.length;
  if (!N) throw new Error('model has no nodes');
  if (N >= NONE24) throw new Error('node count does not fit the file');
  const frame = makeFrame(model.nodes.map(n => n.point));
  const units = model.nodes.map(n => frame.toUnits(n.point));
  units.forEach(([X, Y], i) => {
    if (X < 0 || Y < 0 || X >= 0x1000000 || Y >= 0x1000000) throw new Error(`node ${i} is outside the grid`);
  });
  const order = model.nodes.map((_, i) => i)
    .sort((a, b) => (cellKeyOf(units[a]) - cellKeyOf(units[b])) || (a - b));
  const newOf = new Int32Array(N);
  order.forEach((old, pos) => { newOf[old] = pos; });
  const nUnits = order.map(i => units[i]);
  const nKey = nUnits.map(cellKeyOf);

  const dists = order.map(i => {
    const dm = Math.round(model.nodes[i].dist * 10);
    if (!(dm >= 0 && dm <= NONE24 - 1)) throw new Error(`distance ${dm} does not fit the node field`);
    return dm;
  });
  const nNext = order.map(i => {
    const nx = model.nodes[i].next;
    if (nx < 0) return NONE24;
    const [ax, ay] = nUnits[newOf[i]], [bx, by] = units[nx];
    if (Math.max(Math.abs(bx - ax), Math.abs(by - ay)) > MAX_PIECE_UNITS) throw new Error('tree edge longer than 1700 units');
    return newOf[nx];
  });

  const extras = model.extras.map(e => {
    const na = newOf[e.a], nb = newOf[e.b];
    const [ax, ay] = units[e.a], [bx, by] = units[e.b];
    if (Math.max(Math.abs(bx - ax), Math.abs(by - ay)) > MAX_PIECE_UNITS) throw new Error('extra piece longer than 1700 units');
    const lenDm = Math.round(e.meters * 10);
    return {a: na, b: nb, lenDm, toA: !!e.toA, toB: !!e.toB, key: nKey[na], ua: units[e.a], ub: units[e.b]};
  }).sort((p, q) => (p.key - q.key) || (p.a - q.a) || (p.b - q.b));

  // Cells: one record per occupied key, then the sentinel.
  const cells = [];
  for (let pos = 0; pos < N;) {
    const key = nKey[pos];
    cells.push({key, firstNode: pos});
    while (pos < N && nKey[pos] === key) pos++;
  }
  let ex = 0;
  for (const c of cells) {
    while (ex < extras.length && extras[ex].key < c.key) ex++;
    c.firstExtra = ex;
  }
  cells.push({key: SENTINEL_KEY, firstNode: N, firstExtra: extras.length});
  return {N, frame, newOf, nUnits, nKey, dists, nNext, extras, cells};
}

// Version 3 (cc27, the only version): 8-byte node, one little-endian u64. Bits 0-18:
// x/2, bits 19-37: y/2 (1/16 m units, halved), bits 38-50: next - index as a signed 13-bit delta (0 = no next), bits
// 51-62: distance in 2 m steps (at most 8,190 m), bit 63: grey flag of the piece to next. An extra record: lenflags bits 0-12 length in 0.1 m
// (at most 8,191), bit 13 grey flag, bits 14-15 toA and toB. No exception lists. A value that does not fit gives an
// error that names the field. flagOf(a, b) gives the flag of a piece from its unit ends. It is required (D0 item 4).
export function encodeWaybackV3(model, routeId, flagOf) {
  if (typeof flagOf !== 'function') throw new Error('encodeWaybackV3 needs flagOf: there is no default grey flag');
  if (!(routeId instanceof Uint8Array) || routeId.length !== 16) throw new Error('route id must be 16 bytes');
  const {N, frame, nUnits, dists, nNext, extras, cells} = layout(model);
  const nodeBytes = new Uint8Array(8 * N), nv = new DataView(nodeBytes.buffer);
  for (let i = 0; i < N; i++) {
    const [X, Y] = nUnits[i];
    if (X >= 0x100000) throw new Error('node does not fit version 3: x');
    if (Y >= 0x100000) throw new Error('node does not fit version 3: y');
    let delta = 0, grey = 0n;
    if (nNext[i] !== NONE24) {
      delta = nNext[i] - i;
      if (delta === 0 || delta < -4096 || delta > 4095) throw new Error('node does not fit version 3: next');
      grey = flagOf(nUnits[i], nUnits[nNext[i]]) ? 1n : 0n;
    }
    const steps = Math.round(dists[i] / 20);   // dm -> 2 m steps
    if (!(steps >= 0 && steps <= MAX_DIST_M_V3 / 2)) throw new Error('node does not fit version 3: dist');
    const v = BigInt(X >>> 1) | (BigInt(Y >>> 1) << 19n) | (BigInt(delta & 0x1fff) << 38n)
      | (BigInt(steps) << 51n) | (grey << 63n);
    nv.setBigUint64(8 * i, v, true);
  }
  const cellCount = cells.length - 1;
  const out = new Uint8Array(HEADER + cells.length * 12 + 8 * N + extras.length * 8), dv = new DataView(out.buffer);
  out.set([0x43, 0x43, 0x57, 0x42], 0);
  dv.setUint16(4, 3, true);
  dv.setUint16(6, 0, true);                       // no exception lists
  out.set(routeId, 8);
  dv.setInt32(24, frame.lat0E7, true);
  dv.setInt32(28, frame.lon0E7, true);
  dv.setUint32(32, frame.latU, true);
  dv.setUint32(36, frame.lonU, true);
  dv.setUint32(40, frame.latE, true);
  dv.setUint32(44, frame.lonE, true);
  dv.setUint32(48, N, true);
  dv.setUint32(52, cellCount, true);
  dv.setUint32(56, extras.length, true);
  dv.setUint32(60, 0, true);
  let off = HEADER;
  for (const c of cells) { dv.setUint32(off, c.key, true); dv.setUint32(off + 4, c.firstNode, true); dv.setUint32(off + 8, c.firstExtra, true); off += 12; }
  out.set(nodeBytes, off);
  off += 8 * N;
  for (const e of extras) {
    if (!(e.lenDm >= 0 && e.lenDm <= MAX_LEN_DM_V3)) throw new Error('extra piece does not fit version 3: length');
    const grey = flagOf(e.ua, e.ub) ? 0x2000 : 0;
    putU24(out, off, e.a); putU24(out, off + 3, e.b);
    dv.setUint16(off + 6, e.lenDm | grey | (e.toA ? 0x4000 : 0) | (e.toB ? 0x8000 : 0), true); off += 8;
  }
  return out;
}

// Version 3 only. {header, cells, nodes: [{x, y, next, distM, grey}], extras: [{a, b, lenDm, grey, toA, toB}]}.
export function decodeWayback(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  if (b.length < HEADER) throw new Error('file is shorter than the header');
  if (b[0] !== 0x43 || b[1] !== 0x43 || b[2] !== 0x57 || b[3] !== 0x42) throw new Error('bad magic');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const version = dv.getUint16(4, true);
  if (version !== 3) throw new Error(`unsupported version ${version}`);
  const flags = dv.getUint16(6, true);
  const nodeCount = dv.getUint32(48, true), cellCount = dv.getUint32(52, true), extraCount = dv.getUint32(56, true);
  if (flags || dv.getUint32(60, true)) throw new Error('version 3 has no exception lists');
  const header = {
    version, flags, routeId: b.slice(8, 24), lat0E7: dv.getInt32(24, true), lon0E7: dv.getInt32(28, true),
    latU: dv.getUint32(32, true), lonU: dv.getUint32(36, true), latE: dv.getUint32(40, true), lonE: dv.getUint32(44, true),
    nodeCount, cellCount, extraCount,
  };
  const cellsOff = HEADER, nodesOff = cellsOff + (cellCount + 1) * 12, extrasOff = nodesOff + nodeCount * 8;
  if (b.length !== extrasOff + extraCount * 8) throw new Error('file size does not match the sections');
  const cells = [];
  for (let i = 0; i <= cellCount; i++) {
    const o = cellsOff + i * 12;
    cells.push({key: dv.getUint32(o, true), firstNode: dv.getUint32(o + 4, true), firstExtra: dv.getUint32(o + 8, true)});
  }
  const nodes = [];
  for (let i = 0; i < nodeCount; i++) {
    const v = dv.getBigUint64(nodesOff + i * 8, true), d = Number((v >> 38n) & 0x1fffn);
    const next = d === 0 ? -1 : i + (d >= 4096 ? d - 8192 : d);
    if (d !== 0 && (next < 0 || next >= nodeCount)) throw new Error('node next index out of range');
    nodes.push({x: 2 * Number(v & 0x7ffffn), y: 2 * Number((v >> 19n) & 0x7ffffn), next, distM: Number((v >> 51n) & 0xfffn) * 2, grey: Number(v >> 63n)});
  }
  const extras = [];
  for (let i = 0; i < extraCount; i++) {
    const o = extrasOff + i * 8, lf = dv.getUint16(o + 6, true);
    const a = getU24(b, o), bb = getU24(b, o + 3);
    if (a >= nodeCount || bb >= nodeCount) throw new Error('extra piece node out of range');
    extras.push({a, b: bb, lenDm: lf & MAX_LEN_DM_V3, grey: (lf >> 13) & 1, toA: !!(lf & 0x4000), toB: !!(lf & 0x8000)});
  }
  return {header, cells, nodes, extras};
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
export function encodeWaybackV4(model, routeId, flagOf, {frame: frameKind = 'mid', tolM = TOL_M} = {}) {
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
  // cells in key order; in a cell the nodes in chain order: a node is followed by its next node where possible. 3 Dec: the
  // other order (a node after its next) gives the version 3 visit order at shared nodes more often, but 4 % more bytes.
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
    if (c.nodes.length + c.extras.length > V4.ENTRIES) fit4('cell entries');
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
    if (out.length > V4.BODY_MAX) fit4('cell body');
    return out;
  });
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
