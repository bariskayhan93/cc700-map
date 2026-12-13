import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildWaybackModel,forwardChainsOpen} from '../js/wayback_tree.js';
import {encodeWaybackV4,decodeWaybackV4} from '../js/wayback_format.js';

const point=(x,y)=>[y/111320,x/111320];
const context={xy:p=>p,inside:()=>true,drawn:()=>true};
function fixture() {
  const nodes=[[-50,0],[0,0],[60,0],[140,0],[200,0],[250,0],[0,100],[200,100]]
    .map(([x,y],id)=>({id,point:point(x,y)}));
  const edges=[];
  for(const [a,b,m] of [[0,1,50],[1,2,60],[2,3,80],[3,4,60],[4,5,50],[1,6,100],[6,7,200],[7,4,100]])
    for(const [from,to] of [[a,b],[b,a]])edges.push({from,to,meters:m,way:1});
  const route=[0,1,6,7,4,5].map((id,i)=>({point:nodes[id].point,progress:[0,50,150,350,450,500][i]*100}));
  return {graph:{nodes,edges,sourceComplete:true},route};
}
test('later rejoin stays consistent from the first piece through the shortest-distance boundary',()=>{
  const {graph,route}=fixture();
  for(const reach of ['line1k','line2k','line3k']){
    const model=buildWaybackModel(graph,route,{reach,forward:true,context});
    assert.equal(model.stats.forwardLinks,1);
    assert.equal(forwardChainsOpen(model).open,0);
    assert.equal(model.nodes[2].dist,140);
    assert.equal(model.nodes[2].next,3);
    assert.equal(model.nodes[3].next,4);
    assert.equal(model.nodes[1].next,-1);
    const decoded=decodeWaybackV4(encodeWaybackV4(model,new Uint8Array(16),()=>false,{context}));
    assert.ok(decoded.extras.some(e=>!e.toA && e.toB && e.lenDm===600));
  }
});
test('ambiguous visits, gaps, restrictions and unavailable evidence retain ordinary guidance',()=>{
  for(const change of [
    (g,r,o)=>o.forward=false,(g,r,o)=>o.context=null,
    (g,r,o)=>o.context={...context,drawn:()=>false},
    (g,r,o)=>o.context={...context,inside:()=>false},
    g=>g.sourceComplete=false,g=>g.turnRules=[{}],g=>g.edges[3].exit=true,

    (g,r)=>r.push({...r[1],progress:90000}),
    g=>g.nodes[1].point=point(4,4),
  ]){
    const {graph,route}=fixture(),options={forward:true,context};
    change(graph,route,options);
    assert.deepEqual(buildWaybackModel(graph,route,options),buildWaybackModel(graph,route));
  }
});
import {runCore} from './wayback_core_host.mjs';
test('shared branch keeps its tree, noisy fixes on the bridge keep the later target',()=>{
  const {graph,route}=fixture();
  graph.edges.push({from:6,to:2,meters:80,way:3});
  const model=buildWaybackModel(graph,route,{forward:true,context});
  assert.deepEqual(model.nodes,buildWaybackModel(graph,route).nodes);
  assert.equal(model.stats.forwardLinks,1);
  const id=new Uint8Array(16), bytes=encodeWaybackV4(model,id,()=>false,{context});
  const fixes=[80,90,98,101,99,102,110,120].map((x,i)=>({
    latE7:i%2?180:-180,lonE7:Math.round(x/111320*1e7),flags:3,keep:i?1:0
  }));
  const rows=runCore(bytes,id,fixes);
  rows.forEach((r,i)=>{
    assert.equal(r.state,1);
    assert.ok(Math.abs(r.distanceDm/10-(200-fixes[i].lonE7*111320/1e7))<2);
  });
});
