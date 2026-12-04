// js/region.js and the region path of js/osm.js loadOSM on a small extract written here (no network): the border rule
// (the header box), the cells made once and kept, made again from a newer file, optional cells outside the file; several
// files and the cell choice among them; the route position where the route leaves the loaded area.
import assert from 'node:assert/strict';
import {pbfInfo, bytesSource} from '../js/osm_pbf.js';
import {regionCovers, regionFile} from '../js/region.js';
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

// Several region files (3 Dec). Each cell comes from one file: the file whose box holds the cell with its margin and
// has the most room around it (km); equal room: the first name. No file: null.
const files = [{name: 'Big.osm.pbf', time: 1, bbox: [51.0, 6.0, 52.0, 7.6]}, {name: 'Tight.osm.pbf', time: 2, bbox: [51.14, 6.79, 51.21, 6.89]}];
assert.equal(regionFile(files, 1023, 85).name, 'Big.osm.pbf', 'two files hold the cell: the one with more room');
assert.equal(regionFile(files.slice(1), 1023, 85).name, 'Tight.osm.pbf');
assert.equal(regionFile(files.slice(1), 1022, 85), null, 'no file holds the cell');
assert.equal(regionFile([{name: 'b', bbox: BOX}, {name: 'a', bbox: BOX}], 1023, 85).name, 'a', 'equal room: the first name');
assert.equal(regionFile([], 1023, 85), null);

// Two files that overlap, as BBBike Duesseldorf (lat 51.06..51.39) and Koeln (50.72..51.14): North holds row 1023,
// South rows 1021 and 1022. A route from south to north takes each cell from its file, with the time of that file.
const BOX_N = [51.1, 6.7, 51.3, 7.0], BOX_S = [50.95, 6.7, 51.16, 7.0], T = 1764622693;
const north = (t, name) => extract({time: t, bbox: BOX_N, nodes: [[1, 51.17, 6.82], [2, 51.18, 6.83]], ways: [[10, [1, 2], {highway: 'residential', name}]]});
const south = extract({time: T + 3600, bbox: BOX_S, nodes: [[21, 51.06, 6.82], [22, 51.12, 6.825]], ways: [[20, [21, 22], {highway: 'residential', name: 'South'}]]});
const ride = [[51.07, 6.82], [51.12, 6.825], [51.18, 6.83]];
const two = new Map(), twoStore = {get: async k => two.get(k), put: async (k, v) => { two.set(k, v); }};
const both = await nodeRegion(north(T, 'North'), south);
assert.deepEqual((await loadOSM(ride, null, twoStore, {region: both})).lines.map(l => l.name).sort(), ['North', 'South']);
assert.equal(both.converted, 3, 'three cells, each made once');
assert.equal(two.get('1023,85').t, T * 1000, 'a cell carries the time of its own file');
assert.equal(two.get('1022,85').t, (T + 3600) * 1000);
assert.equal(two.get('1021,85').t, (T + 3600) * 1000);
const newerNorth = await nodeRegion(north(T + 7200, 'North 2'), south);
assert.deepEqual((await loadOSM(ride, null, twoStore, {region: newerNorth})).lines.map(l => l.name).sort(), ['North 2', 'South']);
assert.equal(newerNorth.converted, 1, 'a newer copy of one file makes only its own cells again');
// only the south file: the route leaves it at the third point (12.3 km from the start)
await assert.rejects(loadOSM(ride, null, {get: async () => undefined, put: async () => {}}, {region: await nodeRegion(south)}),
  /the route leaves the loaded area near km 12\.3\./);

// js/street_gap.js: a route past the end of the street data (a road along lat 51.17 from 6.80 to 6.85, the track to 6.90)
const road = [{pts: [[51.17, 6.80], [51.17, 6.85]]}], east = (a, b) => [[51.17, a], [51.17, b]];
assert.deepEqual(streetGap(east(6.80, 6.85), road), {meters: 0, fromMeters: 0}, 'on the road');
assert.deepEqual(streetGap([[51.1715, 6.80], [51.1715, 6.85]], road), {meters: 0, fromMeters: 0}, '170 m beside the road (a coarse track)');
const g = streetGap(east(6.80, 6.90), road);   // 1 degree of longitude here: 69.8 km; the road ends at 3.49 km, 200 m later the gap starts
assert.ok(Math.abs(g.fromMeters - 3690) <= 120 && Math.abs(g.meters - 3290) <= 120, JSON.stringify(g));

// The page progress (4 Dec): the text names the part and the pass, and the fraction never goes back. The stats of
// each part reach loadOSM's timing (the page logs them).
const seen = [], shown = await loadOSM(track, (f, text) => seen.push([f, text]), {get: async () => undefined, put: async () => {}}, {region: await nodeRegion(bytes)});
assert.equal(seen[0][1], 'Map data: part 1/1, pass 1/3 (nodes)');
assert.ok(seen.some(([, t]) => t === 'Map data: part 1/1, pass 3/3 (far nodes)'), 'node 3 is missing: pass 3 runs');
assert.ok(seen.every(([f], i) => i === 0 || f >= seen[i - 1][0]), 'the fraction never goes back');
assert.equal(shown.timing.parts.length, 1);
assert.equal(shown.timing.parts[0].blocks, 1);
console.log('region ok');
