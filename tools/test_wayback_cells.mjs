// node tools/test_wayback_cells.mjs: way-back from the map cells (30 Nov). The saved N2 3 km street answer reduced to what
// the cells hold (street ways of the cell query plus steps, access tags only, no turn restrictions) must give the same
// way-back bytes as the full answer. Needs .local/snap27/north-3k-N2 and .local/cc59-icons/route/routes/N2c.bin; skips without.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs'; import crypto from 'node:crypto';
import {loadWaybackSnapshot, waybackFromSnapshot, routeIdentity, waybackBbox, cellAnswer} from '../js/wayback.js';
import {cellsOf} from './wayback_fixture.mjs';
import {captureRoutingSnapshot} from '../js/routing_snapshot.js';
import {readNativeRoute} from '../js/native_route.js';
import {routePart} from '../js/wayback_embed.js';
const ROOT = new URL('../', import.meta.url).pathname, SNAP = ROOT + '.local/snap27/north-3k-N2/response.json', FILE = ROOT + '.local/cc59-icons/route/routes/N2c.bin';
const skip = fs.existsSync(SNAP) && fs.existsSync(FILE) ? false : 'saved N2 street answer not on this machine';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

test('cells give the same way-back bytes as the large street request (N2, 3 km)', {skip}, async () => {
  const rb = routePart(new Uint8Array(fs.readFileSync(FILE))), resp = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  const route = readNativeRoute(rb), id = await routeIdentity(rb), bbox = waybackBbox(route, 'line3k');   // N2 at 3 km: one box under the request bound (the retired street request)
  const full = captureRoutingSnapshot(resp, {bbox, querySha256: sha('full')});
  const want = waybackFromSnapshot(full, route, id, {routeBytes: rb, reach: 'line3k'}).bytes;
  const cells = cellsOf(resp);
  const got = waybackFromSnapshot(await loadWaybackSnapshot(route, 'line3k', cells), route, id, {routeBytes: rb, reach: 'line3k'}).bytes;
  assert.equal(got.length, want.length);
  assert.equal(sha(got), sha(want));
  await assert.rejects(loadWaybackSnapshot(route, 'line3k', {...cells, meters: 1000}), /reach 1000 m, need 3200 m/);
});
test('incomplete cells are refused with the reason', () => {
  assert.throws(() => cellAnswer({complete: false, missingCells: 2}), /2 map cells missing/);
  assert.throws(() => cellAnswer({complete: false, missingCells: 0, oldNodeCells: 3}), /3 node cells without access data/);
  const a = cellAnswer({complete: true, ways: [{id: 1, nodes: [10, 11], pts: [[51, 7], [51.001, 7]], tags: {highway: 'residential'}}], access: new Map([[11, {barrier: 'gate'}]]), t: Date.parse('2026-11-30T10:00:00Z')});
  assert.deepEqual(a.elements.map(e => e.type + e.id + (e.tags?.barrier ?? '')), ['way1', 'node10', 'node11gate']);
  assert.equal(a.osm3s.timestamp_osm_base, '2026-11-30T10:00:00Z');
});
test('the far map source from the cells keeps forest apart from green, and the river lines', async () => {
  const {buildCell, cellFar} = await import('../js/osm.js');
  const sq = (la, lo, d) => [[la, lo], [la + d, lo], [la + d, lo + d], [la, lo + d], [la, lo]].map(([lat, lon]) => ({lat, lon}));
  const els = [{type: 'way', id: 1, tags: {landuse: 'forest'}, geometry: sq(51.02, 7.04, 0.002)}, {type: 'way', id: 2, tags: {leisure: 'park'}, geometry: sq(51.025, 7.05, 0.002)},
    {type: 'way', id: 3, tags: {landuse: 'residential'}, geometry: sq(51.03, 7.06, 0.002)}, {type: 'way', id: 4, tags: {natural: 'water'}, geometry: sq(51.035, 7.07, 0.002)},
    {type: 'way', id: 5, tags: {waterway: 'river'}, geometry: [{lat: 51.01, lon: 7.05}, {lat: 51.02, lon: 7.06}]}];
  const cell = buildCell(els, 1020, 88), far = cellFar([cell, cell]);   // the same cell twice: each area once
  assert.deepEqual(far.areas.map(a => a.id + ':' + Object.values(a.tags)[0]).sort(), ['w1.0:forest', 'w2.0:park', 'w3.0:residential', 'w4.0:water']);
  assert.ok(far.areas.every(a => a.rings.length === 1 && a.rings[0].length >= 4));
  assert.deepEqual(far.waterLines.map(l => l.id + ':' + l.tags.waterway), ['5:river']);
});
test('reservoir and basin land use are water areas (1 Dec)', async () => {
  const {buildCell, cellFar} = await import('../js/osm.js');
  const sq = (la, lo, d) => [[la, lo], [la + d, lo], [la + d, lo + d], [la, lo + d], [la, lo]].map(([lat, lon]) => ({lat, lon}));
  const els = [{type: 'way', id: 6, tags: {landuse: 'reservoir'}, geometry: sq(51.02, 7.04, 0.002)}, {type: 'way', id: 7, tags: {landuse: 'basin'}, geometry: sq(51.025, 7.05, 0.002)}];
  const cell = buildCell(els, 1020, 88);
  assert.equal(cell.water.length, 2);
  assert.deepEqual(cellFar([cell]).areas.map(a => a.id).sort(), ['w6.0', 'w7.0']);
});

// 3 Dec: the far map comes from the street source alone. A way back over its format area (65.5 km per axis; a 255 km
// rural loop) kept no far map before, because the far map took the encoded way-back result.
test('far map from waybackSource equals the far map from addWayback (N2, 3 km)', {skip}, async () => {
  const {waybackSource, addWayback} = await import('../js/wayback.js'), {farSection} = await import('../js/far_map.js');
  const rb = routePart(new Uint8Array(fs.readFileSync(FILE))), resp = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  const cells = cellsOf(resp, {far: {areas: [], waterLines: []}});
  const src = await waybackSource(rb, {reach: 'line3k', cells}), w = await addWayback(rb, {source: src});
  for (const m of [700, 2000, 3000]) assert.equal(sha(farSection(src, cells.far, undefined, m).bytes), sha(farSection(w, cells.far, undefined, m).bytes));
  assert.deepEqual(w.bbox, src.bbox);
});
