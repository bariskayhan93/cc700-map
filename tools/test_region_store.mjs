// The region files on the phone (js/region.js, 3 Dec): add, replace by name, remove, the page before 3 Dec (one file),
// no partial state after a failed add. The Cache API is an in-memory copy here (Node has none); the files are small
// extracts written by tools/pbf_writer.mjs.
import assert from 'node:assert/strict';
import {extract} from './pbf_writer.mjs';

const entries = new Map();                      // url -> Blob
let failPut = null;                             // a key part: put throws QuotaExceededError for it
const url = key => new URL(key, 'https://page.test/cc700/').href;
const cache = {
  async match(key) { const b = entries.get(url(key)); return b && new Response(b); },
  async put(key, res) {
    if (failPut && String(key).includes(failPut)) throw Object.assign(new Error('quota'), {name: 'QuotaExceededError'});
    entries.set(url(key), await res.blob());
  },
  async delete(key) { return entries.delete(url(key)); },
  async keys() { return [...entries.keys()].map(u => ({url: u})); },
};
globalThis.caches = {open: async () => cache};
const {regionFiles, addRegionFiles, removeRegionFile, openRegion} = await import('../js/region.js');

const BOX_N = [51.1, 6.7, 51.3, 7.0], BOX_S = [50.95, 6.7, 51.16, 7.0], T = 1764622693;
const pbf = (name, time, bbox) => new File([extract({time, bbox, nodes: [[1, 51.17, 6.82]], ways: []})], name);
const names = list => list.map(f => f.name);
const blobs = () => [...entries.keys()].filter(u => !u.endsWith('/region/meta.json')).length;

assert.deepEqual(await regionFiles(), [], 'nothing loaded');
assert.equal(await openRegion(), null);
let list = await addRegionFiles([pbf('Duesseldorf.osm.pbf', T, BOX_N)]);
assert.deepEqual(names(list), ['Duesseldorf.osm.pbf']);
assert.deepEqual([list[0].time, list[0].bbox], [T * 1000, BOX_N]);
list = await addRegionFiles([pbf('Koeln.osm.pbf', T + 60, BOX_S)]);
assert.deepEqual(names(list), ['Duesseldorf.osm.pbf', 'Koeln.osm.pbf'], 'a second file is added, the first stays');
assert.equal(blobs(), 2);
list = await addRegionFiles([pbf('Duesseldorf.osm.pbf', T + 120, BOX_N)]);
assert.deepEqual(names(list), ['Duesseldorf.osm.pbf', 'Koeln.osm.pbf'], 'the same name replaces the file');
assert.equal(list[0].time, (T + 120) * 1000);
assert.equal(blobs(), 2, 'the replaced file is deleted');
assert.deepEqual(await regionFiles(), list, 'the list is kept');

const region = await openRegion();
assert.equal(region.cellTime(1023, 85), (T + 120) * 1000, 'a cell of the north file');
assert.equal(region.cellTime(1021, 85), (T + 60) * 1000, 'a cell of the south file');
assert.equal(region.cellTime(1030, 85), null, 'a cell in no file');

// a failed add keeps the list and the stored files as they were
await assert.rejects(addRegionFiles([new File(['x'], 'route.gpx')]), /Choose a \.osm\.pbf file/);
await assert.rejects(addRegionFiles([new File([extract({nodes: [[1, 51, 7]], ways: []})], 'nobox.osm.pbf')]), /no area box/);
failPut = 'region/f/';
await assert.rejects(addRegionFiles([pbf('Bonn.osm.pbf', T, [50.6, 7.0, 50.8, 7.3])]), e => e.name === 'QuotaExceededError');
failPut = 'region/meta.json';
await assert.rejects(addRegionFiles([pbf('Bonn.osm.pbf', T, [50.6, 7.0, 50.8, 7.3])]), e => e.name === 'QuotaExceededError');
failPut = null;
assert.deepEqual(await regionFiles(), list, 'the list did not change');
assert.equal(blobs(), 2, 'no file of the failed add is left');

list = await removeRegionFile('Koeln.osm.pbf');
assert.deepEqual(names(list), ['Duesseldorf.osm.pbf']);
assert.equal(blobs(), 1, 'the removed file is deleted');
list = await removeRegionFile('Duesseldorf.osm.pbf');
assert.deepEqual(list, []);
assert.equal(entries.size, 0, 'nothing is left');

// the page before 3 Dec kept one file under region/file.osm.pbf with its meta {name, size, time, bbox}
await cache.put('region/file.osm.pbf', new Response(pbf('Old.osm.pbf', T, BOX_N)));
await cache.put('region/meta.json', new Response(JSON.stringify({name: 'Old.osm.pbf', size: 10, time: T * 1000, bbox: BOX_N})));
assert.deepEqual(names(await regionFiles()), ['Old.osm.pbf'], 'the earlier file is still loaded');
assert.equal((await openRegion()).cellTime(1023, 85), T * 1000);
list = await addRegionFiles([pbf('Koeln.osm.pbf', T, BOX_S)]);
assert.deepEqual(names(list), ['Old.osm.pbf', 'Koeln.osm.pbf'], 'a new file is added to the earlier one');
assert.ok(entries.has(url('region/file.osm.pbf')), 'the earlier file stays where it is');
await removeRegionFile('Old.osm.pbf');
assert.ok(!entries.has(url('region/file.osm.pbf')), 'the earlier file is deleted on remove');
console.log('region store ok');

// Exercise the actual converter across simulated worker lifetimes.
globalThis.self = {};
await import('../js/region_worker.js');
const reused = [];
globalThis.Worker = class {
  postMessage(data) {
    reused.push(Boolean(data.directory));
    self.postMessage = result => this.onmessage({data: structuredClone(result)});
    void self.onmessage({data: structuredClone(data)});
  }
  terminate() {}
};
const same = pbf('Neighbour.osm.pbf', T, BOX_N);
await addRegionFiles([same]);
const convert = async () => (await openRegion()).convert(['1023,85']);
assert.equal((await convert()).size, 1);
assert.equal((await convert()).size, 1);
await addRegionFiles([same]);
assert.equal((await convert()).size, 1);
assert.deepEqual(reused, [false,true,false], 'replacement discards the directory even at identical size and source time');
