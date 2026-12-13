// Geometry establishes display context, never connectivity.
import {readFar, FAR} from './far_map.js';
import {readFile} from './preview.js';
import {HANDOVER_M} from './mapsec.js';

function distance2([x,y], [a,b,c,d]) {
  const u=c-a, v=d-b, f=Math.max(0,Math.min(1,((x-a)*u+(y-b)*v)/(u*u+v*v || 1)));
  return (x-a-u*f)**2+(y-b-v*f)**2;
}

// Metres. A segment's radius neighbourhood is convex. Accept a whole interval
// only if a single segment covers both ends. Subdivide across street seams.
// Unresolved sub-half-metre intervals are conservatively counted as gaps.
export function corridor(lines, radius) {
  const size=Math.max(50,radius), grid=new Map(), limit=radius**2;
  for (const line of lines) for (let i=1;i<line.length;i++) {
    const [a,b]=line[i-1], [c,d]=line[i], s=[a,b,c,d];
    for (let x=Math.floor((Math.min(a,c)-radius)/size);x<=Math.floor((Math.max(a,c)+radius)/size);x++)
      for (let y=Math.floor((Math.min(b,d)-radius)/size);y<=Math.floor((Math.max(b,d)+radius)/size);y++) {
        const key=x+65536*y;
        if (!grid.has(key)) grid.set(key,[]);
        grid.get(key).push(s);
      }
  }
  return function covers(a,b) {
    const list=grid.get(Math.floor(a[0]/size)+65536*Math.floor(a[1]/size));
    if (!list) return false;
    let start=false;
    for (const s of list) if (distance2(a,s)<=limit) {
      if (distance2(b,s)<=limit) return true;
      start=true;
    }
    if (!start || Math.hypot(a[0]-b[0],a[1]-b[1])<=0.5) return false;
    const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    return covers(a,mid) && covers(mid,b);
  };
}

// Accept an interval when one test covers it whole; otherwise split it at the middle (a seam between two tests).
// Unresolved sub-half-metre intervals count as gaps, as in corridor.
export function either(...tests) {
  return function covers(a,b) {
    if (tests.some(t => t(a,b))) return true;
    if (Math.hypot(a[0]-b[0],a[1]-b[1])<=0.5) return false;
    const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    return covers(a,mid) && covers(mid,b);
  };
}

// The far map is the border of Way Back (13 Dec, owner: one reach for both): a piece must lie inside the far-map reach
// (inside, the same exact route distance as js/far_map.js distanceMap). In the detail band (HANDOVER_M of the route) the
// unit draws the detail map and the Way Back line itself, so no drawn street is needed there: the detail map hides short
// and unnamed service roads that Way Back uses (js/osm.js kind). Beyond the band a far-map or detail line must be
// within the tolerance. docs/reports/wayback-coverage-loss-2026-12-13.md: without the band 7 points of coverage were lost.
export function mapContext(routeBytes, farBytes, route, metres, tolerance=10) {
  if (!farBytes || !(metres>0)) return null;
  const {frame:f,cells}=readFar(farBytes);
  const xy=([lat,lon])=>[(Math.round(lon*1e7)-f.lon0E7)*f.lonU/1048576,
    (Math.round(lat*1e7)-f.lat0E7)*f.latU/1048576];
  const lines=[];
  for (const {items} of cells) for (const {cls,pts} of items)
    if (cls>=FAR.MAIN && cls<=FAR.PATH) lines.push(pts.map(([x,y])=>[x/16,y/16]));
  for (const block of readFile(routeBytes).blocks) for (const e of block)
    if (e.points && [5,6,7,8,10].includes(e.style&15)) lines.push([e.center,...e.points].map(xy));
  const line=route.map(r=>xy(r.point));
  return {xy, inside:corridor([line],metres), drawn:either(corridor(lines,tolerance), corridor([line],Math.min(HANDOVER_M,metres)))};
}

// The graph edges inside the context (inside the far-map border and on a drawn street or in the detail band).
// Display geometry only removes edges; it never adds a connection.
export function withinMap(graph, {xy, inside, drawn}) {
  const at = new Map(graph.nodes.map(n => [n.id, n.point]));
  return {...graph, edges: graph.edges.filter(e => {
    const p = at.get(e.from), q = at.get(e.to);
    if (!p || !q) return false;
    const a = xy(p), b = xy(q);
    return inside(a, b) && drawn(a, b);
  })};
}
