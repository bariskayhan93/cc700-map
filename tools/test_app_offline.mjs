import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {buildRoute} from '../js/route.js';
import {readFile} from '../js/preview.js';
import {loadOSM} from '../js/osm.js';
import {parse} from '../js/pb.js';
let requests=0;
globalThis.fetch=async()=>{requests++;throw Error('network disabled by audit')};
Object.defineProperty(globalThis.navigator,'onLine',{value:false,configurable:true});
const track=[[0.025,0.04],[0.026,0.041]];
const empty=()=>({v:7,t:Date.now(),lines:[],areas:[],water:[],rails:[]});
// 2 Dec: map cells come from the region file on the phone (js/region.js), never from the network.
for(const [label,cell] of [['fresh',empty()],['stale',{...empty(),t:0,v:1}]]){
 requests=0;
 await loadOSM(track,null,{get:async k=>k.startsWith('n')?{t:Date.now(),sig:[],stop:[]}:cell,put:async()=>{throw Error('unexpected write')}},{region:null});
 assert.equal(requests,0);console.log('PASS no region file: '+label+' cached cells retained');
}
requests=0;
await assert.rejects(loadOSM(track,null,{get:async()=>undefined,put:async()=>{throw Error('unexpected write')}},{region:null}),/Map data not loaded: no map data on this phone/);
assert.equal(requests,0);console.log('PASS missing mandatory cell without a region file rejects, no network');
await assert.rejects(loadOSM(track,null,{get:async()=>undefined,put:async()=>{throw Error('unexpected write')}},{region:{time:1,covers:()=>false,convert:async()=>{throw Error('not called')}}}),/leaves the loaded area/);
console.log('PASS missing mandatory cell outside the region file rejects before conversion');
requests=0;
await loadOSM(track,null,{get:async k=>k.startsWith('n')?undefined:empty(),put:async()=>{throw Error('unexpected write')}},{region:null});
assert.equal(requests,0);console.log('PASS missing optional nodes without a region file');
Object.defineProperty(globalThis.navigator,'onLine',{value:false,configurable:true});
{
 const r=buildRoute({name:'Synthetic 70km',pts:[[0,0,0],[0.63,0,0]]},[],{id:'synthetic',speedKmh:18,nameImage:()=>new Uint8Array(42)});
 const model=readFile(r.file);assert.equal(model.secs.length,r.sections.length);assert.equal(model.blocks.length,r.sections.length);
 assert(model.secs.every(s=>s.length<=50));assert(r.file.length<4_000_000);
 let offset=128,geoRecords=0;
 while(offset+4<r.file.length){const n=new DataView(r.file.buffer).getUint32(offset,true);if(!n||n>16000||offset+4+n>r.file.length)break;
 const fields=parse(r.file.subarray(offset+4,offset+4+n));const info=fields.find(([f])=>f===1)?.[2];assert(info);assert(parse(info).some(([f])=>f===8));geoRecords++;offset+=4+n;}
 assert.equal(geoRecords,r.sections.length);
 console.log('PASS synthetic 70km: '+r.sections.length+' records; '+r.file.length+' bytes; max '+Math.max(...model.secs.map(s=>s.length))+' points; every record geohash-indexed');
}
// cc27 is the only target (30 Nov): no firmware or preview style choice; the page writes scheme D with the block
// switches (source check).
{
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const cc27 = readFileSync(new URL('../js/cc27_file.js', import.meta.url), 'utf8');
  for (const id of ['fw', 'previewStyle', 'optOrig', 'ground']) assert.doesNotMatch(html, new RegExp(`id="${id}"`));
  assert.match(html, /<select id="waybackReach"[^>]*><option value="line1k" selected>1 km<\/option><option value="line2k">2 km<\/option><option value="line3k">3 km<\/option><\/select>/);
  for (const id of ['wayback', 'ownLines', 'testText', 'elevation']) assert.match(html, new RegExp(`<input id="${id}" type="checkbox">`));   // cc29: the corner chart is back
  assert.doesNotMatch(html, /id="arrows"/);   // the turn-arrow layer is removed (18 Nov)
  assert.match(app, /\$\(k\)\.checked = true;   \/\/ default on/);
  assert.match(app, /launchQueue\.setConsumer/);   // a .gpx opened with the installed app
  assert.match(app, /blockFlags: cc27Flags\(sw\)/);
  assert.match(app, /cc27Sections\(ho \? \(\) => plain\(\)\.file : r\.file, \{ wayback: \$\('wayback'\)\.checked, elevation: sw\.elevation, reach: \$\('waybackReach'\)\.value, farRouteFile: ho\?\.file,\s+cells: waybackCells,/);
  assert.match(app, /waybackMeters: wbMeters/);   // 30 Nov: the way-back street data from the map cells of the reach
  assert.match(app, /if \(!c\.report\.handover\) \{ r = plain\(\); model = r\.model; \}/, 'WP 6: the handover route only with a far map');
  assert.doesNotMatch(app, /addWayback/);           // only cc27 writes way-back data (cc26 formats are gone)
  assert.match(cc27, /addWayback\(geo, \{reach: r, cells\}\)/);
  assert.match(app, /'No far map: ' \+ c\.report\.farReason/);   // review finding 4: the warning says why (far map, 23 Nov)
  assert.match(app, /checkWayback\(file\)/);   // the identity is checked before the file is sent (owner ruling, 18 Nov)
  console.log('PASS page builds for cc27 only, way-back on by default');
}
// cc27 Task 12: the cc27 file has the two retained sections and the switches in every map block (synthetic street grid).
{
  const {cc27Flags, cc27Sections} = await import('../js/cc27_file.js');
  const {readSections, routePart, embedSections} = await import('../js/wayback_embed.js');
  const {readRouteElevations} = await import('../js/native_route.js');
  const {elevationSection} = await import('../js/elevation_section.js');
  const {SC} = await import('../js/pb.js');
  const K = Math.cos(51 * Math.PI / 180), pt = (x, y) => [51 + y / 111320, 7 + x / (111320 * K)], nodeId = (i, j) => 1000 + i * 11 + j + 1;
  const els = [];
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) { const [lat, lon] = pt(i * 100, j * 100); els.push({type: 'node', id: nodeId(i, j), lat, lon}); }
  for (let k = 0; k <= 10; k++) {
    els.push({type: 'way', id: 100 + k, nodes: Array.from({length: 11}, (_, i) => nodeId(i, k)), tags: {highway: 'residential'}});
    els.push({type: 'way', id: 200 + k, nodes: Array.from({length: 11}, (_, j) => nodeId(k, j)), tags: {highway: 'residential'}});
  }
  const cells = (await import('./wayback_fixture.mjs')).cellsOf({osm3s: {timestamp_osm_base: '2026-11-01T00:00:00Z'}, elements: els});
  const gpx = {name: 'cc27', pts: Array.from({length: 11}, (_, i) => [...pt(i * 100, 0), 50 + i])};
  const build = flags => buildRoute(gpx, [], {id: '11120000', nameImage: () => new Uint8Array(42), speedKmh: 18, map: {blockFlags: flags}}).file;
  const flagsOf = file => readFile(file).blocks.map(b => { const e = b.at(-1); return e.style === 15 && !e.points.length && Math.round(e.center[0] / SC) === 0x7F434346 ? Math.round(e.center[1] / SC) : -1; });
  const all = cc27Flags();
  assert.equal(all, 75);   // 23 Nov: F_OWN | F_TEXT | F_AA | F_PROJ (own projection on page routes)
  const plain = build(all);
  const c = await cc27Sections(plain, {cells, reach: 'line3k'});
  assert.deepEqual(c.sections, [1, 4, 3]);   // far map (23 Nov) replaces grey 2; the corner chart section stays in every case
  const retained = readSections(c.file).map(({type, offset, size}) => ({type, bytes: c.file.slice(offset, offset + size)}));
  assert.deepEqual(retained.map(s => s.type), [1, 4, 3]);
  const legacy = embedSections(plain, retained);
  assert.deepEqual(routePart(c.file), routePart(legacy));
  assert.deepEqual(routePart(c.file), plain);
  const native = readRouteElevations(c.file);
  assert.deepEqual(native, readRouteElevations(legacy));
  assert(native.some(point => point.elevation === 55));
  assert(c.report.reach && !c.report.waybackError, JSON.stringify(c.report));
  assert(flagsOf(c.file).length > 0 && flagsOf(c.file).every(f => f === 75));
  const noOwn = cc27Flags({ownLines: false});
  assert.equal(noOwn, 2);
  assert(flagsOf(build(noOwn)).every(f => f === 2));
  assert.equal(cc27Flags({testText: false}), 73);
  const flat = await cc27Sections(plain, {cells: {complete: false, missingCells: 2}, reach: 'line2k'});
  assert.deepEqual(flat.sections, [3]);   // no way-back without the cells, but the chart section stays
  assert.notEqual(flat.file.length, plain.length);
  assert.match(flat.report.waybackError, /map cells/);
  // WP 6: the handover route file (no detail fills, near part only) goes in only together with a far map
  // its own id: without streets the handover map equals the plain map, and the header time alone (1 s) does not tell them
  // apart (30 Nov: the retired Overpass loop waited 5 s offline, which hid this)
  const ho = buildRoute(gpx, [], {id: '11120001', nameImage: () => new Uint8Array(42), speedKmh: 18, map: {blockFlags: all, handover: true}}).file;
  assert.notDeepEqual(ho.subarray(4), plain.subarray(4));
  const paired = await cc27Sections(plain, {cells, reach: 'line3k', farRouteFile: ho});
  assert.deepEqual(paired.sections, [1, 4, 3]);
  assert.deepEqual(routePart(paired.file), ho, 'with a far map: the handover detail map');
  assert.equal(paired.report.handover, true);
  assert.equal(readFile(paired.file).far?.cells.length, paired.report.farCells, 'the preview reads the far map (section 4) to draw it as the unit');
  assert.equal(readFile(ho).far, null, 'a route without section 4: no far map in the preview');
  const {checkWayback} = await import('../js/wayback.js');
  assert.equal((await checkWayback(paired.file)).status, 'ok', 'the way-back id belongs to the handover route part');
  assert.equal((await checkWayback(c.file)).status, 'ok');
  const noFar = await cc27Sections(plain, {cells: {complete: false, missingCells: 2}, reach: 'line2k', farRouteFile: ho});
  assert.deepEqual(routePart(noFar.file), plain, 'no far map: today\'s detail map with its fills');
  assert.equal(noFar.report.handover, false);
  // 2 Dec: the plain file made on demand: not made with a far map, made for the fallback; the same bytes
  let made = 0; const lazy = () => { made++; return plain; };
  assert.deepEqual((await cc27Sections(lazy, {cells, reach: 'line3k', farRouteFile: ho})).file, paired.file); assert.equal(made, 0, 'a far map: no plain file');
  assert.deepEqual((await cc27Sections(lazy, {cells: {complete: false, missingCells: 2}, reach: 'line2k', farRouteFile: ho})).file, noFar.file); assert.equal(made, 1, 'no far map: the plain file once');
  console.log('PASS retained sections, native elevation, block switches and plain-route fallback');
}
// Review finding 2: at the file guard the page drops the far map first, then steps the reach down. A 3 km street grid (31 x 31 crossings, 100 m) around a 1 km route along its bottom row.
{
  const {cc27Sections} = await import('../js/cc27_file.js');
  const {readSections, embedSections} = await import('../js/wayback_embed.js');
  const K = Math.cos(51 * Math.PI / 180), pt = (x, y) => [51 + y / 111320, 7 + x / (111320 * K)], N = 31, nodeId = (i, j) => 1000 + i * N + j + 1;
  const els = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const [lat, lon] = pt(i * 100 - 1000, j * 100); els.push({type: 'node', id: nodeId(i, j), lat, lon}); }
  for (let k = 0; k < N; k++) {
    els.push({type: 'way', id: 100 + k, nodes: Array.from({length: N}, (_, i) => nodeId(i, k)), tags: {highway: 'residential'}});
    els.push({type: 'way', id: 200 + k, nodes: Array.from({length: N}, (_, j) => nodeId(k, j)), tags: {highway: 'residential'}});
  }
  const cells = (await import('./wayback_fixture.mjs')).cellsOf({osm3s: {timestamp_osm_base: '2026-11-01T00:00:00Z'}, elements: els});
  const gpx = {name: 'guard', pts: Array.from({length: 11}, (_, i) => [...pt(i * 100, 0), 50 + i])};
  const plain = buildRoute(gpx, [], {id: '11120000', nameImage: () => new Uint8Array(42), speedKmh: 18, map: {blockFlags: 11}}).file;
  const full = await cc27Sections(plain, {cells, reach: 'line3k', elevation: false});
  assert.deepEqual(full.sections, [1, 4]);
  const sec = t => { const s = readSections(full.file).find(x => x.type === t); return full.file.slice(s.offset, s.offset + s.size); };
  const noGreySize = embedSections(plain, [{type: 1, bytes: sec(1)}]).length;
  assert(noGreySize < full.file.length && plain.length < noGreySize);
  const noGrey = await cc27Sections(plain, {cells, reach: 'line3k', fileLimit: noGreySize, elevation: false});
  assert.deepEqual([noGrey.sections, noGrey.report.reach], [[1], 'line3k']);
  assert.match(noGrey.report.farReason, /file over/);
  const smaller = await cc27Sections(plain, {cells, reach: 'line3k', fileLimit: noGreySize - 1, elevation: false});
  assert(smaller.file.length <= noGreySize - 1, JSON.stringify(smaller.sections));
  assert(smaller.sections[0] !== 1 || ['line2k', 'line1k'].includes(smaller.report.reach), smaller.report.reach);
  const onlyNative = await cc27Sections(plain, {cells, reach: 'line3k', fileLimit: plain.length, elevation: false});
  assert.deepEqual(onlyNative.sections, []);
  assert.match(onlyNative.report.waybackError, /file over/);
  await assert.rejects(cc27Sections(plain, {cells, reach: 'line3k', fileLimit: plain.length - 1, elevation: false}), /too large/);
  const {elevationSection} = await import('../js/elevation_section.js');   // cc29: the chart section is the floor
  const elevFloor = embedSections(plain, [{type: 3, bytes: elevationSection(plain)}]).length;
  const withElev = await cc27Sections(plain, {cells, reach: 'line3k', fileLimit: elevFloor});
  assert.deepEqual(withElev.sections, [3]);
  assert.match(withElev.report.waybackError, /file over/);
  await assert.rejects(cc27Sections(plain, {cells, reach: 'line3k', fileLimit: elevFloor - 1}), /too large/);
  console.log('PASS at the file guard the far map goes first, then the reach steps down before the plain-route fallback');
}
