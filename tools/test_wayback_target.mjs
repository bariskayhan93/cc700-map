import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWaybackModel, REACH} from '../js/wayback_tree.js';
import {screen, dependencies} from './wayback_target.mjs';

function missedTurn(reach) {
  const point = (x,y) => [y/111195,x/111195];
  const nodes = [point(0,0),point(80,0),point(200,0)].map((point,id) => ({point,id}));
  const route = [[0,0,0],[0,100,100],[200,100,300],[200,0,400],[300,0,500]]
    .map(([x,y,d]) => ({point:point(x,y),progress:d*100}));
  return buildWaybackModel({nodes,edges:[{from:1,to:0,meters:80},{from:1,to:2,meters:120}]},route,{reach});
}

for (const [reach, {ride}] of Object.entries(REACH)) {
  test(reach + ' compares to the same target without rewriting the tree', () => {
    const model = missedTurn(reach);
    const original = structuredClone(model);
    assert.equal(model.nodes[1].dist,80);
    // 360 m nominal minus 5 m at each end for sample uncertainty.
    const {best} = screen(model,ride,500,500);
    assert.deepEqual([...best], [[1,{via:3,ride:120,saving:350}]]);
    assert.deepEqual(model,original);
  });
}

test('protect an ordered stop, target boundary and actual ride limit', () => {
  const model = missedTurn('line1k');
  assert.equal(screen(model,2000,500,500,[200]).blocked,1);
  assert.equal(screen(model,2000,500,250).best.size,0);
  assert.equal(screen(model,119,500,500).tooFar,1);
  assert.equal(screen(model,120,500,500).best.size,1);
});

test('reject ambiguous visits, missing progress and cyclic chains', () => {
  const m = missedTurn('line1k');
  m.nodes[2].progress.push(900);
  assert.equal(screen(m,2000,1000,1000).uncertain,1);
  m.nodes[2].progress = [];
  assert.equal(screen(m,2000,1000,1000).uncertain,1);
  m.nodes[0].next = 1;
  assert.throws(() => screen(m,2000,500,500), /cyclic/);
});

test('no reversal of a directed link or connection by identical coordinates', () => {
  const m = missedTurn('line1k');
  m.nodes[3].point = m.nodes[1].point;
  m.extras[0].toB = false;
  m.extras[0].toA = true;
  assert.equal(screen(m,2000,500,500).best.size,0);
  m.extras = [];
  assert.equal(screen(m,2000,500,500).best.size,0);
});

test('detect edits further down a chosen chain and upstream exposure', () => {
  const nodes = [1,2,-1,4,5,-1].map(next => ({next}));
  const edits = new Map([[0,{via:3}],[4,{via:2}]]);
  assert.deepEqual(dependencies(nodes,edits),{shared:1,cascades:1});
});

import {targetPath} from './wayback_target_path.mjs';
import {makeGraph} from './wayback_fixture.mjs';
const graph=makeGraph([[0,0],[150,0],[150,20],[240,0]],[[0,1,'one'],[1,2],[1,3]]);
const options={exit:0,first:1,visits:new Map([[0,0],[2,200],[3,500]]),target:600,
  stops:[],limit:2000,context:{xy:p=>p,inside:()=>true,drawn:()=>true}};
test('a later join wins by total cost, displayed length only measures actual riding',()=>{
  const plan=targetPath(graph,options);
  assert.equal(plan.join,3);
  assert.equal(plan.nodes.length,4); // long first edge split
  assert.equal(Math.round(plan.nodes[0].dist),240);
  assert.equal(Math.round(plan.cost),340);
  assert.equal(plan.nodes.at(-1).dist,0);
  assert.equal(targetPath(graph,{...options,limit:180}).join,2);
  assert.equal(targetPath(graph,{...options,stops:[350]}).join,2);
  assert.equal(targetPath(graph,{...options,visits:new Map([[0,0],[2,200],[3,null]])}).join,2);
});
test('withhold the directed trial on uncertain departure, missing stops, gaps or reversal',()=>{
  for(const change of [{stops:undefined},{stops:[100]},{first:3},{exit:1,first:0,visits:new Map([[1,0],[0,20]])},
    {visits:new Map([[0,null],[2,20]])},{context:null},{context:{...options.context,drawn:()=>false}}])
    assert.equal(targetPath(graph,{...options,...change}),null);
  assert.equal(targetPath({...graph,turnRules:[{}]},options),null);
});
test('two equally short ways to one later join do not choose an arbitrary fork',()=>{
 const g=makeGraph([[0,0],[10,0],[20,10],[20,-10],[30,0],[40,0]],[[0,1],[1,2],[1,3],[2,4],[3,4],[4,5]]);
 for(const e of g.edges)e.meters=10;
 const o={...options,visits:new Map([[0,0],[5,200]])};
 assert.equal(targetPath(g,o),null);
 g.edges.find(e=>e.from===1 && e.to===2).meters++;
 assert.equal(targetPath(g,o).join,5);
});
