// Frozen reference: the version 3 way-back file (cc27) as the page wrote it before format 4 (3 Dec). Host only; the page
// does not load this file. Used by the format 4 equality tests and studies (tools/test_wayback_v4_core.mjs,
// tools/wayback_v4_equality.mjs, tools/join_sim.mjs and tools/join_sim_build.mjs) and by the version 3 tests. The version 3
// C core is tools/wayback_v3 (WB_V3REF). Little-endian, u24 is three bytes. Layout: 64-byte header; cells (cell_count + 1
// records, last is the sentinel); nodes; extra pieces. wayPolicy is copied from js/wayback.js (not exported there).
import {makeFrame} from '../js/wayback_format.js';
import {thinKeep, TOL_M} from '../js/wayback_thin.js';
import {greyFlags} from '../js/wayback_grey.js';
import {buildTransitionGraph} from '../js/recovery_transitions.js';
import {bikeWayPolicy} from '../js/recovery_graph.js';
import {buildWaybackModel} from '../js/wayback_tree.js';
import {routeIdentity} from '../js/wayback.js';

const HEADER = 64;
const NONE24 = 0xFFFFFF;
const SENTINEL_KEY = 0xFFFFFFFF;
const MAX_PIECE_UNITS = 1700;  // longest tree edge or extra piece, per axis
const MAX_LEN_DM_V3 = 0x1FFF;  // extra piece length field: 13 bits of 0.1 m (bit 13 is the grey flag)
const MAX_DIST_M_V3 = 8190;    // version 3 node distance: 12 bits of 2 m steps (cc27)
const cellKeyOf = ([X, Y]) => ((Y >> 11) << 16) | (X >> 11);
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

// Version 3 only: fewer shape points in the file (2 m). The same thinKeep as format 4 (js/wayback_thin.js).
export function thinWayback(bytes, tolM = TOL_M) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== 0x42574343 || v.getUint16(4, true) !== 3) throw new Error('thinWayback needs a version 3 way-back section');
  if (!(tolM > 0)) return bytes;
  const N = v.getUint32(48, true), C = v.getUint32(52, true), E = v.getUint32(56, true), off = 64 + (C + 1) * 12, eo = off + N * 8;
  if (bytes.length !== eo + E * 8) throw new Error('way-back size does not match the sections');
  const raw = new Array(N), X = new Int32Array(N), Y = new Int32Array(N), nx = new Int32Array(N).fill(-1), grey = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const b = v.getBigUint64(off + i * 8, true); raw[i] = b;
    X[i] = Number(b & 0x7ffffn); Y[i] = Number((b >> 19n) & 0x7ffffn); grey[i] = Number(b >> 63n);
    let d = Number((b >> 38n) & 0x1fffn); if (d & 0x1000) d -= 0x2000; if (d) nx[i] = i + d;
  }
  const u24 = o => bytes[o] | bytes[o + 1] << 8 | bytes[o + 2] << 16;
  const ends = [];
  for (let j = 0; j < E; j++) ends.push(u24(eo + j * 8), u24(eo + j * 8 + 3));
  const keep = thinKeep(X, Y, nx, grey, ends, tolM);
  const ni = new Int32Array(N + 1); let M = 0;
  for (let i = 0; i < N; i++) { ni[i] = M; if (keep[i]) M++; }
  ni[N] = M;
  const out = new Uint8Array(64 + (C + 1) * 12 + M * 8 + E * 8), o = new DataView(out.buffer);
  out.set(bytes.subarray(0, 64)); o.setUint32(48, M, true);
  for (let c = 0; c <= C; c++) {
    const p = 64 + c * 12;
    o.setUint32(p, v.getUint32(p, true), true); o.setUint32(p + 4, ni[v.getUint32(p + 4, true)], true); o.setUint32(p + 8, v.getUint32(p + 8, true), true);
  }
  for (let i = 0; i < N; i++) {
    if (!keep[i]) continue;
    let b = raw[i] & ~(0x1fffn << 38n);
    if (nx[i] >= 0) {
      let j = nx[i]; while (!keep[j]) j = nx[j];
      const d = ni[j] - ni[i];
      if (d === 0 || d < -4096 || d > 4095) throw new Error('thinWayback: next does not fit');
      b |= BigInt(d & 0x1fff) << 38n;
    }
    o.setBigUint64(off + ni[i] * 8, b, true);
  }
  const xo = off + M * 8;
  for (let j = 0; j < E; j++) {
    const s = eo + j * 8, t = xo + j * 8, A = ni[u24(s)], B = ni[u24(s + 3)];
    out[t] = A & 255; out[t + 1] = A >> 8 & 255; out[t + 2] = A >> 16;
    out[t + 3] = B & 255; out[t + 4] = B >> 8 & 255; out[t + 5] = B >> 16;
    out[t + 6] = bytes[s + 6]; out[t + 7] = bytes[s + 7];
  }
  return out;
}

// The version 3 file of one street tree as the page wrote it: the snapshot and route of waybackSource (or addWayback),
// the route bytes (grey flags) and the reach -> thinned version 3 bytes.
const wayPolicy = t => t.motorroad && t.motorroad !== 'no' ? {reason: 'motorroad-not-admitted'} : bikeWayPolicy(t);   // bike rule (24 Nov)
export async function wayback3Of({snapshot, route}, routeBytes, reach = 'line2k') {
  const graph = buildTransitionGraph(snapshot, {wayPolicy, unsupportedRestrictions: 'keep'});
  const model = buildWaybackModel(graph, route, {reach});
  const points = model.nodes.map(n => n.point);
  return thinWayback(encodeWaybackV3(model, await routeIdentity(routeBytes), greyFlags(routeBytes, makeFrame(points))));
}
