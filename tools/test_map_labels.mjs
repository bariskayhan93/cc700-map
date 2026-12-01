import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {labelName, labelBox, placeLabels, prepareLabelCandidates, labelsForBlock, mergeShops, shopBrand, nameClear, NAME_KIND, NAME_COLOUR, nameKind} from '../js/map_labels.js';
const F={m:(a,b)=>[a,b],g:(x,y)=>[x,y]};
const line=(name,x,y,cls=6)=>({name,cls,pts:[[x,y],[x+300,y]]});
const near=(x,y)=>[Math.abs(y),0];
test('ASCII payload and rendered name are the same bounded text',()=>{
 assert.equal(labelName('Äußere Straße'),'Aeussere Str.');
 assert.equal(labelName('🛞'), '');
 assert.equal(labelName('x'.repeat(40)).length,23);
});
test('side labels keep their anchor until fully outside, with HUD and vertical exclusions',()=>{
 assert.deepEqual(labelBox('Road',120,80),[106,73,135,87]);
 assert.deepEqual(labelBox('Road',10,80),[-4,73,25,87]);
 assert.deepEqual(labelBox('Road',245,80),[231,73,260,87]);
 for (const x of [-15,254]) assert.equal(labelBox('Road',x,80),null);
 assert.equal(labelBox('Road',120,4),null);
 assert.equal(labelBox('Road',40,180),null);
 assert(labelBox('Road',180,180));
});
test('the box is the exact width of the 12 px name font',()=>{
 assert.deepEqual(labelBox('ill.',120,80),[112,73,128,87]);   // 3 px for each of the 4 characters, and 4 px
 assert.deepEqual(labelBox('mmmm',120,80),[100,73,140,87]);   // 9 px for each
 assert.deepEqual(labelBox('A',120,80),[115,73,125,87]);      // 6 px, and 4 px
 assert.deepEqual(labelBox('mm',120,80),[109,73,131,87]);     // 9 px each, and 4 px
 assert.deepEqual(labelBox('iiiiiiiiii',210,80),[193,73,227,87]);   // 34 px: fits; 74 px at 7 px per character would not
 assert.deepEqual(labelBox('MMMMMMMM',210,80),[176,73,244,87]);
 assert.equal(labelBox('',120,80),null);
 assert.deepEqual(labelBox('A\tB',120,80),labelBox('AÖB',120,80));
 assert.equal(labelBox('Öl',120,80)[2]-labelBox('Öl',120,80)[0],13);   // outside ASCII: 6 px for "Ö", then 3 px, and 4 px
});
test('collision includes halo margin and is bounded to 24 accepted labels',()=>{
 const make=(label,x,y)=>({label,points:[[x,y]]});
 const a=make('Road',120,80),b=make('Other',135,80),c=make('Above',120,50);
 assert.deepEqual(placeLabels([a,b,c]).map(x=>x.label),['Road','Above']);
 const many=[];for(let y=20;y<230;y+=25)for(let x=120;x<230;x+=30)many.push(make('x',x,y));
 assert.equal(placeLabels(many).length,24);
 assert.equal(placeLabels([make('m'.repeat(35),120,80)]).length,0);   // 319 px: wider than the canvas
});
test('label priorities and anchors are independent of input ordering and block clipping',()=>{
 const roads=[line('Zulu',0,100),line('Alpha',0,400),line('Route',500,100)];
 const a=prepareLabelCandidates(roads,F,near,new Set(['Route']));
 const b=prepareLabelCandidates([...roads].reverse(),F,near,new Set(['Route']));
 assert.deepEqual(a,b);
 assert.equal(a[0].name,'Route');
 const left=labelsForBlock(a,(x,y)=>[Math.hypot(x-100,y-100),0]);
 const right=labelsForBlock(a,(x,y)=>[Math.hypot(x-200,y-100),0]);
 for(const l of left.filter(l=>right.some(r=>r.id===l.id)))assert.deepEqual(l,right.find(r=>r.id===l.id));
});
test('names without printable glyphs and malformed geometry do not consume label slots',()=>{
 const rows=prepareLabelCandidates([line('🛞',0,100),{name:'bad',cls:6,pts:[[NaN,0],[3,4]]},line('Valid',0,100)],F,near);
 assert(rows.length>0);assert(rows.every(r=>r.name==='Valid'));
 assert(rows.length<=12);
});
test('closed road anchors remain identical when source direction reverses',()=>{
 const ring={name:'Ring',cls:6,pts:[[0,100],[100,100],[100,200],[0,200],[0,100]]};
 assert.deepEqual(prepareLabelCandidates([ring],F,near),prepareLabelCandidates([{...ring,pts:[...ring.pts].reverse()}],F,near));
});

// ---- cc27 Task 11: name positions away from the route and the junctions, and three landmark types ----
import {landmarkName} from '../js/map_labels.js';
const at = (name, pts, cls = 6) => ({name, cls, pts});
test('a route street name comes before a landmark, and a landmark before a side street', () => {
  const roads = [at('Side', [[1600, 200], [2000, 200]], 5), at('Route', [[0, 100], [400, 100]], 7), at('Cross', [[1200, -200], [1200, 250]], 7)];
  const marks = [{q: [600, 150], type: 'church', name: ''}];
  const c = prepareLabelCandidates(roads, F, near, new Set(['Route']), { landmarks: marks });
  assert.deepEqual(c.map(x => x.name), ['Route', 'Cross', 'Kirche', 'Side']);   // Cross crosses the route
  assert.deepEqual(c.find(x => x.name === 'Kirche').q, [600, 150]);
  assert.equal(c.find(x => x.name === 'Kirche').cls, 12);
});
test('a name is nameClear from the route line (its own size) and 20 m from each junction', () => {
  // A street crosses the route (y = 0) at x = 100 and meets another street at (100, 150).
  const roads = [at('Long', [[100, -200], [100, 0], [100, 150], [100, 300]]), at('Other', [[100, 150], [-200, 150]])];
  const c = prepareLabelCandidates(roads, F, near);
  const long = c.find(x => x.name === 'Long'), other = c.find(x => x.name === 'Other');
  assert(Math.abs(long.q[1]) >= nameClear('Long') && Math.hypot(long.q[0] - 100, long.q[1] - 150) >= 20, String(long.q));
  assert.equal(nameClear('Long'), 68);
  assert.deepEqual(long.q, [100, -135]);                         // the middle of the longest straight stretch, -200..-70 (10 m steps, nameClear 68 m)
  assert(Math.hypot(other.q[0] - 100, other.q[1] - 150) >= 20);
  // A street that is within its nameClear of the route over its whole length gets no position.
  assert.equal(prepareLabelCandidates([at('Close', [[0, 10], [300, 10]])], F, near).length, 0);
});
test('a block with 14 candidates keeps 14 names and at most 384 B', () => {
  const roads = Array.from({length: 14}, (_, i) => at('Strasse Nummer ' + String(i).padStart(8, '0'), [[i * 250, 40], [i * 250, 290]]));
  const all = prepareLabelCandidates(roads, F, near), block = labelsForBlock(all, () => [0, 0]);
  assert.equal(all.length, 14);
  assert.equal(block.length, 14);
  assert(block.reduce((s, l) => s + Math.ceil((labelName(l.name).length + 1) / 8) * 8, 0) <= 384);
});
test('adjacent supermarkets and the route street survive generation together', () => {
  const landmarks = ['Penny', 'Netto'].map((name, i) => ({name, type:'supermarket', q:[150+i*20, 95]}));
  const candidates = prepareLabelCandidates([line('Route',0,100)], F, near, new Set(['Route']), {landmarks});
  assert.deepEqual(labelsForBlock(candidates,near).map(c => c.name).sort(), ['Netto','Penny','Route']);
});

test('a supermarket without a name gets "Supermarkt"; a 30-byte name is cut on a character boundary', () => {
  assert.equal(landmarkName('supermarket', ''), 'Supermarkt');
  assert.equal(landmarkName('water'), 'Trinkwasser');
  assert.equal(landmarkName('church', undefined), 'Kirche');
  const long = 'Evangelische Kirche Sankt Jürgen';        // 33 B in UTF-8, the ü near the cut
  const cut = landmarkName('church', long), bytes = new TextEncoder().encode(cut);
  assert(bytes.length <= 23 && bytes.length >= 20, cut);
  assert.equal(new TextDecoder('utf-8', {fatal: true}).decode(bytes), cut);
  assert.match(cut, /^[\x20-\x7e]+$/);
  const marks = [{q: [100, 100], type: 'supermarket', name: ''}, {q: [100, 900], type: 'water', name: 'Brunnen'}];
  assert.deepEqual(prepareLabelCandidates([], F, near, new Set(), { landmarks: marks }).map(x => x.name), ['Supermarkt']);   // 900 m: not within 300 m
});

// ---- longest-segment anchor, 120 m spacing, 40 names per block ----
import {MAP_BUDGET} from '../js/map_budget.js';
const G = {m: (lat, lon) => [lon * 111320 * Math.cos(51 * Math.PI / 180), lat * 111320]};
test('the name sits in the middle of the longest straight segment', () => {
  const pts = [[51, 7], [51, 7.0001], [51, 7.004], [51.0001, 7.0041]];     // the 2nd segment is 273 m long
  const [c] = prepareLabelCandidates([{name: 'Ringweg', cls: 6, pts}], G, () => [100, 0]);
  const mid = [51, 7.00205];                                                // middle of the 2nd segment
  const metres = Math.hypot((c.q[1] - mid[1]) * 111320 * Math.cos(51 * Math.PI / 180), (c.q[0] - mid[0]) * 111320);
  assert(metres < 2, `${c.q} is ${metres.toFixed(1)} m from the middle of the 2nd segment`);   // 10 m sampling
});
test('a one-segment street shorter than 20 m still gets a name', () => {
  assert.equal(prepareLabelCandidates([{name: 'Kurz', cls: 6, pts: [[51, 7], [51, 7.000215]]}], G, () => [100, 0]).length, 1);   // 15 m
});
test('names of different streets stay 120 m apart: 130 m keeps both, 110 m keeps the first', () => {
  const street = (name, y) => ({name, cls: 6, pts: [[0, y], [300, y]]});  // identity projection: name at x = 150
  const kept = y => prepareLabelCandidates([street('Alpha', 100), street('Beta', y)], F, near).map(c => c.name);
  assert.deepEqual(kept(230), ['Alpha', 'Beta']);
  assert.deepEqual(kept(210), ['Alpha']);
});
test('a block keeps up to 40 names', () => {
  const roads = Array.from({length: 50}, (_, i) => ({name: 'Weg ' + i, cls: 6, pts: [[i * 250, 40], [i * 250, 290]]}));
  const all = prepareLabelCandidates(roads, F, near);
  assert.equal(all.length, 50);
  assert.equal(labelsForBlock(all, () => [0, 0]).length, 40);
});
test('a block keeps its names inside the label byte budget (MAP_BUDGET.labelBytes, 384 B)', () => {
  const roads = Array.from({length: 40}, (_, i) => ({name: 'Strasse Nummer ' + String(i).padStart(8, '0'), cls: 6, pts: [[i * 250, 40], [i * 250, 290]]}));
  const block = labelsForBlock(prepareLabelCandidates(roads, F, near), () => [0, 0]);   // 24 B each: 384 / 24 = 16
  assert.equal(block.length, 16);
  assert(block.reduce((s, l) => s + Math.ceil((labelName(l.name).length + 1) / 8) * 8, 0) <= MAP_BUDGET.labelBytes);
});

// ---- names of water, green areas and POIs (28 Nov): kinds, colours, anchors and the order of a block ----
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
test('the kind bits and colours match the firmware (map.c name_rgb)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'firmware/mapdraw/map.c'), 'utf8');
  const bits = { water: /#define F_WATER (0x[0-9a-f]+)u/, green: /#define F_GREEN (0x[0-9a-f]+)u/, poi: /#define F_POI +(0x[0-9a-f]+)u/ };
  for (const [k, re] of Object.entries(bits)) { const m = re.exec(src); assert(m, 'F_' + k.toUpperCase() + ' in map.c'); assert.equal(NAME_KIND[k], parseInt(m[1], 16)); }
  const rgb = /return style & F_WATER \? (0x[0-9a-f]+)u? ?: style & F_GREEN \? (0x[0-9a-f]+)u? ?: style & F_POI \? (0x[0-9a-f]+)u? ?: OPS\[23\]\.rgb;/.exec(src);
  assert(rgb, 'name_rgb colours in map.c');
  const street = /\[23\] = \{ K_TEXT, 0, 0, 0, (0x[0-9a-f]+) \}/.exec(src);
  assert(street, 'OPS[23], the street name colour');
  const want = [street[1], rgb[1], rgb[2], rgb[3]].map(v => parseInt(v, 16));   // NAME_COLOUR: street, water, green, POI
  assert.deepEqual(NAME_COLOUR.map(c => parseInt(c.slice(1), 16)), want);
});
test('the colour index of a label style is its kind', () => {
  assert.equal(nameKind(NAME_KIND.street), 0);
  assert.equal(nameKind(12 | (2 << 4) | NAME_KIND.water), 1);
  assert.equal(nameKind(12 | NAME_KIND.green), 2);
  assert.equal(nameKind(12 | NAME_KIND.poi), 3);
  assert.equal(nameKind(12 | (5 << 4)), 0);                       // a street with level bits
  assert.equal(NAME_COLOUR[nameKind(NAME_KIND.water)], '#1f6fd0');
});
test('landmark names: landmarks keep their OSM name, conveniences show the type word', () => {
  assert.equal(landmarkName('church', 'St. Paul'), 'St. Paul');
  assert.equal(landmarkName('water', ''), 'Trinkwasser');
  assert.equal(landmarkName('supermarket', undefined), 'Supermarkt');
  assert.equal(landmarkName('pharmacy', 'Markt'), 'Apotheke');   // the OSM name of a convenience is not shown
  assert.equal(landmarkName('bakery', ''), 'Baeckerei');
  assert.equal(landmarkName('wc', ''), 'WC');
  assert.equal(landmarkName('view', ''), 'Aussicht');
  assert.equal(landmarkName('unknown', ''), '');
});
const ring = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const area = (name, cls, kind, ...rings) => ({ m: rings, box: [Math.min(...rings[0].map(p => p[0])), Math.min(...rings[0].map(p => p[1])), Math.max(...rings[0].map(p => p[0])), Math.max(...rings[0].map(p => p[1]))], name, cls, kind });
const centre = (x, y) => [Math.hypot(x - 1100, y - 1100), 0];    // the route is at (1100, 1100) in metres
test('a green area gets its name inside the area, away from the edge and out of the hole', () => {
  const wood = area('Stadtwald', 2, NAME_KIND.green, ring(1000, 1000, 200, 200), ring(1080, 1080, 60, 60));
  const [c] = prepareLabelCandidates([], F, centre, new Set(), { areas: [wood], rbox: [1100, 1100, 1100, 1100] });
  assert.equal(c.name, 'Stadtwald');
  assert.equal(c.kind, NAME_KIND.green);
  const [x, y] = c.m;
  assert(x > 1000 && x < 1200 && y > 1000 && y < 1200, 'inside the outer ring');
  assert(!(x > 1080 && x < 1140 && y > 1080 && y < 1140), 'not in the hole');
  assert(Math.min(x - 1000, 1200 - x, y - 1000, 1200 - y) >= 20, 'at least 20 px of room to the edge');
  assert(Math.abs(c.d - Math.hypot(x - 1100, y - 1100)) < 1, 'the distance is to the route');
  assert(c.d >= nameClear('Stadtwald'), 'clear of the route line');
  // a pond of 30 m has no point with 20 m of room: no name
  assert.equal(prepareLabelCandidates([], F, centre, new Set(), { areas: [area('Teich', 3, NAME_KIND.water, ring(1085, 1085, 30, 30))], rbox: [1100, 1100, 1100, 1100] }).length, 0);
});
test('a named water area comes before a green area and a named water line, all before other streets', () => {
  const lake = area('Stadtsee', 3, NAME_KIND.water, ring(1000, 1000, 200, 200));
  const wood = area('Stadtwald', 2, NAME_KIND.green, ring(1500, 1500, 200, 200));
  const river = { name: 'Fluss', cls: 4, pts: [[0, 60], [150, 61], [300, 60]] };   // may bend
  const main = line('Hauptstr.', 40, 400, 5), side = line('Seestr.', 40, 180, 6), weg = { name: 'Wanderweg', cls: 8, pts: [[0, 900], [150, 940], [300, 900]] };
  const c = prepareLabelCandidates([side, main, weg, river], F, () => [200, 0], new Set(), { areas: [lake, wood] });   // everything 200 m from the route
  assert.deepEqual(c.map(x => x.name), ['Stadtsee', 'Fluss', 'Stadtwald', 'Hauptstr.', 'Seestr.', 'Wanderweg']);   // water areas before water lines (class order)
  assert.equal(c[0].kind, NAME_KIND.water);
  assert.equal(c[1].kind, NAME_KIND.water);
  assert.equal(c[2].kind, NAME_KIND.green);
  assert.equal(c[3].kind, NAME_KIND.street);
  assert.equal(c[5].kind, NAME_KIND.street);
  assert.equal(c[0].cls, 3);assert.equal(c[1].cls, 4);assert.equal(c[2].cls, 2);   // water area, water line, green area
});
test('an unnamed area, an unnamed water line and a line on the route get no name', () => {
  const unnamed = area('', 2, NAME_KIND.green, ring(1000, 1000, 200, 200));
  const onRoute = line('Routestr.', 40, 0, 6);                     // 0 m from the route along the whole line: no place 20 m away
  const river = { name: '', cls: 4, pts: [[0, 60], [150, 61], [300, 60]] };
  const c = prepareLabelCandidates([onRoute, river], F, near, new Set(), { areas: [unnamed], rbox: [1100, 1100, 1100, 1100] });
  assert.deepEqual(c, []);
});

test('a POI symbol takes its box first; its text tries the right side, then the left, 10 px from the anchor',()=>{
 const shop={style:0x1402c,label:'PENNY',points:[[120,80]]};
 const blocker={label:'Road',points:[[160,80]]};
 const [icon,road,placed]=placeLabels([blocker,shop]);
 assert.deepEqual([icon.icon,icon.box],[true,[113,73,127,87]]);   // 14 x 14 px around the anchor
 assert.equal(road.label,'Road');
 assert.equal(placed.box[2],110);                                 // left side: ends 10 px left of the anchor
 assert.equal(placeLabels([shop])[1].box[0],130);                 // right side: starts 10 px right of the anchor
 assert.equal(placeLabels([{label:'Road',points:[[125,80]]},shop]).map(l=>l.label).join(),'PENNY,PENNY');   // a name on the symbol yields
 assert.deepEqual(placeLabels([{...shop,style:0x4402c}])[0].box,labelBox('PENNY',120,80));   // unknown subtype: no symbol, centred
});

// ---- supermarkets (30 Nov): discounters only by default, neighbours within 60 m as one symbol ----
test('shopBrand takes the brand of a shop name, else the name', () => {
  assert.equal(shopBrand('Lidl Vertriebs GmbH'), 'Lidl');
  assert.equal(shopBrand('ALDI SÜD'), 'Aldi');
  assert.equal(shopBrand('Hofladen Müller'), 'Hofladen Mueller');
  assert.equal(shopBrand(''), '');
});
test('mergeShops keeps the discounters, merges neighbours and leaves other POIs alone', () => {
  const shop = (name, x) => ({type: 'supermarket', name, q: [x, 0]});
  const church = {type: 'church', name: 'St. Anna', q: [5, 0]};
  const marks = [shop('Aldi', 0), shop('Lidl', 40), shop('REWE City', 20), shop('Penny', 500), church];
  assert.deepEqual(mergeShops(marks, F).map(k => [k.type, k.name, k.q[0]]),
    [['church', 'St. Anna', 5], ['supermarket', 'Aldi/Lidl', 0], ['supermarket', 'Penny', 500]]);
  assert.deepEqual(mergeShops(marks, F, true).map(k => k.name), ['St. Anna', '', 'Penny']);   // Aldi/Lidl/Rewe: 14 characters
  assert.deepEqual(mergeShops([shop('Netto', 0), shop('Kaufland', 30), shop('Edeka', 50)], F, true).map(k => k.name), ['']);   // 20 characters: symbol only
  assert.deepEqual(mergeShops([shop('Aldi', 0), shop('Aldi', 30)], F).map(k => k.name), ['Aldi']);
  assert.deepEqual(mergeShops([shop('', 0)], F), []);                 // no name: not a discounter
});
