import assert from 'node:assert/strict';
import {test} from 'node:test';
import {frame} from '../js/geo.js';
import {parse,unzz,SC} from '../js/pb.js';
import {buildStyledSection} from '../js/mapsec.js';
import {decodeBlockD,entryBody} from '../js/map_codec.js';
import {estimateBlock,budgetFailures,transitionPeak,TRANSITION_BUDGET} from '../js/map_budget.js';
const F=frame(0),p=(x,y,d=y)=>[...F.g(x,y),d*100];
const sections=n=>Array.from({length:n},(_,i)=>Array.from({length:6},(_,j)=>p(0,i*500+j*100)));
function decode(result){   // each block as entry bodies (scheme D decoded to the protobuf entry form)
 const bytes=result.bytes,v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),base=4+v.getUint32(0,true),blocks=[];
 for(let o=base;o<bytes.length;){const len=v.getUint32(o,true);
  blocks.push(decodeBlockD(bytes.subarray(o+4,o+4+len)).filter(e=>e.style||e.lat||e.lon||e.pts.length).map(entryBody));
  o+=4+len;
 }return blocks;
}
const options=extra=>({names:false,...extra});
test('cheap styled blocks can exceed the old 1150/1200 entry gates',()=>{
 const wlines=Array.from({length:1250},(_,i)=>[p(10,i*.08),p(30,i*.08)]);
 const r=buildStyledSection(sections(1),{wlines,opt:options()},F);
 assert.equal(r.blocks,1);assert.equal(r.maxBlock,1250);
 assert.equal(r.stat.budgetVersion,'cc700-payload-work-v1');
 assert.deepEqual(budgetFailures(r.stat.blocks[0].cost),[]);
});
test('dense multi-section blocks split without dropping enabled baseline content',()=>{
 const wlines=Array.from({length:8},(_,i)=>[p(20,i*500+100),p(40,i*500+100)]);
 const r=buildStyledSection(sections(8),{wlines,opt:options({mapBudget:{projectionCalls:4}})},F);
 assert(r.blocks>2);
 for(const b of r.stat.blocks){assert(b.cost.projectionCalls<=4);assert.equal(b.omittedProtectedEntries,0);}
 assert(r.stat.blocks.some(b=>b.stoppedBy.includes('projectionCalls')));
});
test('single protected section exceeding budget fails explicitly instead of shrinking detail',()=>{
 const lines=Array.from({length:40},(_,i)=>({kind:3,pts:[p(i,0),p(i,200)]}));
 assert.throws(()=>buildStyledSection(sections(1),{lines,opt:options({mapBudget:{projectionCalls:10}})},F),/section 1.*projectionCalls/i);
});
test('rough-route entries cannot bypass the cost check',()=>{
 assert.throws(()=>buildStyledSection(sections(1),{rough:[[0,40000]],opt:options({mapBudget:{projectionCalls:1}})},F),/projectionCalls/);
});
test('all transitions are bounded and output is deterministic for identical source',()=>{
 const lines=[0,100,200,750].map(x=>({kind:5,fl:32,pts:[p(x,0),p(x,4000)]}));
 const a=buildStyledSection(sections(8),{lines,opt:options()},F),b=buildStyledSection(sections(8),{lines:structuredClone(lines),opt:options()},F);
 assert.deepEqual(a.bytes,b.bytes);
 assert.equal(a.stat.transitionPeakBytes,transitionPeak(a.stat.blocks.map(b=>b.cost)));
 assert(a.stat.transitionPeakBytes<=TRANSITION_BUDGET);
});
test('a caller cannot silently increase the engineering resource limits',()=>{
 assert.throws(()=>buildStyledSection(sections(1),{opt:options({mapBudget:{decodedBytes:1e9}})},F),/increase.*budget/i);
});
test('dense single sections reduce distant context while retaining every near road at full resolution',()=>{
 const near=Array.from({length:40},(_,i)=>({kind:1,pts:[p(i,0),p(i+20,100),p(i,200)]}));
 const distant=Array.from({length:20},(_,i)=>({kind:1,pts:[p(400+i,0),p(400+i,200)]}));   // main roads reach 450 m
 const r=buildStyledSection(sections(1),{lines:[...near,...distant],opt:options({mapBudget:{projectionCalls:100}})},F);
 const b=r.stat.blocks[0];assert.equal(b.contextRadiusCap,350);assert.equal(b.omittedProtectedEntries,0);
 assert.equal(b.cost.entries,40);assert.equal(b.cost.storedPairs,80);
 assert.equal(r.stat.minimumContextMeters,300);assert.equal(r.stat.reducedContextBlocks,1);
 assert(b.contextLimitedBy.includes('projectionCalls'));
});
test('content within the minimum context is protected even when pruning would fit',()=>{
 const near=Array.from({length:60},(_,i)=>({kind:1,pts:[p(i,0),p(i,200)]}));
 assert.throws(()=>buildStyledSection(sections(1),{lines:near,opt:options({mapBudget:{projectionCalls:100}})},F),/protected.*projectionCalls/);
});
const styleOfEntry=e=>parse(Uint8Array.from(e)).find(f=>f[0]===2)[2];
const greenOf=r=>decode(r)[0].find(e=>(styleOfEntry(e)&15)===2);
test('handover block (2 Dec: the only detail map): no fills, no widening, main roads, rails and trams end at 450 m, other line classes at 300 m',()=>{
 const ring=[p(100,100),p(250,100),p(250,300),p(100,300)].map(q=>q.slice(0,2));
 const data={green:[[ring]],wlines:[[p(200,0),p(200,500)],[p(450,0),p(450,500)]],
  lines:[{kind:1,fl:0,name:'Main',pts:[p(250,0),p(250,500)]},{kind:1,fl:0,name:'Main2',pts:[p(550,0),p(550,500)]},{kind:5,fl:32,name:'Cyc',pts:[p(320,0),p(320,500)]},{kind:9,fl:0,name:'Rail',pts:[p(400,0),p(400,500)]},{kind:9,fl:0,name:'Rail2',pts:[p(500,0),p(500,500)]}]};
 const cls=r=>decode(r)[0].map(e=>parse(Uint8Array.from(e)).find(f=>f[0]===2)[2]&15);
 const ho=buildStyledSection(sections(1),{...data,opt:options()},F);
 assert(!cls(ho).includes(2),'handover: the far map owns the areas');
 assert.equal(cls(ho).filter(c=>c===4).length,1,'river at 200 m kept, river at 450 m goes to the far map');
 assert(!cls(ho).includes(10),'cycleway at 320 m goes to the far map');
 assert.equal(cls(ho).filter(c=>c===9).length,1,'rail at 400 m kept, rail at 500 m cut at 450 m (no far class)');
 assert.equal(cls(ho).filter(c=>c===5).length,1,'main road at 250 m stays, main road at 550 m goes to the far map');
 assert.equal(ho.stat.handover,300);
});
