import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRoute } from '../js/route.js';
import { draw, readFile, replayMapSection, rgb565 } from '../js/preview.js';
import { dashSegments, scanlineSpans } from '../js/device_draw.js';

const start = [51.22, 6.78];
const at = (east, north) => [start[0] + north / 111320, start[1] + east / 70000];
const route = { name: 'Preview test', pts: [0, 50, 100, 150, 200].map(n => [...at(0, n), 0]) };
const road = { kind: 1, name: 'Teststrasse', pts: [at(120, -30), at(120, 400)] };   // 120 m: clear of the route by the name's size (nameClear 91 m); its name above the distance text (2 Dec)
const pond = [[at(-150, 20), at(-60, 20), at(-60, 160), at(-150, 160), at(-150, 20)]];
const features = {
  water: [pond], green: [pond.map(ring => ring.map(([lat, lon]) => [lat, lon + 0.003]))],
  signals: [at(28, 60)], trams: [[at(-90, 30), at(90, 30)]],
};
const nameImage = () => new Uint8Array(42);
function generate(map = {}, data = features) {
  return buildRoute(route, [road], { id: '11120000', speedKmh: 18, nameImage,
    ...data, map });
}
function render(model, distance = 40, options = {}) {
  const calls = { stroke: [], fill: [], labels: [], positions: [], paths: [], rectangles: [], text: [], alphas: [], events: [] };
  let current = [];
  const context = {
    beginPath() { current = []; }, closePath() {},
    fillRect(...rect) { calls.rectangles.push([this.fillStyle, ...rect]); },
    setLineDash(dash) { assert.deepEqual(dash, []); }, arc() {},
    scale(x, y) { assert.equal(x, 1); assert.equal(y, 1); },
    moveTo(...point) { calls.positions.push(point); current.push(point); },
    lineTo(...point) { calls.positions.push(point); current.push(point); },
    stroke() { calls.events.push(['stroke',this.strokeStyle]); calls.stroke.push(this.strokeStyle); calls.paths.push({ color: this.strokeStyle, points: current, width: this.lineWidth }); calls.alphas.push(this.globalAlpha); },
    fill(rule) { calls.fill.push([this.fillStyle, rule]); },
    strokeText() { assert.fail("firmware uses four offset fills for halos"); }, fillText(label, x, y) { calls.events.push(['text',this.fillStyle]); calls.labels.push(label); calls.text.push([this.fillStyle, label, x, y]); },
    measureText(label) { return { width: label.length * 6 }; },
  };
  Object.defineProperty(context, 'lineJoin', { set(value) { assert(['round', 'bevel', 'miter'].includes(value), 'invalid Canvas lineJoin'); } });
  const canvas = { getContext: () => context };
  draw(canvas, model, distance, options);
  assert.equal(canvas.width, 240);
  assert.equal(canvas.height, 256);
  assert(calls.positions.every(point => point.every(Number.isInteger)));
  return calls;
}
test('patched route reads encoded areas, lines, street names and signals', () => {
  const built = generate();
  const model = readFile(built.file);
  assert.equal(model.blocks.length, built.sections.length);
  const calls = render(model);
  assert(calls.rectangles.some(([colour]) => colour === rgb565('#82cbd5')));
  assert(calls.rectangles.some(([colour]) => colour === rgb565('#a2d683')));
  assert(calls.stroke.includes(rgb565('#ffc640')));
  assert(calls.stroke.includes(rgb565('#3b1f6e')));
  assert(calls.stroke.includes(rgb565('#ffb300')));
  assert(calls.stroke.includes(rgb565('#d62828')));
  assert(calls.labels.includes('Teststr.'));
});
test('disabled patched layers are absent from the generated preview', () => {
  const model = readFile(generate({ names: false }, { water: [pond] }).file);
  const calls = render(model);
  assert.deepEqual(calls.labels, []);
  assert(!calls.stroke.includes(rgb565('#3b1f6e')));
  assert(!calls.stroke.includes(rgb565('#ffb300')));
  assert(calls.stroke.includes(rgb565('#d62828')));
});
test('the unit palette also works without map entries', () => {
  const built = buildRoute(route, [], { id: '11120000', speedKmh: 18, nameImage });
  const calls = render(readFile(built.file));
  assert(calls.stroke.includes(rgb565('#d62828')));
});

test('the patched preview draws the turn arrow at a nearby corner', () => {
  const corner = {
    secs: [
      [[...at(0, 0), 0], [...at(0, 100), 10000]],
      [[...at(0, 100), 10000], [...at(100, 100), 20000]],
    ],
    blocks: [[], []],
    };
  assert(!render(corner, 50).stroke.includes(rgb565('#111111')));             // arrow option off: the file has no arrow entries
  const arrow = { style: 15 | (2 << 4) | (1 << 16), center: at(0, 100), points: [at(0, 80), at(0, 100), at(20, 100)] };
  corner.blocks = [[arrow], [arrow]];                                   // arrow option on: class 15 entries in the file
  assert(render(corner, 50).stroke.includes(rgb565('#111111')));
  assert(!render(corner, 150).stroke.includes(rgb565('#111111')));
});

test('fixed-point dash phase carries through bends and zero-length vertices', () => {
  assert.deepEqual([...dashSegments([[0, 0], [3, 0], [3, 0], [3, 6]], 5, 3)], [
    [[0, 0], [3, 0]], [[3, 0], [3, 2]], [[3, 5], [3, 6]],
  ]);
  // Integer square root, then signed truncation, as in map.c (not Canvas dash spacing).
  assert.deepEqual([...dashSegments([[2, 2], [-4, -4]], 3, 2)], [
    [[2, 2], [0, 0]], [[-1, -1], [-4, -4]],
  ]);
});

test('scanline fill clips to the native canvas and samples pixel centres', () => {
  assert.deepEqual([...scanlineSpans([[-2, -1], [4, -1], [4, 3], [-2, 3]], 3, 2)],
    [[0, 0, 3], [0, 1, 3]]);
  assert.deepEqual([...scanlineSpans([[0, 0], [4, 4], [0, 4]], 240, 256)],
    [[0, 1, 1], [0, 2, 2], [0, 3, 3]]);
  const joinedRings = [[0, 0], [6, 0], [6, 6], [0, 6], [0, 0],
    [2, 2], [2, 4], [4, 4], [4, 2], [2, 2], [0, 0]];
  assert.deepEqual([...scanlineSpans(joinedRings, 240, 256)].filter(([, y]) => y === 2),
    [[0, 2, 2], [4, 2, 2]]);
});

test('encoded area outlines retain the closing segment without browser polygon fill', () => {
  const calls = render(readFile(generate().file));
  const outline = calls.paths.find(p => p.color === rgb565('#378b98') && p.width === 1);
  assert(outline);
  assert.deepEqual(outline.points[0], outline.points.at(-1));
  assert(calls.rectangles.filter(([, , , , height]) => height === 1).length > 10);
  assert(calls.fill.every(([, rule]) => rule !== 'evenodd'));
});

test('all eligible encoded curved shafts render; index and distance bounds exclude others', () => {
  const shaft = [at(-10, 55), at(-10, 65), at(10, 70), at(20, 70)];
  const entry = (index, center = at(0, 65)) => ({ style: 15 | (2 << 4) | (index << 16), center, points: shaft });
  const model = { secs: [[[...at(0, 0), 0], [...at(0, 300), 30000]]],
    blocks: [[entry(0), entry(1), entry(2), entry(3), entry(4), entry(1, at(0, 250))]] };
  const calls = render(model, 50);
  const edges = calls.paths.filter(p => p.color === rgb565('#111111') && p.width === 13);
  assert.equal(edges.length, 6); // three arrows: encoded shaft plus calculated head
  assert.equal(edges[0].points.length, shaft.length);
  assert.notEqual(edges[0].points[0][0], edges[0].points.at(-1)[0]);
  assert.deepEqual(edges[0].points.at(-1), edges[1].points[1]);
  assert.equal(edges[1].points.length, 3);
});

test('labels use Unicode character estimate and four offset white halos', () => {
  const entry = { style: 12, center: at(50, 100), label: 'Straße 🛞' };
  const model = { secs: [[[...at(0, 0), 0], [...at(0, 300), 30000]]], blocks: [[entry]] };
  const calls = render(model, 50);
  assert.equal(calls.text.length, 5);
  const [color, , x, y] = calls.text.at(-1);
  assert.equal(color, rgb565('#000000'));
  assert.deepEqual(calls.text.slice(0, 4).map(([c, , tx, ty]) => [c, tx - x, ty - y]),
    [[rgb565('#ffffff'), -1, 0], [rgb565('#ffffff'), 1, 0], [rgb565('#ffffff'), 0, -1], [rgb565('#ffffff'), 0, 1]]);
  const tooWide = { ...model, blocks: [[{ ...entry, label: '🛞'.repeat(35) }]] };
  assert.equal(render(tooWide, 50).text.length, 0);
});

test('installed route retains exact firmware opacity and RGB565 colors', () => {
  const calls = render(readFile(generate().file));
  const routeIndex = calls.paths.findIndex(p => p.color === rgb565('#d62828'));
  assert.equal(calls.alphas[routeIndex], 1);
  assert.equal(rgb565('#72b8f2'), '#73baf7');
  assert.equal(rgb565('#ffffff'), '#ffffff');
});

test('far tunnel road edges are solid and translucent after firmware operation remapping', () => {
  const entry = { style: 6 | (2 << 4) | 0x800 | 0x100,
    center: at(40, 0), points: [at(40, 200)] };
  const model = { secs: [[[...at(0, 0), 0], [...at(0, 300), 30000]]],
    blocks: [[entry]] };
  const calls = render(model, 50);
  const edges = calls.paths.map((p,i)=>[p,calls.alphas[i]])
    .filter(([p])=>p.color===rgb565('#7a7e83'));
  assert.equal(edges.length,1);
  assert.equal(edges[0][0].width,6);
  assert.equal(edges[0][1],115/255);
});

test('map canvas starts opaque white as the firmware clear operation requests',()=>{
  const calls=render(readFile(generate().file));
  assert.deepEqual(calls.rectangles[0],['#ffffff',0,0,240,256]);
});

test('route and turn overlays remain above map labels as on the device',()=>{
 const calls=render(readFile(generate().file));
 const route=calls.events.findIndex(([kind,color])=>kind==='stroke'&&color===rgb565('#d62828'));
 const lastLabel=calls.events.findLastIndex(([kind])=>kind==='text');
 assert(lastLabel>=0 && lastLabel<route);
});

test('paths keep 2 px and stay distinct from rough marks at native pixel widths',()=>{
 const entry={style:8|(2<<4),center:at(40,0),points:[at(40,200)]};
 const model={secs:[[[...at(0,0),0],[...at(0,300),30000]]],blocks:[[entry]]};
 const calls=render(model,40);
 const path=calls.paths.filter(p=>p.color===rgb565('#66615a'));
 assert(path.length>1);assert(path.every(p=>p.width===2));
});

test('study fill cancels doubled diagonal hole joins without false background seams',()=>{
 const polygon=[[0,0],[20,0],[20,20],[0,20],[0,0],
  [5,7],[12,7],[12,14],[5,14],[5,7],[0,0]];
 const spans=[...scanlineSpans(polygon,240,256)];
 for(let y=0;y<20;y++) {
  const pixels=new Set(spans.filter(s=>s[1]===y).flatMap(([x,,w])=>Array.from({length:w},(_,i)=>x+i)));
  const expected=Array.from({length:20},(_,i)=>i).filter(x=>!(y>=7&&y<14&&x>=5&&x<12));
  assert.deepEqual([...pixels].sort((a,b)=>a-b),expected);
 }
 assert(spans.filter(s=>s[1]===3).length===1,'cancelled join should not fragment spans');
});

test('acceptance views can vary scale and heading without mutating route data',()=>{
 const model=readFile(generate().file),before=structuredClone(model);
 const a=render(model,40,{metresPerPixel:1.25,headingDegrees:45});
 const b=render(model,40,{metresPerPixel:5,headingDegrees:90});
 assert.notDeepEqual(a.positions,b.positions);assert.deepEqual(model,before);
 assert.deepEqual(render(model,40,{metresPerPixel:NaN,headingDegrees:Infinity}).positions,render(model,40).positions);
});


test('the unit palette separates thin violet cycleways from consistently light-blue water',()=>{
 const entry=(kind,ps,flags=0)=>({style:kind|(2<<4)|flags,center:at(...ps[0]),points:ps.slice(1).map(p=>at(...p))});
 const entries=[entry(3,[[-100,60],[100,60],[100,170],[-100,170],[-100,60]]),
  entry(4,[[-100,110],[100,110]]),entry(4,[[130,30],[130,200]]),
  entry(10,[[-60,30],[-60,220]]),entry(10,[[60,30],[60,220]],0x80),
  entry(11,[[90,30],[90,220]])];
 const model={secs:[[[...at(0,0),0],[...at(0,300),30000]]],blocks:[entries]};
 for(const headingDegrees of [0,45,90]) {
  const calls=render(model,50,{headingDegrees});
  const water=rgb565('#82cbd5'),violet=rgb565('#7040b0');
  assert(calls.rectangles.some(([color])=>color===water));
  assert.equal(calls.paths.filter(p=>p.color===water&&p.width===3).length,2);
  assert.equal(calls.paths.filter(p=>p.color===violet&&p.width===2).length,2);
  assert(calls.paths.some(p=>p.color===rgb565('#378b98')&&p.width===1),'shoreline retained');
  assert(calls.paths.some(p=>p.color===rgb565('#111111')&&p.width===7),'bridge edge retained');
  assert(calls.paths.some(p=>p.color===rgb565('#3b1f6e')&&p.width===4),'tram retained');
  assert(!calls.paths.some(p=>p.color===rgb565('#0b4fb3')));
 }
});

// cc27 Task 12: the flags entry (class 15, no points) is not drawn
test('the preview of a block with the flags entry is the same as without it', () => {
  const plain = render(readFile(generate().file)), flagged = readFile(generate({blockFlags: 7}).file);
  assert(flagged.blocks.every(b => b.at(-1).style === 15 && b.at(-1).points.length === 0), 'every block ends with the flags entry');
  assert.deepEqual(render(flagged), plain);
});

test('replay keeps a nearby preferred block and changes to the closer block outside the preference', () => {
  const section = east => [at(east, 0), at(east, 100)];
  const sections = [section(0), section(100)];
  assert.equal(replayMapSection(sections, at(60, 50), 0), 0);
  assert.equal(replayMapSection(sections, at(80, 50), 0), 1);
});

test('a c5 frame finishes green fills and skips road levels 3/4, signals and names', () => {
  const model = readFile(generate().file);
  const result = render(model, 40, { mapCut: 5 });
  assert(result.rectangles.some(([color]) => color === rgb565('#a2d683')));
  assert(!result.stroke.includes(rgb565('#ffb300')));
  assert.deepEqual(result.labels, []);
  assert(result.stroke.includes(rgb565('#d62828')));
});
