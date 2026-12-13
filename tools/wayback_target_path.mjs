// Compile one explicitly directed excursion on the host. The caller supplies
// trusted ordered junctions (OSM id -> progress in metres, null for ambiguity).
// Do not infer the rider's departure from the nearest street or the display.
import {MinHeap,splitGraph} from '../js/wayback_tree.js';

export function targetPath(graph,{exit,first,visits,target,stops,limit,context}) {
  const start=visits?.get(exit);
  if (!Number.isFinite(start) || !Number.isFinite(target) || target<=start ||
      !Array.isArray(stops) || !stops.every(Number.isFinite) || !(limit>0) || !Number.isFinite(limit) ||
      !context || graph.turnRules?.length) return null;
  for (const stop of stops) if (stop>=start) target=Math.min(target,stop);
  if(graph.edges.some(e=>!Number.isFinite(e.meters) || e.meters<=0))return null;
  const pts=graph.nodes.map(n=>n.point);
  const directed=graph.edges.filter(e=>e.from!==exit || e.to===first);
  const {edges,index}=splitGraph({nodes:graph.nodes,edges:directed},pts);
  const src=index.get(exit), via=index.get(first);
  if (src===undefined || via===undefined || src===via) return null;
  const adj=new Map();
  for (const e of edges) if (!e.exit) {
    if (!adj.has(e.u)) adj.set(e.u,[]);
    adj.get(e.u).push(e);
  }
  // Start with the specified outgoing segment, never double back to the exit.
  // Stop at the first known route visit on each path. The heap key is actual
  // riding distance. Remaining route distance only ranks eligible joins.
  const queue=new MinHeap(), dist=new Map([[src,0]]), prev=new Map();
  queue.push(0,src);
  const ambiguous=new Set();
  let cost=Infinity, end, tied=false;
  while (queue.size) {
    const [d,u]=queue.pop();
    if (d>cost) break;
    if (d!==dist.get(u)) continue;
    const id=graph.nodes[u]?.id;
    if (u!==src && visits.has(id)) {
      const g=visits.get(id);
      if (Number.isFinite(g) && g>start && g<=target) {
        const score=d+target-g;
        if (score<cost) { cost=score; end=u; tied=false; }
        else if (score===cost) tied=true;
      }
      continue;
    }
    for (const {v,m} of adj.get(u)??[]) {
      const next=d+m;
      const old=dist.get(v)??Infinity;
      if (next>limit || next>old) continue;
      const a=context.xy(pts[u]), b=context.xy(pts[v]);
      if (!context.inside(a,b) || !context.drawn(a,b)) continue;
      // Strictly positive edge lengths settle every equal-cost parent
      // before its child. A reconvergence cannot hide a tied fork.
      if(next===old){
        if(prev.get(v)!==u)ambiguous.add(v);
        continue;
      }
      if(ambiguous.has(u))ambiguous.add(v);else ambiguous.delete(v);
      dist.set(v,next);
      prev.set(v,u);
      queue.push(next,v);
    }
  }
  if (end===undefined || tied || ambiguous.has(end)) return null;
  const path=[];
  for(let i=end;i!==undefined;i=prev.get(i)) path.push(i);
  const nodes=path.reverse().map((i,j)=>({point:pts[i],next:i===end?-1:j+1,dist:dist.get(end)-dist.get(i)}));
  return {nodes,extras:[],join:graph.nodes[end].id,cost};
}
