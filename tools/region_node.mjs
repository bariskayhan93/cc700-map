// The region of js/osm.js loadOSM from a .osm.pbf file in Node (tools and tests; the page uses js/region.js openRegion).
import fs from 'node:fs';
import { pbfInfo, bytesSource } from '../js/osm_pbf.js';
import { regionCovers, parsePoly } from '../js/region.js';
import { convertCells } from '../js/osm.js';
export async function nodeRegion(pbf, poly = null) {
  const bytes = pbf instanceof Uint8Array ? pbf : new Uint8Array(fs.readFileSync(pbf)), src = bytesSource(bytes), info = await pbfInfo(src);
  const meta = {time: (info.time ?? 0) * 1000, bbox: info.bbox, poly: poly ? parsePoly(fs.readFileSync(poly, 'utf8')) : null};
  return {meta, time: meta.time, converted: 0, covers: (r, c) => regionCovers(meta, r, c),
    async convert(keys, onProgress) { this.converted += keys.length; const out = new Map();
      out.stats = await convertCells(src, keys, {onCell: (k, x) => out.set(k, x), onProgress}); return out; }};
}
