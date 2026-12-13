// js/wayback_coverage.js (13 Dec): the drawn-street test of Way Back applies only beyond the detail band; inside the band
// the detail map and the Way Back line are drawn. either() joins the band and the drawn lines across their seam.
import test from 'node:test';
import assert from 'node:assert/strict';
import {corridor, either} from '../js/wayback_coverage.js';
import {HANDOVER_M} from '../js/mapsec.js';

const route = [[0, 0], [5000, 0]];                       // metres
const band = corridor([route], HANDOVER_M), far = corridor([[[0, 600], [5000, 600]]], 10);   // one far line at 600 m
const drawn = either(far, band);

test('an undrawn piece inside the detail band passes; the same piece beyond the band fails', () => {
  assert.ok(drawn([1000, 50], [1000, 250]));
  assert.equal(drawn([1000, 350], [1000, 450]), false);
});

test('a piece across the band edge passes only when a drawn line continues it beyond the band', () => {
  assert.ok(either(corridor([[[1000, 290], [1000, 700]]], 10), band)([1000, 200], [1000, 500]));
  assert.equal(drawn([1000, 200], [1000, 500]), false);
});

test('a piece on the far line passes at any distance; one tests alone keeps working', () => {
  assert.ok(drawn([100, 600], [900, 601]));
  assert.ok(either(band)([10, 0], [20, 299]));
  assert.equal(either()([0, 0], [1, 1]), false);
});

test('withinMap keeps only edges inside the border and on a drawn street or in the band; it adds nothing', async () => {
  const {withinMap} = await import('../js/wayback_coverage.js');
  const nodes = [{id: 1, point: [100, 1000]}, {id: 2, point: [2500, 1000]}, {id: 3, point: [3500, 1000]}, {id: 4, point: [600, 1400]}];
  const graph = {nodes, edges: [{from: 1, to: 2}, {from: 2, to: 3}, {from: 1, to: 4}, {from: 4, to: 1}, {from: 9, to: 1}], sourceComplete: true};
  const xy = ([lat, lon]) => [lon, lat];                 // test frame: [x, y] = [point[1], point[0]]
  const inside = corridor([route], 3000), lineFar = corridor([[[1000, 100], [1000, 4000]]], 10);   // a far line at x = 1,000 m, north from the route
  const ctx = {xy, inside, drawn: either(lineFar, corridor([route], HANDOVER_M))};
  const out = withinMap(graph, ctx);
  assert.deepEqual(out.edges.map(e => e.from + '>' + e.to), ['1>2']);   // 2>3 leaves the border; 1-4 is undrawn at 600 m
  assert.equal(out.sourceComplete, true);
  assert.equal(graph.edges.length, 5, 'the input graph stays unchanged');
});
