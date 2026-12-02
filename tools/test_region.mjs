// js/region.js and the region path of js/osm.js loadOSM on a small extract written here (no network): the border rule
// (the header box), the cells made once and kept, made again from a newer file, optional cells outside the file.
import assert from 'node:assert/strict';
import {pbfInfo, bytesSource} from '../js/osm_pbf.js';
import {regionCovers} from '../js/region.js';
import {streetGap} from '../js/street_gap.js';
import {loadOSM} from '../js/osm.js';
import {extract} from './pbf_writer.mjs';
import {nodeRegion} from './region_node.mjs';

// Cell 1023,85: lat 51.15..51.20, lon 6.80..6.88; with the margin 51.146..51.204, 6.796..6.884.
const BOX = [51.1, 6.7, 51.3, 7.0];
assert.equal(regionCovers({bbox: BOX}, 1023, 85), true, 'box: inside');
assert.equal(regionCovers({bbox: BOX}, 1025, 85), false, 'box: the margin reaches over the north edge');
assert.equal(regionCovers({bbox: null}, 1023, 85), false, 'no box: nothing is covered');

const time = 1764622693, bytes = extract({time, bbox: BOX, nodes: [
  [1, 51.17, 6.82], [2, 51.18, 6.83], [3, 51.30, 6.83], [8, 51.16, 6.81, {highway: 'traffic_signals'}]],
  ways: [[10, [1, 2, 3], {highway: 'residential', name: 'A'}]]});
assert.deepEqual(await pbfInfo(bytesSource(bytes)), {time, bbox: BOX});

const kept = new Map(), store = {get: async k => kept.get(k), put: async (k, v) => { kept.set(k, v); }};
const track = [[51.17, 6.82], [51.18, 6.83]], region = await nodeRegion(bytes);
const a = await loadOSM(track, null, store, {region});
assert.deepEqual(a.lines.map(l => l.name), ['A']);
assert.equal(a.signals.length, 1);
assert.equal(region.converted, 1, 'one cell near the route');
assert.equal(kept.get('1023,85').t, time * 1000, 'a cell carries the data time of the file');
assert.equal(kept.get('n1023,85').t, time * 1000);
await loadOSM(track, null, store, {region});
assert.equal(region.converted, 1, 'a kept cell is not made again');
const newer = await nodeRegion(extract({time: time + 60, bbox: BOX, nodes: [[1, 51.17, 6.82], [2, 51.18, 6.83]], ways: [[10, [1, 2], {highway: 'residential', name: 'B'}]]}));
assert.deepEqual((await loadOSM(track, null, store, {region: newer})).lines.map(l => l.name), ['B'], 'a newer file makes the cell again');
assert.equal(newer.converted, 1);
// way-back cells out to 3.5 km reach row 1022, which is outside the box: optional, reported, no error
const wb = await loadOSM(track, null, store, {region: newer, waybackMeters: 3500});
assert.ok(wb.waybackCells.missingCells > 0 && !wb.waybackCells.complete);
// js/street_gap.js: a route past the end of the street data (a road along lat 51.17 from 6.80 to 6.85, the track to 6.90)
const road = [{pts: [[51.17, 6.80], [51.17, 6.85]]}], east = (a, b) => [[51.17, a], [51.17, b]];
assert.deepEqual(streetGap(east(6.80, 6.85), road), {meters: 0, fromMeters: 0}, 'on the road');
assert.deepEqual(streetGap([[51.1715, 6.80], [51.1715, 6.85]], road), {meters: 0, fromMeters: 0}, '170 m beside the road (a coarse track)');
const g = streetGap(east(6.80, 6.90), road);   // 1 degree of longitude here: 69.8 km; the road ends at 3.49 km, 200 m later the gap starts
assert.ok(Math.abs(g.fromMeters - 3690) <= 120 && Math.abs(g.meters - 3290) <= 120, JSON.stringify(g));
console.log('region ok');
