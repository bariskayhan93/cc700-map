// The region of js/osm.js loadOSM from .osm.pbf files in Node (tools and tests; the page uses js/region.js openRegion):
// the same cell choice as the page (js/region.js joinRegion). converted: the number of cells made.
import fs from 'node:fs';
import { pbfInfo, bytesSource } from '../js/osm_pbf.js';
import { joinRegion } from '../js/region.js';
import { convertCells } from '../js/osm.js';
// pbfs: paths or bytes (Uint8Array)
export async function nodeRegion(...pbfs) {
  const files = await Promise.all(pbfs.map(async (pbf, i) => {
    const bytes = pbf instanceof Uint8Array ? pbf : new Uint8Array(fs.readFileSync(pbf)), src = bytesSource(bytes), info = await pbfInfo(src);
    return {name: typeof pbf === 'string' ? pbf : 'file' + i, time: (info.time ?? 0) * 1000, bbox: info.bbox, src};
  }));
  const region = joinRegion(files, async (file, keys, onProgress) => {
    region.converted += keys.length; const out = new Map();
    out.stats = await convertCells(file.src, keys, {onCell: (k, x) => out.set(k, x), onProgress}); return out;
  });
  return Object.assign(region, {converted: 0});
}
