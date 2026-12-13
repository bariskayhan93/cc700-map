// Host-only opportunity screen. No new graph connections, no instructions for a rider.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {buildWaybackModel, REACH} from '../js/wayback_tree.js';

// Resolve each existing chain once. A wide span of nearby GPX samples could
// represent distinct visits. Never pick the latest progress from that span.
function terminals(nodes) {
  const end = new Int32Array(nodes.length).fill(-1);
  const stack = [];
  for (let i = 0; i < nodes.length; i++) {
    let v = i;
    while (end[v] === -1 && nodes[v].next !== -1) {
      end[v] = -2;
      stack.push(v);
      v = nodes[v].next;
    }
    if (end[v] === -2) throw Error('cyclic return');
    if (end[v] === -1) end[v] = v;
    while (stack.length) end[stack.pop()] = end[v];
  }
  return end;
}

// Hypothesis: the ordinary join is the missed exit. The target lies H metres
// beyond it (or at route end). Never compare across a required visit.
// Use the least favourable ends of both sample ranges for the saving.
export function screen({nodes, extras}, rideLimit, length, horizon, stops = []) {
  const end = terminals(nodes);
  const best = new Map();
  let examined = 0, uncertain = 0, tooFar = 0, blocked = 0;
  function consider(a, b, meters) {
    if (nodes[a].next === -1 || end[a] === end[b]) return;
    examined++;
    const x = nodes[end[a]].progress, y = nodes[end[b]].progress;
    if (!x.length || !y.length || x.at(-1)-x[0] > 20 || y.at(-1)-y[0] > 20) {
      uncertain++;
      return;
    }
    const ride = meters + nodes[b].dist;
    if (ride > rideLimit) { tooFar++; return; }
    if (y.at(-1) > Math.min(length, x[0] + horizon)) return;
    if (stops.some(s => s >= x[0] && s < y.at(-1))) { blocked++; return; }
    const saving = y[0] - x.at(-1) - (ride - nodes[a].dist);
    if (saving > 0 && y[0] > x.at(-1) && saving > (best.get(a)?.saving ?? 0))
      best.set(a, {via: b, ride, saving});
  }
  for (const e of extras) {
    if (e.toB) consider(e.a, e.b, e.meters);
    if (e.toA) consider(e.b, e.a, e.meters);
  }
  return {examined, uncertain, tooFar, blocked, best};
}

// A local saving assumes the entire chosen suffix stays unchanged.
// Also flag proposed edits which would redirect upstream nodes.
export function dependencies(nodes, best) {
  function touches(i) {
    for (; i !== -1; i = nodes[i].next) if (best.has(i)) return true;
    return false;
  }
  const parents = new Set(nodes.map(n => n.next));
  let shared = 0, cascades = 0;
  for (const [a, {via}] of best) {
    if (parents.has(a)) shared++;
    if (touches(via)) cascades++;
  }
  return {shared, cascades};
}

export async function fromRegion(file, region) {
  const {readNativeRoute} = await import('../js/native_route.js');
  const {bytesSource} = await import('../js/osm_pbf.js');
  const {loadOSM, convertCells} = await import('../js/osm.js');
  const {loadWaybackSnapshot} = await import('../js/wayback.js');
  const {buildTransitionGraph} = await import('../js/recovery_transitions.js');
  const {bikeWayPolicy} = await import('../js/recovery_graph.js');
  const route = readNativeRoute(fs.readFileSync(file));
  const src = bytesSource(fs.readFileSync(region));
  const start = performance.now();
  const data = await loadOSM(route.map(n => n.point), null,
    {get:async () => null, put:async () => {}}, {
      coverageMeters:1000, waybackMeters:3200,
      region:{cellTime:() => 1, async convert(keys) {
        const cells = new Map();
        cells.stats = await convertCells(src, keys, {onCell:(k,v) => cells.set(k,v)});
        console.log({cells:keys.length, conversion:cells.stats});
        return cells;
      }}
    });
  const {waybackCells} = data;
  const snapshot = await loadWaybackSnapshot(route, 'line3k', waybackCells);
  const t = performance.now();
  const graph = buildTransitionGraph(snapshot, {unsupportedRestrictions:'keep',
    wayPolicy:t => t.motorroad && t.motorroad !== 'no' ? {reason:'motorroad'} : bikeWayPolicy(t)});
  console.log({sourceMs:t-start, graphMs:performance.now()-t});
  return {graph, route, snapshot, far:waybackCells.far, data};
}

const median = xs => xs.slice().sort((a,b) => a-b)[Math.floor(xs.length/2)];
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Accept the existing join_sim_build cache or a minimal {graph,route} snapshot.
  const [, , file, region] = process.argv;
  if (!file) throw Error('expected route.bin region.osm.pbf or cache.json');
  const {graph, route} = region ? await fromRegion(file, region) : JSON.parse(fs.readFileSync(file));
  for (const [reach, {ride}] of Object.entries(REACH)) {
    const times = [], scans = [];
    let model;
    for (let i = 0; i < 6; i++) {
      const t = performance.now();
      model = buildWaybackModel(graph, route, {reach});
      if (i) times.push(performance.now()-t);
    }
    const run = h => screen(model, ride, route.at(-1).progress/100, h);
    for (let i = 0; i < 12; i++) {
      const t = performance.now();
      run(1000);
      if (i) scans.push(performance.now()-t);
    }
    const ms = xs => [Math.min(...xs), median(xs), Math.max(...xs)].map(x => +x.toFixed(2));
    console.log({reach, nodes:model.nodes.length, extras:model.extras.length,
      treeMs:ms(times), screenMs:ms(scans)});
    for (const horizon of [250,500,1000,2000]) {
      const {best, ...stats} = run(horizon);
      const savings = [...best.values()].map(v => v.saving);
      console.log({horizon, ...stats, origins:best.size, over100:savings.filter(x=>x>100).length,
        medianM:best.size ? Math.round(median(savings)) : null,
        ...dependencies(model.nodes, best)});
    }
  }
}
