// Map data along the route (2 Dec): the longest stretch of the track with no street line within RADIUS metres. Inside
// the map data every point of a ridden track has a street near it, also on a coarse GPX (the owner's 4 routes: 0 m).
// A long stretch means the map data does not cover the route there: outside the loaded file, or a gap in OpenStreetMap.
// This replaces a region border file: it guards what the route needs, for every source.
import { frame, hav } from './geo.js';
const RADIUS = 200, CELL = 100, SAMPLE = 20;
export const STREET_GAP_WARN = 500;                 // metres
// track [[lat, lon]], lines [{pts: [[lat, lon]]}] -> {meters, fromMeters} (route metres from the start)
export function streetGap(track, lines) {
  if (track.length < 2) return {meters: 0, fromMeters: 0};
  const F = frame(track[0][0]), grid = new Map();
  // Index short pieces by their bounding cells, including diagonal crossings.
  // The grid only shortlists segments. Distance decides whether a road is near.
  for (const {pts} of lines) for (let i=1;i<pts.length;i++) {
    const [x,y]=F.m(...pts[i-1]), [u,v]=F.m(...pts[i]);
    const n=Math.max(1,Math.ceil(Math.hypot(u-x,v-y)/CELL)), dx=(u-x)/n, dy=(v-y)/n;
    for(let k=0;k<n;k++){
      const a=x+k*dx,b=y+k*dy,seg={a,b,dx,dy};
      for(let cx=Math.floor(Math.min(a,a+dx)/CELL);cx<=Math.floor(Math.max(a,a+dx)/CELL);cx++)
        for(let cy=Math.floor(Math.min(b,b+dy)/CELL);cy<=Math.floor(Math.max(b,b+dy)/CELL);cy++){
          const key=cx+','+cy;
          if(!grid.has(key))grid.set(key,[]);
          grid.get(key).push(seg);
        }
    }
  }
  function near(x,y){
    for(let i=Math.floor((x-RADIUS)/CELL);i<=Math.floor((x+RADIUS)/CELL);i++)
      for(let j=Math.floor((y-RADIUS)/CELL);j<=Math.floor((y+RADIUS)/CELL);j++)
        for(const {a,b,dx,dy} of grid.get(i+','+j)??[]){
          const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
          if((x-a-t*dx)**2+(y-b-t*dy)**2<=RADIUS**2)return true;
        }
    return false;
  }
  let d = 0, run = 0, runFrom = 0, best = {meters: 0, fromMeters: 0};
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i], len = hav(a, b), n = Math.max(1, Math.ceil(len / SAMPLE));
    for (let k = 0; k < n; k++) {
      const [x, y] = F.m(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n), at = d + len * k / n;
      if (near(x, y)) run = 0; else { if (!run) runFrom = at; run += len / n; if (run > best.meters) best = {meters: Math.round(run), fromMeters: Math.round(runFrom)}; }
    }
    d += len;
  }
  return best;
}
