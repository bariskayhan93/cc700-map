import {MAP_BUDGET} from './map_budget.js';
// Map-space candidates are chosen once for a route, before block clipping.
// Screen-space placement mirrors map.c (28 Nov: the 12 px stock font of the unit, exact widths); v18 retains its
// original eligibility.
// Widths in px of that font, one hex digit for each ASCII character 32..126. The base image holds them; tools/font_widths.py
// checks this table against it and against the table of tools/renderer_host.c.
const NAME_ADV='23566973445634346666666666336665A67676677367687878766769666343666665663663363966664546585554346';
// The width rule of text() in map.c: 4 px and one advance for each character; any other character counts 6 px.
function nameWidth(label) {
  let width = 4;
  for (const ch of label) {
    const index = ch.charCodeAt(0) - 32;
    width += index >= 0 && index < NAME_ADV.length ? parseInt(NAME_ADV[index], 16) : 6;
  }
  return width;
}
const ASCII = { ä:'ae', ö:'oe', ü:'ue', Ä:'Ae', Ö:'Oe', Ü:'Ue', ß:'ss', é:'e', è:'e', á:'a', à:'a' };
export function labelName(name) {
  return String(name ?? '').replace(/[^\x20-\x7e]/gu, ch => ASCII[ch] ?? '')
    .replace(/([Ss])trasse\b/g, '$1tr.').trim().slice(0,23);
}
export function labelBox(label, x, y, width=240, height=256, side=0) {
  if (!label.length || !Number.isInteger(x) || !Number.isInteger(y)) return null;
  const w=nameWidth(label), left=side>0?x+10:side<0?x-10-w:x-Math.trunc(w/2), top=y-7;   // one line of 14 px, its top at y - 7
  if (w>width || left>=width || left+w<=0 || top<1 || top+14>height-1) return null;
  if (left<90 && top+14>height-100) return null;
  return [left,top,left+w,top+14];
}
// As draw_names() in map.c: the POI symbols first (a 14 x 14 px box each, icon: true), then the names; 24 boxes in all.
export function placeLabels(labels, collision=true) {
  const accepted=[], rectangles=[];
  for (const label of labels) {
    const type=poiSymbol(label.style), [x,y]=label.points?.[0] ?? [];
    if (!type || !(x>=-5 && x<245 && y>=-7 && y<263)) continue;
    const rect=[x-7,y-7,x+7,y+7];
    if (collision && (rectangles.length>=24 || rectangles.some(r=>rect[0]<r[2] && rect[2]>r[0] && rect[1]<r[3] && rect[3]>r[1]))) continue;
    accepted.push({...label,icon:true,box:rect}); rectangles.push(rect);
  }
  for (const label of labels) {
    if (!label.label || !label.points?.length) continue;
    for (const side of poiSymbol(label.style) ? [1,-1] : [0]) {
      const box=labelBox(label.label,...label.points[0],240,256,side);
      if (!box) continue;
      const rect=[box[0]-3,box[1]-3,box[2]+3,box[3]+3];
      if (collision && (rectangles.length>=24 || rectangles.some(r=>rect[0]<r[2] && rect[2]>r[0] && rect[1]<r[3] && rect[3]>r[1]))) continue;
      accepted.push({...label,box}); rectangles.push(rect); break;
    }
  }
  return accepted;
}
export const POI_TYPE={supermarket:1,church:2,water:3};
export function poiSymbol(style) {
  const type=style>>>16;
  return (style&0x700f)===0x400c && type<=3 ? type : 0;
}
const compare=(a,b)=>a<b?-1:a>b?1:0;
// cc27 (design 8.6): landmark labels. OSM amenity=drinking_water, amenity=place_of_worship + religion=christian,
// shop=supermarket; the text is the OSM name, else the type word; labelName keeps 23 ASCII characters.
export const LANDMARK_TEXT={water:'Trinkwasser',church:'Kirche',supermarket:'Supermarkt'};
// Conveniences of a ride (28 Nov, the other POI types of js/osm.js): the text is the type word; the OSM name is not shown.
const SUPPLY_TEXT={pharmacy:'Apotheke',bakery:'Bäckerei',bike:'Fahrradladen',repair:'Fahrradwerkstatt',wc:'WC',atm:'Geldautomat',station:'Bahnhof',view:'Aussicht',fuel:'Tankstelle',hospital:'Krankenhaus'};
export function landmarkName(type,name) { return labelName(SUPPLY_TEXT[type] ?? (name || LANDMARK_TEXT[type] || '')); }
// Kind of a name: bits 12-14 of the style of a label entry, as F_WATER, F_GREEN and F_POI in firmware/mapdraw/map.c. The
// unit colours a name by its kind; NAME_COLOUR holds the same RGB values as name_rgb() there (street, water, green, POI).
export const NAME_KIND={street:0,water:0x1000,green:0x2000,poi:0x4000};
export const NAME_COLOUR=['#000000','#1f6fd0','#2a8f2a','#a52a2a'];
export const nameKind=style=>style&NAME_KIND.water?1:style&NAME_KIND.green?2:style&NAME_KIND.poi?3:0;
// Order of the names of a block, the smaller first (40 names, MAP_BUDGET.labelBytes).
const ORDER={route:0,water:1,landmark:2,green:3,street:4,supply:5,path:6};
const STEP=10, CLEAR=20, REACH=300, TOUCH=5, ROOM=60;   // ROOM: room to the edge that is enough for a name
// 1 Dec: the unit draws the route over the map, so a name or a symbol on the route line is hidden. The map turns with the
// rider: keep out of a circle round the anchor. Stock level 15 = 2.99 m per px; the route line is 10 px (5 px each side
// of its centre), a 2 px gap. A name: half its width and half its 14 px line; a symbol: its 13 px disc (radius 6.5 px).
const PX_M=2.99, ROUTE_PX=5+2;
export const SYMBOL_CLEAR=Math.ceil((6.5+ROUTE_PX)*PX_M);   // 41 m
export const nameClear=name=>Math.max(CLEAR,Math.ceil((Math.hypot(nameWidth(name)/2,7)+ROUTE_PX)*PX_M));
// Direction (unit vector) from the route line to the point x, y in metres, and its distance; on the line: to the right
// of the route heading (the unit writes the name of a symbol to its right).
function away(x,y,near,lim) {
  const [d,h]=near(x,y,lim), gx=near(x+0.5,y,lim)[0]-near(x-0.5,y,lim)[0], gy=near(x,y+0.5,lim)[0]-near(x,y-0.5,lim)[0], g=Math.hypot(gx,gy);
  return g<0.5 ? {d,u:[Math.sin(h),-Math.cos(h)]} : {d,u:[gx/g,gy/g]};
}
// The name of a symbol: the unit writes it to the right of the symbol (map.c text(): x + 10 to x + 10 + width, y - 7 to
// y + 7). A rider at each RIDE m of the route (heading-up, as js/preview.js draw()): true when the route line (ROUTE_PX
// px from its centre) meets that name in more than BESIDE_SHARE of the frames that show the symbol. route: [[x, y] in
// metres, ...]; near: the route corridor. Simulation of 4 routes (tools/label_route_cover.mjs, 1 Dec): 0 drops too many names (home route 0.24
// names beside a symbol per frame), 0.5 leaves 19 % of them covered; 0.25: 0.42 per frame, 1.2 % covered.
const RIDE=25, BESIDE_SHARE=0.25;
const segBox=(a,b,r)=>{   // segment a-b meets the rectangle r = [x0, y0, x1, y1] (Liang-Barsky clip)
  let t0=0,t1=1;const dx=b[0]-a[0],dy=b[1]-a[1];
  for(const [p,q] of [[-dx,a[0]-r[0]],[dx,r[2]-a[0]],[-dy,a[1]-r[1]],[dy,r[3]-a[1]]]) {
    if(!p){if(q<0)return false;continue;} const t=q/p; if(p<0){if(t>t1)return false;if(t>t0)t0=t;}else{if(t<t0)return false;if(t<t1)t1=t;}
  }
  return true;
};
export function besideCovered(m,name,route,near) {
  const w=nameWidth(name), reach=(10+w+ROUTE_PX)*PX_M+30, view=700;
  if(near(...m,reach)[0]>=reach)return false;   // no route point within reach (points 20 m apart; the 30 m margin)
  const local=[];   // route segments that can reach the name
  for(let i=1;i<route.length;i++){const a=route[i-1],b=route[i];
    if(Math.min(a[0],b[0])-reach<m[0] && Math.max(a[0],b[0])+reach>m[0] && Math.min(a[1],b[1])-reach<m[1] && Math.max(a[1],b[1])+reach>m[1])local.push([a,b]);}
  if(!local.length)return false;
  const box=[10-ROUTE_PX,-7-ROUTE_PX,10+w+ROUTE_PX,7+ROUTE_PX];
  let along=0,shown=0,hit=0;
  for(let i=1;i<route.length;i++) {
    const a=route[i-1],b=route[i],L=Math.hypot(b[0]-a[0],b[1]-a[1]);
    for(let s=(RIDE-along%RIDE)%RIDE;s<L;s+=RIDE) {
      const t=s/L,me=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];
      if(Math.abs(me[0]-m[0])>view || Math.abs(me[1]-m[1])>view)continue;
      // heading of the route at the rider (the segment); screen x = right of the heading, y = down (ahead is up)
      const ux=(b[0]-a[0])/L,uy=(b[1]-a[1])/L, scr=p=>[((p[0]-me[0])*uy-(p[1]-me[1])*ux)/PX_M,-((p[0]-me[0])*ux+(p[1]-me[1])*uy)/PX_M];
      const c=scr(m);
      if(c[0]<-125 || c[0]>125 || c[1]<-225 || c[1]>45)continue;   // the symbol is not on the 240 x 256 px screen (rider 218 px down)
      shown++;
      if(local.some(([p,q])=>{const P=scr(p),Q=scr(q);return segBox([P[0]-c[0],P[1]-c[1]],[Q[0]-c[0],Q[1]-c[1]],box);}))hit++;
    }
    along+=L;
  }
  return hit>BESIDE_SHARE*shown;
}
// A point m in metres moved straight away from the route until it is need m from it (at most 3 steps: another part of
// the route can be on the other side). Returns m when it is clear.
export function clearOfRoute(m,need,near) {
  let [x,y]=m,a=away(x,y,near,need+1);
  if(a.d>=need)return m;
  for(let i=0;i<3 && a.d<need;i++) { x+=a.u[0]*(need-a.d+1); y+=a.u[1]*(need-a.d+1); a=away(x,y,near,need+1); }
  return [x,y];
}
const GROUP={4:'water',5:'street',6:'street',7:'street',8:'path',10:'path'};   // class of a line -> the group that names it
// Supermarkets (30 Nov). The brand of a shop name: the first brand of BRANDS that the name contains, else the whole name.
// Without allShops the page keeps the discounters (DISCOUNT) only. Shops within 60 m of the first shop of a group become
// one symbol at that shop: its text is the brands joined with '/' when 12 characters or fewer, else no text (symbol only).
const BRANDS=['Aldi','Lidl','Netto','Penny','Norma','Rewe','Edeka','Kaufland','Globus','Tegut','Marktkauf'];
export const DISCOUNT=new Set(['Aldi','Lidl','Netto','Penny','Norma']);
export function shopBrand(name) {
  const n=String(name ?? '').toLowerCase();
  return BRANDS.find(b=>n.includes(b.toLowerCase())) ?? labelName(name);
}
export function mergeShops(landmarks,F,allShops=false,reach=60) {
  const out=[],shops=[];
  for (const k of landmarks) {
    if (k.type!=='supermarket') { out.push(k); continue; }
    const brand=shopBrand(k.name);
    if (!allShops && !DISCOUNT.has(brand)) continue;
    const m=F.m(...k.q), g=shops.find(s=>Math.hypot(s.m[0]-m[0],s.m[1]-m[1])<=reach);
    if (!g) shops.push({k,m,brands:brand?[brand]:[]});
    else if (brand && !g.brands.includes(brand)) g.brands.push(brand);
  }
  for (const {k,brands} of shops) { const text=brands.join('/'); out.push({...k,name:text.length<=12?text:''}); }
  return out;
}
// The name position of one line: the middle of its longest stretch whose points are 20 to 300 m from the route and, for
// a street, 20 m or more from each junction (a vertex that another line shares). A street needs a straight stretch (two
// consecutive points); a water line, a path or a cycleway may bend. Also whether the line touches the route (5 m or less):
// a line that the route uses or crosses.
function namePosition(pts,M,junction,near,straight,clear) {
  const J=M.filter((m,i)=>junction(pts[i])), lengths=[0];
  for(let i=1;i<M.length;i++) lengths.push(lengths.at(-1)+Math.hypot(M[i][0]-M[i-1][0],M[i][1]-M[i-1][1]));
  const at=d=>{let i=1;while(i<M.length-1 && lengths[i]<d)i++;const t=(d-lengths[i-1])/(lengths[i]-lengths[i-1] || 1);
    return {i,q:[pts[i-1][0]+t*(pts[i][0]-pts[i-1][0]),pts[i-1][1]+t*(pts[i][1]-pts[i-1][1])],m:[M[i-1][0]+t*(M[i][0]-M[i-1][0]),M[i-1][1]+t*(M[i][1]-M[i-1][1])]};};
  let best=null,start=null,prev=null,touch=false;
  const length=lengths.at(-1);
  for(let d=0;d<=length+1e-9;d+=STEP) {
    const s=at(Math.min(d,length)),r=near(...s.m,REACH)[0],j=J.length?Math.min(...J.map(p=>Math.hypot(p[0]-s.m[0],p[1]-s.m[1]))):Infinity;
    if(r<=TOUCH)touch=true;
    const ok=r>=clear && r<=REACH && j>=CLEAR;
    if(ok && start && (!straight || prev===s.i)) start.b=d; else start=ok?{a:d,b:d}:null;
    prev=ok?s.i:null;
    if(start && (!best || start.b-start.a>best.b-best.a)) best={...start};
  }
  const mid=best&&at((best.a+best.b)/2);
  return {touch,length,pos:mid||null};
}
// A point is in a ring of [x, y] in metres (even-odd rule; as inside() in osm.js).
const inRing=(x,y,r)=>{let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++)if((r[j][1]>y)!==(r[i][1]>y) && x<(r[i][0]-r[j][0])*(y-r[j][1])/(r[i][1]-r[j][1])+r[j][0])c=!c;return c;};
// The distance of a point to the edges of rings (closed: the last point joins the first); stops below stop.
function toEdge(x,y,rings,stop) {
  let e=Infinity;
  for(const r of rings)for(let i=0;i<r.length;i++) {
    const a=r[i],b=r[(i+1)%r.length],dx=b[0]-a[0],dy=b[1]-a[1];
    if(x<Math.min(a[0],b[0])-e || x>Math.max(a[0],b[0])+e || y<Math.min(a[1],b[1])-e || y>Math.max(a[1],b[1])+e)continue;
    const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy || 1e-9)));
    e=Math.min(e,Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy));
    if(e<stop)return e;
  }
  return e;
}
// The name position of an area (wood, park, lake): a point inside it (not in a hole) with CLEAR m or more to its edge,
// within REACH of the route; with ROOM m of room, else the most room there is, then the nearest to the route. Grid of
// 10 m (20 m for areas from 200 m) over the part of the area's box within REACH of rbox. null: the area has no such point.
function areaPosition(rings,box,rbox,near,clear) {
  const g=Math.min(box[2]-box[0],box[3]-box[1])<200?10:20, R=rbox || [box[0]-REACH,box[1]-REACH,box[2]+REACH,box[3]+REACH];
  const x0=Math.max(box[0],R[0]-REACH), y0=Math.max(box[1],R[1]-REACH), x1=Math.min(box[2],R[2]+REACH), y1=Math.min(box[3],R[3]+REACH);
  let best=null;
  for(let y=Math.ceil(y0/g)*g;y<y1;y+=g)for(let x=Math.ceil(x0/g)*g;x<x1;x+=g) {
    const d=near(x,y,REACH)[0];
    if(d>REACH || d<clear || !inRing(x,y,rings[0]) || rings.slice(1).some(h=>inRing(x,y,h)))continue;
    const e=toEdge(x,y,rings,CLEAR);if(e<CLEAR)continue;
    const room=Math.min(e,ROOM);
    if(!best || room>best.room+1e-9 || Math.abs(room-best.room)<=1e-9 && d<best.d)best={x,y,d,room};
  }
  return best;
}
// Candidates of a route, chosen once before block clipping; one candidate for each line, landmark or area. Order (ORDER):
// streets that the route uses or crosses (route names or touching lines); water (areas, then rivers); landmarks; green
// areas; other streets by class and length; conveniences; paths and cycleways. Within an order: by class, then nearer to
// the route (other streets: the longer first). kind: the kind bits of the name.
// lines: { name, cls, pts }; cls 4 is a water line, 8 a path, 10 a cycleway. landmarks: { q, type, name } (osm.js).
// areas: { m: [outer ring, holes...] in metres, box, name, cls, kind }. rbox: the box of the route in metres.
export function prepareLabelCandidates(lines,F,near,routeNames=new Set(),{landmarks=[],areas=[],rbox=null}={}) {
  const owner=new Map();
  lines.forEach((L,k)=>{for(const p of L.pts||[]){const key=p[0]+','+p[1],o=owner.get(key);if(o===undefined)owner.set(key,k);else if(o!==k)owner.set(key,-1);}});
  const junction=p=>owner.get(p[0]+','+p[1])===-1;
  const candidates=[];
  for (const L of lines) {
    const name=labelName(L.name), cls=L.cls, group=GROUP[cls];
    if (!name || !group || L.pts?.length<2 || !L.pts?.every(p=>p.length>=2 && p.slice(0,2).every(Number.isFinite))) continue;
    // Canonical endpoint makes anchors independent of way direction.
    let P=0;
    for(let i=0;i<L.pts.length && !P;i++) {
      const a=L.pts[i],b=L.pts[L.pts.length-1-i];
      P=compare(a[0],b[0]) || compare(a[1],b[1]);
    }
    const pts=P>0?[...L.pts].reverse():L.pts, M=pts.map(p=>F.m(...p));
    const {touch,length,pos}=namePosition(pts,M,junction,near,group==='street',nameClear(name));
    if(length<8 || !pos)continue;
    const id=`${name}:${cls}:${Math.round(pos.q[0]*1e7)},${Math.round(pos.q[1]*1e7)}`;
    const route=routeNames.has(L.name) || touch;
    const priority=group==='water'?ORDER.water:route?ORDER.route:group==='path'?ORDER.path:ORDER.street;
    candidates.push({name,cls,d:near(...pos.m,REACH)[0],q:pos.q,m:pos.m,id,len:length,priority,kind:group==='water'?NAME_KIND.water:NAME_KIND.street});
  }
  for (const k of landmarks) {
    const name=landmarkName(k.type,k.name), m=F.m(...k.q), d=near(...m,REACH)[0];
    if(!name || !(d<=REACH))continue;
    candidates.push({name,landmark:k,supermarket:k.type==='supermarket',cls:12,d,q:k.q,m,id:`${name}:12:${Math.round(k.q[0]*1e7)},${Math.round(k.q[1]*1e7)}`,len:0,priority:SUPPLY_TEXT[k.type]!==undefined?ORDER.supply:ORDER.landmark,kind:NAME_KIND.poi});
  }
  for (const a of areas) {
    const name=labelName(a.name), p=name && areaPosition(a.m,a.box,rbox,near,nameClear(name));
    if(!p)continue;
    const q=F.g(p.x,p.y);
    candidates.push({name,cls:a.cls,d:p.d,q,m:[p.x,p.y],id:`${name}:${a.cls}:${Math.round(q[0]*1e7)},${Math.round(q[1]*1e7)}`,len:0,priority:a.cls===3?ORDER.water:ORDER.green,kind:a.kind});
  }
  candidates.sort((a,b)=>a.priority-b.priority || a.cls-b.cls || (a.priority===ORDER.street ? b.len-a.len : a.d-b.d) || compare(a.id,b.id));
  const accepted=[],grid=new Map(),cell=450;
  for(const c of candidates) {
    // Shop collisions depend on the screen heading. Keep their anchors out of the spacing grid.
    if(c.supermarket) { accepted.push(c); continue; }
    const gx=Math.floor(c.m[0]/cell),gy=Math.floor(c.m[1]/cell);let conflict=false;
    for(let x=gx-1;x<=gx+1&&!conflict;x++)for(let y=gy-1;y<=gy+1&&!conflict;y++)
      conflict=(grid.get(`${x},${y}`)||[]).some(g=>Math.hypot(g.m[0]-c.m[0],g.m[1]-c.m[1])<(g.name===c.name?450:120));
    if(conflict)continue;
    accepted.push(c);const key=`${gx},${gy}`,bucket=grid.get(key)||[];bucket.push(c);grid.set(key,bucket);
  }
  return accepted;
}
// At most 40 names within 300 m, in candidate order, and within the protected label bytes of the block (map_budget.js):
// a name costs its ASCII bytes and the 0 terminator, padded to 8 (lentry). A name that does not fit is skipped.
export function labelsForBlock(candidates,near,limit=MAP_BUDGET.labelBytes) {
  const out=[];let bytes=0;
  for(const l of candidates) {
    if(out.length>=40 || near(...l.m,300)[0]>300) continue;
    const cost=Math.ceil((labelName(l.name).length+1)/8)*8;
    if(bytes+cost<=limit){out.push(l);bytes+=cost;}
  }
  return out;
}
