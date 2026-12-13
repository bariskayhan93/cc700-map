import test from 'node:test';
import assert from 'node:assert/strict';
import {decide} from './wayback_stability.mjs';

const ordinary={id:0,covered:true,verified:true};
const plan={...ordinary,id:1,join:300};
const frame={route:7,decision:10,at:0,fresh:true,offRoute:true,matched:true,
  trusted:true,exit:100,target:400,stop:null,moving:true,direction:true,inTime:true,ordinary,plan};
const held=decide(null,frame).state;
const tick=(s,patch)=>decide(s,{...frame,at:s.at+1000,...patch});

test('hold a directed plan across pieces and use only current geometry',()=>{
  let s=held;
  for (let i=0;i<30;i++) {
    const current={...plan,piece:i%3,distance:500-i};
    const out=tick(s,{plan:current,direction:i%2===1,moving:false,inTime:false});
    assert.equal(out.path,current);
    s=out.state;
  }
});

test('no target, movement, time or ordered visit evidence means no admission',()=>{
  for (const change of [{moving:false},{direction:false},{trusted:false},{inTime:false},
      {stop:250},{stop:undefined},{exit:300},{target:299},{plan:{...plan,verified:false}},
      {plan:{...plan,covered:false}},{reversed:true}])
    assert.equal(decide(null,{...frame,...change}).path,ordinary);
  assert.equal(decide(null,{...frame,target:300,stop:300}).path,plan);
});

test('release immediately, no oscillation within one decision, restore at next trusted fork',()=>{
  for (const change of [{plan:null},{plan:{...plan,id:2}},{plan:{...plan,join:301}},
    {plan:{...plan,covered:false}},{plan:{...plan,verified:false}},{exit:101},{stop:250},
    {target:350},{trusted:false},{reversed:true},{at:5000}]) {
    const out=tick(held,change);
    assert.equal(out.path,ordinary);
    assert.equal(tick(out.state,{}).path,ordinary);
    assert.equal(tick(out.state,{decision:11}).path,plan);
  }
  assert.equal(tick(held,{ordinary:{...ordinary,covered:false},plan:null}).path,null);
});

test('GPS gaps, old events, rejoin and a file change cannot carry instructions',()=>{
  for (const patch of [{fresh:false},{offRoute:false},{matched:false},{at:0},{decision:9}]) {
    const out=tick(held,patch);
    assert.equal(out.path,null);
    assert.equal(tick(out.state,{}).path,ordinary);
  }
  assert.equal(tick(held,{route:8,direction:false}).path,ordinary);
});

test('all 4096 six-fix combinations have at most one forward interval',()=>{
  const changes=[{}, {direction:false}, {plan:{...plan,covered:false}}, {fresh:false}];
  for (let mask=0;mask<4096;mask++) {
    let s=null, active=false, entries=0;
    for (let i=0;i<6;i++) {
      const f={...frame,at:1000*i,...changes[(mask>>(2*i))&3]};
      const out=decide(s,f);
      if (out.path===plan && !active) entries++;
      active=out.path===plan;
      if (active) assert.ok(f.fresh && f.plan.covered);
      s=out.state;
    }
    assert.ok(entries<=1);
  }
});

import {follow} from './wayback_stability.mjs';
test('distance evidence requires motion, a better known join and a single consistent plan',()=>{
 const run=(ds,patch={})=>{
   let state=null;
   return ds.map((distanceDm,i)=>{
     const out=follow(state,{...frame,at:i*1000,exit:100,target:60000,
       ordinary:{...ordinary,distanceDm:200,join:100},plan:{...plan,distanceDm,join:50000},...patch});
     state=out.state;
     return out.path?.id;
   });
 };
 const ds=[4000,3960,3920,3880,3885,3935,3800,3650,3500,3350];
 assert.deepEqual(run(ds),[0,0,0,1,1,0,0,0,0,0]);
 for(const patch of [{moving:false},{moving:undefined},{stop:40000},{trusted:false},
    {ordinary:{...ordinary,distanceDm:100,join:300}},{inTime:false}])
    assert(run(ds,patch).every(id=>id===0));
 assert(run([9000,8960,8920,8880]).every(id=>id===0));
});
