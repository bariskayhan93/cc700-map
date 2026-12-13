// PC replay of synthetic approaches on the actual thinned format 4 tree.
import {makeFrame,encodeWaybackV4,decodeWaybackV4} from '../js/wayback_format.js';
import {greyFlags} from '../js/wayback_grey.js';
import {coverage,evidence} from './wayback_coverage.mjs';
import {advance,rising,observe,spaced,supports,pack,find} from './wayback_direction.mjs';
import {runCore} from './wayback_core_host.mjs';

const routeId=new Uint8Array(16);
const key=([x,y])=>[x>>1,y>>1].join();
function unique(keys) {
  const m=new Map();
  keys.forEach((k,i)=>m.set(k,m.has(k)?null:i));
  return m;
}

// Retain only paired, reversible approaches. Check both the source chain
// and its decoded shape. A coincident point cannot supply an extra edge.
function pairs(nodes,best,lookup,context,d,f) {
  const losses={source:0,identity:0,coverage:0}, records=[];
  const src=unique(nodes.map(n=>key(f.toUnits(n.point))));
  const dec=unique(d.nodes.map(n=>key([n.x,n.y])));
  const decoded=d.nodes.map(n=>({...n,point:f.toE7(n.x,n.y).map(x=>x/1e7)}));
  const links=unique(d.extras.map(e=>[Math.min(e.a,e.b),Math.max(e.a,e.b)].join()));
  const index=i=>{
    const k=key(f.toUnits(nodes[i].point));
    return src.get(k)===i?dec.get(k):null;
  };
  function valid(a,b) {
    const flags=evidence(nodes,new Map([[a,{via:b}]]),lookup);
    if (flags.unknown || flags.exit || flags.access) return false;
    for (let i=a,j=b;j!==-1;i=j,j=nodes[j].next) {
      const rev=lookup(nodes[j].point,nodes[i].point);
      if (!rev || rev.edge.exit) return false;
    }
    return true;
  }
  function path(a,b) {
    const out=[a,b];
    while (decoded[b].next!==-1) { b=decoded[b].next; out.push(b); }
    return out;
  }
  const covered=(a,b)=>coverage(decoded,new Map([[a,{via:b}]]),context).kept.size===1;
  for (const [i,{via}] of best) {
    if (!valid(i,via) || !valid(i,nodes[i].next)) { losses.source++; continue; }
    const a=index(i), b=index(via), extra=links.get([Math.min(a,b),Math.max(a,b)].join());
    if (a==null || b==null || extra==null || !d.extras[extra].toA || !d.extras[extra].toB) {
      losses.identity++; continue;
    }
    const ordinary=path(a,decoded[a].next), forward=path(a,b);
    function matches(chain,j) {
      let t=1;
      while (j!==-1) {
        const idx=index(j);
        if (idx===null || (idx!==undefined && idx!==chain[t++])) return false;
        j=nodes[j].next;
      }
      return t===chain.length;
    }
    if (!matches(ordinary,nodes[i].next) || !matches(forward,via)) { losses.identity++; continue; }
    if (!covered(a,b) || !covered(a,decoded[a].next)) { losses.coverage++; continue; }
    records.push({ids:ordinary.slice(0,-1).slice(0,5),extra,toA:d.extras[extra].a===b,
      dm:decoded[a].distM*10,ordinary,forward});
  }
  return {losses,records};
}

// Up to 21 one-second fixes. Positions from the decoded polyline,
// approaching the fork. Repeat with a deterministic 3 m radial offset.
function approach(chain,d,f,noise,speed) {
  const fixes=[];
  let length=0;
  for (let j=1;j<chain.length && fixes.length<21;j++) {
    const a=d.nodes[chain[j-1]], b=d.nodes[chain[j]], dx=b.x-a.x,dy=b.y-a.y;
    const m=Math.hypot(dx,dy)/16;
    if (!m) continue;
    while (fixes.length<21 && fixes.length*speed<=length+m) {
      const u=(fixes.length*speed-length)/m, r=fixes.length*2.4+chain[0];
      const [latE7,lonE7]=f.toE7(a.x+dx*u+16*noise*Math.cos(r),a.y+dy*u+16*noise*Math.sin(r));
      fixes.push({latE7,lonE7,flags:3,maxPoints:0});
    }
    length+=m;
  }
  return fixes.reverse();
}

export function replay({model,bytes,lookup,context,best,reach}) {
  const start=performance.now();
  const f=makeFrame(model.nodes.map(n=>n.point),{mid:true});
  const file=encodeWaybackV4(model,routeId,greyFlags(bytes,f));
  const encoded=performance.now();
  const d=decodeWaybackV4(file);
  const dec=performance.now();
  const {records,losses}=pairs(model.nodes,best,lookup,context,d,f);
  const table=pack(records), compact=pack(records,1);
  console.log({reach,v4:file.length,encodeMs:encoded-start,decodeMs:dec-encoded,
    paired:records.length,losses,compact:compact.length,table:table.length,pairMs:performance.now()-dec});
  const trials=[], conditions=[[5,0],[5,3],[2,3],[0,3],[0,8],[0,"drift"]];
  for (const record of records) for (const side of ['ordinary','forward']) for (const [speed,noise] of conditions) {
    trials.push({record,side,noise,speed,fixes:noise==="drift"
      ? approach(record[side],d,f,0,1) // static rider, error shrinks along path by 1 m/s
      : approach(record[side],d,f,noise,speed),
      keep:0,history:[],runs:[],spaced:[],seen:false,wrong:false,riseSeen:false,riseWrong:false});
  }
  for (let step=20;step>=0;step--) {
    const active=trials.filter(t=>t.fixes.length>step);
    if (!active.length) continue;
    const lines=active.map(t=>({...t.fixes.at(-1-step),keep:t.keep}));
    const matches=runCore(file,routeId,lines,{defines:['WB_TICK_ONLY','WB_TIE','WB_BONUS']});
    active.forEach((t,i)=>{
      const fix={...matches[i],fresh:true,offRoute:true,route:1,at:(20-step)*1000};
      t.keep=fix.state?fix.piece+1:0;
      t.history=observe(t.history,fix);
      t.runs=observe(t.runs,fix,true);
      t.spaced=spaced(t.spaced,fix);
      const r=fix.state && find(table,fix.piece);
      t.s=advance(t.s,fix,d.nodes[fix.piece]?.next);
      t.rise=rising(t.s,fix.state && find(compact,fix.piece,1));
      // How much time would a second confirmation at this fork cost?
      const vote=t.rise && fix.piece===t.record.ids[0];
      if (vote && step>=1) t.early=true;
      if (vote && t.prevVote) {
        t.twice=true;
        if (step>=1) t.twiceEarly=true;
      }
      if (!vote && t.prevVote) t.lost=true;
      t.prevVote=vote;
      if (t.rise) {
        if (fix.piece===t.record.ids[0]) t.riseSeen=true;
        else t.riseWrong=true;
      }
      if (supports(t.spaced,r,4)) {
        if (fix.piece===t.record.ids[0]) t.seen=true;
        else t.wrong=true;
      }
    });
  }
  for (const [speed,noise] of conditions) for (const side of ['ordinary','forward']) {
    const row={speed,noise,side,rise:0,riseSeen:0,riseWrong:0,anyTime:0,otherFork:0,otherKey:0,sameKey:0};
    for (const t of trials.filter(t=>t.speed===speed && t.noise===noise && t.side===side)) {
      for (const k of ['early','twice','twiceEarly','lost']) row[k]=(row[k]??0)+Number(!!t[k]);
      if (t.rise && t.s.piece===t.record.ids[0]) row.rise++;
      if (t.riseSeen) row.riseSeen++;
      if (t.riseWrong) row.riseWrong++;
      if (t.seen) row.anyTime++;
      if (t.wrong) row.otherFork++;
      const r=t.history.length && find(table,t.history[0].piece);
      if (r && r.ids[0]===t.record.ids[0]) row.sameKey++;
      for (const k of [2,3,4,5]) for (const h of ['history','runs','spaced']) {
        const hit=supports(t[h],r,k);
        if (hit && r.ids[0]!==t.record.ids[0]) {
          if (k===4 && h==='spaced') row.otherKey++;
          continue;
        }
        row[h+k]=(row[h+k]||0)+Number(hit);
      }
    }
    console.log(JSON.stringify(row));
  }
}
