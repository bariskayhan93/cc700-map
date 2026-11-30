// js/wayback_thin.js: fewer shape points in a version 3 way-back section, same format.
import assert from 'node:assert/strict';
import {thinWayback} from '../js/wayback_thin.js';
import {decodeWayback} from '../js/wayback_format.js';

// A version 3 section from nodes {x, y (1/16 m, even), next (index or -1), distM, grey} and extras {a, b, len}.
function v3(nodes, extras = []) {
  const key = n => ((n.y >> 11) << 16) | (n.x >> 11);
  const order = nodes.map((n, i) => i).sort((a, b) => key(nodes[a]) - key(nodes[b]) || a - b), at = new Map(order.map((o, i) => [o, i]));
  const keys = [...new Set(order.map(i => key(nodes[i])))];
  const out = new Uint8Array(64 + (keys.length + 1) * 12 + nodes.length * 8 + extras.length * 8), v = new DataView(out.buffer);
  out.set([0x43, 0x43, 0x57, 0x42]); v.setUint16(4, 3, true);
  v.setUint32(48, nodes.length, true); v.setUint32(52, keys.length, true); v.setUint32(56, extras.length, true);
  keys.forEach((k, c) => { v.setUint32(64 + c * 12, k, true); v.setUint32(68 + c * 12, order.findIndex(i => key(nodes[i]) === k), true); v.setUint32(72 + c * 12, 0, true); });
  const s = 64 + keys.length * 12; v.setUint32(s, 0xFFFFFFFF, true); v.setUint32(s + 4, nodes.length, true); v.setUint32(s + 8, extras.length, true);
  const off = 64 + (keys.length + 1) * 12;
  order.forEach((o, i) => { const n = nodes[o], d = n.next < 0 ? 0 : at.get(n.next) - i;
    v.setBigUint64(off + i * 8, BigInt(n.x >> 1) | BigInt(n.y >> 1) << 19n | BigInt(d & 0x1fff) << 38n | BigInt(n.distM >> 1) << 51n | BigInt(n.grey ? 1 : 0) << 63n, true); });
  const eo = off + nodes.length * 8;
  extras.forEach((e, j) => { const A = at.get(e.a), B = at.get(e.b); out.set([A & 255, A >> 8 & 255, A >> 16, B & 255, B >> 8 & 255, B >> 16], eo + j * 8); v.setUint16(eo + j * 8 + 6, e.len, true); });
  return out;
}
// A line of points from p[0] to the route point p[n-1]: each point's next is the following one.
const line = (pts, grey = () => 0) => pts.map(([x, y], i) => ({x, y, next: i + 1 < pts.length ? i + 1 : -1, distM: 2 * (pts.length - 1 - i), grey: grey(i)}));
const walk = (d, i) => { const p = []; for (let j = i; j >= 0; j = d.nodes[j].next) p.push([d.nodes[j].x, d.nodes[j].y]); return p; };
const has = (pts, q) => pts.some(p => p[0] === q[0] && p[1] === q[1]);
let pass = 0; const test = (name, f) => { f(); pass++; console.log('ok', name); };

test('straight line with a 0.5 m wiggle keeps only its ends', () => {
  const pts = Array.from({length: 21}, (_, i) => [1000 + i * 16, 1000 + (i % 2) * 8]);
  const d = decodeWayback(thinWayback(v3(line(pts))));
  assert.equal(d.nodes.length, 2);
  assert.deepEqual(walk(d, d.nodes.findIndex(n => n.x === 1000)), [[1000, 1000], [1320, 1000]]);
  assert.equal(d.nodes.find(n => n.x === 1000).distM, 40);
});
test('a 90 degree corner stays', () => {
  const pts = [...Array.from({length: 11}, (_, i) => [1000 + i * 32, 1000]), ...Array.from({length: 10}, (_, i) => [1320, 1032 + i * 32])];
  const d = decodeWayback(thinWayback(v3(line(pts))));
  assert.equal(d.nodes.length, 3); assert.ok(has(d.nodes.map(n => [n.x, n.y]), [1320, 1000]));
});
test('a bend under 2 m goes, a bend over 2 m stays', () => {
  const bend = h => decodeWayback(thinWayback(v3(line(Array.from({length: 21}, (_, i) => [1000 + i * 32, 1000 + Math.round(h * 16 * (1 - Math.abs(i - 10) / 10) / 2) * 2]))))).nodes.length;
  assert.equal(bend(1.5), 2); assert.ok(bend(3) >= 3);
});
test('junctions, extra ends and grey changes stay', () => {
  const a = line(Array.from({length: 11}, (_, i) => [1000 + i * 16, 1000]));                   // 0..10, 10 = route point
  const b = Array.from({length: 5}, (_, i) => ({x: 1080, y: 1080 - i * 16, next: 11 + i + 1, distM: 0, grey: 0})); b[4].next = 5;  // joins a at 5
  const c = line(Array.from({length: 11}, (_, i) => [3000 + i * 16, 3000]), i => i >= 5 ? 1 : 0).map(n => ({...n, next: n.next < 0 ? -1 : n.next + 16}));
  const d = decodeWayback(thinWayback(v3([...a, ...b, ...c], [{a: 2, b: 13, len: 50}])));
  const kept = d.nodes.map(n => [n.x, n.y]);
  for (const q of [[1080, 1000], [1032, 1000], [1080, 1048], [3080, 3000], [3160, 3000]]) assert.ok(has(kept, q), String(q));
  const e = d.extras[0]; assert.deepEqual([d.nodes[e.a].x, d.nodes[e.b].y], [1032, 1048]);
  assert.equal(d.nodes.find(n => n.x === 3000).grey, 0); assert.equal(d.nodes.find(n => n.x === 3080).grey, 1);
});
test('no piece longer than 1,700 units per axis, cells point at their first node', () => {
  const pts = Array.from({length: 301}, (_, i) => [1000 + i * 16, 1000]);                      // 300 m straight, over 2 cells
  const out = thinWayback(v3(line(pts))), d = decodeWayback(out);
  for (const n of d.nodes) if (n.next >= 0) assert.ok(Math.abs(d.nodes[n.next].x - n.x) <= 1700);
  assert.ok(d.nodes.length >= 4 && d.nodes.length <= 6, String(d.nodes.length));
  assert.deepEqual(walk(d, d.nodes.findIndex(n => n.x === 1000)).at(-1), [5800, 1000]);
  for (let c = 0; c < d.cells.length - 1; c++) for (let i = d.cells[c].firstNode; i < d.cells[c + 1].firstNode; i++)
    assert.equal(((d.nodes[i].y >> 11) << 16) | (d.nodes[i].x >> 11), d.cells[c].key);
});
test('tolerance 0 gives the same bytes; other versions are refused', () => {
  const s = v3(line([[1000, 1000], [1016, 1000], [1032, 1000]]));
  assert.equal(thinWayback(s, 0), s);
  const w = s.slice(); w[4] = 2; assert.throws(() => thinWayback(w), /version 3/);
});
console.log(`${pass} pass`);
