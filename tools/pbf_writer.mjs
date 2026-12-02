// A minimal OSM PBF writer for tests: dense nodes [id, lat, lon, tags], ways [id, refs, tags], relations [id, [[type, ref, role]], tags];
// header time (s) and box [s, w, n, e] (degrees).
import zlib from 'node:zlib';
const varint = x => { const o = []; do { let b = x % 128; x = Math.floor(x / 128); if (x) b |= 128; o.push(b); } while (x); return o; };
const zig = x => x < 0 ? -2 * x - 1 : 2 * x;
const field = (f, w, body) => [...varint(f * 8 + w), ...(w === 2 ? [...varint(body.length), ...body] : varint(body))];
const str = s => [...Buffer.from(s)];
const packed = (f, xs, z = false, delta = false) => { let p = 0; return field(f, 2, xs.flatMap(x => { const v = delta ? x - p : x; p = x; return varint(z ? zig(v) : v); })); };
function blob(type, data) {
  const z = [...zlib.deflateSync(Buffer.from(data))], body = [...field(2, 0, data.length), ...field(3, 2, z)];
  const head = [...field(1, 2, str(type)), ...field(3, 0, body.length)], len = Buffer.alloc(4); len.writeUInt32BE(head.length);
  return [...len, ...head, ...body];
}
export function extract({nodes, ways, rels = [], time = 1764622693, bbox = null}) {
  const strs = [''], sid = s => { let i = strs.indexOf(s); if (i < 0) { i = strs.length; strs.push(s); } return i; };
  const kv = t => Object.entries(t ?? {}).map(([k, v]) => [sid(k), sid(v)]);
  const dense = [...packed(1, nodes.map(n => n[0]), true, true), ...packed(8, nodes.map(n => Math.round(n[1] * 1e7)), true, true),
    ...packed(9, nodes.map(n => Math.round(n[2] * 1e7)), true, true), ...packed(10, nodes.flatMap(n => [...kv(n[3]).flat(), 0]))];
  const way = ([id, refs, t]) => field(3, 2, [...field(1, 0, id), ...packed(2, kv(t).map(x => x[0])), ...packed(3, kv(t).map(x => x[1])), ...packed(8, refs, true, true)]);
  const rel = ([id, mem, t]) => field(4, 2, [...field(1, 0, id), ...packed(2, kv(t).map(x => x[0])), ...packed(3, kv(t).map(x => x[1])),
    ...packed(8, mem.map(m => sid(m[2]))), ...packed(9, mem.map(m => m[1]), true, true), ...packed(10, mem.map(m => ({node: 0, way: 1, relation: 2})[m[0]]))]);
  const groups = [field(2, 2, field(2, 2, dense)), field(2, 2, ways.flatMap(way)), field(2, 2, rels.flatMap(rel))].flat();
  const block = [...field(1, 2, strs.flatMap(s => field(1, 2, str(s)))), ...groups];
  const head = [...field(4, 2, str('OsmSchema-V0.6')), ...field(4, 2, str('DenseNodes')), ...field(32, 0, time),
    ...(bbox ? field(1, 2, [...field(1, 0, zig(Math.round(bbox[1] * 1e9))), ...field(2, 0, zig(Math.round(bbox[3] * 1e9))), ...field(3, 0, zig(Math.round(bbox[2] * 1e9))), ...field(4, 0, zig(Math.round(bbox[0] * 1e9)))]) : [])];   // HeaderBBox: left, right, top, bottom (1e-9 degrees)
  return Uint8Array.from([...blob('OSMHeader', head), ...blob('OSMData', block)]);
}

