// Shared streets study (3 Dec, docs/research/way-back-shared-streets-2026-12-03.md): far map street lines against way-back
// links, build times, and per-screen work and 1 KB pages. Prints totals only (no coordinates). Writes far, far-without-streets
// and screen files for tools/shared_streets_host.c to OUTDIR.
// usage: REGION=a.osm.pbf node tools/shared_streets.mjs route.json [reaches=1,2,3] [runs=3] [outdir]
import fs from 'node:fs';
import os from 'node:os';
const R = new URL('../js/', import.meta.url).href;
const { loadOSM } = await import(R + 'osm.js');
const { nodeRegion } = await import('./region_node.mjs');
const { buildRoute } = await import(R + 'route.js');
const { cc27Flags } = await import(R + 'cc27_file.js');
const { waybackSource, addWayback } = await import(R + 'wayback.js');
const { farSection, readFar, FAR, buildFarCells, fitFar, encodeFar, farClassOf, WIDTHS } = await import(R + 'far_map.js');
const { makeFrame, decodeWaybackV4 } = await import(R + 'wayback_format.js');
const { greyCells, lineWorkBound } = await import(R + 'screen_proof.js');
const { bikeWayPolicy, bikeWay } = await import(R + 'recovery_graph.js');
const { hav } = await import(R + 'geo.js');

const [file, reachArg = '1,2,3', runsArg = '3', outdir = os.tmpdir() + '/shared-streets'] = process.argv.slice(2);
fs.mkdirSync(outdir, { recursive: true });
const RUNS = +runsArg, U = 16, TOL = 3 * U;
const dir = os.tmpdir() + '/cc700-osm/';
const store = { get: async k => { try { return JSON.parse(fs.readFileSync(dir + k + '.json')); } catch {} }, put: async (k, v) => fs.writeFileSync(dir + k + '.json', JSON.stringify(v)) };
const region = await nodeRegion(...process.env.REGION.split(','));
const nameImage = t => { const w = Math.min(400, 7 * [...t].length + 4), st = Math.ceil(w / 4), p = new Uint8Array(40 + st * 16).fill(0xff, 40); p.fill(0, 0, 40); p[4] = 8; new DataView(p.buffer).setUint32(16, w, true); new DataView(p.buffer).setUint32(20, 16, true); const o = new Uint8Array(2 + p.length); new DataView(o.buffer).setUint16(0, p.length, true); o.set(p, 2); return o; };
const layers = { names: true, signals: true, stops: false, trams: false, rough: false, paths: true, details: false, lanes: false };
const wayPolicy = t => t.motorroad && t.motorroad !== 'no' ? { reason: 'motorroad' } : bikeWayPolicy(t);
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const timed = async (f) => { const t = performance.now(); const v = await f(); return [v, performance.now() - t]; };

function farNoStreetsBytes(w, src, reachM) {
  const [s, wl, n, e] = w.bbox, frame = makeFrame([[s, wl], [n, e]]);
  const cells = buildFarCells({ ways: src.waterLines.map(l => ({ tags: l.tags, pts: l.pts })), areas: src.areas, route: w.route.map(r => r.point), frame, reachM });
  return encodeFar(fitFar(cells).cells, undefined, frame);
}
// segment index on a 32 m bucket grid
function segIndex() {
  const B = 512, m = new Map(), k = (i, j) => i * 1e6 + j;
  return {
    add(a, b, v) { for (let i = Math.floor(Math.min(a[0], b[0]) / B); i <= Math.floor(Math.max(a[0], b[0]) / B); i++) for (let j = Math.floor(Math.min(a[1], b[1]) / B); j <= Math.floor(Math.max(a[1], b[1]) / B); j++) { const q = k(i, j); (m.get(q) || m.set(q, []).get(q)).push([a, b, v]); } },
    near(p, r) { let best = Infinity, bv = null; for (let i = Math.floor((p[0] - r) / B); i <= Math.floor((p[0] + r) / B); i++) for (let j = Math.floor((p[1] - r) / B); j <= Math.floor((p[1] + r) / B); j++) { const L = m.get(k(i, j)); if (!L) continue;
      for (const [a, b, v] of L) { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)), d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); if (d < best) { best = d; bv = v; } } }
      return [best, bv]; },
  };
}
// samples every 5 m along a polyline: [point, weight in m]
function samples(pts, step = 5 * U) { const out = []; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step)); for (let k = 0; k < n; k++) out.push([[a[0] + (b[0] - a[0]) * (k + 0.5) / n, a[1] + (b[1] - a[1]) * (k + 0.5) / n], L / n / U]); } return out; }
// distance to route (m) on a 16 m raster, nearest-seed propagation
function routeDist(routeU, box) {
  const G = 256, [x0, y0, x1, y1] = box, NX = Math.ceil((x1 - x0) / G) + 1, NY = Math.ceil((y1 - y0) / G) + 1, sx = new Float64Array(NX * NY).fill(NaN), sy = new Float64Array(NX * NY);
  for (let i = 1; i < routeU.length; i++) { const a = routeU[i - 1], b = routeU[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (G / 2)) || 1; for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n, gx = Math.round((x - x0) / G), gy = Math.round((y - y0) / G); if (gx >= 0 && gy >= 0 && gx < NX && gy < NY) { sx[gy * NX + gx] = x; sy[gy * NX + gx] = y; } } }
  const d = i => { const gx = i % NX, gy = (i / NX) | 0; return Math.hypot(x0 + gx * G - sx[i], y0 + gy * G - sy[i]); };
  const relax = (i, j) => { if (Number.isNaN(sx[j])) return; if (Number.isNaN(sx[i])) { sx[i] = sx[j]; sy[i] = sy[j]; return; } const gx = i % NX, gy = (i / NX) | 0, dn = Math.hypot(x0 + gx * G - sx[j], y0 + gy * G - sy[j]); if (dn < d(i)) { sx[i] = sx[j]; sy[i] = sy[j]; } };
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) { const i = y * NX + x; if (x) relax(i, i - 1); if (y) { relax(i, i - NX); if (x) relax(i, i - NX - 1); if (x + 1 < NX) relax(i, i - NX + 1); } }
    for (let y = NY - 1; y >= 0; y--) for (let x = NX - 1; x >= 0; x--) { const i = y * NX + x; if (x + 1 < NX) relax(i, i + 1); if (y + 1 < NY) { relax(i, i + NX); if (x + 1 < NX) relax(i, i + NX + 1); if (x) relax(i, i + NX - 1); } }
  }
  return p => { const gx = Math.round((p[0] - x0) / G), gy = Math.round((p[1] - y0) / G); if (gx < 0 || gy < 0 || gx >= NX || gy >= NY) return Infinity; const i = gy * NX + gx; return Number.isNaN(sx[i]) ? Infinity : Math.hypot(p[0] - sx[i], p[1] - sy[i]) / U; };
}
// screen rectangle (greyCells geometry): 740 m wide, 663 m ahead, 123 m behind, in units; corners
function screenRect(x, y, course) { const c = course * Math.PI / 180, ux = Math.sin(c), uy = Math.cos(c), hw = 370 * U, a = 663 * U, b = -123 * U;
  return [[b, -hw], [b, hw], [a, hw], [a, -hw]].map(([f, s]) => [x + f * ux + s * uy, y + f * uy - s * ux]); }
function inRect(p, x, y, course) { const c = course * Math.PI / 180, ux = Math.sin(c), uy = Math.cos(c), dx = p[0] - x, dy = p[1] - y, f = dx * ux + dy * uy, s = dx * uy - dy * ux; return f >= -123 * U && f <= 663 * U && Math.abs(s) <= 370 * U; }
function rectHitsBox(x, y, course, bx0, by0, bx1, by1) { // SAT
  const R = screenRect(x, y, course), c = course * Math.PI / 180, ux = Math.sin(c), uy = Math.cos(c);
  if (Math.max(...R.map(p => p[0])) < bx0 || Math.min(...R.map(p => p[0])) > bx1 || Math.max(...R.map(p => p[1])) < by0 || Math.min(...R.map(p => p[1])) > by1) return false;
  const B = [[bx0, by0], [bx1, by0], [bx0, by1], [bx1, by1]];
  for (const [ax, ay, lo, hi] of [[ux, uy, -123 * U, 663 * U], [uy, -ux, -370 * U, 370 * U]]) { const pr = B.map(p => (p[0] - x) * ax + (p[1] - y) * ay); if (Math.max(...pr) < lo || Math.min(...pr) > hi) return false; }
  return true;
}
const pagesOf = (set, a, b) => { for (let p = Math.floor(a / 1024); p <= Math.floor((b - 1) / 1024); p++) set.add(p); };

const pts = JSON.parse(fs.readFileSync(file)).map(r => { const p = r.point || r; return [p[0], p[1], 0]; }), name = file.split('/').pop().replace(/\.json$/, '');
let km = 0; for (let i = 1; i < pts.length; i++) km += hav(pts[i - 1], pts[i]) / 1000;
const o = await loadOSM(pts, () => {}, store, { region, coverageMeters: 1000, waybackMeters: 1200 });
const r = buildRoute({ name, pts, wpts: [] }, o.lines, { speedKmh: 18, id: name, nameImage, areas: o.areas, water: o.water, rails: o.rails, green: o.green,
  wlines: o.wlines, navigationLines: o.navigationLines, trams: [], signals: o.signals, stops: [], landmarks: o.landmarks || [], map: { ...layers, blockFlags: cc27Flags({}) } });
console.log(JSON.stringify({ name, km: +km.toFixed(1) }));

for (const rk of reachArg.split(',').map(Number)) {
  const reach = 'line' + rk + 'k', reachM = rk * 1000, out = { reach: rk };
  const oc = await loadOSM(pts, () => {}, store, { region, coverageMeters: 1000, waybackMeters: reachM + 200 });
  // 2. build times
  const T = { src: [], wb: [], far: [], farNoStreets: [] }; let ws, wb, far, fns;
  for (let k = 0; k < RUNS; k++) {
    let t; [ws, t] = await timed(() => waybackSource(r.file, { reach, cells: oc.waybackCells })); T.src.push(t);
    [wb, t] = await timed(() => addWayback(r.file, { source: ws })); T.wb.push(t);
    [far, t] = await timed(() => farSection(ws, oc.waybackCells.far, undefined, reachM)); T.far.push(t);
    [fns, t] = await timed(() => farNoStreetsBytes(ws, oc.waybackCells.far, reachM)); T.farNoStreets.push(t);
  }
  out.ms = Object.fromEntries(Object.entries(T).map(([k, v]) => [k, Math.round(median(v))]));
  out.wbStats = wb.stats; out.bytes = { wayback: wb.wayback.length, far: far.bytes.length, farNoStreets: fns.length };
  // common frame: far frame units
  const [s, wl, n, e] = ws.bbox, F = makeFrame([[s, wl], [n, e]]), D = decodeWaybackV4(wb.wayback), h = D.header;
  const wbToF = (X, Y) => F.toUnits([(h.lat0E7 + Math.floor(Y * h.latE / 65536)) / 1e7, (h.lon0E7 + Math.floor(X * h.lonE / 65536)) / 1e7]);
  out.sameFrame = h.lat0E7 === F.lat0E7 && h.lon0E7 === F.lon0E7;
  const NU = D.nodes.map(q => wbToF(q.x, q.y));
  const links = []; D.nodes.forEach((q, i) => { if (q.next >= 0) links.push([i, q.next, 0]); }); D.extras.forEach(x => links.push([x.a, x.b, 1]));
  const linkIdxTree = new Int32Array(D.nodes.length).fill(-1); let nTree = 0; D.nodes.forEach((q, i) => { if (q.next >= 0) linkIdxTree[i] = nTree++; });
  // snapshot way index (tags) for class and cause
  const nodeOf = new Map(ws.snapshot.nodes.map(x => [x.id, F.toUnits(x.point)])), SW = segIndex();
  for (const w of ws.snapshot.ways) { const p = w.nodes.map(id => nodeOf.get(id)).filter(Boolean); for (let i = 1; i < p.length; i++) SW.add(p[i - 1], p[i], w.tags); }
  const LW = segIndex(); for (const [a, b] of links) LW.add(NU[a], NU[b], 1);
  const routeU = ws.route.map(q => F.toUnits(q.point));
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity; for (const p of [...routeU, ...NU]) { bx0 = Math.min(bx0, p[0]); by0 = Math.min(by0, p[1]); bx1 = Math.max(bx1, p[0]); by1 = Math.max(by1, p[1]); }
  const rdist = routeDist(routeU, [bx0 - 4000 * U, by0 - 4000 * U, bx1 + 4000 * U, by1 + 4000 * U]);
  const wbCellSet = new Set(D.cells.slice(0, -1).map(c => c.key));
  // 1. far -> way back
  const fr = readFar(far.bytes), FS = segIndex(), byCls = {}, causes = { near3to10: 0, absentPolicy: 0, absentNoWbCell: 0, absentOther: 0, absentNoSnapshotWay: 0 };
  let vtx = 0, vtxMiss = 0;
  for (const c of fr.cells) for (const it of c.items) { if (it.cls > FAR.PATH) continue;
    const b = byCls[it.cls] ??= { len: 0, miss: 0, vtx: 0, vtxMiss: 0 };
    for (let i = 1; i < it.pts.length; i++) FS.add(it.pts[i - 1], it.pts[i], it.cls);
    for (const p of it.pts) { b.vtx++; vtx++; if (LW.near(p, TOL)[0] > TOL) { b.vtxMiss++; vtxMiss++; } }
    for (const [p, wm] of samples(it.pts)) { b.len += wm; const [d] = LW.near(p, 10 * U); if (d <= TOL) continue; b.miss += wm;
      if (d <= 10 * U) { causes.near3to10 += wm; continue; }
      const [ds, tags] = SW.near(p, 5 * U);
      if (ds > 5 * U) causes.absentNoSnapshotWay += wm;
      else if (wayPolicy(tags).reason) causes.absentPolicy += wm;
      else { const q = fToWb(p); if (!wbCellSet.has(((q[1] >> 11) << 16) | (q[0] >> 11))) causes.absentNoWbCell += wm; else { const k = (bikeWay(tags) || 'none') + (rdist(p) < 600 ? '<600m' : '>=600m'); causes['other_' + k] = (causes["other_" + k] || 0) + wm; } } } }
  function fToWb(p) { const [la, lo] = F.toE7(Math.round(p[0]), Math.round(p[1])); return [Math.floor((lo - h.lon0E7) * h.lonU / 65536), Math.floor((la - h.lat0E7) * h.latU / 65536)]; }
  const tot = Object.values(byCls).reduce((a, b) => ({ len: a.len + b.len, miss: a.miss + b.miss }), { len: 0, miss: 0 });
  out.far2wb = { vtx, vtxMissShare: +(vtxMiss / vtx).toFixed(3), km: +(tot.len / 1000).toFixed(1), lenMissShare: +(tot.miss / tot.len).toFixed(3),
    byCls: Object.fromEntries(Object.entries(byCls).map(([k, b]) => [Object.keys(FAR).find(x => FAR[x] == k), { km: +(b.len / 1000).toFixed(1), lenMiss: +(b.miss / b.len).toFixed(3), vtxMiss: +(b.vtxMiss / b.vtx).toFixed(3) }])),
    causesKm: Object.fromEntries(Object.entries(causes).map(([k, v]) => [k, +(v / 1000).toFixed(1)])) };
  // reverse: way-back links -> far street, in the far band
  const linkCls = links.map(([a, b]) => { const m = [(NU[a][0] + NU[b][0]) / 2, (NU[a][1] + NU[b][1]) / 2], [d, t] = SW.near(m, 5 * U); const c = d <= 5 * U ? farClassOf(t) : null; return c === null || c > FAR.PATH ? FAR.PATH : c; });
  const rev = { all: 0, band: 0, bandMiss: 0, nearRoute: 0, outsideReach: 0, bandMissByCls: {} };
  links.forEach(([a, b], li) => { for (const [p, wm] of samples([NU[a], NU[b]])) { rev.all += wm; const rd = rdist(p);
    if (rd < 280) { rev.nearRoute += wm; continue; } if (rd > reachM) { rev.outsideReach += wm; continue; }
    rev.band += wm; if (FS.near(p, TOL)[0] > TOL) { rev.bandMiss += wm; const k = Object.keys(FAR).find(x => FAR[x] == linkCls[li]); rev.bandMissByCls[k] = (rev.bandMissByCls[k] || 0) + wm; } } });
  out.wb2far = { linkKm: +(rev.all / 1000).toFixed(1), nearRouteKm: +(rev.nearRoute / 1000).toFixed(1), outsideReachKm: +(rev.outsideReach / 1000).toFixed(1), bandKm: +(rev.band / 1000).toFixed(1),
    bandMissShare: +(rev.bandMiss / rev.band).toFixed(3), bandMissKmByCls: Object.fromEntries(Object.entries(rev.bandMissByCls).map(([k, v]) => [k, +(v / 1000).toFixed(1)])), farRemovedLines: far.removedLines };
  // 3. per screen: current vs shared
  const frn = readFar(fns), cellsF = new Map(fr.cells.map(c => [c.key, c])), cellsN = new Map(frn.cells.map(c => [c.key, c]));
  const farPages = (bytes, keys) => { const dv = new DataView(bytes.buffer, bytes.byteOffset), nn = dv.getUint32(8, true), m = dv.getUint32(28, true), tab = 48 + 4 * m, body = tab + (nn + 1) * 8, pg = new Set(), rows = new Set(); pagesOf(pg, 0, 48 + 1024);
    const idx = new Map(); for (let i = 0; i < nn; i++) idx.set(dv.getUint32(tab + 8 * i, true), i);
    for (const k of keys) { const i = idx.get(k); if (!rows.has(k >>> 16)) { rows.add(k >>> 16); pagesOf(pg, tab + 8 * (i ?? 0), tab + 8 * ((i ?? 0) + 24)); } if (i === undefined) continue; pagesOf(pg, body + dv.getUint32(tab + 8 * i + 4, true), body + dv.getUint32(tab + 8 * i + 12, true)); }
    return pg.size; };
  const itemWork = it => it.cls >= FAR.WATER ? 0 : (WIDTHS[it.cls] || [2]).reduce((s2, w) => s2 + lineWorkBound(it.pts, w), 0);
  const cellsWB = D.cells.slice(0, -1).map((c, i) => ({ key: c.key, n0: c.firstNode, n1: D.cells[i + 1].firstNode, x0: c.firstExtra, x1: D.cells[i + 1].firstExtra }));
  for (const c of cellsWB) { let a = Infinity, b = Infinity, cc = -Infinity, d = -Infinity; for (let i = c.n0; i < c.n1; i++) { a = Math.min(a, NU[i][0]); b = Math.min(b, NU[i][1]); cc = Math.max(cc, NU[i][0]); d = Math.max(d, NU[i][1]); } c.box = [a - 64, b - 64, cc + 64, d + 64]; }
  const offNodes = 64 + (D.cells.length) * 12, offEx = offNodes + 8 * D.nodes.length;
  const extrasOfCell = cellsWB.map(c => D.extras.slice(c.x0, c.x1));
  const screens = []; let acc = 0;
  for (let i = 1; i < routeU.length; i++) { const a = routeU[i - 1], b = routeU[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) / U; acc += L; if (acc < 1000) continue; acc = 0;
    const course = Math.round((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI + 360) % 360), off = reachM * 0.5 * U, nx = (b[1] - a[1]) / (L * U), ny = -(b[0] - a[0]) / (L * U);
    screens.push([Math.round(b[0]), Math.round(b[1]), course, 'on']);
    screens.push([Math.round(b[0] - nx * off), Math.round(b[1] - ny * off), (course + 90) % 360, 'off']); }
  const rows = []; const bin = [];
  for (const [x, y, course, kind] of screens) {
    const keys = greyCells(x, y, course); let cw = 0, cp = 0, cStreetPts = 0, nw = 0, np = 0;
    for (const k of keys) { const c = cellsF.get(k); if (c) for (const it of c.items) { cw += itemWork(it); cp += it.pts.length; if (it.cls <= FAR.PATH) cStreetPts += it.pts.length; }
      const c2 = cellsN.get(k); if (c2) for (const it of c2.items) { nw += itemWork(it); np += it.pts.length; } }
    // way back: cells hit by the screen rectangle
    const sel = cellsWB.map((c, i) => i).filter(i => rectHitsBox(x, y, course, ...cellsWB[i].box)), pg = new Set(), rowsWB = new Set();
    let lw = 0, lwBand = 0, nl = 0, nlBand = 0; const segs = [];
    for (const ci of sel) { const c = cellsWB[ci]; const cy = c.key >>> 16;
      if (!rowsWB.has(cy)) { rowsWB.add(cy); let lo = 0, hi = cellsWB.length; while (lo < hi) { const mid = (lo + hi) >> 1; pagesOf(pg, 64 + mid * 12, 64 + mid * 12 + 4); if (cellsWB[mid].key < c.key) lo = mid + 1; else hi = mid; } pagesOf(pg, 64 + ci * 12, 64 + (ci + 8) * 12); }
      pagesOf(pg, offNodes + 8 * c.n0, offNodes + 8 * c.n1); if (c.x1 > c.x0) pagesOf(pg, offEx + 8 * c.x0, offEx + 8 * c.x1);
      const draw = (a, b, li) => { if (!inRect(NU[a], x, y, course) && !inRect(NU[b], x, y, course)) return; const cls = linkCls[li], w = (WIDTHS[cls] || [2]).reduce((s2, ww) => s2 + lineWorkBound([NU[a], NU[b]], ww), 0);
        pagesOf(pg, offNodes + 8 * b, offNodes + 8 * b + 8); pagesOf(pg, offNodes + 8 * a, offNodes + 8 * a + 8);
        lw += w; nl++; const band = Math.max(D.nodes[a].distM, D.nodes[b].distM) >= 280; if (band) { lwBand += w; nlBand++; segs.push([NU[a], NU[b], cls]); } };
      for (let i = c.n0; i < c.n1; i++) if (D.nodes[i].next >= 0) draw(i, D.nodes[i].next, linkIdxTree[i]);
      extrasOfCell[ci].forEach((xx, j) => draw(xx.a, xx.b, nTree + c.x0 + j)); }
    rows.push({ kind, cur: { work: cw, pts: cp, streetPts: cStreetPts, pages: farPages(far.bytes, keys) }, sh: { farWork: nw, farPts: np, farPages: farPages(fns, keys), wbCells: sel.length, wbPages: pg.size, links: nl, linkWork: lw, linksBand: nlBand, linkWorkBand: lwBand } });
    bin.push([x, y, course, segs]);
  }
  const stat = (f) => { const v = rows.map(f).sort((a, b) => a - b); return { p50: v[v.length >> 1], p90: v[Math.floor(v.length * 0.9)], max: v.at(-1) }; };
  out.screens = { n: rows.length, cur: { work: stat(q => q.cur.work), pts: stat(q => q.cur.pts), pages: stat(q => q.cur.pages) },
    shared: { farWork: stat(q => q.sh.farWork), farPages: stat(q => q.sh.farPages), wbCells: stat(q => q.sh.wbCells), wbPages: stat(q => q.sh.wbPages), links: stat(q => q.sh.links), linkWork: stat(q => q.sh.linkWork), linksBand: stat(q => q.sh.linksBand), linkWorkBand: stat(q => q.sh.linkWorkBand),
      totalWorkBand: stat(q => q.sh.farWork + q.sh.linkWorkBand), totalPtsBand: stat(q => q.sh.farPts + 2 * q.sh.linksBand), totalPages: stat(q => q.sh.farPages + q.sh.wbPages) },
    overPixCapShared: rows.filter(q => q.sh.farWork + q.sh.linkWorkBand > 150000).length, overPtCapShared: rows.filter(q => q.sh.farPts + 2 * q.sh.linksBand > 4096).length, over48pages: rows.filter(q => q.sh.farPages + q.sh.wbPages > 48).length };
  // files for the C harness
  fs.writeFileSync(`${outdir}/${name}_${rk}_far.bin`, far.bytes); fs.writeFileSync(`${outdir}/${name}_${rk}_farns.bin`, fns);
  const sz = bin.reduce((a, s2) => a + 16 + s2[3].length * 20, 0), buf = Buffer.alloc(4 + sz); let p = 0; buf.writeUInt32LE(bin.length, p); p += 4;
  for (const [x, y, c, segs] of bin) { buf.writeInt32LE(x, p); buf.writeInt32LE(y, p + 4); buf.writeInt32LE(c, p + 8); buf.writeInt32LE(segs.length, p + 12); p += 16;
    for (const [a, b, cls] of segs) { buf.writeInt32LE(Math.round(a[0]), p); buf.writeInt32LE(Math.round(a[1]), p + 4); buf.writeInt32LE(Math.round(b[0]), p + 8); buf.writeInt32LE(Math.round(b[1]), p + 12); buf.writeInt32LE(cls, p + 16); p += 20; } }
  fs.writeFileSync(`${outdir}/${name}_${rk}_screens.bin`, buf);
  console.log(JSON.stringify(out));
}
