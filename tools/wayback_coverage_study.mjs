import fs from 'node:fs';
import {readNativeRoute} from '../js/native_route.js';
import {buildTransitionGraph} from '../js/recovery_transitions.js';
import {bikeWayPolicy} from '../js/recovery_graph.js';
import {buildWaybackModel, REACH} from '../js/wayback_tree.js';
import {farSection} from '../js/far_map.js';
import {waybackBbox} from '../js/wayback.js';
import {screen,dependencies,fromRegion} from './wayback_target.mjs';
import {mapContext,coverage,provenance,evidence} from './wayback_coverage.mjs';

const [, , file, source, mode]=process.argv;
import {buildRoute} from '../js/route.js';
import {cc27Flags} from '../js/cc27_file.js';

// Regenerate the detail layer from the same region. As in join_sim_build,
// use blank name images of representative width. No files are published.
function rebuild(route,o) {
  const name='D2', pts=route.map(p=>[...p.point,0]);
  const nameImage = t => { const w = Math.min(400, 7 * [...t].length + 4), st = Math.ceil(w / 4), p = new Uint8Array(40 + st * 16).fill(0xff, 40); p.fill(0, 0, 40); p[4] = 8; new DataView(p.buffer).setUint32(16, w, true); new DataView(p.buffer).setUint32(20, 16, true); const o = new Uint8Array(2 + p.length); new DataView(o.buffer).setUint16(0, p.length, true); o.set(p, 2); return o; };
  const layers = {names: true, signals: true, stops: false, trams: false, rough: false, paths: true, details: false, lanes: false};
  const r = buildRoute({name, pts, wpts: []}, o.lines, {speedKmh: 18, id: name, nameImage, areas: o.areas, water: o.water, rails: o.rails, green: o.green,
    wlines: o.wlines, navigationLines: o.navigationLines, trams: [], signals: o.signals, stops: [], landmarks: o.landmarks || [], map: {...layers, blockFlags: cc27Flags({})}});
  return r.file;
}
let snapshot,far,graph,bytes;
if (source.endsWith('.pbf')) {
  const cold=await fromRegion(file,source);
  ({snapshot,far,graph}=cold);
  const start=performance.now();
  bytes=rebuild(cold.route,cold.data);
  console.log({detailMs:performance.now()-start});
} else {
  bytes=fs.readFileSync(file);
  ({snapshot,far}=JSON.parse(fs.readFileSync(source)));
  graph=buildTransitionGraph(snapshot,{unsupportedRestrictions:'keep',
    wayPolicy:t=>t.motorroad && t.motorroad!=='no'?{reason:'motorroad'}:bikeWayPolicy(t)});
}
const route=readNativeRoute(bytes);
console.log({records:route.length,lengthCm:route.at(-1).progress});
let t=performance.now();
const lookup=provenance(graph,snapshot);
console.log({indexMs:performance.now()-t,integrity:snapshot.integrity,blocked:graph.blockedNodes.length,
  restrictions:snapshot.restrictions.length,edges:graph.edges.length});
const contexts=new Map();
for (const [reach,{air,ride}] of Object.entries(REACH)) {
  const model=buildWaybackModel(graph,route,{reach});
  const {best}=screen(model,ride,route.at(-1).progress/100,1000);
  t=performance.now();
  const section=farSection({snapshot,route,bbox:waybackBbox(route,'line3k')},far,undefined,air);
  const built=performance.now();
  contexts.set(air,mapContext(bytes,section?.bytes,route,air));
  console.log({reach,removed:section?.removedLines,size:section?.bytes.length,farMs:built-t,contextMs:performance.now()-built});
  for (const fm of air===3000?[3000,2000,0]:[air]) {
    const start=performance.now();
    const {kept,...loss}=coverage(model.nodes,best,contexts.get(fm));
    const checked=performance.now();
    const stats=evidence(model.nodes,kept,lookup);
    const auditMs=performance.now()-checked;
    const ordinary=new Map([...best.keys()].map(i=>[i,{via:model.nodes[i].next}]));
    const baseline=coverage(model.nodes,ordinary,contexts.get(fm)).kept;
    if (mode==='direction' && fm===air) {
      const {replay}=await import('./wayback_direction_study.mjs');
      const paired=new Map([...kept].filter(([i])=>baseline.has(i)));
      replay({model,bytes,lookup,context:contexts.get(fm),best:paired,reach});
    }
    const either=new Set([...baseline.keys(),...kept.keys()]);
    console.log({fm,total:best.size,...loss,kept:kept.size,over100:[...kept.values()].filter(x=>x.saving>100).length,
      ...stats,...dependencies(model.nodes,kept),checkMs:checked-start,auditMs,ordinary:baseline.size,neither:best.size-either.size});
  }
}
