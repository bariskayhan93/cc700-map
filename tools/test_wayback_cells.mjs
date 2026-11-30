// node tools/test_wayback_cells.mjs: way-back from the map cells (30 Nov). The saved N2 3 km street answer reduced to what
// the cells hold (street ways of the cell query plus steps, access tags only, no turn restrictions) must give the same
// way-back bytes as the full answer. Needs .local/snap27/north-3k-N2 and .local/cc59-icons/route/routes/N2c.bin; skips without.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs'; import crypto from 'node:crypto';
import {loadWaybackSnapshot, waybackFromSnapshot, routeIdentity, waybackQuery, cellAnswer} from '../js/wayback.js';
import {captureRoutingSnapshot} from '../js/routing_snapshot.js';
import {readNativeRoute} from '../js/native_route.js';
import {routePart} from '../js/wayback_embed.js';
import {ACCESS_KEY} from '../js/osm.js';
const ROOT = new URL('../', import.meta.url).pathname, SNAP = ROOT + '.local/snap27/north-3k-N2/response.json', FILE = ROOT + '.local/cc59-icons/route/routes/N2c.bin';
const skip = fs.existsSync(SNAP) && fs.existsSync(FILE) ? false : 'saved N2 street answer not on this machine';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

test('cells give the same way-back bytes as the large street request (N2, 3 km)', {skip}, async () => {
  const rb = routePart(new Uint8Array(fs.readFileSync(FILE))), resp = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  const route = readNativeRoute(rb), id = await routeIdentity(rb), q = waybackQuery(route, 'line3k');
  const full = captureRoutingSnapshot(resp, {bbox: q.bbox, ...(q.boxes ? {boxes: q.boxes} : {}), querySha256: sha(q.query)});
  const want = waybackFromSnapshot(full, route, id, {format: 2, routeBytes: rb, reach: 'line3k'}).bytes;
  const HW = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|road|service|track|cycleway|path|footway|pedestrian|bridleway|steps)(_link)?$/;
  const pt = new Map(resp.elements.filter(e => e.type === 'node').map(e => [e.id, [e.lat, e.lon]]));
  const cells = {ways: resp.elements.filter(e => e.type === 'way' && HW.test(e.tags?.highway || '')).map(e => ({id: e.id, nodes: e.nodes, pts: e.nodes.map(n => pt.get(n)), tags: e.tags})),
    access: new Map(resp.elements.filter(e => e.type === 'node' && e.tags && Object.keys(e.tags).some(ACCESS_KEY)).map(e => [e.id, Object.fromEntries(Object.entries(e.tags).filter(([k]) => ACCESS_KEY(k)))])),
    t: Date.parse('2026-11-20T00:00:00Z'), complete: true, missingCells: 0, oldNodeCells: 0, meters: 3200};
  const got = waybackFromSnapshot(await loadWaybackSnapshot(route, null, 'line3k', cells), route, id, {format: 2, routeBytes: rb, reach: 'line3k'}).bytes;
  assert.equal(got.length, want.length);
  assert.equal(sha(got), sha(want));
  await assert.rejects(loadWaybackSnapshot(route, null, 'line3k', {...cells, meters: 1000}), /reichen 1000 m, nötig 3200 m/);
});
test('incomplete cells are refused with the reason', () => {
  assert.throws(() => cellAnswer({complete: false, missingCells: 2}), /2 Kartenzellen fehlen/);
  assert.throws(() => cellAnswer({complete: false, missingCells: 0, oldNodeCells: 3}), /3 Knotenzellen ohne Zugangsdaten/);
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
