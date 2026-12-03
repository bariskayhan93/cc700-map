// Join behaviour study (3 Dec), step 1: builds the route file, the way-back section (version 3) and the street graph
// of one route from a region, and writes them to one private cache file for tools/join_sim.mjs.
// usage: REGION=a.osm.pbf node tools/join_sim_build.mjs route.json out.cache.json [line1k|line2k|line3k]
// route.json: [{point: [lat, lon]}] or [[lat, lon]]. The cache holds coordinates: keep it out of the repo (scratch only).
// Prints only totals.
import fs from 'node:fs';
import os from 'node:os';
import {loadOSM} from '../js/osm.js';
import {nodeRegion} from './region_node.mjs';
import {buildRoute} from '../js/route.js';
import {cc27Flags} from '../js/cc27_file.js';
import {waybackSource, addWayback, routeIdentity} from '../js/wayback.js';
import {wayback3Of} from './wayback_v3_ref.mjs';

const [routePath, outPath, reach = 'line2k'] = process.argv.slice(2);
if (!routePath || !outPath || !process.env.REGION) { console.error('usage: REGION=a.osm.pbf node tools/join_sim_build.mjs route.json out.cache.json [reach]'); process.exit(2); }
const dir = os.tmpdir() + '/cc700-osm/'; fs.mkdirSync(dir, {recursive: true});
const store = {get: async k => { try { return JSON.parse(fs.readFileSync(dir + k + '.json')); } catch {} }, put: async (k, v) => fs.writeFileSync(dir + k + '.json', JSON.stringify(v))};
const region = await nodeRegion(...process.env.REGION.split(','));
const nameImage = t => { const w = Math.min(400, 7 * [...t].length + 4), st = Math.ceil(w / 4), p = new Uint8Array(40 + st * 16).fill(0xff, 40); p.fill(0, 0, 40); p[4] = 8; new DataView(p.buffer).setUint32(16, w, true); new DataView(p.buffer).setUint32(20, 16, true); const o = new Uint8Array(2 + p.length); new DataView(o.buffer).setUint16(0, p.length, true); o.set(p, 2); return o; };
const layers = {names: true, signals: true, stops: false, trams: false, rough: false, paths: true, details: false, lanes: false};
const pts = JSON.parse(fs.readFileSync(routePath)).map(r => { const p = r.point || r; return [p[0], p[1], 0]; });
const name = routePath.split('/').pop().replace(/\.json$/, '');
const t0 = Date.now();
const o = await loadOSM(pts, () => {}, store, {region, coverageMeters: 1000, waybackMeters: 1200});
const r = buildRoute({name, pts, wpts: []}, o.lines, {speedKmh: 18, id: name, nameImage, areas: o.areas, water: o.water, rails: o.rails, green: o.green,
  wlines: o.wlines, navigationLines: o.navigationLines, trams: [], signals: o.signals, stops: [], landmarks: o.landmarks || [], map: {...layers, blockFlags: cc27Flags({})}});
const m = {line1k: 1000, line2k: 2000, line3k: 3000}[reach];
const oc = await loadOSM(pts, () => {}, store, {region, coverageMeters: 1000, waybackMeters: m + 200});
const ws = await waybackSource(r.file, {reach, cells: oc.waybackCells});
const wb = await addWayback(r.file, {source: ws});   // format 4 (the page)
const v3 = await wayback3Of(ws, r.file, reach);       // version 3 of the same tree: the join study runs on it
if (wb.reach !== reach) throw new Error('reach stepped down to ' + wb.reach);
const g = wb.graph;
const cache = {
  name, reach, routeId: Buffer.from(await routeIdentity(r.file)).toString('hex'), route: wb.route,
  graph: {nodes: g.nodes.map(n => ({id: n.id, point: n.point})), edges: g.edges.map(e => ({from: e.from, to: e.to, meters: e.meters, exit: e.exit ? 1 : 0}))},
  wayback: Buffer.from(v3).toString('base64'),
};
fs.writeFileSync(outPath, JSON.stringify(cache));
console.log(JSON.stringify({name, reach, routeKm: +(wb.route.at(-1).progress / 1e5).toFixed(1), waybackB: v3.length, waybackV4B: wb.wayback.length, stored: wb.stats.stored,
  extras: wb.stats.extras, graphNodes: g.nodes.length, graphEdges: g.edges.length, seconds: Math.round((Date.now() - t0) / 1000)}));
