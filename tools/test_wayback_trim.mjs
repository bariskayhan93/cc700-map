// js/wayback_format.js opts.trim (13 Dec): a full 256 m cell gives up its farthest data instead of failing the reach.
import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeWaybackV4, decodeWaybackV4, V4} from '../js/wayback_format.js';

const lat0 = 51.2, lon0 = 6.7, m = 1 / 111320, k = 1 / Math.cos(lat0 * Math.PI / 180);
const at = (x, y) => [lat0 + y * m, lon0 + x * m * k];
const id = new Uint8Array(16).fill(3), flag = () => false;
// route node 0 at (100, 100); 560 single-hop nodes on a 7 m grid around it (one 256 m cell); 20 chains B -> A -> 0
function model() {
  const nodes = [{point: at(100, 100), next: -1, dist: 0}], extras = [], pairs = [];
  for (let i = 0; i < 560; i++) {
    const x = 20 + (i % 24) * 7, y = 20 + Math.floor(i / 24) * 7;
    if (Math.hypot(x - 100, y - 100) < 3) continue;
    nodes.push({point: at(x, y), next: 0, dist: Math.hypot(x - 100, y - 100)});
  }
  for (let j = 0; j < 20; j++) {
    const ax = 30.5 + j * 7, ay = 23.5, a = nodes.length;   // inside the dense block, between its rows
    nodes.push({point: at(ax, ay), next: 0, dist: 5000 + j});          // far by ride: dropped first
    nodes.push({point: at(ax + 3, ay + 4), next: a, dist: 5005 + j});   // B, not on the line A -> 0
    pairs.push([a, a + 1]);
  }
  return {nodes, extras, pairs};
}

test('without trim a full cell still fails the reach (old rule)', () => {
  assert.throws(() => encodeWaybackV4(model(), id, flag), /does not fit version 4/);
});

test('with trim the cell fits, the farthest nodes go first and no kept node points to a dropped one', () => {
  const md = model(), report = {}, bytes = encodeWaybackV4(md, id, flag, {trim: true, report});
  const d = decodeWaybackV4(bytes);
  for (const c of d.cells) assert.ok(c.n + c.ne <= V4.ENTRIES);
  assert.ok(report.trimmed.nodes > 0 && d.nodes.length < md.nodes.length, JSON.stringify(report.trimmed));
  const keptDist = d.nodes.map(n => n.distM), maxKept = Math.max(...keptDist);
  assert.ok(maxKept < 5000, `a far chain node was kept (${maxKept} m) while near nodes went`);
  for (const n of d.nodes) if (n.next >= 0) assert.ok(d.nodes[n.next].distM <= n.distM, 'next is nearer the route');
});

test('a full cell of route nodes only cannot be trimmed: the old error', () => {
  const nodes = [];
  for (let i = 0; i < 600; i++) nodes.push({point: at(100 + (i % 25), 100 + Math.floor(i / 25)), next: -1, dist: 0});   // 25 x 24 m: one cell
  assert.throws(() => encodeWaybackV4({nodes, extras: []}, id, flag, {trim: true}), /does not fit version 4/);
});
