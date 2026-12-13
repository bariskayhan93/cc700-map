// Roads and built-up areas on demand. The page reads OpenStreetMap data per grid cell (0.05° x 0.08°, about 5.5 km)
// from the region file on the phone (js/region.js; 2 Dec, before: the Overpass API), generalizes it and keeps the
// result on the phone (Cache API). Rules: OSRM bicycle profile access, OpenMapTiles zoom-13 selection.
import { frame, rdp, lineLen, hav } from './geo.js';
import { captureNavigationSource, mergeNavigationSources } from './navsource.js';
import { openRegion } from './region.js';
import { pbfRegion } from './osm_pbf.js';
import { DLAT, DLON, MARGIN, HIGHWAY, WATER_LU, BUILT, GREEN_LU, GREEN_LEI, GREEN_NAT, WATERWAY, RAILWAY, POIS, ACCESS_KEY, ACCESS_KEY_RE } from './osm_filter.js';
const REACH = 0.005;                                // cells within ~550 m of the route are loaded
const CELL_V = 9, NAMES_V = 11;                     // 9: rough flag requires explicit original surface/tracktype evidence; 10: areas and water lines carry their names (28 Nov); 11: reservoir and basin areas (1 Dec)
const CACHE = 'cc700-osm-v3';                       // a cell is made again from a newer region file (its time: the data time)
const isBuilt = t => new RegExp('^(' + BUILT + ')$').test(t.landuse || ''), isGreen = t => new RegExp('^(' + GREEN_LU + ')$').test(t.landuse || '') || new RegExp('^(' + GREEN_LEI + ')$').test(t.leisure || '') || new RegExp('^(' + GREEN_NAT + ')$').test(t.natural || '');
// line flags for the styled map (patched firmware): bit 0 bridge, bit 1 tunnel, bits 2-4 layer + 2, bit 5 cycleway, bit 6 positively tagged unpaved/rough surface
const lflags = t => { const L = Math.max(-2, Math.min(2, parseInt(t.layer) || 0)), br = /^(yes|viaduct|boardwalk)$/.test(t.bridge || ''), tu = /^(yes|culvert)$/.test(t.tunnel || '') || L < 0;
  const cyc = t.highway === 'cycleway' || ((t.highway === 'path' || t.highway === 'footway') && t.bicycle === 'designated');
  return (br ? 1 : 0) | (tu ? 2 : 0) | ((L + 2) << 2) | (cyc ? 32 : 0) | (roughSurface(t) ? 64 : 0); };
const KIND = { main: 1, tertiary: 2, street: 3, service: 4, path: 5, track: 6, foot: 7, motorway: 8 };
const set = s => new Set(s.split(' '));
const NO = set('no private agricultural forestry delivery use_sidepath'), YES = set('yes permissive designated');
const HIDE = set('driveway parking_aisle parking drive-through drive-thru emergency_access alley');
const UNPAVED = set('gravel fine_gravel compacted dirt ground grass sand unpaved earth mud pebblestone woodchips grass_paver');
const ROUGH = set('grade2 grade3 grade4 grade5'), ONEWAY = set('yes -1 1'), STREETS = set('main tertiary street');
const roughSurface = t => UNPAVED.has(t.surface) || ROUGH.has(t.tracktype);
const light = w => w.kind === 'path' || w.kind === 'track' || w.kind === 'foot';

// road class of a way from its tags (null: not shown)
function kind(t) {
  const h = t.highway.replace(/_link$/, ''), a = t.bicycle ?? t.vehicle ?? t.access, tun = t.tunnel === 'yes';
  const priv = t.access === 'no' || t.access === 'private', foot = h === 'footway' || h === 'pedestrian';
  // motorways and motor roads: shown for orientation only; tunnels closed to bicycles are not shown
  if (h === 'motorway' || (h === 'trunk' && t.motorroad === 'yes')) return tun ? null : 'motorway';
  if (h === 'primary' || h === 'secondary' || h === 'trunk') return tun && (t.bicycle === 'no' || t.motorroad === 'yes' || h === 'trunk') ? null : 'main';
  if (h === 'tertiary') return 'tertiary';
  if (h === 'residential' || h === 'unclassified' || h === 'living_street' || h === 'road') return priv ? null : 'street';
  // footways and pedestrian areas without bicycle permission: shown, but not sidewalks or private ways
  if (foot && !YES.has(t.bicycle)) return t.footway === 'sidewalk' || t.footway === 'crossing' || priv ? null : 'foot';
  if (NO.has(a)) return null;
  if (h === 'service') return HIDE.has(t.service) || /^(private|customers|destination)$/.test(t.access) ? null : t.name || 'service' in t ? 'service' : 'short';
  const unpaved = roughSurface(t);
  if (h === 'track') return (t.tracktype ?? 'grade3') !== 'grade1' || unpaved ? 'track' : 'path';
  if (h === 'cycleway' || h === 'path' || ((foot || h === 'bridleway') && YES.has(t.bicycle))) return unpaved ? 'track' : 'path';
  return null;
}
const chaikin = p => {
  for (let it = 0; it < 2 && p.length >= 3; it++) {
    const o = [p[0]];
    for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], [bx, by] = p[i]; o.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]); }
    o.push(p.at(-1)); p = o;
  }
  return p;
};
// Generalization (like a road map at zoom 15). ways: { t tags, kind, refs node ids, pts [[lat, lon]], len m }
function generalize(ways, F) {
  const add = (m, k, v = 1) => m.set(k, (m.get(k) || 0) + v), deg = r => r * 180 / Math.PI, mod = (a, n) => ((a % n) + n) % n;
  // footway pieces that join two drawn roads, and pedestrian streets open to bicycles, become paths
  const used = new Map(); for (const w of ways) if (w.kind !== 'foot') for (const r of w.refs) add(used, r);
  for (const w of ways) if (w.kind === 'foot' && w.t.bicycle !== 'no' && (w.t.highway === 'pedestrian' || (used.get(w.refs[0]) && used.get(w.refs.at(-1)) && w.len < 80))) w.kind = 'path';
  // other footways: only pedestrian streets and named footways; link roads: only named or >= 60 m
  // other footways: detail (coloured map only), except pedestrian streets and named footways; link roads: only named or >= 60 m
  for (const w of ways) if (w.kind === 'foot' && w.t.highway !== 'pedestrian' && !w.t.name) w.detail = true;
  let W = ways.filter(w => !w.t.highway.endsWith('_link') || w.t.name || w.len >= 60);
  // paths: only named ones, or connected path networks >= 150 m
  const par = W.map((_, i) => i), find = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }, at = new Map(), net = new Map();
  W.forEach((w, i) => { if (light(w)) for (const r of w.refs) at.has(r) ? par[find(i)] = find(at.get(r)) : at.set(r, i); });
  W.forEach((w, i) => { if (light(w)) add(net, find(i), w.len); });
  W.forEach((w, i) => { if (light(w) && !w.t.name && net.get(find(i)) < 150) w.detail = true; });   // short networks: detail
  // segment grid (50 m cells, each segment also in the cells around it): nearest segment of another way
  const P = W.map(w => w.pts.map(p => F.m(p[0], p[1]))), grid = new Map(), C = 50, cell = v => Math.floor(v / C);
  P.forEach((p, i) => { for (let n = 1; n < p.length; n++) { const [ax, ay] = p[n - 1], [bx, by] = p[n];
    for (let cx = cell(Math.min(ax, bx)) - 1; cx <= cell(Math.max(ax, bx)) + 1; cx++) for (let cy = cell(Math.min(ay, by)) - 1; cy <= cell(Math.max(ay, by)) + 1; cy++) {
      const k = cx * 1e7 + cy; (grid.get(k) || grid.set(k, []).get(k)).push([i, ax, ay, bx, by]); } } });
  const nearest = (x, y, ok) => { let best = null;
    for (const [i, ax, ay, bx, by] of grid.get(cell(x) * 1e7 + cell(y)) || []) { if (!ok(i)) continue;
      const dx = bx - ax, dy = by - ay, f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1e-9)));
      const px = ax + f * dx, py = ay + f * dy, d = Math.hypot(x - px, y - py); if (!best || d < best[0]) best = [d, px, py, Math.atan2(dy, dx)]; }
    return best; };
  const out = [];
  W.forEach((w0, i) => { let w = w0, p = P[i]; const t = w.t;
    if (light(w) || t.footway === 'sidewalk' || t.cycleway === 'sidepath') {     // paths along a street (< 22 m, parallel): the street stands for them
      let along = 0;
      p.forEach(([x, y], n) => { const [x2, y2] = p[Math.min(n + 1, p.length - 1)], h = x2 !== x || y2 !== y ? Math.atan2(y2 - y, x2 - x) : null;
        const r = nearest(x, y, j => j !== i && STREETS.has(W[j].kind));
        if (r && r[0] < 22 && (h === null || Math.abs(mod(deg(h - r[3]) + 90, 180) - 90) < 25)) along++; });
      if (along >= 0.6 * p.length) {
        if (!(t.highway === 'cycleway' || t.bicycle === 'designated')) return;   // sidewalk-like path: the street stands for it
        w.detail = true;                                                          // cycle track next to a street: coloured map only
      }
    }
    if (ONEWAY.has(t.oneway) && (STREETS.has(w.kind) || w.kind === 'motorway')) { // dual carriageway (same name and class, opposite direction, < 45 m): one centreline
      const twin = j => j !== i && W[j].kind === w.kind && ONEWAY.has(W[j].t.oneway) && W[j].t.name === t.name; let paired = 0;
      const mid = p.map(([x, y], n) => { const a = p[Math.max(0, n - 1)], b = p[Math.min(p.length - 1, n + 1)], r = nearest(x, y, twin);
        if (!(r && r[0] > 3 && r[0] < 45 && Math.abs(mod(deg(Math.atan2(b[1] - a[1], b[0] - a[0]) - r[3]) + 180, 360) - 180) > 135)) return [x, y];
        paired++; return [(x + r[1]) / 2, (y + r[2]) / 2]; });
      const h = deg(Math.atan2(p.at(-1)[1] - p[0][1], p.at(-1)[0] - p[0][0]));
      const real = { ...w, id: -w.id, detail: true, real: true, navOnly: false, pts: chaikin(p).map(([x, y]) => F.g(x, y)) };   // the real carriageway: coloured map only
      if (paired === p.length && !(h >= -90 && h < 90)) { out.push(real); return; }   // fully paired: one centreline for the turns
      if (paired) { out.push(real); p = mid; w = { ...w, navOnly: true, detail: false }; }
    }
    out.push({ ...w, pts: chaikin(p).map(([x, y]) => F.g(x, y)) });
  });
  return out;
}
const flat = pts => { const f = []; for (const [la, lo] of pts) { const a = Math.round(la * 1e5), o = Math.round(lo * 1e5); if (a !== f.at(-2) || o !== f.at(-1)) f.push(a, o); } return f; };
const unflat = f => { const p = []; for (let i = 0; i < f.length; i += 2) p.push([f[i] / 1e5, f[i + 1] / 1e5]); return p; };
// The far-map source from map cells (30 Nov), as {areas, waterLines}: outer rings only, with
// the one tag that areaClassOf and farClassOf need. Built ground, water, green (forest with the cell's wood flag; a
// cell from before 30 Nov has no flag, so its forest shows as green until the cell loads again) and river lines.
export function cellFar(cellList) {
  const areas = new Map(), lines = new Map();
  const put = (list, tags) => { for (const [id, rings, , wood] of list || []) if (!areas.has(id)) areas.set(id, {id, tags: tags(wood), rings: [unflat(rings[0])]}); };
  for (const cell of cellList) {
    put(cell.areas, () => ({landuse: 'residential'})); put(cell.water, () => ({natural: 'water'}));
    put(cell.green, w => w ? {landuse: 'forest'} : {leisure: 'park'});
    for (const [id, f] of cell.wlines || []) if (!lines.has(id)) lines.set(id, {id, tags: {waterway: 'river'}, pts: unflat(f)});
  }
  return {areas: [...areas.values()], waterLines: [...lines.values()]};
}
// way pieces of a multipolygon -> closed rings
function stitch(parts) {
  const same = (a, b) => a[0] === b[0] && a[1] === b[1], rings = [];
  while (parts.length) {
    let r = parts.pop();
    while (!same(r[0], r.at(-1))) {
      const i = parts.findIndex(p => same(p[0], r.at(-1)) || same(p.at(-1), r.at(-1))); if (i < 0) break;
      const p = parts.splice(i, 1)[0]; r = r.concat((same(p[0], r.at(-1)) ? p : p.reverse()).slice(1));
    }
    if (same(r[0], r.at(-1))) rings.push(r);
  }
  return rings;
}
// railways: main tracks only; of tracks that run side by side (< 15-30 m) the longest stays
function mainTracks(ways, F, C = 15) {                 // C: cell size (m); parallel tracks within about C are one line
  const seen = new Set(), out = [];
  for (const w of ways.sort((a, b) => b.len - a.len)) {
    const ks = [];
    for (let i = 1; i < w.pts.length; i++) { const [ax, ay] = F.m(...w.pts[i - 1]), [bx, by] = F.m(...w.pts[i]), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 10));
      for (let k = 0; k <= n; k++) ks.push([Math.floor((ax + (bx - ax) * k / n) / C), Math.floor((ay + (by - ay) * k / n) / C)]); }
    if (ks.filter(([x, y]) => seen.has(x + ',' + y)).length >= 0.6 * ks.length) continue;
    for (const [x, y] of ks) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) seen.add((x + dx) + ',' + (y + dy));
    out.push(w);
  }
  return out;
}
// ring for the grey ground: simplified to 8 m, >= 1500 m², outer rings counter-clockwise and holes clockwise (non-zero fill)
function ring(r, F, outer) {
  r = unflat(flat(r)); if (r.length < 4) return;
  const m = r.map(p => F.m(p[0], p[1])); let far = 0, dm = 0;
  m.forEach(([x, y], i) => { const d = Math.hypot(x - m[0][0], y - m[0][1]); if (d > dm) { dm = d; far = i; } });
  if (dm <= 8) return;
  r = [...rdp(r.slice(0, far + 1), 8, F.m).slice(0, -1), ...rdp(r.slice(far), 8, F.m)]; if (r.length < 4) return;
  let a = 0; r.forEach((p, i) => { if (i) { const [x0, y0] = F.m(...r[i - 1]), [x1, y1] = F.m(...p); a += x0 * y1 - x1 * y0; } });
  if (Math.abs(a) / 2 >= 1500) return (a > 0) !== outer ? r.reverse() : r;
}
const inside = ([y, x], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][0] > y) !== (r[j][0] > y) && x < (r[j][1] - r[i][1]) * (y - r[i][0]) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; return c; };
// Overpass elements of one cell (+ margin) -> { lines: [[id, kind, name, flat points]], areas and water: [[id, [flat ring, ...]]], rails: [[id, flat points]] }
export function buildCell(els, r, c) {
  const navigationSource = captureNavigationSource(els);
  const F = frame((r + 0.5) * DLAT), here = p => Math.floor(p[0] / DLAT) === r && Math.floor(p[1] / DLON) === c;
  const ll = g => g.map(q => [q.lat, q.lon]), ways = [], lines = [], areas = [], water = [], tracks = [], green = [], trams = [], wlines = [], tramWays = [];
  for (const e of els) {
    const t = e.tags || {};
    if (e.type === 'way' && t.highway && (!Array.isArray(e.nodes) || !Array.isArray(e.geometry) || e.geometry.length < 2 || e.geometry.some(p => !p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180))) continue;
    if (e.type === 'way' && t.highway && e.geometry.length > 1) {
      const k = kind(t), pts = ll(e.geometry); if (k) ways.push({ id: e.id, t, kind: k, refs: e.nodes, pts, len: lineLen(pts), here: pts.some(here) });
    } else if (e.type === 'way' && /^(tram|light_rail)$/.test(t.railway || '')) {
      const pts = ll(e.geometry); if (t.tunnel !== 'yes' && pts.length > 1) tramWays.push({ id: e.id, pts, len: lineLen(pts), here: pts.some(here), fl: lflags(t) });
    } else if (e.type === 'way' && t.railway) {
      const pts = ll(e.geometry); if (!t.service && t.tunnel !== 'yes' && pts.length > 1) tracks.push({ id: e.id, pts, len: lineLen(pts), here: pts.some(here), fl: lflags(t) });
    } else if (e.type === 'way' && /^(river|canal|stream)$/.test(t.waterway || '') && t.tunnel !== 'culvert' && t.tunnel !== 'yes') {
      const pts = ll(e.geometry); if (pts.length > 1 && pts.some(here)) wlines.push([e.id, flat(rdp(pts, 3, F.m)), t.name || '']);
    } else if (t.landuse || t.natural || t.waterway || t.leisure) {
      const part = inner => stitch(e.type === 'way' ? (inner ? [] : [ll(e.geometry)]) : e.members.filter(m => m.type === 'way' && m.geometry && (m.role === 'inner') === inner).map(m => ll(m.geometry)));
      const holes = part(true).map(h => ring(h, F, false)).filter(Boolean);
      const to = isBuilt(t) ? areas : isGreen(t) ? green : (t.natural === 'water' || t.waterway || new RegExp('^(' + WATER_LU + ')$').test(t.landuse || '')) ? water : null;
      const wood = to === green && (t.landuse === 'forest' || t.natural === 'wood') ? [1] : [];   // 30 Nov: the far map draws forest apart from green
      if (to) part(false).forEach((raw, n) => { const o = ring(raw, F, true); if (o) to.push([e.type[0] + e.id + '.' + n, [o, ...holes.filter(h => inside(h[0], raw))].map(flat), t.name || '', ...wood]); });   // the name of the area (28 Nov)
    }
  }
  for (const g of generalize(ways, F)) {
    if (!g.here || !KIND[g.kind] || (g.kind === 'service' && lineLen(g.pts) < 50)) continue;
    const f = flat(g.pts); if (f.length >= 4) lines.push([g.id, KIND[g.kind] | (/^(roundabout|circular)$/.test(g.t.junction) ? 0x80 : 0), g.t.name || '', f, lflags(g.t) | (g.detail ? 256 : 0) | (g.navOnly ? 512 : 0) | (g.real ? 1024 : 0)]);   // 1024: real carriageway of a dual carriageway   // 512: centreline of a dual carriageway (turns only)
  }
  const rails = mainTracks(tracks, F).filter(w => w.here).map(w => [w.id, flat(rdp(w.pts, 3, F.m)), w.fl || 0]);
  for (const w of mainTracks(tramWays, F, 6).filter(w => w.here)) trams.push([w.id, flat(rdp(w.pts, 2, F.m)), w.fl || 0]);   // double track: one line
  return { lines, areas, water, rails, green, trams, wlines, navigationSource };
}
export function mapQuery(r, c) {                     // the map query of a cell (js/osm_pbf.js gives the same answer offline)
  const box = [r * DLAT - MARGIN, c * DLON - MARGIN, (r + 1) * DLAT + MARGIN, (c + 1) * DLON + MARGIN].map(v => v.toFixed(4)).join(',');
  return `[out:json][timeout:90][bbox:${box}];(way[highway~"^(${HIGHWAY})(_link)?$"];way[landuse~"^(${BUILT})$"];rel[landuse~"^(${BUILT})$"];way[natural=water];rel[natural=water];way[landuse~"^(${WATER_LU})$"];rel[landuse~"^(${WATER_LU})$"];way[waterway~"^(${WATERWAY})$"];way[railway~"^(${RAILWAY})$"];way[landuse~"^(${GREEN_LU})$"];rel[landuse~"^(${GREEN_LU})$"];way[leisure~"^(${GREEN_LEI})$"];rel[leisure~"^(${GREEN_LEI})$"];way[natural~"^(${GREEN_NAT})$"];rel[natural~"^(${GREEN_NAT})$"];);out geom;`;
}
// cc27: node cells of version 2 have the landmarks; 28 Nov: version 3 has the conveniences too. An older cell is made
// again from the region file.
// 30 Nov: version 4 also has what the way-back tree needs besides the map cells (js/wayback.js cellAnswer): the nodes with
// an access tag that the block rule reads (js/recovery_transitions.js nodeBlock; only those tags are kept) and the steps
// ways (the map cells do not ask for steps). With them the way-back bytes equal those of the large street request
// (N2 3 km, 30 Nov: 300,384 B, the same SHA-256).
// 1 Dec: version 5: a supermarket keeps its brand tag as its text (REWE, Lidl), else its name.
const NODES_V = 5;
export { ACCESS_KEY };
const landmarkType = t => {
  if (t?.amenity === 'place_of_worship' && t?.religion === 'christian') return 'church';
  for (const [k, v, type] of POIS) if (t?.[k] === v) return type;
  return null;
};
export function nodesQuery(r, c) {                   // traffic signals, tram stops and POIs of a cell
  const box = [r * DLAT, c * DLON, (r + 1) * DLAT, (c + 1) * DLON].map(v => v.toFixed(4)).join(',');
  return `[out:json][timeout:60][bbox:${box}];(node[highway=traffic_signals];node[railway=tram_stop];node[public_transport=stop_position][tram=yes];` +
    `nwr[amenity=place_of_worship][religion=christian];${POIS.map(([k, v]) => `nwr[${k}=${v}]`).join(';')};` +
    `node[~"${ACCESS_KEY_RE}"~"."];);out center;` +
    `way[highway=steps];out geom;`;
}
export function nodeCell(els) {                             // a node cell from the answer of nodesQuery
  const node = e => e.type === undefined || e.type === 'node';
  return { t: Date.now(), v: NODES_V, sig: els.filter(e => node(e) && e.tags?.highway === 'traffic_signals').map(e => [e.id, e.lat, e.lon]),
        stop: els.filter(e => node(e) && (e.tags?.railway === 'tram_stop' || e.tags?.tram === 'yes')).map(e => [e.id, e.lat, e.lon]),
        lm: els.map(e => [e, landmarkType(e.tags)]).filter(([e, k]) => k && Number.isFinite(e.lat ?? e.center?.lat))
          .map(([e, k]) => [(e.type || 'node')[0] + e.id, e.lat ?? e.center.lat, e.lon ?? e.center.lon, k, (k === 'supermarket' && e.tags.brand) || e.tags.name || '']),
        acc: els.filter(e => node(e) && e.tags && Object.keys(e.tags).some(ACCESS_KEY)).map(e => [e.id, Object.fromEntries(Object.entries(e.tags).filter(([k]) => ACCESS_KEY(k)))]),
        steps: els.filter(e => e.type === 'way' && e.tags?.highway === 'steps' && Array.isArray(e.nodes) && Array.isArray(e.geometry))
          .map(e => ({id: e.id, nodes: e.nodes, pts: e.geometry.map(p => [p.lat, p.lon]), tags: e.tags})) };
}
// The cells of keys from a region file (src: js/osm_pbf.js source), in parts of BATCH cells: the memory of a part grows
// with its area (Mac, Duesseldorf 2 Dec: 5 cells 250 MB, 30 cells 450 MB heap; the phone is not measured).
// onCell(key, {cell, nodes}) for each cell; onProgress(fraction, text), text like 'part 2/5, pass 1/3 (nodes)'. Returns
// the stats of each part. The page runs it in js/region_worker.js.
const BATCH = 16;
export async function convertCells(src, keys, {onCell, onProgress = null} = {}) {
  const parts = [], stats = [];
  for (let i = 0; i < keys.length; i += BATCH) parts.push(keys.slice(i, i + BATCH));
  for (const [i, part] of parts.entries()) {
    const region = await pbfRegion(src, part, {onProgress: (f, text) => onProgress?.((i + f) / parts.length, `part ${i + 1}/${parts.length}, ${text}`)});
    for (const key of part) { const [r, c] = key.split(',').map(Number);
      onCell(key, {cell: buildCell(region.mapAnswer(r, c), r, c), nodes: nodeCell(region.nodesAnswer(r, c))}); }
    stats.push(region.stats);
  }
  return stats;
}
const phone = {                                       // processed cells on the phone
  get: async k => (await (await caches.open(CACHE)).match('osm/' + k))?.json(),
  put: async (k, v) => (await caches.open(CACHE)).put('osm/' + k, new Response(JSON.stringify(v))),
};
// roads { kind, name, pts }, built-up areas and water [outer ring, ...holes], railways [points] around a track [[lat, lon]]
// waybackMeters (30 Nov): the cells out to this distance are loaded too, but only for the street data of the way-back tree
// (waybackCells); they add nothing to the map, so the map part of the file does not change.
// region (2 Dec; several files 3 Dec): {cellTime(r, c) -> data time (ms) of the file that makes the cell, null: no file
// holds it; convert(keys, onProgress) -> Map key -> {cell, nodes}}; default: the region files on the phone (js/region.js
// openRegion), none in Node. onProgress(fraction, text).
// The cells that a route point needs (within REACH).
const near = ([la, lo]) => [la - REACH, la + REACH].flatMap(a => [lo - REACH * 1.6, lo + REACH * 1.6].map(o => Math.floor(a / DLAT) + ',' + Math.floor(o / DLON)));
// The route km (1 decimal) of the first point that needs a cell of the set: where the route leaves the loaded area.
function leaveKm(track, cells) {
  let m = 0;
  for (let i = 0; i < track.length; i++) { if (i) m += hav(track[i - 1], track[i]); if (near(track[i]).some(k => cells.has(k))) break; }
  return (m / 1000).toFixed(1);
}
export async function loadOSM(track, onProgress, store = phone, {coverageMeters = 0, waybackMeters = 0, region} = {}) {
  if (!Number.isFinite(coverageMeters) || coverageMeters < 0 || coverageMeters > 1000) throw new RangeError('Invalid map source coverage');
  if (!Number.isFinite(waybackMeters) || waybackMeters < 0 || waybackMeters > 3500) throw new RangeError('Invalid way-back coverage');
  const cells = new Set(), lines = new Map(), areas = new Map(), water = new Map(), rails = new Map(), green = new Map(), trams = new Map(), wlines = new Map(); let n = 0;
  const farCells = [], access = new Map(), steps = new Map(), wayback = {oldNodes: 0, missing: 0, t: Infinity, nav: []}, wbOnly = new Set();
  const signals = new Map(), stops = new Map(), landmarks = new Map(), navigationCells = [], legacyLines = new Set(), navigationLines = new Map();
  const timing = { convertMs: 0, cacheMs: 0, cells: 0, fetched: 0 }, timed = async (field, p) => { const t = performance.now(); try { return await p; } finally { timing[field] += performance.now() - t; } };   // page log: sums over calls
  // Preserve the baseline mandatory cells (and their native-navigation input).
  // Interpolated samples and outer cells supply optional display context only.
  for (const p of track) for (const k of near(p)) cells.add(k);
  const required=new Set(cells),coverage={requestedMeters:coverageMeters,missingCells:0};
  const samples=[];
  const named = (pts, name) => Object.assign(pts, { name: name || '' });   // green, water and water lines carry their OSM name (28 Nov; '' in older cells)
  for(let i=0;i<track.length;i++) {
    const a=track[i],b=track[Math.min(i+1,track.length-1)],steps=Math.max(1,Math.ceil(hav(a,b)/500));
    for(let k=0;k<steps;k++)samples.push([a[0]+(b[0]-a[0])*k/steps,a[1]+(b[1]-a[1])*k/steps]);
  }
  const around=(meters,set)=>{ if(meters) for(const [la,lo] of samples) {
    const dy=meters/111195,dx=dy/Math.max(.01,Math.cos(la*Math.PI/180));
    for(let r=Math.floor((la-dy)/DLAT);r<=Math.floor((la+dy)/DLAT);r++)
      for(let c=Math.floor((lo-dx)/DLON);c<=Math.floor((lo+dx)/DLON);c++)set.add(r+','+c);
  } };
  around(coverageMeters,cells);
  if(waybackMeters>coverageMeters){around(waybackMeters,wbOnly);for(const k of cells)wbOnly.delete(k);}
  const total=cells.size+wbOnly.size, keys=[...cells, ...wbOnly], have=new Map();
  for (const key of keys) have.set(key, {cell: await timed('cacheMs', store.get(key)), nc: await timed('cacheMs', store.get('n' + key))});
  // the cells to make from the region file: missing, of an older version, or older than the file
  if (region === undefined) region = await openRegion();
  const time = new Map(keys.map(k => [k, region?.cellTime(...k.split(',').map(Number)) ?? null]));   // null: in no file
  const cellDue = (x, k) => !x || x.v !== NAMES_V || x.t < time.get(k), nodesDue = (x, k) => !x || !(x.v >= NODES_V) || x.t < time.get(k);
  const outside = new Set([...required].filter(k => !have.get(k).cell && time.get(k) === null));
  if (outside.size) throw new Error(region ? `Map data not loaded: the route leaves the loaded area near km ${leaveKm(track, outside)}. Load map data that covers it.` : 'Map data not loaded: no map data on this phone. Load it under Map data.');
  const due = keys.filter(k => time.get(k) !== null && (cellDue(have.get(k).cell, k) || nodesDue(have.get(k).nc, k)));
  const convert = async batch => batch.length ? timed('convertMs', region.convert(batch, (f, text) => onProgress?.(f * 0.95, `Map data: ${text}`))) : new Map();
  let made;
  try { made = await convert(due); }
  catch (error) {
    const mandatory = due.filter(k=>required.has(k));
    if (mandatory.length===due.length) throw error;
    made = await convert(mandatory);
    timing.outerFailure = error.message;
  }
  const unavailable = new Set();
  async function cache(key,value) {
    if(timing.cacheFailure)return;
    try { await timed('cacheMs',store.put(key,value)); }
    catch(error) { timing.cacheFailure=error.message || 'write failed'; }
  }
  timing.parts = made.stats ?? [];   // page log: one stats entry per converted part (js/osm_pbf.js pbfRegion)
  for (const key of keys) {
    const extra = wbOnly.has(key);
    onProgress?.(0.95 + 0.05 * n++ / total, 'Map data');
    let {cell, nc} = have.get(key);
    const got = made.get(key);
    if (got && cellDue(cell, key)) { cell = { ...got.cell, t: time.get(key), v: NAMES_V }; await cache(key,cell); timing.fetched++; }
    if (got && nodesDue(nc, key)) { nc = { ...got.nodes, t: time.get(key) }; await cache('n'+key,nc); }
    if (!got && time.get(key)!==null && (cellDue(cell,key)||nodesDue(nc,key))) {
      if(required.has(key))throw Error('Map data not loaded: cell '+key+' was not made');
      cell=null;
    }
    if (!cell || !(nc?.v>=4)) unavailable.add(key);
    if (!cell && required.has(key)) throw new Error('Map data not loaded: cell ' + key + ' was not made');
    if (!cell) { if (extra) wayback.missing++; else coverage.missingCells++; continue; }   // optional: outside the region file
    farCells.push(cell);                                                   // the far map takes the areas of every cell (30 Nov)
    if (extra) {                                                            // a way-back cell: street data only
      wayback.nav.push({ key, source: cell.navigationSource });
      if (nc?.v >= 4) { for (const [id, t] of nc.acc) access.set(id, t); for (const w of nc.steps) steps.set(w.id, w); } else wayback.oldNodes++;
      wayback.t = Math.min(wayback.t, cell.t);
      continue;
    }
    navigationCells.push({ key, source: cell.navigationSource });
    for (const [id, kind, name, f, fl] of cell.lines) if (!lines.has(id)) {
      const line={ kind, name, pts: unflat(f), fl: fl || 0 };
      lines.set(id,line);
      if(required.has(key))navigationLines.set(id,{...line});
      if (!(cell.v >= CELL_V)) legacyLines.add(id);
    }   // a road that crosses cells is in each of them
    for (const [id, rings, name] of cell.areas) if (!areas.has(id)) areas.set(id, named(rings.map(unflat), name));
    for (const [id, rings, name] of cell.water) if (!water.has(id)) water.set(id, named(rings.map(unflat), name));
    for (const [id, f, fl] of cell.rails) if (!rails.has(id)) rails.set(id, Object.assign(unflat(f), { fl: fl || 0 }));   // fl: bridge, tunnel, layer (new cells)
    for (const [id, rings, name] of cell.green || []) if (!green.has(id)) green.set(id, named(rings.map(unflat), name));
    for (const [id, f, fl] of cell.trams || []) if (!trams.has(id)) trams.set(id, Object.assign(unflat(f), { fl: fl || 0 }));
    for (const [id, f, name] of cell.wlines || []) if (!wlines.has(id)) wlines.set(id, named(unflat(f), name));
    // way-back from the cells (30 Nov): a cell counts only with its node cell of version 4 (access nodes and steps)
    if (nc?.v >= 4) { for (const [id, t] of nc.acc) access.set(id, t); for (const w of nc.steps) steps.set(w.id, w); } else wayback.oldNodes++;
    wayback.t = Math.min(wayback.t, cell.t);
    for (const [id, la, lo] of nc?.sig || []) signals.set(id, [la, lo]);
    for (const [id, la, lo] of nc?.stop || []) stops.set(id, [la, lo]);
    for (const [id, la, lo, type, name] of nc?.lm || []) landmarks.set(id, { q: [la, lo], type, name });
  }
  const navigationSource = mergeNavigationSources(navigationCells);
  const recoverSurface = (target,source) => {
    const originalWays = new Map(source.ways.map(w => [w.id, w]));
    const conflicts = new Set(source.issues.filter(i => i.code === 'conflicting-way').map(i => i.way));
    // Original tags can recover surface evidence even when the first display line
    // came from an older overlapping cell. Old class 6 alone conveys no evidence.
    for (const [id, line] of target) {
      const original = originalWays.get(Math.abs(id));
      if (original || legacyLines.has(id) || conflicts.has(Math.abs(id)))
        line.fl = (line.fl & ~64) | (original && roughSurface(original.tags) ? 64 : 0);
    }
  };
  recoverSurface(lines,navigationSource);
  recoverSurface(navigationLines,mergeNavigationSources(navigationCells.filter(c=>required.has(c.key))));
  // Test smaller corridors only after a gap. Never use an incomplete
  // corridor for recovery, even when the missing cell contains no roads.
  const meters=Math.max(coverageMeters,waybackMeters);
  let completeMeters=meters;
  if(unavailable.size){
    completeMeters=0;
    for(const radius of [2200,1200]){
      if(radius>=meters)continue;
      const inner=new Set(required);
      around(radius,inner);
      if(![...unavailable].some(k=>inner.has(k))){completeMeters=radius;break;}
    }
  }
  timing.cells = cells.size;
  return { coverage, timing, navigationSource, navigationLines:[...navigationLines.values()], lines: [...lines.values()], areas: [...areas.values()], water: [...water.values()], rails: [...rails.values()],
    green: [...green.values()], trams: [...trams.values()], wlines: [...wlines.values()], signals: [...signals.values()], stops: [...stops.values()],
    landmarks: [...landmarks.values()],
    // the street data of the way-back tree: every street way of the loaded cells, the steps and the access-tagged nodes;
    // complete only when no cell is missing and every node cell is of version 4
    waybackCells: {far: cellFar(farCells), ways: [...mergeNavigationSources([...navigationCells, ...wayback.nav]).ways, ...steps.values()], access, t: wayback.t,
      complete: !coverage.missingCells && !wayback.missing && !wayback.oldNodes, missingCells: coverage.missingCells + wayback.missing,
      oldNodeCells: wayback.oldNodes, meters, completeMeters, cells: total} };
}
