import test from 'node:test';
import assert from 'node:assert/strict';
import {corridor,coverage,mapContext,provenance,evidence} from './wayback_coverage.mjs';
import {bikeWayPolicy} from '../js/recovery_graph.js';

test('continuous coverage across the handover, including a hole away from the midpoint',()=>{
  const a=[0,0], b=[100,0];
  assert.ok(corridor([[a,[30,0]],[[29,0],b]],2)(a,b));
  assert.equal(corridor([[a,[20,0]],[[30,0],b]],2)(a,b),false);
  assert.equal(corridor([],2)(a,b),false);
});

const nodes=[[0,0],[10,0],[15,5],[20,0]].map((point,i)=>({point,next:[3,2,3,-1][i]}));
const choice=new Map([[0,{via:1}]]);
test('a later detour outside the actual far reach invalidates the whole proposal',()=>{
  const check=r=>coverage(nodes,choice,{xy:p=>p,inside:corridor([[[0,0],[20,0]]],r),drawn:()=>true});
  assert.equal(check(4).outside,1);
  assert.equal(check(6).kept.size,1);
});
test('missing far or missing connector suppresses guidance',()=>{
  assert.equal(coverage(nodes,choice,mapContext(null,null,[],1000)).missing,1);
  assert.equal(coverage(nodes,choice,{xy:p=>p,inside:()=>true,drawn:p=>p[0]>0}).gap,1);
});
test('directed split and coincident identities remain distinct',()=>{
  const a={id:9,point:[0,0]}, b={id:1,point:[2,0]}, mid=[1,0];
  const edge={from:1,to:9,way:42,meters:180};
  const source={ways:[{id:42,tags:{}}]};
  const lookup=provenance({nodes:[a,b],edges:[edge]},source);
  assert.equal(lookup(mid,a.point).edge,edge);
  assert.equal(lookup(a.point,mid),null);
  assert.equal(provenance({nodes:[a,b,{id:5,point:mid}],edges:[edge]},source)(mid,a.point),null);
  assert.equal(provenance({nodes:[a,b],edges:[edge,edge]},source)(mid,a.point),null);
});
test('grade 2 and explicit two-way cycling survive, two opposing arrivals conflict',()=>{
  const track={highway:'track',tracktype:'grade2'}, street={highway:'residential',oneway:'yes','oneway:bicycle':'no'};
  for (const t of [track,street]) assert.deepEqual(bikeWayPolicy(t),{forward:true,backward:true});
  assert.equal(bikeWayPolicy({...street,'oneway:bicycle':'yes'}).backward,false);
  const flags=evidence(nodes,choice,(p,q)=>({edge:{},tags:p===nodes[0].point?street:track}));
  assert.equal(flags.bothApproaches,1);
  assert.equal(flags.contraflow,1);
  assert.equal(flags.grade2,1);
  assert.equal(flags.exit,0);
});
test('exit, ambiguous permissions and missing evidence each stay visible',()=>{
  const flags=evidence(nodes,choice,(p,q)=>p===nodes[1].point?null:{edge:{exit:true},tags:{'access:conditional':'no @ (Mo)'}});
  assert.equal(flags.unknown,1);
  assert.equal(flags.exit,1);
  assert.equal(flags.access,1);
});

import {encodeWaybackV4,decodeWaybackV4} from '../js/wayback_format.js';
import {p} from './wayback_fixture.mjs';
test('an uncovered suffix removes upstream pieces and attached extras without creating a false join',()=>{
  const model={
    nodes:[0,1,2,3,4].map(i=>({point:p(i*30,0),dist:[60,30,0,30,0][i],next:[1,2,-1,4,-1][i]})),
    extras:[{a:0,b:3,meters:90,toA:true,toB:true}]
  };
  const encode=drawn=>encodeWaybackV4(model,new Uint8Array(16),()=>0,{
    tolM:0,context:{xy:q=>q,inside:()=>true,drawn}
  });
  const {nodes,extras}=decodeWaybackV4(encode(a=>Math.abs(a[1]-p(30,0)[1])>0.00001));
  assert.deepEqual(nodes.filter(n=>n.next>=0).map(n=>n.distM),[30]);
  assert.equal(extras.length,0);
  assert.throws(()=>encode(()=>false),/no covered/);
  assert.equal(decodeWaybackV4(encode(()=>true)).nodes.length,5);
});
