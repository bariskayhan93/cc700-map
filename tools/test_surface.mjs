// Synthetic surface evidence: missing tags never establish a rough surface.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildCell,loadOSM} from '../js/osm.js';
import {buildRoute} from '../js/route.js';
import {readFile} from '../js/preview.js';
import {MAP_CLASS} from '../js/mapsec.js';
const pts=Array.from({length:31},(_,i)=>[.02,.02+i*.00005,0]);
const way=(tags={})=>({type:'way',id:1,nodes:pts.map((_,i)=>i+1),geometry:pts.map(([lat,lon])=>({lat,lon})),tags:{highway:'track',...tags}});
const cell=tags=>({v:9,t:Date.now(),...buildCell([way(tags)],0,0)});
const entries=(lines,rough=true)=>readFile(buildRoute({name:'SYNTHETIC surface',pts},lines,{id:'surface',nameImage:()=>new Uint8Array(42),map:{rough}}).file).blocks.flat();
const hasRoadRough=es=>es.some(e=>(e.style&0x200)!==0);
const hasRouteRough=es=>es.some(e=>(e.style&15)===15&&(e.style&0x8000)!==0);
async function cached(cells,online=false){
 const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator'),fetch=globalThis.fetch;
 Object.defineProperty(globalThis,'navigator',{value:{onLine:online},configurable:true});
 globalThis.fetch=async()=>{throw Error('unexpected network')};
 try{return await loadOSM([[.049,.02]],null,{get:async k=>k.startsWith('n')?{t:Date.now(),sig:[],stop:[]}:typeof cells==='function'?cells(k):cells,put:async()=>{throw Error('unexpected cache write')}})}
 finally{globalThis.fetch=fetch;if(nav)Object.defineProperty(globalThis,'navigator',nav);else delete globalThis.navigator;}
}
test('track class survives unknown surface but rough flag requires positive evidence',()=>{
 for(const tags of [{},{surface:'asphalt'},{tracktype:'mystery'},{surface:'paved'},{surface:'concrete'}]){
  const l=cell(tags).lines[0];assert.equal(l[1],6);assert.equal(l[4]&64,0);
 }
 for(const tags of [{surface:'gravel'},{surface:'compacted'},{tracktype:'grade2'},{tracktype:'grade5'},{tracktype:'grade1',surface:'dirt'}]) assert.equal(cell(tags).lines[0][4]&64,64);
 assert.equal(cell({tracktype:'grade1',surface:'asphalt'}).lines[0][1],5);
 assert.equal(cell({highway:'cycleway',surface:'asphalt'}).lines[0][4]&32,32);
});
test('cached original tags restore rough evidence for old cells and clear unsupported flags',async()=>{
 for(const tags of [{},{surface:'asphalt'},{surface:'gravel'},{tracktype:'grade3'}]){
  const c=cell(tags);c.v=8;c.lines[0][4]|=64;
  const result=await cached(c),known=Boolean(tags.surface==='gravel'||tags.tracktype==='grade3');
  assert.equal(Boolean(result.lines[0].fl&64),known);
  const es=entries(result.lines);assert.equal(hasRoadRough(es),known);assert.equal(hasRouteRough(es),known);
 }
 const c=cell({surface:'gravel'});c.v=7;delete c.navigationSource;
 const result=await cached(c);assert.equal(result.lines[0].kind,6);assert.equal(result.lines[0].fl&64,0);
 assert.equal(hasRouteRough(entries(result.lines)),false);
});
test('current cells encode explicit evidence into both overlays and rough option disables both',async()=>{
 for(const tags of [{},{surface:'asphalt'},{surface:'gravel'}]){
  const result=await cached(cell(tags)),known=tags.surface==='gravel';
  const es=entries(result.lines);assert.equal(hasRoadRough(es),known);assert.equal(hasRouteRough(es),known);
  const off=entries(result.lines,false);assert.equal(hasRoadRough(off),false);assert.equal(hasRouteRough(off),false);
 }
});
test('known evidence from another loaded cell restores legacy line flags',async()=>{
 const old=cell({surface:'gravel'});old.v=7;delete old.navigationSource;old.lines[0][4]&=~64;
 const source=cell({surface:'gravel'});
 const result=await cached(k=>k.startsWith('0,')?old:source);
 assert.equal(result.lines.length,1);assert.equal(result.lines[0].fl&64,64);
});
test('contradictory original surface observations cannot create rough overlays',async()=>{
 const a=cell({surface:'gravel'}),b=cell({surface:'asphalt'});a.v=b.v=8;
 const result=await cached(k=>k.startsWith('0,')?a:b);
 assert.equal(result.navigationSource.complete,false);assert.equal(result.lines[0].fl&64,0);
 assert.equal(hasRouteRough(entries(result.lines)),false);
});
test('online legacy cells refresh to the name version (10) using original tags',async()=>{
 const old=cell({});old.v=8;
 const old9=cell({surface:'gravel'});old9.v=9;delete old9.navigationSource;   // a v 9 cell has no area names: it refreshes too
 const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator'),fetch=globalThis.fetch;
 Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
 let requests=0;const writes=[];
 globalThis.fetch=async()=>{requests++;return {ok:true,json:async()=>({elements:[way({surface:'gravel'})]})}};
 try{
  const result=await loadOSM([[.02,.02]],null,{get:async k=>k.startsWith('n')?{t:Date.now(),v:5,sig:[],stop:[],lm:[],acc:[],steps:[]}:old,put:async(k,v)=>writes.push([k,v])});   // node cell of the current version
  assert.equal(requests,1);assert.equal(writes.length,1);assert.equal(writes[0][1].v,11);
  assert.equal(result.lines[0].fl&64,64);assert.equal(hasRouteRough(entries(result.lines)),true);
  writes.length=0;
  await loadOSM([[.02,.02]],null,{get:async k=>k.startsWith('n')?{t:Date.now(),v:5,sig:[],stop:[],lm:[],acc:[],steps:[]}:old9,put:async(k,v)=>writes.push([k,v])});
  assert.equal(writes.length,1);assert.equal(writes[0][1].v,11,'a cell of version 9 refreshes for the area names');
 }finally{globalThis.fetch=fetch;if(nav)Object.defineProperty(globalThis,'navigator',nav);else delete globalThis.navigator;}
});
test('offline legacy data without original tags makes no network calls or cache writes',async()=>{
 const old=cell({surface:'gravel'});old.v=6;delete old.navigationSource;
 const result=await cached(old);assert.equal(result.lines[0].fl&64,0);
 assert.equal(hasRoadRough(entries(result.lines)),false);
});
test('explicit rough flag preserves an existing cycleway class and cycleway bit',()=>{
 const line={kind:5,name:'SYNTHETIC cycleway',pts,fl:32|64};
 const es=entries([line]);
 assert(es.some(e=>(e.style&15)===MAP_CLASS.CYC&&(e.style&0x200)!==0));
 assert.equal(hasRouteRough(es),true);
 assert.equal(line.kind,5);assert.equal(line.fl,96);
});
test('tagged unpaved cycleway retains bicycle infrastructure classification',async()=>{
 const {lines}=await cached(cell({highway:'cycleway',surface:'gravel'}));
 const es=entries(lines);
 assert(es.some(e=>(e.style&15)===MAP_CLASS.CYC));
 assert.equal(hasRouteRough(es),true);
});

test('a node cell without the POI version is loaded again online and gives the landmark and convenience types',async()=>{
 const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator'),fetch=globalThis.fetch;
 Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
 const els=[{type:'node',id:1,lat:.021,lon:.021,tags:{amenity:'drinking_water'}},{type:'way',id:2,center:{lat:.022,lon:.022},tags:{amenity:'place_of_worship',religion:'christian',name:'St. Paul'}},
  {type:'node',id:3,lat:.023,lon:.023,tags:{shop:'supermarket',brand:'REWE',name:'REWE Mueller oHG'}},{type:'node',id:4,lat:.024,lon:.024,tags:{amenity:'place_of_worship',religion:'muslim'}},{type:'node',id:5,lat:.025,lon:.025,tags:{highway:'traffic_signals'}},
  {type:'node',id:6,lat:.026,lon:.026,tags:{amenity:'pharmacy',name:'Markt'}},{type:'node',id:7,lat:.027,lon:.027,tags:{amenity:'toilets'}},{type:'node',id:8,lat:.028,lon:.028,tags:{tourism:'viewpoint'}},{type:'node',id:9,lat:.029,lon:.029,tags:{shop:'supermarket',name:'Hofladen'}}];
 let queries=[];const writes=[];
 globalThis.fetch=async(url,o)=>{queries.push(String(o.body));return {ok:true,json:async()=>({elements:els})}};
 try{
  const cellNow={...cell({}),t:Date.now()};
  const result=await loadOSM([[.02,.02]],null,{get:async k=>k.startsWith('n')?{t:Date.now(),sig:[],stop:[]}:cellNow,put:async(k,v)=>writes.push([k,v])});
  assert(queries.some(q=>/drinking_water/.test(decodeURIComponent(q))&&/out\+center/.test(q)),'one node query with the landmarks');
  assert(queries.some(q=>/pharmacy/.test(decodeURIComponent(q))&&/toilets/.test(decodeURIComponent(q))),'the conveniences are in the query');
  const node=writes.find(([k])=>k.startsWith('n'))[1];
  assert.equal(node.v,5);   // 30 Nov: version 4 adds the access nodes and the steps of the way-back tree; 1 Dec: 5, the brand
  assert(queries.some(q=>/barrier/.test(decodeURIComponent(q))&&/highway=steps/.test(decodeURIComponent(q))),'access nodes and steps in the node query');
  assert.deepEqual([node.acc,node.steps],[[],[]]);
  assert.deepEqual(node.lm.map(x=>[x[0],x[3],x[4]]),[['n1','water',''],['w2','church','St. Paul'],['n3','supermarket','REWE'],['n6','pharmacy','Markt'],['n7','wc',''],['n8','view',''],['n9','supermarket','Hofladen']]);   // brand, else name
  assert.equal(result.landmarks.length,7);assert.deepEqual(result.landmarks[1],{q:[.022,.022],type:'church',name:'St. Paul'});
  assert.equal(result.signals.length,1);
 }finally{globalThis.fetch=fetch;if(nav)Object.defineProperty(globalThis,'navigator',nav);else delete globalThis.navigator;}
});

// ---- names of areas and water (28 Nov): the cells carry the OSM name, the route file carries the kind bits ----
const KIND={water:0x1000,green:0x2000,poi:0x4000};   // style bits 12-14 of a name entry (js/map_labels.js NAME_KIND)
test('cells keep the OSM names of green and water areas and of water lines',()=>{
 const ring=[[.0238,.0198],[.0238,.0218],[.0250,.0218],[.0250,.0198],[.0238,.0198]], at=([lat,lon])=>({lat,lon});   // about 11,000 m2
 const cells=(id,tags,geometry)=>buildCell([{type:'way',id,tags,geometry:geometry.map(at)}],0,0);
 assert.equal(cells(9,{landuse:'forest',name:'Wald name'},ring).green[0][2],'Wald name');
 assert.equal(cells(10,{natural:'water',name:'See name'},ring).water[0][2],'See name');
 assert.equal(cells(11,{waterway:'stream',name:'Bach name'},pts).wlines[0][2],'Bach name');
 assert.equal(cells(12,{leisure:'park'},ring).green[0][2],'', 'no name: empty');
});
test('a route file carries area, water line and POI names with their kind bits',()=>{
 const park=[[[.0206,.0202],[.0206,.023],[.0218,.023],[.0218,.0202],[.0206,.0202]]];park.name='Waldpark';   // north of the track
 const lake=[[[.0206,.0236],[.0206,.0264],[.0218,.0264],[.0218,.0236],[.0206,.0236]]];lake.name='Stadtsee';   // east of the park, within 300 m of the track
 const bach=Object.assign(pts.map(([lat,lon])=>[lat-.002,lon]),{name:'Bach'});   // a water line carries its name as osm.js gives it
 const route=buildRoute({name:'SYNTHETIC names',pts},[],{id:'names',nameImage:()=>new Uint8Array(42),
   map:{},green:[park],water:[lake],wlines:[bach],landmarks:[{q:[.0208,.0185],type:'pharmacy',name:'Markt'}]});
 const labels=readFile(route.file).blocks.flat().filter(e=>typeof e.label==='string'&&e.label);
 const kindOf=t=>labels.find(e=>e.label===t)?.style&0x7000;
 assert.equal(kindOf('Waldpark'),KIND.green,'green area');
 assert.equal(kindOf('Stadtsee'),KIND.water,'water area');
 assert.equal(kindOf('Bach'),KIND.water,'water line');
 assert.equal(kindOf('Apotheke'),KIND.poi,'a convenience: the type word, not the OSM name');
 assert.equal(labels.some(e=>e.style&0x8000),false,'bit 15 is free');
});
