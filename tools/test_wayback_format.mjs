// tools/test_wayback_format.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gridFixture} from './wayback_fixture.mjs';
import {buildWaybackModel} from './wayback_tree.mjs';
import {makeFrame} from './wayback_format.mjs';
import {decodeWayback, encodeWaybackV3} from './wayback_v3_ref.mjs';
const {graph, route, p} = gridFixture();
const model = buildWaybackModel(graph, route, {reach: 'line2k'});
const id = Uint8Array.from({length: 16}, (_, i) => i + 1);
const ALL_GREY = () => 1;   // the caller's flag function: every piece grey (the format test checks the bit)

test('the frame converts to units and back with an error below 0.2 m', () => {
  const f = makeFrame(model.nodes.map(n => n.point));
  for (const [x, y] of [[0, 0], [220, 200], [-300, 0], [0, 1800]]) {
    const q = p(x, y), [X, Y] = f.toUnits(q), [la, lo] = f.toE7(X, Y);
    assert(X >= 0 && Y >= 0 && Number.isInteger(X) && Number.isInteger(Y));
    assert(Math.abs(la - Math.round(q[0] * 1e7)) <= 18 && Math.abs(lo - Math.round(q[1] * 1e7)) <= 28);
  }
  const [x0] = f.toUnits(p(0, 0)), [x1] = f.toUnits(p(100, 0));
  assert(Math.abs((x1 - x0) / 16 - 100) < 0.2);
});
// 30 Nov: version 3 is the only version (the unit reads no other); the version 1 encoder and the exception lists are retired.
test('version 3 round trip: every node within 1 unit, distance within 1.05 m, next exact; the extras', () => {
  const bytes = encodeWaybackV3(model, id, ALL_GREY), d = decodeWayback(bytes);
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'CCWB');
  assert.deepEqual([...bytes.slice(8, 24)], [...id]);
  assert.equal(d.header.version, 3);
  assert.equal(d.nodes.length, model.nodes.length); assert.equal(d.extras.length, model.extras.length);
  assert.equal(bytes.length, 64 + 12 * (d.header.cellCount + 1) + 8 * d.nodes.length + 8 * d.extras.length);
  const f = makeFrame(model.nodes.map(n => n.point)), u = model.nodes.map(n => f.toUnits(n.point));
  const key = ([X, Y]) => ((Y >> 11) << 16) | (X >> 11), order = u.map((_, i) => i).sort((a, b) => key(u[a]) - key(u[b]) || a - b);
  const pos = new Map(order.map((i, k) => [i, k]));   // file order: by cell key, then model index (the encoder's layout)
  d.nodes.forEach((n, k) => {
    const i = order[k], m = model.nodes[i].next;
    assert(Math.abs(n.x - u[i][0]) <= 1 && Math.abs(n.y - u[i][1]) <= 1, `position ${k}`);
    assert(Math.abs(n.distM - model.nodes[i].dist) <= 1.05, `distance ${k}`);   // 0.1 m, then 2 m steps
    assert.equal(n.next, m < 0 ? -1 : pos.get(m), `next ${k}`);
  });
});
test('nodes are sorted by cell key and the cell table finds each node', () => {
  const d = decodeWayback(encodeWaybackV3(model, id, ALL_GREY));
  const k = n => ((n.y >> 11) << 16) | (n.x >> 11);
  d.nodes.forEach((n, i) => { if (i) assert(k(d.nodes[i - 1]) <= k(n)); const c = d.cells.find(c => c.key === k(n)); assert(c && i >= c.firstNode); });
  assert.equal(d.cells.at(-1).firstNode, d.nodes.length);
});
test('decode refuses a wrong magic, a wrong size, another version and exception lists', () => {
  const bytes = encodeWaybackV3(model, id, ALL_GREY);
  assert.throws(() => decodeWayback(bytes.slice(0, bytes.length - 1)), /size/);
  const bad = bytes.slice(); bad[0] = 88; assert.throws(() => decodeWayback(bad), /magic/);
  for (const v of [1, 2]) { const old = bytes.slice(); old[4] = v; assert.throws(() => decodeWayback(old), /unsupported version/); }
  const exc = bytes.slice(); exc[6] = 1; assert.throws(() => decodeWayback(exc), /no exception lists/);
});

test('version 3 refuses a position outside 65.5 km, a distance over 8,190 m and a next delta over 4,095', () => {
  const far = (lat, lon) => ({nodes: [{point: [51, 7], dist: 5, next: -1}, {point: [lat, lon], dist: 5, next: -1}], extras: []});
  assert.throws(() => encodeWaybackV3(far(51, 8.0), id, ALL_GREY), /does not fit version 3: x$/);
  assert.throws(() => encodeWaybackV3(far(51.7, 7), id, ALL_GREY), /does not fit version 3: y$/);
  const dist = {nodes: [{point: [51, 7], dist: 8192, next: -1}], extras: []};
  assert.throws(() => encodeWaybackV3(dist, id, ALL_GREY), /does not fit version 3: dist$/);
  // 4,225 nodes on a 1 m grid. The first node in file order links to the node 4,096 places later (edge under 1,700 units).
  const pts = [];
  for (let i = 0; i < 65; i++) for (let j = 0; j < 65; j++) pts.push([51 + (i / 111320), 7 + (j / (111320 * Math.cos(51 * Math.PI / 180)))]);
  const nodes = pts.map(point => ({point, dist: 5, next: -1}));
  const f = makeFrame(pts), key = ([X, Y]) => ((Y >> 11) << 16) | (X >> 11);
  const order = pts.map((q, i) => i).sort((a, b) => (key(f.toUnits(pts[a])) - key(f.toUnits(pts[b]))) || (a - b));
  nodes[order[0]].next = order[4096];
  const long = {nodes, extras: []};
  assert.throws(() => encodeWaybackV3(long, id, ALL_GREY), /does not fit version 3: next$/);
});

// Version 2 has no default grey flag (D0 item 4): the caller passes flagOf.
test('encodeWaybackV3 without flagOf throws', () => {
  assert.throws(() => encodeWaybackV3(model, id), /flagOf/);
});

// Version 2 grey flag (cc26, D1b): bit 63 of a node is the flag of its piece to next; extra bit 13 is the flag.
test('version 3 keeps the grey flag of each piece: nodes with a next, and extras', () => {
  const a = p(0, 0), b = p(100, 0);
  const pair = {nodes: [{point: a, dist: 4095.4, next: 1}, {point: b, dist: 0, next: -1}],
    extras: [{a: 0, b: 1, meters: 100, toA: false, toB: true}]};
  const on = decodeWayback(encodeWaybackV3(pair, id, () => 1)), off = decodeWayback(encodeWaybackV3(pair, id, () => 0));
  const withNext = on.nodes.filter(n => n.next >= 0);
  assert.equal(withNext.length, 1);
  assert.equal(withNext[0].grey, 1);
  assert.equal(withNext[0].distM, 4096);   // 4,095.4 m in 2 m steps
  assert.equal(on.nodes.find(n => n.next < 0).grey, 0);
  assert.equal(off.nodes.find(n => n.next >= 0).grey, 0);
  assert.equal(on.extras[0].grey, 1); assert.equal(off.extras[0].grey, 0);
  assert.equal(on.extras[0].lenDm, 1000); assert.equal(on.extras[0].toB, true); assert.equal(on.extras[0].toA, false);
});
test('version 2 with a flag function that gives 1 sets every flag of a piece to 1', () => {
  const pair = {nodes: [{point: p(0, 0), dist: 1, next: 1}, {point: p(100, 0), dist: 1, next: -1}], extras: []};
  const d = decodeWayback(encodeWaybackV3(pair, id, ALL_GREY));
  assert.equal(d.nodes.find(n => n.next >= 0).grey, 1);
});
test('version 3 refuses a distance of 8,192 m, and an extra piece longer than 8,191 dm', () => {
  const pair = (dist, meters) => ({nodes: [{point: p(0, 0), dist, next: 1}, {point: p(100, 0), dist: 0, next: -1}],
    extras: meters === undefined ? [] : [{a: 0, b: 1, meters, toA: false, toB: false}]});
  assert.throws(() => encodeWaybackV3(pair(8192, undefined), id, ALL_GREY), /does not fit version 3: dist$/);
  assert.doesNotThrow(() => encodeWaybackV3(pair(8190.9, undefined), id, ALL_GREY));
  assert.throws(() => encodeWaybackV3(pair(1, 819.2), id, ALL_GREY), /does not fit version 3/);
  assert.doesNotThrow(() => encodeWaybackV3(pair(1, 819.1), id, ALL_GREY));
});

// cc27 Task 5: version 3 = version 2 with the distance in 2 m steps (0 to 8,190 m)
test('version 3 keeps 8,190 m and refuses 8,192 m', () => {
  const pair = dist => ({nodes: [{point: p(0, 0), dist, next: 1}, {point: p(100, 0), dist: 0, next: -1}], extras: []});
  assert.throws(() => encodeWaybackV3(pair(8192), id, ALL_GREY), /does not fit version 3: dist$/);
  const d = decodeWayback(encodeWaybackV3(pair(8190), id, ALL_GREY));
  assert.equal(d.header.version, 3);
  assert.equal(d.nodes.find(n => n.next >= 0).distM, 8190);
  assert.equal(decodeWayback(encodeWaybackV3(pair(3001), id, ALL_GREY)).nodes.find(n => n.next >= 0).distM, 3002);
});
