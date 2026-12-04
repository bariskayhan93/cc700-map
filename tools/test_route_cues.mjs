// Riding cues of the page (4 Dec, docs/research/guidance-cues-2026-12-04.md): the arrow by angle, the spacing of a cue
// that is not a turn, and the rough-way note. Synthetic geometry; the stock card shows six arrows only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRoute, turnCode, TURN } from '../js/route.js';
const encoder = new TextEncoder();
const point = ([x,y]) => [y/111320,x/111320,0];
const road = (name,xy) => ({name,kind:1,pts:xy.map(point)});
const build = (xy,lines) => buildRoute({name:'Synthetic cues',pts:xy.map(point),wpts:[]},lines,{id:'test',nameImage:text=>encoder.encode(text),map:{}});

test('arrow by angle: straight under 20, slight 20 to under 40, turn from 40, U-turn from 160',()=>{
  assert.deepEqual([0,19.9,20,39.9,40,120,159.9,160,180].map(a=>turnCode(a)),[0,0,4,4,3,3,3,5,5]);
  assert.deepEqual([-20,-39.9,-40,-160].map(a=>turnCode(a)),[2,2,1,5]);
});

// a right turn from a road that continues, then `name` metres of road B and road C without a turn. The leg after the
// turn wiggles (+-4 m every 20 m, under the 20-degree turn limit, so the section stays one record): a straight leg gets one track point per 100 m, and the
// road name is then seen 100 m later. With `name` 20 the name change is 40 m after the turn; with 80 it is 100 m after it.
function afterTurn(name){
  const leg=[]; for(let x=20;x<=240;x+=20)leg.push([x,300+((x/20)%2?4:-4)]);
  return build([[0,0],[0,300],...leg],[road('A',[[0,0],[0,450]]),road('B',[[-60,300],[name,300]]),road('C',[[name,300],[600,300]])]);
}
test('a road-name cue within 50 m after a turn is dropped; the turn names the longer road',()=>{
  const r=afterTurn(20);
  assert.deepEqual(r.sections.map(s=>[s.type,s.dir,s.name]),[[1,3,'A'],[2,0,'C']]);
  assert.equal(r.sections[1].caption,'C');   // the card shows the caption of the record after the turn
});
test('a road-name cue 100 m after a turn stays',()=>{
  assert.deepEqual(afterTurn(80).sections.map(s=>[s.type,s.dir,s.name]),[[1,3,'A'],[1,0,'B'],[2,0,'C']]);
});

// A fork of `deg` degrees with a 3 m GPS noise on the approach. The arrow comes from the mapped road headings: the
// shape angle of the noisy track reads over 40 degrees on a 25-degree fork. Live turn policy (legacy).
const gauss = seed => { const random=()=> (seed=seed*16807%2147483647)/2147483647; return () =>Math.sqrt(-2*Math.log(random()))*Math.cos(2*Math.PI*random()); };   // 3 m GPS noise, a fixed seed
function noisyFork(deg,seed){
  const gaussian = gauss(seed);
  const end=[120*Math.sin(deg*Math.PI/180),100+120*Math.cos(deg*Math.PI/180)],shape=[];
  for(let y=0;y<=100;y+=5)shape.push([0,y]); for(let d=5;d<=120;d+=5)shape.push([d*Math.sin(deg*Math.PI/180),100+d*Math.cos(deg*Math.PI/180)]);
  return build(shape.map(([x,y])=>[x+3*gaussian(),y+3*gaussian()]),[road('main',[[0,0],[0,100],[0,250]]),road('fork',[[0,100],end])]);
}
test('a 25-degree fork keeps its slight arrow on a noisy approach (four seeds)',()=>{
  for(const seed of [7,33,50,54]) { const s=noisyFork(25,seed).sections.find(s=>s.dir); assert.deepEqual([s.dir,Math.round(s.deg)],[TURN.SLIGHT_RIGHT,25],`seed ${seed}`); }
});
test('a 45-degree fork has the full arrow',()=>{
  const s=noisyFork(45,7).sections.find(s=>s.dir); assert.deepEqual([s.dir,Math.round(s.deg)],[TURN.RIGHT,45]);
});

test('rough note: zero on a plain road; the unused German qualifier words are gone',()=>{
  const r=build([[0,0],[0,400]],[road('A',[[0,0],[0,450]])]);
  assert.equal(r.rough,0);
  assert.equal('q' in r.sections[0],false);
});
