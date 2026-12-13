// Host policy experiment. The caller supplies a trusted, monotonically increasing
// decision number per mounted route. GPS piece changes never issue a new number.
// A path ID names the same directed plan through the fork across fresh matches.
// Always render from this fix's validated path, never from cached instructions.
const valid=n=>Number.isSafeInteger(n) && n>=0;
const usable=p=>valid(p?.id) && p.covered===true && p.verified===true;
export function decide(previous,f) {
  const ordinary=usable(f.ordinary)?f.ordinary:null;
  const {route,decision,at,exit,target,stop,plan}=f;
  const same=previous && previous.route===route;
  const reset=()=>({state:same?{...previous,mode:'spent'}:null,path:null});
  if (!valid(route) || !valid(at) || !valid(decision) || !f.fresh || !f.offRoute ||
      !f.matched || (same && (at<=previous.at || decision<previous.decision))) return reset();
  const next=mode=>({state:{route,decision,at,mode},path:ordinary});
  const continuing=same && previous.decision===decision;
  if (continuing && (previous.mode==='spent' || at-previous.at>=5000)) return next('spent');
  // Progress values identify ordered visits. null explicitly means no stop left.
  if (!f.trusted || !valid(exit) || !valid(target) || target<=exit ||
      !(stop===null || (valid(stop) && stop>=target)) || f.reversed) return next('spent');
  const eligible=usable(plan) && valid(plan.join) && plan.join>exit && plan.join<=target;
  const held=continuing && previous.mode==='held';
  if (continuing && (previous.exit!==exit || previous.target!==target || previous.stop!==stop))
    return next('spent');
  if (held && (!eligible || previous.id!==plan.id || previous.join!==plan.join))
    return next('spent');
  const context={route,decision,at,exit,target,stop};
  if (!held && !(eligible && f.moving===true && f.direction===true && f.inTime===true))
    return {state:{...context,mode:'waiting'},path:ordinary};
  return {state:{...context,mode:'held',id:plan.id,join:plan.join},path:plan};
}

// Host bridge from two current core matches. Distances are dm, route
// progress is cm. The caller must independently verify movement, the
// departure and the ordinary join. A GPS match alone gives none of them.
export function follow(previous,f) {
  const {plan,ordinary}=f;
  const current=usable(plan) && valid(plan.distanceDm);
  const same=previous?.route===f.route && previous.decision===f.decision &&
    previous.sample?.id===plan?.id && previous.sample?.join===plan?.join;
  let last=same ? previous.sample : null;
  let sample=null, reversed=!!f.reversed;
  if(current){
    const d=plan.distanceDm;
    if(last && d>last.low+50){
      // A bad early projection resets evidence. Once guidance is shown,
      // release it and never reacquire it during this departure.
      if(previous.mode==='held')reversed=true;
      last=null;
    }
    sample={id:plan.id,join:plan.join,low:Math.min(d,last?.low??d)};
    if(f.moving===true){
      const run=last?.run;
      if(!run || f.at-run.at>20000)sample.run={at:f.at,start:d,mark:d,gains:0};
      else sample.run=d<=run.mark-30 ? {...run,mark:d,gains:run.gains+1} : run;
    }
  }
  const run=sample?.run;
  const better=current && usable(ordinary) && valid(ordinary.distanceDm) && valid(ordinary.join) &&
    ordinary.join===f.exit && plan.distanceDm*10-plan.join<ordinary.distanceDm*10-ordinary.join;
  const direction=!!(better && run && run.gains>=3 && run.start-plan.distanceDm>=100);
  const out=decide(previous,{...f,plan:current?plan:null,direction,reversed});
  if(out.state && out.state.mode!=='spent')out.state.sample=sample;
  return out;
}
