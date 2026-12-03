// Step 1 of the way-back plan (3 Dec): bytes per section and the overlap of the way back with the far map. 3 Dec (format 4):
// waybackV4B is the format 4 section of the same street tree; sumV3B and sumV4B are route + way back + far map (no chart).
// usage: REGION=a.osm.pbf node tools/section_bytes.mjs route.json...  (route.json: [{point: [lat, lon]}] or [[lat, lon]]). Prints only totals, no coordinates.
import fs from 'node:fs';
import os from 'node:os';
const require_tmp = () => os.tmpdir() + '/cc700-osm/';
import { loadOSM } from '../js/osm.js';
import { nodeRegion } from './region_node.mjs';
import { buildRoute } from '../js/route.js';
import { cc27Flags } from '../js/cc27_file.js';
import { waybackSource, addWayback } from '../js/wayback.js';
import { farSection, readFar, FAR, buildFarCells, fitFar, encodeFar } from '../js/far_map.js';
import { makeFrame } from '../js/wayback_format.js';
import { wayback3Of } from './wayback_v3_ref.mjs';
// far map without street lines (water lines and areas only): the bytes the far map needs if the way back drew the streets
function farNoStreets(w, src, reachM) {
  const [s, wl, n, e] = w.bbox, frame = makeFrame([[s, wl], [n, e]]);
  const cells = buildFarCells({ways: src.waterLines.map(l => ({tags: l.tags, pts: l.pts})), areas: src.areas, route: w.route.map(r => r.point), frame, reachM});
  const fit = fitFar(cells); return encodeFar(fit.cells, undefined, frame).length;
}
import { hav } from '../js/geo.js';

const dir = require_tmp(); fs.mkdirSync(dir, { recursive: true });
const store = { get: async k => { try { return JSON.parse(fs.readFileSync(dir + k + '.json')); } catch {} }, put: async (k, v) => fs.writeFileSync(dir + k + '.json', JSON.stringify(v)) };
const region = await nodeRegion(...process.env.REGION.split(','));
const nameImage = t => { const w = Math.min(400, 7 * [...t].length + 4), st = Math.ceil(w / 4), p = new Uint8Array(40 + st * 16).fill(0xff, 40); p.fill(0, 0, 40); p[4] = 8; new DataView(p.buffer).setUint32(16, w, true); new DataView(p.buffer).setUint32(20, 16, true); const o = new Uint8Array(2 + p.length); new DataView(o.buffer).setUint16(0, p.length, true); o.set(p, 2); return o; };
const layers = { names: true, signals: true, stops: false, trams: false, rough: false, paths: true, details: false, lanes: false };

for (const file of process.argv.slice(2)) {
  const pts = JSON.parse(fs.readFileSync(file)).map(r => { const p = r.point || r; return [p[0], p[1], 0]; }), name = file.split('/').pop().replace(/\.json$/, '');
  let km = 0; for (let i = 1; i < pts.length; i++) km += hav(pts[i - 1], pts[i]) / 1000;
  const o = await loadOSM(pts, () => {}, store, { region, coverageMeters: 1000, waybackMeters: 1200 });
  const r = buildRoute({ name, pts, wpts: [] }, o.lines, { speedKmh: 18, id: name, nameImage, areas: o.areas, water: o.water, rails: o.rails, green: o.green,
    wlines: o.wlines, navigationLines: o.navigationLines, trams: [], signals: o.signals, stops: [], landmarks: o.landmarks || [], map: { ...layers, blockFlags: cc27Flags({}) } });
  const res = { name, km: +km.toFixed(1), routeFileB: r.file.length };
  for (const reach of ['line1k', 'line2k', 'line3k']) {
    const m = { line1k: 1000, line2k: 2000, line3k: 3000 }[reach];
    let ws, oc; try { oc = await loadOSM(pts, () => {}, store, { region, coverageMeters: 1000, waybackMeters: m + 200 }); ws = await waybackSource(r.file, { reach, cells: oc.waybackCells }); } catch (e) { res[reach] = { error: e.message }; continue; }
    let v3 = null; try { v3 = await wayback3Of(ws, r.file, reach); } catch (e) { res[reach] = { error: e.message }; continue; }
    let wb4 = null; try { wb4 = await addWayback(r.file, { source: ws }); } catch (e) { wb4 = { wayback: { length: NaN }, error: e.message }; }
    const fm = { line1k: 1000, line2k: 2000, line3k: 3000 }[reach], far = farSection(ws, oc.waybackCells.far, undefined, fm);
    // far bytes by class group: street lines vs water/areas (re-encode share by point count)
    const fr = readFar(far.bytes); let streetPts = 0, otherPts = 0;
    for (const c of fr.cells) for (const it of c.items) (it.cls <= FAR.PATH ? (streetPts += it.pts.length) : (otherPts += it.pts.length));
    const st = wb4.stats || {};
    res[reach] = { waybackB: v3.length, waybackV4B: wb4.wayback.length, v4Error: wb4.error, sumV3B: r.file.length + v3.length + far.bytes.length,
      sumV4B: r.file.length + wb4.wayback.length + far.bytes.length, farB: far.bytes.length, farNoStreetB: farNoStreets(ws, oc.waybackCells.far, fm), farRemoved: far.removedLines, farStreetPtShare: +(streetPts / (streetPts + otherPts)).toFixed(3),
      wbStored: st.stored, wbExtras: st.extras, wbGraphNodes: st.graphNodes };
  }
  console.log(JSON.stringify(res));
}
