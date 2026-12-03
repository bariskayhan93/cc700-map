// tools/test_wayback_v4_core.mjs: the format 4 core (firmware/wayback/wayback.c) against the frozen version 3 core
// (tools/wayback_v3), and the format 4 edge cases (3 Dec, way-back-format4-design-2026-12-03.md section 8). Host only.
import fs from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gridFixture, makeGraph} from './wayback_fixture.mjs';
import {buildWaybackModel} from './wayback_tree.mjs';
import {encodeWaybackV3, encodeWaybackV4, decodeWaybackV4, makeFrame} from './wayback_format.mjs';
import {thinWayback} from '../js/wayback_thin.js';
import {runCore, runSelfTest} from './wayback_core_host.mjs';

const {graph, route, p} = gridFixture();
const id = Uint8Array.from({length: 16}, (_, i) => i + 1);
const ON = 3, DEVICE = ['WB_TICK_ONLY', 'WB_TIE', 'WB_BONUS'];
const FLAG = (a, b) => ((a[0] + a[1] + b[0]) >> 9) & 1;
const model = buildWaybackModel(graph, route, {reach: 'line2k'});
const f3 = encodeWaybackV3(model, id, FLAG), f4 = encodeWaybackV4(model, id, FLAG, {frame: 'origin', tolM: 0});
const fixture = JSON.parse(fs.readFileSync(new URL('./wayback_core_fixture.json', import.meta.url), 'utf8'));
const e7 = (x, y) => { const q = p(x, y); return {latE7: Math.round(q[0] * 1e7), lonE7: Math.round(q[1] * 1e7), flags: ON}; };
const dedupe = pts => pts.filter((q, i) => !i || q[0] !== pts[i - 1][0] || q[1] !== pts[i - 1][1]);

// Both cores on the same lines: the same state and reason everywhere, the same candidate set everywhere (the scan of
// format 4 visits the same pieces, in another order), and the same line except where the pick depends on the order.
function same(a3, a4, lines, defines) {
  const r3 = runCore(a3, id, lines, {defines, cands: true}), r4 = runCore(a4, id, lines, {defines, cands: true});
  let exact = 0, order = 0;
  r3.forEach((x, i) => {
    const y = r4[i];
    assert.deepEqual([y.mounted, y.state, y.reason], [x.mounted, x.state, x.reason], `line ${i}`);
    if (x.mounted) assert.deepEqual([y.cands, y.candHash], [x.cands, x.candHash], `candidate set, line ${i}`);
    if (x.distanceDm === y.distanceDm && JSON.stringify(x.points) === JSON.stringify(y.points)) exact++;
    else {
      order++;
      if (!defines.length) {   // without WB_TIE the pick is the first nearest piece: only an equal distance can differ
        assert.equal(y.distanceDm, x.distanceDm, `line ${i}`);
        assert(JSON.stringify(dedupe(x.points)) === JSON.stringify(dedupe(y.points)) || x.points.length > 2, `line ${i}`);
      }
    }
  });
  return {exact, order};
}

test('the fixture lines (1,714 less the cut reads): format 4 equals version 3 (state, reason, candidate set; line or an order tie)', () => {
  const lines = fixture.lines.filter(l => !(l.failReadAfter >= 0));   // a read cut after n reads: the cores read differently
  for (const defines of [[], DEVICE]) {
    const s = same(f3, f4, lines, defines);
    console.log(`fixture ${defines.length ? 'device' : 'host'}: exact ${s.exact}, order ties ${s.order} of ${lines.length}`);
    assert(s.exact >= 0.95 * lines.length);
  }
});

test('the thinned files (the page output) and the middle-latitude frame: the same states on a rider grid', () => {
  const t3 = thinWayback(encodeWaybackV3(model, id, FLAG)), t4o = encodeWaybackV4(model, id, FLAG, {frame: 'origin'}), t4m = encodeWaybackV4(model, id, FLAG);
  const lines = [];
  for (let x = -320; x <= 320; x += 16) for (let y = -20; y <= 1820; y += 23) lines.push(e7(x, y));
  same(t3, t4o, lines, DEVICE);
  const a = runCore(t3, id, lines, {defines: DEVICE}), b = runCore(t4m, id, lines, {defines: DEVICE});
  let st = 0; a.forEach((x, i) => { if (x.state === b[i].state) st++; });
  assert(st >= 0.98 * lines.length, `middle-latitude frame: ${st} of ${lines.length} states equal`);
});

test('riders on 256 m cell borders and corners, and next links that cross cells', () => {
  const f = makeFrame(model.nodes.map(n => n.point)), d = decodeWaybackV4(f4);
  const cross = d.nodes.filter(n => n.next >= 0 && ((n.x >> 12) !== (d.nodes[n.next].x >> 12) || (n.y >> 12) !== (d.nodes[n.next].y >> 12))).length;
  assert(cross > 0, 'some pieces cross a cell border');
  const lines = [];
  const [X0, Y0] = f.toUnits(p(-300, -100)), [X1, Y1] = f.toUnits(p(300, 1800));
  for (let X = (X0 >> 12) << 12; X <= X1 + 4096; X += 4096) for (let Y = Y0; Y <= Y1; Y += 97) for (const dx of [-1, 0, 1]) {
    const [la, lo] = f.toE7(Math.max(0, X + dx), Y); lines.push({latE7: la, lonE7: lo, flags: ON});
  }
  for (let Y = (Y0 >> 12) << 12; Y <= Y1 + 4096; Y += 4096) for (let X = X0; X <= X1; X += 61) {
    const [la, lo] = f.toE7(X, Y); lines.push({latE7: la, lonE7: lo, flags: ON});
  }
  for (let X = (X0 >> 12) << 12; X <= X1 + 4096; X += 4096) for (let Y = (Y0 >> 12) << 12; Y <= Y1 + 4096; Y += 4096) {
    const [la, lo] = f.toE7(X, Y); lines.push({latE7: la, lonE7: lo, flags: ON});
  }
  const s = same(f3, f4, lines, DEVICE);
  assert(s.exact > 0);
});

test('a body near the 2,048 B cap, a cell with only a route node, a model without extras', () => {
  // a comb of 28 short streets in one 256 m cell (1,928 B), the route nodes alone in the next cell to the east
  const list = [[0, 0], [260, 0]], links = [[0, 1]];
  for (let k = 0; k < 28; k++) {
    const base = list.length;
    for (let j = 0; j < 16; j++) list.push([10 + k * 3.5 + (j % 2) * 12, 10 + j * 6]);
    links.push([base, 0]);
    for (let j = 1; j < 16; j++) links.push([base + j, base + j - 1]);
  }
  const g = makeGraph(list, links), rt = [{point: p(260, 0), progress: 0}, {point: p(262, 0), progress: 200}];
  const m = buildWaybackModel(g, rt, {reach: 'line1k'});
  // a route node R alone in a cell east of the comb, 200 units into it, and a street node Q 600 units west of it
  const fr = makeFrame(m.nodes.map(n => n.point)), [X, Y] = fr.toUnits(p(700, 0)), xr = ((X >> 12) << 12) + 200;
  const ll = x => fr.toE7(x, Y).map(v => v / 1e7);
  m.nodes.push({point: ll(xr), dist: 0, next: -1}, {point: ll(xr - 600), dist: 37.5, next: m.nodes.length});
  const a3 = encodeWaybackV3(m, id, FLAG), a4 = encodeWaybackV4(m, id, FLAG, {frame: 'origin', tolM: 0}), d = decodeWaybackV4(a4);
  const big = Math.max(...d.cells.map(c => c.end - c.off));
  assert(big > 1900 && big <= 2048, `largest body ${big} B`);
  assert(d.cells.some(c => c.ne === 0 && d.nodes.slice(c.g0, c.g0 + c.n).every(n => n.next < 0)), 'a cell with route nodes only and no extra');
  assert.equal(d.header.extraCount, 0);
  const lines = [];
  for (let x = -5; x <= 270; x += 3) for (let y = -5; y <= 110; y += 4) lines.push(e7(x, y));
  for (let x = 600; x <= 800; x += 2) lines.push(e7(x, 1));
  const s = same(a3, a4, lines, DEVICE), h = same(a3, a4, lines, []);
  console.log(`comb: device exact ${s.exact}, order ties ${s.order}; host exact ${h.exact}, order ties ${h.order} of ${lines.length}`);
  assert(h.exact > 0.9 * lines.length);
});

test('a damaged body gives WB_READ or no line, never another point; wrong version or route id is refused', () => {
  const d = decodeWaybackV4(f4), base = 64 + 8 * (d.header.cellCount + 1), lines = [];
  for (let x = -300; x <= 300; x += 25) for (let y = 0; y <= 1800; y += 40) lines.push({...e7(x, y), maxPoints: 64});
  const good = runCore(f4, id, lines);
  for (let at = base; at < f4.length; at += 3) {
    const bad = f4.slice(); bad[at] ^= 0x10;
    runCore(bad, id, lines).forEach((r, i) => {
      if (r.state !== 1) { assert([4, 5].includes(r.reason), `reason ${r.reason}`); return; }
      const g = good[i].points;
      assert(r.points.length <= g.length && r.points.every((q, k) => q[0] === g[k][0] && q[1] === g[k][1]), `byte ${at}, line ${i}: a point that is not in the good line`);
    });
  }
  const cut = f4.slice(0, f4.length - 1);
  assert.equal(runCore(cut, id, [e7(5, 120)])[0].mounted, 0, 'a file one byte short');
  // a directory record that makes the first body one byte shorter: that cell fails the read
  const short = f4.slice(), dv = new DataView(short.buffer); dv.setUint32(64 + 12, dv.getUint32(64 + 12, true) - 1, true);
  const rs = runCore(short, id, lines);
  assert(rs.some(r => r.reason === 5));
  for (const v of [3, 5]) { const b = f4.slice(); b[4] = v; assert.equal(runCore(b, id, [e7(5, 120)])[0].mounted, 0, `version ${v}`); }
  assert.equal(runCore(f3, id, [e7(5, 120)], {v3: false})[0].mounted, 0, 'the format 4 core refuses version 3');
  const other = id.slice(); other[0] ^= 1;
  assert.equal(runCore(f4, other, [e7(5, 120)])[0].mounted, 0, 'another route id');
  const fl = f4.slice(); fl[6] = 1; assert.equal(runCore(fl, id, [e7(5, 120)])[0].mounted, 0, 'unknown flags');
});

test('the self test on format 4: wb_out, scan order, and the 5 x 6 window covers each chosen piece', () => {
  const t = runSelfTest(f4, id);
  assert.equal(t.wbOutMismatch, 0); assert.equal(t.scanOrderErrors, 0); assert(t.scanVisited > 0);
  assert.equal(t.scanCoverErrors, 0); assert(t.scanCoverCases > 50);
});

test('long synthetic files: 244 km east-west and 263 km north-south build and read (version 3 refuses them)', () => {
  for (const [dLat, dLon] of [[0, 244 / (111.32 * Math.cos(51 * Math.PI / 180))], [263 / 111.32, 0]]) {
    const n = 2000, nodes = [];
    for (let i = 0; i <= n; i++) nodes.push({point: [51 + dLat * i / n, 7 + dLon * i / n], dist: 0, next: -1});
    // a comb: each route node has a 60 m street to the north-east (3 points)
    const all = nodes.slice(), K = Math.cos(51 * Math.PI / 180);
    for (let i = 0; i <= n; i += 50) {
      const [la, lo] = nodes[i].point, a = all.length;
      all.push({point: [la + 30 / 111320, lo + 30 / (111320 * K)], dist: 42.4, next: i}, {point: [la + 60 / 111320, lo + 60 / (111320 * K)], dist: 84.9, next: a});
    }
    const m = {nodes: all, extras: []};
    assert.throws(() => encodeWaybackV3(m, id, FLAG), /does not fit version 3/);
    const f = encodeWaybackV4(m, id, FLAG), lines = [];
    for (let i = 0; i <= n; i += 50) {
      const [la, lo] = nodes[i].point;
      lines.push({latE7: Math.round((la + 61 / 111320) * 1e7), lonE7: Math.round((lo + 59 / (111320 * K)) * 1e7), flags: ON});
    }
    const out = runCore(f, id, lines, {defines: DEVICE});
    assert(out.every(r => r.state === 1 && Math.abs(r.distanceDm - 849) <= 25 && r.points.length >= 2), JSON.stringify(out.find(r => r.state !== 1 || Math.abs(r.distanceDm - 849) > 25 || r.points.length < 2)));
  }
});
