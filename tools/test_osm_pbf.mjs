// js/osm_pbf.js on a small extract written here (no network): the box rules of Overpass (a node in the box, a segment
// across it, a relation by its members), full geometry, ways kept for a relation, the center rule, the order.
import assert from 'node:assert/strict';
import {pbfRegion, bytesSource} from '../js/osm_pbf.js';
import {nodeCell, buildCell, convertCells} from '../js/osm.js';
import {extract} from './pbf_writer.mjs';

// Cell 1023,85: lat 51.15..51.20, lon 6.80..6.88; with the margin 51.146..51.204, 6.796..6.884.
const nodes = [
  [1, 51.17, 6.82], [2, 51.18, 6.83], [3, 51.30, 6.83],                      // road 10: 1-2 in the cell, 3 far (full geometry)
  [4, 51.17, 6.70], [5, 51.17, 6.95],                                         // road 11: no node in the cell, crosses it
  [6, 51.17, 7.20], [7, 51.17, 7.30],                                         // road 12: far away
  [8, 51.16, 6.81, {highway: 'traffic_signals'}], [9, 51.16, 6.85, {barrier: 'gate', access: 'no', note: 'x'}],
  [10, 51.161, 6.811], [11, 51.161, 6.812], [12, 51.162, 6.812],             // supermarket way 13
  [13, 51.19, 6.86], [14, 51.19, 6.87], [15, 51.195, 6.87],                   // outer way 14 (untagged) of forest relation 1
  [16, 51.20, 6.88, {amenity: 'drinking_water'}],                             // on the cell corner (inclusive)
  [17, 51.25, 6.82, {amenity: 'drinking_water'}],                             // outside
];
const ways = [
  [10, [1, 2, 3], {highway: 'residential', name: 'A'}], [11, [4, 5], {highway: 'primary'}], [12, [6, 7], {highway: 'primary'}],
  [13, [10, 11, 12, 10], {shop: 'supermarket', brand: 'REWE'}], [14, [13, 14, 15, 13], {}], [15, [1, 2], {highway: 'steps'}],
  [16, [1, 2], {highway: 'service', service: 'driveway'}], [17, [1, 2], {building: 'yes'}],
];
const rels = [[1, [['way', 14, 'outer']], {type: 'multipolygon', landuse: 'forest', name: 'F'}], [2, [['way', 12, 'outer']], {type: 'multipolygon', landuse: 'forest'}]];
const region = await pbfRegion(bytesSource(extract({nodes, ways, rels})), ['1023,85']);

assert.equal(region.time, 1764622693);
const map = region.mapAnswer(1023, 85), ids = els => els.map(e => e.type[0] + e.id);
assert.deepEqual(ids(map), ['w10', 'w11', 'w16', 'r1'], 'map: our tags, a node in the box or a segment across it; type then id');
assert.deepEqual(map[0].geometry, [{lat: 51.17, lon: 6.82}, {lat: 51.18, lon: 6.83}, {lat: 51.3, lon: 6.83}], 'full geometry, as Overpass out geom');
assert.deepEqual(map[0].nodes, [1, 2, 3]);
assert.deepEqual(map[3].members, [{type: 'way', ref: 14, role: 'outer', geometry: [{lat: 51.19, lon: 6.86}, {lat: 51.19, lon: 6.87}, {lat: 51.195, lon: 6.87}, {lat: 51.19, lon: 6.86}]}], 'an untagged member way keeps its geometry');
const nn = region.nodesAnswer(1023, 85);
assert.deepEqual(ids(nn), ['n8', 'n9', 'n16', 'w13', 'w15'], 'nodes: tagged nodes in the box (corner inclusive), POI ways (out center), then steps');
assert.deepEqual(nn[3].center, {lat: 51.1615, lon: 6.8115});
assert.deepEqual(nn[1].tags, {barrier: 'gate', access: 'no', note: 'x'});
// js/osm.js makes the cells of it as from Overpass
const cell = nodeCell(nn);
assert.deepEqual(cell.lm.map(x => x[3] + ' ' + x[4]), ['water ', 'supermarket REWE']);
assert.deepEqual(cell.acc, [[9, {barrier: 'gate', access: 'no'}]]);
assert.deepEqual(cell.steps.map(s => s.id), [15]);
const built = buildCell(map, 1023, 85);
assert.deepEqual(built.lines.map(l => [l[0], l[2]]), [[10, 'A']], 'buildCell: a line needs a point in the cell (way 11 only crosses it); the driveway is hidden');
assert.ok(built.green.length >= 1, 'the forest relation is a green area');

// Progress (4 Dec): the pass names follow the passes, the fraction stays in 0..1 and never goes back, and it ends at 1.
// Two node blocks: way 20 refs node 99, which only the second block holds, so pass 3 reads that block alone.
const two = Uint8Array.from([...extract({nodes: [[1, 51.17, 6.82], [2, 51.18, 6.83]], ways: [[20, [1, 2, 99], {highway: 'residential'}]], rels: []}),
  ...extract({nodes: [[99, 51.30, 6.83]], ways: [], rels: []})]);
const seen = [];
const split = await pbfRegion(bytesSource(two), ['1023,85'], {onProgress: (f, text) => seen.push([f, text])});
assert.deepEqual(seen.map(([, t]) => t), ['pass 1/3 (nodes)', 'pass 1/3 (nodes)', 'pass 1/3 (nodes)', 'pass 2/3 (ways)', 'pass 2/3 (ways)', 'pass 3/3 (far nodes)', 'pass 3/3 (far nodes)']);
assert.ok(seen.every(([f], i) => f >= 0 && f <= 1 && (i === 0 || f >= seen[i - 1][0])), 'the fraction stays in 0..1 and never goes back');
assert.equal(seen.at(-1)[0], 1);
assert.equal(split.mapAnswer(1023, 85).find(e => e.id === 20)?.geometry.length, 3, 'way 20 has its node 99 from the second block');
assert.equal(split.stats.blocks, 2);
assert.equal(split.stats.passMs.length, 3);
// No missing node: pass 3 reads nothing, and the bar still ends at 1.
const whole = [];
await pbfRegion(bytesSource(extract({nodes: [[1, 51.17, 6.82], [2, 51.18, 6.83]], ways: [[10, [1, 2], {highway: 'residential'}]]})), ['1023,85'], {onProgress: (f, text) => whole.push([f, text])});
assert.deepEqual(whole.at(-1), [1, 'pass 3/3 (far nodes)']);
// convertCells adds the part number to the text.
const labels = [];
await convertCells(bytesSource(two), ['1023,85'], {onCell: () => {}, onProgress: (f, text) => labels.push(text)});
assert.equal(labels[0], 'part 1/1, pass 1/3 (nodes)');
assert.equal(labels.at(-1), 'part 1/1, pass 3/3 (far nodes)');
console.log('osm_pbf ok');

// Cross a four-block batch boundary with distinct tag dictionaries and 64-bit ids.
const multi = Uint8Array.from(Array.from({length: 5}, (_, i) => [...extract({
  nodes: [[2 ** 33 + i, 51.17, 6.82, {barrier: 'gate', name: 'Tor ' + i}]], ways: [],
})]).flat());
const gates = await pbfRegion(bytesSource(multi), ['1023,85']);
assert.deepEqual(gates.nodesAnswer(1023, 85).map(n => [n.id, n.tags.name]),
  [0, 1, 2, 3, 4].map(i => [2 ** 33 + i, 'Tor ' + i]));

// A directory can cross worker boundaries. The skipped block is still available
// for far geometry, and changing the requested cell must use its own bounds.
const indexed = bytesSource(two);
const first = await pbfRegion(indexed, ['1023,85']);
const again = bytesSource(two);
again.directory = structuredClone(indexed.directory);
const warm = await pbfRegion(again, ['1023,85']);
assert.equal(warm.stats.scanned, 1);
assert.deepEqual(warm.mapAnswer(1023,85), first.mapAnswer(1023,85));
assert.equal(warm.time, first.time);
const moved = await pbfRegion(again, ['1026,85']);
assert.equal(moved.stats.nearNodes, 1);
assert.deepEqual(moved.mapAnswer(1026,85), (await pbfRegion(bytesSource(two), ['1026,85'])).mapAnswer(1026,85));
again.directory.size++;
assert.equal((await pbfRegion(again, ['1023,85'])).stats.scanned, 2);

// Relations can live in a distant block and reference a nearby untagged way.
const distant = bytesSource(Uint8Array.from([
  ...extract({nodes, ways}), ...extract({nodes:[[200,53,8]], ways:[], rels}),
]));
await pbfRegion(distant, ['1060,100']);
const local = await pbfRegion(distant, ['1023,85']);
assert.deepEqual(local.mapAnswer(1023,85), map);
assert.deepEqual(local.nodesAnswer(1023,85), nn);
