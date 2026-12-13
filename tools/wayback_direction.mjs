// PC experiment. A match can support a preference, never authorize a turn.
// Newest piece first. Store at most five observations (or five distinct runs).
export function observe(history,fix,distinct=false) {
  if (!fix || !fix.state || !fix.fresh || !fix.offRoute) return [];
  const prev=history[0];
  if (prev && (fix.at<=prev.at || fix.at-prev.at>=5000 || fix.route!==prev.route ||
      fix.distanceDm<prev.distanceDm-20)) history=[];
  if (distinct && history[0]?.piece===fix.piece) history=history.slice(1);
  return [fix,...history.slice(0,4)];
}

// The normal tree distance should be increasing as we ride away from the
// missed exit. Require a contiguous reversed tree prefix ending near the fork.
export function supports(history,record,k) {
  if (!record || k<2 || k>5 || history.length<k) return false;
  const last=history[0], first=history[k-1];
  if (last.at-first.at>20000 || Math.abs(last.distanceDm-record.dm)>50 ||
      last.distanceDm-first.distanceDm<100) return false;
  let j=0;
  for (let i=0;i<k;i++) {
    if (i && history[i].piece!==history[i-1].piece) j++;
    if (history[i].piece!==record.ids[j]) return false;
  }
  return true;
}

// Trial layout only. One or five 24-bit IDs (first is search key), next extra
// and direction (high bit = use end A), and distance in 2 m steps.
export function pack(records,slots=5) {
  const stride=5+3*slots;
  const b=Buffer.alloc(records.length*stride,255);
  records.slice().sort((a,b)=>a.ids[0]-b.ids[0]).forEach(({ids,extra,toA,dm},i)=>{
    const p=i*stride;
    ids.slice(0,slots).forEach((v,j)=>b.writeUIntLE(v,p+j*3,3));
    b.writeUIntLE(extra+(toA?0x800000:0),p+stride-5,3);
    b.writeUInt16LE(dm/20,p+stride-2);
  });
  return b;
}

export function find(b,key,slots=5) {
  const stride=5+3*slots;
  let lo=0, hi=b.length/stride;
  while (lo<hi) {
    const m=(lo+hi)>>1, p=stride*m, id=b.readUIntLE(p,3);
    if (id<key) lo=m+1;
    else if (id>key) hi=m;
    else {
      const extra=b.readUIntLE(p+stride-5,3);
      return {ids:Array.from({length:slots},(_,i)=>b.readUIntLE(p+3*i,3)).filter(i=>i!==0xffffff),
        extra:extra&0x7fffff,toA:!!(extra&0x800000),dm:b.readUInt16LE(p+stride-2)*20};
    }
  }
  return null;
}

// Keep the live observation and up to four anchors. Always retain a piece
// transition. On the same road, replace the live observation until it is
// at least 4 m past the previous anchor. Never bridge a reset.
export function spaced(history,fix) {
  const next=observe(history,fix);
  if (next.length<3) return next;
  const [live,prev,anchor]=next;
  if (prev.piece===live.piece && prev.distanceDm-anchor.distanceDm<40)
    return [live,...history.slice(1)];
  return next;
}

// Accumulate actual gains over the ordinary matched distance. A piece
// change must walk backwards along the same tree. No coordinate matching.
export function advance(s,fix,parent) {
  if (!fix?.state || !fix.fresh || !fix.offRoute) return null;
  const {piece,at,route,distanceDm:dm}=fix;
  if (!s || s.route!==route || at<=s.at || at-s.at>=5000 || at-s.start>20000 ||
      dm<s.high-50 || (s.piece!==piece && parent!==s.piece))
    return {piece,at,route,dm,start:at,base:dm,high:dm,anchor:dm,gains:0};
  const gain=dm>=s.anchor+30;
  return {...s,piece,at,dm,high:Math.max(s.high,dm),anchor:gain?dm:s.anchor,gains:s.gains+Number(gain)};
}

export function rising(s,r) {
  return !!(s && r && s.piece===r.ids[0] && s.gains>=3 && s.dm-s.base>=100 &&
    s.dm>=s.high-20 && Math.abs(r.dm-s.dm)<=50);
}
