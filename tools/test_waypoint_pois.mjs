// GPX waypoints as map POIs (3 Dec): a named waypoint within 300 m of the route is a POI name on the map.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRoute, waypointLandmarks } from '../js/route.js';
import { prepareLabelCandidates, NAME_KIND } from '../js/map_labels.js';
import { readFile } from '../js/preview.js';

const has = (bytes, text) => Buffer.from(bytes).includes(Buffer.from(text, 'utf8'));   // route captions: plain UTF-8
// map names of the file as the unit reads them: [name, kind bits]
const names = file => readFile(file).blocks.flat().filter(e => e.label).map(e => [e.label, e.style & 0x7000]);

test('only named waypoints with a valid position become POIs', () => {
  const marks = waypointLandmarks([
    { lat: 51, lon: 7, name: ' Water stop ' }, { lat: 51, lon: 7, name: '' }, { lat: NaN, lon: 7, name: 'Bad' }, { lat: 51, lon: 7 }]);
  assert.deepEqual(marks, [{ q: [51, 7], type: 'waypoint', name: 'Water stop' }]);
  assert.deepEqual(waypointLandmarks(undefined), []);
});

test('a waypoint POI keeps its own name, in the POI colour, in the order of the landmarks', () => {
  const F = { m: (a, b) => [a, b], g: (x, y) => [x, y] }, near = (x, y) => [Math.abs(y), 0];
  const route = { name: 'Route', cls: 6, pts: [[0, 100], [300, 100]] };
  const marks = [{ q: [600, 150], type: 'waypoint', name: 'Cafe Rad' }, { q: [100, 900], type: 'waypoint', name: 'Far away' }];
  const c = prepareLabelCandidates([route], F, near, new Set(['Route']), { landmarks: marks });
  const w = c.find(x => x.name === 'Cafe Rad');
  assert.equal(w.kind, NAME_KIND.poi);
  assert.equal(w.cls, 12);
  assert(!c.some(x => x.name === 'Far away'));   // 900 m from the route: not within 300 m
});

test('buildRoute writes a named waypoint 120 m off the route into the map; an unnamed one only as a checkpoint', () => {
  const point = ([x, y]) => [51 + y / 111320, 7 + x / (111320 * Math.cos(51 * Math.PI / 180)), 0];
  const pts = [[0, 0], [0, 400], [0, 800]].map(point);
  const lines = [{ name: 'Main', kind: 1, pts: [[0, -50], [0, 850]].map(point) }];
  const wp = point([120, 500]);
  const opt = { id: 'test', nameImage: t => new TextEncoder().encode(t), map: { blockFlags: 75 } };
  const named = buildRoute({ name: 'W', pts, wpts: [{ lat: wp[0], lon: wp[1], name: 'Brunnen am Weg' }] }, lines, opt);
  const found = names(named.file).filter(([n]) => n === 'Brunnen am Weg');   // in each map block that reaches it
  assert(found.length > 0 && found.every(([, kind]) => kind === NAME_KIND.poi), JSON.stringify(found));
  const plain = buildRoute({ name: 'W', pts, wpts: [] }, lines, opt);
  assert(!names(plain.file).some(([n]) => n === 'Brunnen am Weg'));
  const onRoute = point([0, 400]);
  const unnamed = buildRoute({ name: 'W', pts, wpts: [{ lat: onRoute[0], lon: onRoute[1], name: '' }] }, lines, opt);
  assert(has(unnamed.file, 'Checkpoint'));   // the turn caption of a waypoint on the route
});
