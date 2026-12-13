// Map data from an OpenStreetMap extract on the phone (2 Dec). The page reads a .osm.pbf file (for example a region
// of download.geofabrik.de) in parts and gives, for each map cell, the same elements as the two Overpass queries of
// js/osm.js (mapQuery, nodesQuery): the same tags (js/osm_filter.js), the same box rules, full geometry, the order
// type then id. buildCell and nodeCell then make the cells as before. (13 Dec: the Overpass parity tool is removed; the region file is the only source since 30 Nov.)
//
// Passes over the file (the file is never in memory as a whole; src.read gives one part):
// 1. every block on first use, then overlapping node blocks and all relation blocks: the coordinates of the nodes near the selected cells, the tagged nodes, the relations we keep;
// 2. the way blocks: the ways we keep (our tags and a node near the cells, or a member of a relation we keep);
// 3. the node blocks: the coordinates of the other nodes of these ways (a way keeps its full geometry, as in Overpass).
// "Near" is the cell or one of its 8 neighbours (>= 5.5 km): a way that crosses a cell has a node near it, unless one
// of its segments is longer than 5.5 km.
import {DLAT, DLON, MARGIN, mapWay, mapRel, poi, nodeOnly, steps} from './osm_filter.js';

// --- protobuf (only what the OSM PBF format uses) ---
class Pb {
  constructor(b, p = 0, e = b.length) { this.b = b; this.p = p; this.e = e; this.w = 0; }
  more() { return this.p < this.e; }
  varint() { const b = this.b; let x = 0, s = 1, c; do { c = b[this.p++]; x += (c & 127) * s; s *= 128; } while (c & 128); return x; }
  int64() { const x = this.varint(); return x >= 2 ** 63 ? x - 2 ** 64 : x; }
  sint() { const x = this.varint(); return x % 2 ? -(x + 1) / 2 : x / 2; }
  key() { const k = this.varint(); this.w = k % 8; return Math.floor(k / 8); }
  range() { const n = this.varint(), s = this.p; this.p += n; return [s, this.p]; }
  sub() { const [s, e] = this.range(); return new Pb(this.b, s, e); }
  skip() { if (this.w === 0) this.varint(); else if (this.w === 1) this.p += 8; else if (this.w === 2) this.range(); else if (this.w === 5) this.p += 4; else throw new Error('PBF: wire type ' + this.w); }
  packed(zig, delta) { const q = this.sub(), o = []; let v = 0; while (q.more()) { const x = zig ? q.sint() : q.varint(); v = delta ? v + x : x; o.push(v); } return o; }
}
const utf8 = new TextDecoder();
async function inflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
}

// The blocks of the file: [offset, length of the blob, kinds (1 nodes, 2 ways, 4 relations)].
async function blob(src, off) {
  const x = await src.read(off, 4), hl = new DataView(x.buffer, x.byteOffset, 4).getUint32(0); off += 4;
  const h = new Pb(await src.read(off, hl)); let type = '', size = 0;
  while (h.more()) { const f = h.key(); if (f === 1) { const [s, e] = h.range(); type = utf8.decode(h.b.subarray(s, e)); } else if (f === 3) size = h.varint(); else h.skip(); }
  return {type, off: off + hl, size, next: off + hl + size};
}
async function blobData(src, off, size) {
  const b = new Pb(await src.read(off, size));
  while (b.more()) {
    const f = b.key();
    if (f === 1) { const [s, e] = b.range(); return b.b.subarray(s, e); }
    if (f === 3) { const [s, e] = b.range(); return inflate(b.b.subarray(s, e)); }
    if (f === 4 || f === 6 || f === 7) throw new Error('PBF: compression not supported (' + f + ')');
    b.skip();
  }
  throw new Error('PBF: empty blob');
}
function header(data) {                        // required features, replication time (s), box [s, w, n, e] (degrees)
  const h = new Pb(data), need = []; let time = null, bbox = null;
  while (h.more()) {
    const f = h.key();
    if (f === 4) { const [s, e] = h.range(); need.push(utf8.decode(data.subarray(s, e))); }
    else if (f === 32) time = h.int64();
    else if (f === 1) { const b = h.sub(), x = {}; while (b.more()) { const k = b.key(); if (k >= 1 && k <= 4) x[k] = b.sint() / 1e9; else b.skip(); }   // left, right, top, bottom
      bbox = [x[4], x[1], x[3], x[2]]; }
    else h.skip();
  }
  const unknown = need.filter(x => x !== 'OsmSchema-V0.6' && x !== 'DenseNodes');
  if (unknown.length) throw new Error('PBF: feature not supported: ' + unknown.join(', '));
  return {time, bbox};
}
// The header of a file: {time (s, or null), bbox [s, w, n, e] (or null)}. Reads only the first block.
export async function pbfInfo(src) {
  const b = await blob(src, 0);
  if (b.type !== 'OSMHeader') throw new Error('Not an OSM PBF file');
  return header(await blobData(src, b.off, b.size));
}
// A primitive block. on.node(id, lat7, lon7, tags), on.way(id, refs, tags), on.rel(id, members, tags); tags: an object
// or null for a node without tags. Returns the kinds in the block. Coordinates in 1e-7 degrees (the OSM precision).
function primitive(data, on) {
  const b = new Pb(data), strs = [], groups = []; let gran = 100, latOff = 0, lonOff = 0, kinds = 0;
  while (b.more()) {
    const f = b.key();
    if (f === 1 && !on.coordinatesOnly) { const t = b.sub(); while (t.more()) { if (t.key() === 1) { const [s, e] = t.range(); strs.push(data.subarray(s, e)); } else t.skip(); } }
    else if (f === 2) groups.push(b.range()); else if (f === 17) gran = b.varint(); else if (f === 19) latOff = b.int64(); else if (f === 20) lonOff = b.int64(); else b.skip();
  }
  const deg7 = gran === 100 && !latOff && !lonOff ? (off, v) => v      // the default precision: the value is already in 1e-7°
    : (off, v) => { const e9 = off + gran * v; if (e9 % 100) throw new Error('PBF: coordinate finer than 1e-7°'); return e9 / 100; };
  // Way-only blocks in the first pass and distant ways need no string decoding.
  const string = i => {
    const value = strs[i];
    return value instanceof Uint8Array ? (strs[i] = utf8.decode(value)) : value;
  };
  const tags = (keys, vals) => { const t = {}; for (let i = 0; i < keys.length; i++) t[string(keys[i])] = string(vals[i]); return t; };
  for (const [s, e] of groups) {
    const g = new Pb(data, s, e);
    while (g.more()) {
      const f = g.key();
      if (f === 1) { kinds |= 1; const n = g.sub(); if (!on.node) continue; let id = 0, la = 0, lo = 0, k = [], v = [];
        while (n.more()) { const x = n.key(); if (x === 1) id = n.sint(); else if (x === 2 && !on.coordinatesOnly) k = n.packed(); else if (x === 3 && !on.coordinatesOnly) v = n.packed(); else if (x === 8) la = n.sint(); else if (x === 9) lo = n.sint(); else n.skip(); }
        on.node?.(id, deg7(latOff, la), deg7(lonOff, lo), k.length ? tags(k, v) : null); }
      else if (f === 2) { kinds |= 1; const d = g.sub(); if (!on.node) continue;
        // Read the three delta streams together, without expanding whole blocks into arrays.
        let ids, lats, lons, kv;
        while (d.more()) {
          const x = d.key();
          if (x === 1) ids = d.sub();
          else if (x === 8) lats = d.sub();
          else if (x === 9) lons = d.sub();
          else if (x === 10 && !on.coordinatesOnly) kv = d.sub();
          else d.skip();
        }
        let id = 0, la = 0, lo = 0;
        while (ids?.more()) {
          if (!lats?.more() || !lons?.more()) throw new Error('PBF: missing dense coordinate');
          id += ids.sint(); la += lats.sint(); lo += lons.sint();
          let t = null;
          while (kv?.more()) {
            const k = kv.varint();
            if (!k) break;
            (t ??= {})[string(k)] = string(kv.varint());
          }
          on.node(id, deg7(latOff, la), deg7(lonOff, lo), t);
        }
      }
      else if (f === 3) { kinds |= 2; const w = g.sub(); if (!on.way) continue; let id = 0, k = [], v = [], refs = [];
        while (w.more()) { const x = w.key(); if (x === 1) id = w.varint(); else if (x === 2) k = w.packed(); else if (x === 3) v = w.packed(); else if (x === 8) refs = w.packed(true, true); else w.skip(); }
        on.way(id, refs, k, v, tags); }
      else if (f === 4) { kinds |= 4; const r = g.sub(); if (!on.rel) continue; let id = 0, k = [], v = [], roles = [], mem = [], types = [];
        while (r.more()) { const x = r.key(); if (x === 1) id = r.varint(); else if (x === 2) k = r.packed(); else if (x === 3) v = r.packed(); else if (x === 8) roles = r.packed(); else if (x === 9) mem = r.packed(true, true); else if (x === 10) types = r.packed(); else r.skip(); }
        on.rel(id, mem.map((ref, i) => ({type: ['node', 'way', 'relation'][types[i]], ref, role: string(roles[i])})), tags(k, v)); }
      else g.skip();
    }
  }
  return kinds;
}

// Node coordinates by id: sorted typed arrays (16 B per node), binary search.
class Coords {
  constructor() { this.n = 0; this.id = new Float64Array(1024); this.la = new Int32Array(1024); this.lo = new Int32Array(1024); this.sorted = true; }
  add(id, la, lo) {
    if (this.n === this.id.length) for (const k of ['id', 'la', 'lo']) { const a = new this[k].constructor(this.n * 2); a.set(this[k]); this[k] = a; }
    if (this.n && id <= this.id[this.n - 1]) this.sorted = false;
    this.id[this.n] = id; this.la[this.n] = la; this.lo[this.n++] = lo;
  }
  finish() {                                   // sort when the file is not sorted by id
    if (this.sorted) return;
    const o = [...Array(this.n).keys()].sort((a, b) => this.id[a] - this.id[b]);
    for (const k of ['id', 'la', 'lo']) { const a = new this[k].constructor(this.n); o.forEach((j, i) => { a[i] = this[k][j]; }); this[k] = a; }
    this.sorted = true;
  }
  // At most 8 MiB. Reject absent references before binary search. Collisions still require an exact id.
  indexIds() {
    this.bits = new Uint32Array(2 ** Math.min(21, Math.ceil(Math.log2(Math.max(1, this.n / 2)))));
    for (let i = 0; i < this.n; i++) {
      const id = this.id[i];
      this.bits[(id >>> 5) & (this.bits.length - 1)] |= 1 << (id & 31);
    }
  }
  at(id) {
    if (this.bits && !(this.bits[(id >>> 5) & (this.bits.length - 1)] & (1 << (id & 31)))) return -1;
    let a = 0, b = this.n - 1; while (a <= b) { const m = (a + b) >> 1, x = this.id[m]; if (x === id) return m; if (x < id) a = m + 1; else b = m - 1; } return -1; }
}

// Does the polyline pts ([[lat7, lon7]]) meet the box [s, w, n, e] (inclusive)? A point inside or a segment across.
function meets(pts, [s, w, n, e]) {
  const inside = p => p[0] >= s && p[0] <= n && p[1] >= w && p[1] <= e;
  if (pts.some(inside)) return true;
  for (let i = 1; i < pts.length; i++) {            // Liang-Barsky
    const [y0, x0] = pts[i - 1], dy = pts[i][0] - y0, dx = pts[i][1] - x0; let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, x0 - w], [dx, e - x0], [-dy, y0 - s], [dy, n - y0]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / p; if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (ok) return true;
  }
  return false;
}
// Longitude spans 4,500 columns at DLON. Avoid allocating a string for every regional node.
const key = (r, c) => r * 8192 + c;
const bounds = pts => { let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity; for (const [a, o] of pts) { if (a < s) s = a; if (a > n) n = a; if (o < w) w = o; if (o > e) e = o; } return [s, w, n, e]; };
const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];   // two boxes [s, w, n, e]
const wayMeets = (w, bx) => overlaps(w.bb, bx) && meets(w.pts, bx);                           // the box test first (2 Dec: 207,000 ways per cell)

const box7 = vals => vals.map(v => Math.round(Number(v.toFixed(4)) * 1e7));   // the query box (4 decimals, as js/osm.js)

const PASS = ['nodes', 'ways', 'far nodes'];
// src: {size, read(offset, length) -> Promise<Uint8Array>}. cellKeys: the 'r,c' keys of the cells to convert.
// Returns {time, mapAnswer(r, c), nodesAnswer(r, c), stats}: the answers are Overpass elements.
// onProgress(fraction, text): the fraction (0..1, never back) and the pass, for example 'pass 2/3 (ways)'. Each pass
// takes a third; inside a pass, the compressed bytes read so far over the bytes the pass reads (b.size).
export async function pbfRegion(src, cellKeys, {onProgress = null} = {}) {
  const cells = new Set(cellKeys), near = new Set(), t0 = Date.now();
  for (const k of cells) { const [r, c] = k.split(',').map(Number); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) near.add(key(r + i, c + j)); }
  // The directory belongs to one immutable source. Never skip mixed relation blocks.
  const cached = src.directory?.size === src.size ? src.directory : null;
  const blocks = cached?.blocks ?? [], coords = new Coords(), tagged = [], rels = new Map();
  let time = cached?.time ?? null, cur, scanned = 0;
  let south = Infinity, north = -Infinity, west = Infinity, east = -Infinity;
  for (const k of cells) {
    const [r, c] = k.split(',').map(Number);
    south = Math.min(south, r - 1); north = Math.max(north, r + 1);
    west = Math.min(west, c - 1); east = Math.max(east, c + 1);
  }
  const relevant = b => (b.kinds & 4) || (b.n >= south && b.s <= north && b.e >= west && b.w <= east);
  const report = (pass, f) => onProgress?.((pass + f) / 3, `pass ${pass + 1}/3 (${PASS[pass]})`);
  const each = async (pass, want, on, pick = () => true) => {   // blocks of the kinds in want (0: all, pass 1) that pick accepts
    const list = want ? blocks.filter(b => b.kinds & want && pick(b)) : cached ? blocks.filter(relevant) : blocks;
    if (!pass) scanned = list.length;
    const bytes = list.reduce((s, b) => s + b.size, 0);
    let read = 0;
    // Overlap decompression for ordinary blocks, consuming results in source order.
    for (let i = 0; i < list.length; i += 4) {
      const batch = list.slice(i, i + 4);
      const data = await Promise.all(batch.map(b => blobData(src, b.off, b.size)));
      for (const [j, b] of batch.entries()) {
        cur = b;
        const kinds = primitive(data[j], on);
        if (!want && !cached) b.kinds = kinds;
        read += b.size;
        report(pass, bytes ? read / bytes : 1);
      }
    }
    report(pass, 1);   // also when the pass reads nothing: the bar then moves on
  };
  // pass 1: the block list, near node coordinates, tagged nodes, relations with our tags
  for (let off = 0; !cached && off < src.size;) {
    const b = await blob(src, off); off = b.next;
    if (b.type === 'OSMHeader') time = header(await blobData(src, b.off, b.size)).time;
    else if (b.type === 'OSMData') blocks.push({off: b.off, size: b.size, lo: Infinity, hi: -Infinity, s: Infinity, n: -Infinity, w: Infinity, e: -Infinity});
  }
  await each(0, 0, {
    node(id, la, lo, t) {
      const r = Math.floor(la / 1e7 / DLAT), c = Math.floor(lo / 1e7 / DLON);
      if (!cached) {
        if (id < cur.lo) cur.lo = id;
        if (id > cur.hi) cur.hi = id;
        if (r < cur.s) cur.s = r;
        if (r > cur.n) cur.n = r;
        if (c < cur.w) cur.w = c;
        if (c > cur.e) cur.e = c;
      }
      if (r < south || r > north || c < west || c > east || !near.has(key(r, c))) return;
      coords.add(id, la, lo);
      if (t && (nodeOnly(t) || poi(t))) tagged.push({id, la, lo, t});
    },
    rel(id, members, t) { if (mapRel(t) || poi(t)) rels.set(id, {id, members, t}); },
  });
  if (!cached && Object.hasOwn(src, 'directory')) src.directory = {size: src.size, time, blocks};
  coords.finish();
  coords.indexIds();
  const t1 = Date.now();
  // pass 2: ways
  const memberOf = new Set(); for (const r of rels.values()) for (const m of r.members) if (m.type === 'way') memberOf.add(m.ref);
  const ways = new Map();
  await each(1, 2, {way(id, refs, keys, values, tags) {
    const close = refs.some(n => coords.at(n) >= 0);
    if (!close && !memberOf.has(id)) return;
    const t = tags(keys, values), ours = mapWay(t) || poi(t) || steps(t);
    if ((ours && close) || memberOf.has(id)) ways.set(id, {id, refs, t, ours, close});
  }});
  // the relations near the cells keep all their member ways; the others go
  for (const [id, r] of rels) if (!r.members.some(m => (m.type === 'way' && ways.get(m.ref)?.close) || (m.type === 'node' && coords.at(m.ref) >= 0))) rels.delete(id);
  const keep = new Set(); for (const r of rels.values()) for (const m of r.members) if (m.type === 'way') keep.add(m.ref);
  for (const [id, w] of ways) if (!(w.ours && w.close) && !keep.has(id)) ways.delete(id);
  const t2 = Date.now();
  // pass 3: the other nodes of these ways and relations
  const missing = new Set();
  for (const w of ways.values()) for (const n of w.refs) if (coords.at(n) < 0) missing.add(n);
  for (const r of rels.values()) for (const m of r.members) if (m.type === 'node' && coords.at(m.ref) < 0) missing.add(m.ref);
  const far = new Coords();
  // only the node blocks whose id range holds a missing id (2 Dec: 9 cells, 4.9 s for all node blocks)
  const ids = Float64Array.from(missing).sort(), holds = b => { let a = 0, z = ids.length; while (a < z) { const m = (a + z) >> 1; if (ids[m] < b.lo) a = m + 1; else z = m; } return a < ids.length && ids[a] <= b.hi; };
  await each(2, 1, {coordinatesOnly: true, node(id, la, lo) { if (missing.has(id)) far.add(id, la, lo); }}, holds);   // no missing id: no block holds one
  far.finish();
  const t3 = Date.now();
  const pt = id => { let i = coords.at(id); if (i >= 0) return [coords.la[i], coords.lo[i]]; i = far.at(id); return i >= 0 ? [far.la[i], far.lo[i]] : null; };
  let incomplete = 0;
  for (const w of ways.values()) { w.pts = w.refs.map(pt); if (w.pts.some(p => !p)) { incomplete++; w.pts = w.pts.filter(Boolean); } w.bb = bounds(w.pts); }

  const geom = pts => pts.map(([la, lo]) => ({lat: la / 1e7, lon: lo / 1e7}));
  const relMeets = (r, bx) => r.members.some(m => (m.type === 'way' && ways.has(m.ref) && wayMeets(ways.get(m.ref), bx)) || (m.type === 'node' && pt(m.ref) && meets([pt(m.ref)], bx)));
  const center = pts => { let s = 90e7, w = 180e7, n = -90e7, e = -180e7; for (const [a, o] of pts) { s = Math.min(s, a); n = Math.max(n, a); w = Math.min(w, o); e = Math.max(e, o); }
    const dla = x => (x + 910000000) / 10000000 - 91, dlo = x => x / 10000000;   // as Overpass: its stored lat (+91) and lon, mean in double, 7 places
    return {lat: Number(((dla(s) + dla(n)) / 2).toFixed(7)), lon: Number(((dlo(w) + dlo(e)) / 2).toFixed(7))}; };
  const relPts = r => r.members.flatMap(m => m.type === 'way' ? ways.get(m.ref)?.pts ?? [] : m.type === 'node' && pt(m.ref) ? [pt(m.ref)] : []);
  const byId = (a, b) => a.id - b.id;
  const wayList = [...ways.values()].sort(byId), relList = [...rels.values()].sort(byId), nodeList = tagged.sort(byId);
  const wayGeom = w => ({type: 'way', id: w.id, nodes: w.refs, geometry: geom(w.pts), tags: w.t});
  const relGeom = r => ({type: 'relation', id: r.id, members: r.members.map(m => m.type === 'way' && ways.has(m.ref) ? {...m, geometry: geom(ways.get(m.ref).pts)}
    : m.type === 'node' && pt(m.ref) ? {...m, lat: pt(m.ref)[0] / 1e7, lon: pt(m.ref)[1] / 1e7} : {...m}), tags: r.t});
  return {
    time, stats: {blocks: blocks.length, scanned, nearNodes: coords.n, farNodes: far.n, ways: ways.size, relations: rels.size, taggedNodes: tagged.length, incompleteWays: incomplete, ms: Date.now() - t0, passMs: [t1 - t0, t2 - t1, t3 - t2]},
    mapAnswer(r, c) {                          // js/osm.js mapQuery: out geom
      const bx = box7([r * DLAT - MARGIN, c * DLON - MARGIN, (r + 1) * DLAT + MARGIN, (c + 1) * DLON + MARGIN]);
      return [...wayList.filter(w => w.ours && mapWay(w.t) && wayMeets(w, bx)).map(wayGeom), ...relList.filter(x => mapRel(x.t) && relMeets(x, bx)).map(relGeom)];
    },
    nodesAnswer(r, c) {                        // js/osm.js nodesQuery: out center, then the steps with out geom
      const bx = box7([r * DLAT, c * DLON, (r + 1) * DLAT, (c + 1) * DLON]);
      return [...nodeList.filter(x => meets([[x.la, x.lo]], bx)).map(x => ({type: 'node', id: x.id, lat: x.la / 1e7, lon: x.lo / 1e7, tags: x.t})),
        ...wayList.filter(w => w.ours && poi(w.t) && wayMeets(w, bx)).map(w => ({type: 'way', id: w.id, center: center(w.pts), nodes: w.refs, tags: w.t})),
        ...relList.filter(x => poi(x.t) && relMeets(x, bx)).map(x => ({type: 'relation', id: x.id, center: center(relPts(x)), members: x.members.map(m => ({...m})), tags: x.t})),
        ...wayList.filter(w => w.ours && steps(w.t) && wayMeets(w, bx)).map(wayGeom)];
    },
  };
}
// A source for pbfRegion from a File or Blob (the page) or from bytes (tests).
export const blobSource = blob => ({directory: null, size: blob.size, read: async (off, len) => new Uint8Array(await blob.slice(off, off + len).arrayBuffer())});
export const bytesSource = bytes => ({directory: null, size: bytes.length, read: async (off, len) => bytes.subarray(off, off + len)});
