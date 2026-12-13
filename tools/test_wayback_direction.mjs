import test from 'node:test';
import assert from 'node:assert/strict';
import {advance,rising,observe,spaced,supports,pack,find} from './wayback_direction.mjs';

const rec={ids:[7,8,9],extra:17,toA:true,dm:200};
const fix=(distanceDm,i,piece=7)=>({piece,distanceDm,at:i*1000,state:1,offRoute:true,fresh:true,route:1});
const replay=values=>values.reduce((s,v,i)=>advance(s,fix(v,i),8),null);

test('trial table matches exact piece and preserves directed extra',()=>{
  const b=pack([{...rec,ids:[23],toA:false},rec,{...rec,ids:[1]}]);
  assert.equal(b.length,60);
  assert.deepEqual(find(b,7),rec);
  assert.equal(find(b,23).toA,false);
  assert.equal(find(b,2),null);
  assert.equal(find(pack([]),7),null);
});

test('a long forest piece supports motion without four different roads',()=>{
  const fixes=[50,100,150,200].map((dm,i)=>fix(dm,i));
  assert.ok(supports(fixes.reduce((h,f)=>observe(h,f),[]),rec,4));
  assert.ok(!supports(fixes.reduce((h,f)=>observe(h,f,true),[]),rec,4));
  assert.ok(supports(fixes.reduce(spaced,[]),rec,4));
  assert.ok(rising(replay([60,80,100,120,140,160,180,200]),rec));
});

test('approaching on another road, decreasing distance or one big jump cannot trigger',()=>{
  assert.equal(rising(replay([350,300,250,200]),rec),false);
  assert.equal(rising(replay([50,50,50,200]),rec),false);
  assert.equal(rising(replay([195,202,198,200]),rec),false);
  const s=replay([50,100,150]);
  assert.equal(rising(advance(s,fix(200,3,9),8),{...rec,ids:[9]}),false);
  assert.equal(rising(advance(s,fix(200,3,9),7),{...rec,ids:[9]}),true);
  assert.equal(rising(s,null),false);
});

test('discard old evidence on GPS loss, rejoin, file change, stale time and reversal',()=>{
  const s=replay([50,100,150,200]);
  for (const change of [{fresh:false},{offRoute:false},{state:0},{route:2},{at:8000},{at:3000},{distanceDm:140}])
    assert.equal(rising(advance(s,{...fix(200,4),...change},8),rec),false);
  assert.equal(rising(replay([...Array(21).fill(50),100,150,200]),rec),false);
  assert.equal(rising(s,{...rec,dm:300}),false);
});

test('counter needs only the key, extra direction and distance',()=>{
  const b=pack([{...rec,ids:[23],toA:false},rec],1);
  assert.equal(b.length,16);
  assert.deepEqual(find(b,7,1),{...rec,ids:[7]});
  assert.equal(find(b,23,1).toA,false);
  assert.equal(find(b,8,1),null);
});
