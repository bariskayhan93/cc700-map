// Way-back data for a route file: the street ways of the page's map cells (OSM node ids, way tags, access nodes) ->
// street tree -> CCWB bytes -> a section at the end of the route file. The host tool tools/wayback_build.mjs uses
// waybackFromSnapshot too (saved snapshots), so both give the same bytes. No section is written when any step fails.
import {captureRoutingSnapshot} from './routing_snapshot.js';
import {buildTransitionGraph} from './recovery_transitions.js';
import {bikeWayPolicy} from './recovery_graph.js';
import {buildWaybackModel, REACH} from './wayback_tree.js';
import {encodeWaybackV4, makeFrame} from './wayback_format.js';
import {greyFlags} from './wayback_grey.js';
import {withinMap} from './wayback_coverage.js';
import {SECTION, readSections, routePart} from './wayback_embed.js';
import {readNativeRoute} from './native_route.js';
import {hav} from './geo.js';

// 30 Nov (owner): no separate way-back limit. The 1,536 KB cap of 17 Nov had no device reason (the unit reads the section
// in 192 B blocks near the rider); the page file guard (FILE_LIMIT, js/cc27_file.js) is the only size limit. maxBytes stays for tests.
const MARGIN_M = 200;                           // margin over the reach: the longest piece (cc27: reach 1, 2 or 3 km)
export const REACH_CHAIN = ['line3k', 'line2k', 'line1k'];   // the page steps down when the data does not fit
// The page writes way-back format 4 only (3 Dec); the unit reads format 4 only.
const FORMAT_LIMIT = 'format 4 (a cell body over 2,048 B or over 512 entries, or coordinates over 1,048 km per axis)';

const sha256 = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
const wayPolicy = t => t.motorroad && t.motorroad !== 'no' ? {reason: 'motorroad-not-admitted'} : bikeWayPolicy(t);   // bike rule (24 Nov)

// Route identity of the way-back file: the first 16 bytes of the SHA-256 of the route file.
export async function routeIdentity(routeBytes) { return (await sha256(routeBytes)).subarray(0, 16); }

// Bounding box [south, west, north, east] of the route plus the reach margin, 4 decimals, outward.
export function waybackBbox(route, reach = 'line2k') {
  let s = 90, w = 180, n = -90, e = -180;
  for (const {point: [la, lo]} of route) { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); }
  const dLat = ((REACH[reach] || REACH.line2k).air + MARGIN_M) / 111320, dLon = dLat / Math.cos(Math.max(Math.abs(s), Math.abs(n)) * Math.PI / 180);
  const down = v => Math.floor(v * 1e4) / 1e4, up = v => Math.ceil(v * 1e4) / 1e4;
  return [down(s - dLat), down(w - dLon), up(n + dLat), up(e + dLon)];
}

// A corridor of boxes along the route (far map, 23 Nov): the route in pieces of about 5 km, each piece's box plus the
// reach margin, 4 decimals outward. Their summed area is much less than the bounding box of a long route. The page
// makes the way back from its map cells (fromCells), so the 700 km² Overpass query bound does not apply to it.
export function corridorBoxes(route, reach = 'line2k', pieceM = 5000) {
  const boxes = []; let start = 0, run = 0;
  for (let i = 1; i <= route.length; i++) {
    if (i < route.length) run += hav(route[i - 1].point, route[i].point);
    if (i === route.length || run >= pieceM) { boxes.push(waybackBbox(route.slice(start, Math.min(i + 1, route.length)), reach)); start = i; run = 0; }
  }
  return boxes;
}
// Pure step. Returns {bytes, reach, model}, or null when the way-back bytes exceed maxBytes in every reach. The bytes:
// way-back format 4 with the grey flags of routeBytes (the route file with its map). The caller puts the section with
// embedSections.
export function waybackFromSnapshot(snapshot, route, routeId, {reach = 'line2k', maxBytes = 0, routeBytes = null, context = null, forward = false} = {}, preparedGraph) {
  if (!routeBytes) throw new Error('way-back data needs routeBytes: the grey flags come from the map (D0 item 4)');
  checkCover(snapshot, waybackBbox(route, reach), reach);   // snapshot.json too: no silent cut (20 Nov)
  const graph = preparedGraph ?? buildTransitionGraph(snapshot, {wayPolicy, unsupportedRestrictions: 'keep'})   // 25 Nov: the tree has no turn rules;
  // 13 Dec: with a map context the tree uses only streets inside the far-map border, so a node whose shortest way leaves
  // the border takes another drawn way instead of being dropped by the encoder. graph (unrestricted) is returned for reuse.
  const tree = context ? withinMap(graph, context) : graph;
  const encode = model => {
    const points = model.nodes.map(n => n.point);
    const report = {};
    const bytes = encodeWaybackV4(model, routeId, greyFlags(routeBytes, makeFrame(points, {mid: true})), {context, trim: true, report});   // thinned inside; a full cell trims (13 Dec)
    return {bytes, trimmed: report.trimmed};
  };
  const make = (rch, prefer = forward) => {
    const model = buildWaybackModel(tree, route, {reach: rch, forward: prefer, context});
    try { return {...encode(model), reach: rch, model, graph}; }
    catch (e) {
      if (model.forwardStarts && (e.message === 'forward link lost coverage' || /does not fit version 4/.test(e.message))) return make(rch, false);
      if (/does not fit version 4/.test(e.message)) return null; throw e; }
  };
  // cc27: the chosen reach first, then the smaller ones (3 -> 2 -> 1 km) when the data does not fit
  const start = REACH_CHAIN.indexOf(reach);
  for (const r of start < 0 ? [reach] : context ? [reach] : REACH_CHAIN.slice(start)) {
    const made = make(r);
    if (made && !(maxBytes && made.bytes.length > maxBytes)) return made;   // the way-back section only; the file guard is the page's
  }
  return null;
}

// The covered box of a snapshot (20 Nov, owner): [S, W, N, E] under COVER_KEY (captureRoutingSnapshot writes it; the saved
// files of tools/routing_snapshot.mjs too). waybackFromSnapshot needs it to hold the box of the reach (reach + 200 m) on
// every side; otherwise the build fails with each short side in metres: no silent cut.
export const COVER_KEY = 'coverBbox';
export function coverGaps(cover, bbox) {
  const mLat = 111320, mLon = mLat * Math.cos((bbox[0] + bbox[2]) / 2 * Math.PI / 180);
  return [['S', (cover[0] - bbox[0]) * mLat], ['W', (cover[1] - bbox[1]) * mLon], ['N', (bbox[2] - cover[2]) * mLat], ['E', (bbox[3] - cover[3]) * mLon]]
    .filter(([, m]) => m > 0.5).map(([side, m]) => ({side, m: Math.round(m)}));
}
function checkCover(answer, bbox, reach) {
  const c = answer[COVER_KEY];
  if (!Array.isArray(c) || c.length !== 4 || !c.every(Number.isFinite)) throw new Error('street data has no covered box');
  const gaps = coverGaps(c, bbox);
  if (gaps.length) throw new Error(`street data does not cover ${reach} + ${MARGIN_M} m: ` + gaps.map(g => `${g.side} short by ${g.m} m`).join(', '));
}
// The street answer from the map cells of the page (30 Nov): the street ways of the cells (nodes, points, tags), each way
// node as a node with only its access tags, no turn restrictions. Measured on N2 at 3 km: the same way-back bytes as the
// answer of the large street request (the tree reads no turn rule; the block rule reads only the access tags). Throws when
// the cells are not complete: a missing cell or a node cell older than version 4 (no access nodes, no steps).
export function cellAnswer(cells) {
  if (!cells?.complete) throw new Error(cells?.missingCells ? `${cells.missingCells} map cells missing` : `${cells?.oldNodeCells ?? '?'} node cells without access data (load once with internet)`);
  const nodes = new Map(), elements = [];
  for (const w of cells.ways) {
    w.nodes.forEach((id, i) => { if (!nodes.has(id)) nodes.set(id, w.pts[i]); });
    elements.push({type: 'way', id: w.id, nodes: w.nodes, tags: w.tags});
  }
  for (const [id, [lat, lon]] of nodes) elements.push({type: 'node', id, lat, lon, ...(cells.access.has(id) ? {tags: cells.access.get(id)} : {})});
  return {osm3s: {timestamp_osm_base: new Date(cells.t).toISOString().replace(/\.\d+Z$/, 'Z')}, elements};
}

// The region of a way-back built from cells: the box and the corridor boxes; the query text is the identity only.
const cellRegion = (route, reach) => {
  const bbox = waybackBbox(route, reach), boxes = corridorBoxes(route, reach);
  return {bbox, boxes, query: 'cells ' + reach + ' ' + JSON.stringify(boxes)};
};
// The routing snapshot of the way-back data from the map cells of the page (30 Nov): no street request, so no request
// bound; the region is the corridor of 5 km pieces (far map boxes). Throws when the cells do not reach the box of the
// reach or the street data is not complete. 30 Nov: the Overpass street request and the replay of saved answers are retired.
export async function loadWaybackSnapshot(route, reach, cells) {
  const {bbox, boxes, query} = cellRegion(route, reach), querySha256 = hex(await sha256(new TextEncoder().encode(query)));
  const need = {line1k: 1000, line2k: 2000, line3k: 3000}[reach] + MARGIN_M;   // the cells must reach the box of the reach
  if (!(cells?.meters >= need)) throw new Error(`map cells reach ${cells?.meters ?? 0} m, need ${need} m`);
  const snapshot = captureRoutingSnapshot(cellAnswer(cells), {bbox, boxes, querySha256, fromCells: true});
  if (snapshot.integrity !== 'pass') throw new Error('street data is not complete: ' + (snapshot.issues[0]?.code ?? 'unknown'));
  return snapshot;
}

// Owner ruling (18 Nov, option a): the way-back data stays only when its route identity equals the identity of the route
// bytes in front of it. Otherwise the plain route bytes are returned, with status 'dropped'. Called before a file is sent.
export async function checkWayback(file) {
  const s = readSections(file), t = s && s.find(x => x.type === SECTION.WAYBACK);
  if (!t) return {file, status: 'none'};
  const plain = routePart(file), wb = file.subarray(t.offset, t.offset + t.size);
  return hex(await routeIdentity(plain)) === hex(wb.subarray(8, 24)) ? {file, status: 'ok'} : {file: plain, status: 'dropped'};
}

// The street source of one reach from the map cells: snapshot, route, box and corridor. The far map needs only this
// (3 Dec): a way back that does not fit its format must not take the far map with it.
export async function waybackSource(routeBytes, {reach = 'line2k', cells = null} = {}) {
  const route = readNativeRoute(routeBytes), snapshot = await loadWaybackSnapshot(route, reach, cells), q = cellRegion(route, reach);
  return {snapshot, route, reach, boxes: q.boxes || [q.bbox], bbox: q.bbox};
}
// Route file bytes and the map cells of the page (or a source of waybackSource) -> the way-back section bytes. The caller
// puts them with embedSections. Throws when no data can be made; the caller keeps the plain file.
export async function addWayback(routeBytes, {maxBytes = 0, reach = 'line2k', cells = null, source = null} = {}) {
  const src = source ?? await waybackSource(routeBytes, {reach, cells}), r = src.reach, {route, snapshot} = src;
  const made = waybackFromSnapshot(snapshot, route, await routeIdentity(routeBytes), {maxBytes, routeBytes, reach: r, context: src.context, forward: src.forward}, src.graph);
  if (!made) throw new Error(maxBytes ? 'way-back data exceeds ' + maxBytes + ' bytes' : 'way-back data does not fit ' + FORMAT_LIMIT);
  if (!made.model.stats.stored) throw new Error('no stored street');
  const header = new DataView(made.bytes.buffer, made.bytes.byteOffset);
  const stats = {...made.model.stats, encodedNodes: header.getUint32(52, true), encodedExtras: header.getUint32(56, true),
    trimmedNodes: made.trimmed?.nodes ?? 0, trimmedExtras: made.trimmed?.extras ?? 0};
  return {wayback: made.bytes, bytes: made.bytes.length, reach: made.reach, stats,
    snapshot, graph: made.graph, boxes: src.boxes, bbox: src.bbox, route, made: {reach: r, maxBytes}};
}

// The sections of addWayback for embedSections.
export const waybackSections = w => [{type: SECTION.WAYBACK, bytes: w.wayback}];
