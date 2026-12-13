export {corridor,mapContext} from '../js/wayback_coverage.js';

// Always test the connecting piece and the unchanged suffix. Never infer
// coverage from the origin, the advertised radius or a non-grey flag.
export function coverage(nodes,best,context) {
  const result={outside:0,gap:0,missing:0,kept:new Map()};
  if (!context) { result.missing=best.size; return result; }
  const {xy,inside,drawn}=context;
  for (const [a,choice] of best) {
    let p=xy(nodes[a].point), visible=true, within=true, steps=0;
    for (let i=choice.via;i!==-1;i=nodes[i].next) {
      if (++steps>nodes.length) throw Error('cyclic return');
      const q=xy(nodes[i].point);
      if (!inside(p,q)) { within=false; break; }
      if (visible && !drawn(p,q)) visible=false;
      p=q;
    }
    if (!within) result.outside++;
    else if (!visible) result.gap++;
    else result.kept.set(a,choice);
  }
  return result;
}

// Reconstruct the generator's <=100 m split identities. A coordinate indexes
// possible records only. Multiple identities or parallel ways mean unknown.
// Consecutive directed pieces must share the same source ID or split identity.
export function provenance(graph, snapshot) {
  const way=new Map(snapshot.ways.map(w=>[w.id,w.tags]));
  const points=new Map(), id=new Map(), links=new Map();
  function add(k,p) {
    points.set(k,p);
    const key=p.join();
    if (id.has(key) && id.get(key)!==k) id.set(key,null);
    else id.set(key,k);
  }
  const index=new Map(graph.nodes.map((n,i)=>[n.id,i]));
  for (const n of graph.nodes) add(n.id,n.point);
  for (const e of graph.edges) {
    const [lo,hi]=index.get(e.from)<index.get(e.to)?[e.from,e.to]:[e.to,e.from];
    const a=points.get(lo), b=points.get(hi), n=Math.max(1,Math.ceil(e.meters/100));
    const seq=[lo];
    for (let j=1;j<n;j++) {
      const t=j/n, k=[lo,hi,j,n].join('/');
      add(k,[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
      seq.push(k);
    }
    seq.push(hi);
    if (e.from!==lo) seq.reverse();
    for (let j=1;j<seq.length;j++) {
      const k=seq[j-1]+'>'+seq[j];
      links.set(k,links.has(k) ? null : e);
    }
  }
  return (a,b)=>{
    const from=id.get(a.join()), to=id.get(b.join());
    const edge=links.get(from+'>'+to);
    if (!edge || !way.has(edge.way)) return null;
    return {edge,tags:way.get(edge.way)};
  };
}

export function evidence(nodes,choices,lookup) {
  const counts={unknown:0,exit:0,access:0,grade2:0,contraflow:0,reverseApproach:0,bothApproaches:0};
  for (const [a,{via}] of choices) {
    const flags=new Set();
    if (lookup(nodes[via].point,nodes[a].point)) flags.add('reverseApproach');
    let u=a;
    for (let v=via;v!==-1;v=nodes[v].next) {
      const s=lookup(nodes[u].point,nodes[v].point);
      u=v;
      if (!s) { flags.add('unknown'); continue; }
      const {edge,tags:t}=s;
      if (edge.exit) flags.add('exit');
      if ((t.bicycle && !['yes','permissive','designated','official'].includes(t.bicycle)) ||
          Object.keys(t).some(k=>/^(access|vehicle|oneway|bicycle):/.test(k) && k!=='oneway:bicycle'))
        flags.add('access');
      if (t.highway==='track' && t.tracktype==='grade2') flags.add('grade2');
      if (['yes','1','true','-1'].includes(t.oneway) && ['no','false','0'].includes(t['oneway:bicycle']))
        flags.add('contraflow');
    }
    for (const k of flags) counts[k]++;
    // Can the rider also have arrived along the ordinary return in reverse?
    if (flags.has('reverseApproach')) {
      let i=a;
      while (nodes[i].next!==-1 && lookup(nodes[nodes[i].next].point,nodes[i].point)) i=nodes[i].next;
      if (nodes[i].next===-1) counts.bothApproaches++;
    }
  }
  return counts;
}
