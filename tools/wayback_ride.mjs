// Offline Tour D2 experiment. Read a generated route and its original page
// cells. Never install a file. Only the marked detour gets trial recovery.
import fs from 'node:fs';
import {follow} from './wayback_stability.mjs';
import {deserialize} from 'node:v8';
import assert from 'node:assert/strict';
import {targetPath} from './wayback_target_path.mjs';
import {hav} from '../js/geo.js';
import {checkWayback,routeIdentity,waybackSource} from '../js/wayback.js';
import {readNativeRoute} from '../js/native_route.js';
import {readSections,routePart,embedSections} from '../js/wayback_embed.js';
import {buildTransitionGraph} from '../js/recovery_transitions.js';
import {bikeWayPolicy} from '../js/recovery_graph.js';
import {mapContext,provenance} from './wayback_coverage.mjs';
import {greyFlags} from '../js/wayback_grey.js';
import {makeFrame,encodeWaybackV4,decodeWaybackV4} from '../js/wayback_format.js';
import {runCore} from './wayback_core_host.mjs';

const dir=process.argv[2];
const read=name=>new Uint8Array(fs.readFileSync(dir+'/'+name));
function sections(file) {
  return readSections(file).map(({type,offset,size})=>({type,bytes:file.subarray(offset,offset+size)}));
}
function audit(bytes,{xy,drawn,inside}) {
  const {header:h,nodes,extras}=decodeWaybackV4(bytes);
  const pts=nodes.map(({x,y})=>xy([(h.lat0E7+Math.floor(y*h.latE/65536))/1e7,
    (h.lon0E7+Math.floor(x*h.lonE/65536))/1e7]));
  let pieces=0;
  function check(a,b) {
    assert(inside(pts[a],pts[b]) && drawn(pts[a],pts[b]));
    pieces++;
  }
  nodes.forEach(({next},i)=>{if(next>=0)check(i,next);});
  for(const {a,b} of extras) check(a,b);
  return pieces;
}
for(const name of ['D2','Burg']) for(const k of [1,2,3]) {
  const file=read(name+k+'.bin'), plain=read(name+'.plain');
  assert.deepEqual(routePart(file),plain);
  assert.equal((await checkWayback(file)).status,'ok');
  const [wb,far]=sections(file);
  assert.equal(far.type,4);
  console.log(name,k,audit(wb.bytes,mapContext(plain,far.bytes,readNativeRoute(plain),1000*k)));
}
const control=read('D23.bin'),plain=routePart(control),rid=await routeIdentity(plain);
const cells=deserialize(read('D2.cache')).o.waybackCells;
const {snapshot,route}=await waybackSource(plain,{cells,reach:'line3k'});
const graph=buildTransitionGraph(snapshot,{wayPolicy:bikeWayPolicy});
const lookup=provenance(graph,snapshot);
const [ordinary,far,...tail]=sections(control);
const context=mapContext(plain,far.bytes,route,3000);
// Real shared junctions and directed approach/departure on the ordered GPX.
// Retain the graph's actual split positions, including on long straights.
const point=new Map(graph.nodes.map(n=>[n.id,n.point]));
function visit(p) {
  const g=route.filter(r=>hav(r.point,p)<10).map(r=>r.progress/100);
  assert(g.length && g.at(-1)-g[0]<=20);
  return g[0];
}
const exit=35507924, join=35507931;
const start=visit(point.get(exit)),end=visit(point.get(join));
assert(visit(point.get(7726507637))<start && end>start && end-start<=1000);
assert.equal(lookup(point.get(7726507637),point.get(exit))?.edge.way,81244454);
assert(graph.edges.some(e=>e.from===join && e.to===1562134759 && e.way===142744297 && !e.exit));
const plan=targetPath(graph,{exit,first:1668926246,visits:new Map([[exit,start],[join,end]]),
  target:start+1000,stops:[],limit:2000,context});
assert.equal(plan?.join,join);
const {nodes}=plan,path=nodes.map(n=>n.point);
for(let i=1;i<path.length;i++) {
  const link=lookup(path[i-1],path[i]);
  assert(link && !link.edge.exit && [34323856,5134508].includes(link.edge.way));
}
const bytes=encodeWaybackV4({nodes,extras:[]},rid,greyFlags(plain,makeFrame(path,{mid:true})),{context,tolM:0});
assert.equal(audit(bytes,context),nodes.length-1);
const trial=embedSections(plain,[{type:1,bytes},far,...tail]);
assert.equal((await checkWayback(trial)).status,'ok');
assert.deepEqual(routePart(trial),plain);
assert.deepEqual(sections(trial).slice(1),[far,...tail]);
console.log({start,end,length:nodes[0].dist,bytes:trial.length});
function replay(step,noise) {
  const ticks=[];
  for(let d=0,i=0;d<nodes[0].dist;d+=step,i++) {
    const left=nodes[0].dist-d, j=nodes.findIndex(n=>n.dist<left);
    const a=nodes[j-1],b=nodes[j],t=(a.dist-left)/(a.dist-b.dist);
    const [lat,lon]=a.point.map((v,k)=>v+(b.point[k]-v)*t);
    ticks.push({latE7:Math.round((lat+noise*Math.sin(i)/111320)*1e7),
      lonE7:Math.round((lon+noise*Math.cos(i)/69700)*1e7),flags:3,maxPoints:32,d,left});
  }
  const opts={defines:['WB_TIE','WB_BONUS']};
  const base=runCore(ordinary.bytes,rid,ticks,opts), test=runCore(bytes,rid,ticks,opts);
  const mid=ticks.filter(t=>t.d>=60 && t.left>=60);
  const errors=mid.map(t=>{const i=ticks.indexOf(t);assert.equal(test[i].state,1);return Math.abs(test[i].distanceDm/10-t.left);});
  assert(Math.max(...errors)<5);
  assert(base[60/step].state===1 && base[60/step].distanceDm<700);
  // Simulated independent signals on a labelled excursion. Only the two
  // distances and match states come from the C picker.
  let state=null, firstHeld=null;
  for(let i=0;i<ticks.length && ticks[i].left>=60;i++){
    const exit=Math.round(start*100), d=ticks[i].d;
    const match=(m,id,join)=>m.state===1 ? {id,join,distanceDm:m.distanceDm,covered:true,verified:true} : null;
    const out=follow(state,{route:1,decision:1,at:i*1000,fresh:true,offRoute:true,
      trusted:true,matched:test[i].state===1,moving:true,inTime:d<=60,
      exit,target:exit+100000,stop:null,ordinary:match(base[i],0,exit),plan:match(test[i],1,Math.round(end*100))});
    state=out.state;
    if(out.path?.id===1)firstHeld??=d;
    if(firstHeld!==null)assert.equal(out.path?.id,1,'unexpected switch at '+d);
  }
  assert(firstHeld!==null && firstHeld<=60);
  console.log({firstHeld});
  const fix=mid[0];
  assert.deepEqual(runCore(bytes,rid,[fix,{...fix,flags:2},{...fix,flags:1},fix],opts).map(t=>t.state),[1,0,0,1]);
  console.log({step,noise,samples:mid.length,maxError:Math.max(...errors),at60:[base[60/step].distanceDm/10,test[60/step].distanceDm/10]});
  return ticks.map(({d,left},i)=>[d,left.toFixed(1),base[i].state,base[i].distanceDm/10,test[i].state,test[i].distanceDm/10].join(','));
}
replay(5,0);
replay(2,3);
const csv=replay(5,3);
fs.writeFileSync(dir+'/replay.csv','ridden_m,remaining_m,control_line,control_m,trial_line,trial_m\n'+csv.join('\n')+'\n');
fs.writeFileSync(dir+'/D2-forward.bin',trial);
fs.writeFileSync(dir+'/Lotzweg.gpx','<gpx version="1.1" creator="CC700" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Lotzweg trial</name><trkseg>\n'+path.map(([lat,lon])=>`<trkpt lat="${lat}" lon="${lon}"/>`).join('\n')+'\n</trkseg></trk></gpx>\n');
