// tools/test_wayback_format4.mjs: way-back format 4 encoder and decoder (3 Dec, way-back-format4-design-2026-12-03.md).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gridFixture} from './wayback_fixture.mjs';
import {buildWaybackModel} from './wayback_tree.mjs';
import {makeFrame, decodeWayback, encodeWaybackV3, encodeWaybackV4, decodeWaybackV4, V4} from './wayback_format.mjs';
import {thinWayback} from '../js/wayback_thin.js';
const {graph, route, p} = gridFixture();
const model = buildWaybackModel(graph, route, {reach: 'line2k'});
const id = Uint8Array.from({length: 16}, (_, i) => i + 1);
const FLAG = (a, b) => ((a[0] + a[1] + b[0]) >> 9) & 1;   // a mixed grey flag: the thinning keeps flag changes

// The points of a node set, in an order-free form: position, next position, distance, grey flag.
const nodeSet = d => d.nodes.map(n => [n.x, n.y, n.next < 0 ? '-' : d.nodes[n.next].x + ',' + d.nodes[n.next].y, n.distM, n.grey].join('|')).sort();
const extraSet = d => d.extras.map(e => [d.nodes[e.a].x, d.nodes[e.a].y, d.nodes[e.b].x, d.nodes[e.b].y, e.lenDm, e.grey, e.toA, e.toB].join('|')).sort();

test('format 4 with the version 3 frame stores the same thinned pieces as version 3', () => {
  const d3 = decodeWayback(thinWayback(encodeWaybackV3(model, id, FLAG))), d4 = decodeWaybackV4(encodeWaybackV4(model, id, FLAG, {frame: 'origin'}));
  assert.equal(d4.header.version, 4);
  assert.deepEqual(nodeSet(d4), nodeSet(d3));
  assert.deepEqual(extraSet(d4), extraSet(d3));
});

test('layout: header counts, sorted keys, sentinel, chain order and the body check byte', () => {
  const b = encodeWaybackV4(model, id, FLAG), d = decodeWaybackV4(b), dv = new DataView(b.buffer);
  assert.deepEqual([...b.slice(8, 24)], [...id]);
  assert.equal(b.length, 64 + 8 * (d.header.cellCount + 1) + d.header.bodyBytes);
  let follow = 0, withNext = 0;
  d.cells.forEach(c => {
    for (let l = 0; l < c.n; l++) {
      const n = d.nodes[c.g0 + l];
      assert.equal(((n.y >> 12) << 16) | (n.x >> 12), c.key, 'a node lies in its cell');
      if (n.next >= 0) { withNext++; if (n.next === c.g0 + l + 1) follow++; }
    }
  });
  assert(follow / withNext > 0.3, `chain order: ${follow} of ${withNext} next links are the following node`);
  const bad = b.slice(); bad[64 + 8 * (d.header.cellCount + 1)] ^= 1;
  assert.throws(() => decodeWaybackV4(bad), /body check|cut body|range|cell/);
  assert.equal(dv.getUint32(64 + 8 * d.header.cellCount, true), 0xFFFFFFFF);
});

test('the middle-latitude frame: lonU from the middle latitude, positions within 1 unit', () => {
  const pts = [[50, 7], [52, 7.5]], f3 = makeFrame(pts), f4 = makeFrame(pts, {mid: true});
  assert.equal(f4.lat0E7, f3.lat0E7);
  assert.equal(f4.lonU, Math.round(11673 * Math.cos(51 * Math.PI / 180)));
  const b = encodeWaybackV4(model, id, FLAG), d = decodeWaybackV4(b), f = makeFrame(model.nodes.map(n => n.point), {mid: true});
  assert.equal(d.header.lonU, f.lonU);
  const want = new Set(model.nodes.map(n => f.toUnits(n.point)).map(([x, y]) => (x & ~1) + ',' + (y & ~1)));
  for (const n of d.nodes) assert(want.has(n.x + ',' + n.y), 'every stored node is a model node (1/8 m)');
});

test('refusals: version, flags, magic, size, sentinel, cut body, reference out of range', () => {
  const b = encodeWaybackV4(model, id, FLAG), C = new DataView(b.buffer).getUint32(48, true);
  const v3 = b.slice(); v3[4] = 3; assert.throws(() => decodeWaybackV4(v3), /unsupported version/);
  const fl = b.slice(); fl[6] = 1; assert.throws(() => decodeWaybackV4(fl), /flags/);
  const mg = b.slice(); mg[0] = 0; assert.throws(() => decodeWaybackV4(mg), /magic/);
  assert.throws(() => decodeWaybackV4(b.slice(0, -1)), /size/);
  const st = b.slice(); st[64 + 8 * C] = 0; assert.throws(() => decodeWaybackV4(st), /sentinel/);
  // cut the first body by one byte and move the rest: the directory then names a body without its check byte
  const cut = new Uint8Array(b.length - 1), base = 64 + 8 * (C + 1), dv = new DataView(b.buffer), end0 = dv.getUint32(68 + 8, true);
  cut.set(b.subarray(0, base + end0 - 1)); cut.set(b.subarray(base + end0), base + end0 - 1);
  const cv = new DataView(cut.buffer);
  for (let i = 1; i <= C; i++) cv.setUint32(68 + 8 * i, dv.getUint32(68 + 8 * i, true) - 1, true);
  cv.setUint32(60, dv.getUint32(60, true) - 1, true);
  assert.throws(() => decodeWaybackV4(cut), /body check|cut body|body length|range/);
});

test('limits: a node over 1,048 km, a piece over 1,700 units, a distance over 131 km and an extra over 6.5 km are refused by field', () => {
  const two = (q, extra) => ({nodes: [{point: [51, 7], dist: 5, next: 1}, {point: q, dist: 0, next: -1}], extras: extra ? [extra] : []});
  assert.throws(() => encodeWaybackV4(two([51, 22.5]), id, FLAG), /does not fit version 4: x$/);
  assert.throws(() => encodeWaybackV4(two([60.5, 7]), id, FLAG), /does not fit version 4: y$/);
  assert.throws(() => encodeWaybackV4(two([51.002, 7]), id, FLAG), /does not fit version 4: piece$/);
  assert.throws(() => encodeWaybackV4({nodes: [{point: [51, 7], dist: 131072, next: -1}], extras: []}, id, FLAG), /version 4: dist$/);
  assert.throws(() => encodeWaybackV4(two([51.0001, 7], {a: 0, b: 1, meters: 6554, toA: true, toB: false}), id, FLAG), /extra length$/);
  // 244 km east-west and 263 km north-south build (version 3 refuses both)
  for (const q of [[51, 7 + 244 / 70], [51 + 263 / 111.3, 7]]) {
    const nodes = [];
    const n = 3000;
    for (let i = 0; i <= n; i++) nodes.push({point: [51 + (q[0] - 51) * i / n, 7 + (q[1] - 7) * i / n], dist: 0, next: i < n ? i + 1 : -1});
    const m = {nodes, extras: []};
    assert.throws(() => encodeWaybackV3(m, id, FLAG), /does not fit version 3/);
    const d = decodeWaybackV4(encodeWaybackV4(m, id, FLAG, {tolM: 0}));
    assert.equal(d.nodes.length, n + 1);
  }
});

test('a cell over 512 entries or a body over 2,048 B is refused by field', () => {
  // 600 short pieces in one 256 m cell: 600 entries
  const nodes = [];
  for (let i = 0; i < 600; i++) nodes.push({point: [51 + (i % 30) * 0.00006, 7 + Math.floor(i / 30) * 0.00009], dist: 3000 + i, next: -1});
  assert.throws(() => encodeWaybackV4({nodes, extras: []}, id, FLAG), /cell entries$|cell body$/);
  assert.equal(V4.BODY_MAX, 2048);
});

test('the page sends version 3 until the image with the format 4 reader ships (design section 6)', async () => {
  const {WAYBACK_FORMAT} = await import('../js/wayback.js');
  assert.equal(WAYBACK_FORMAT, 3);
});
