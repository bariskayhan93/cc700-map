// Makes map cells from the region file away from the page thread (js/region.js openRegion; js/osm.js convertCells).
import { convertCells } from './osm.js';
import { blobSource } from './osm_pbf.js';
self.onmessage = async ({data: {blob, keys}}) => {
  try {
    const stats = await convertCells(blobSource(blob), keys, {onCell: (key, x) => self.postMessage({key, ...x}), onProgress: (progress, text) => self.postMessage({progress, text})});
    self.postMessage({stats});
  } catch (e) { self.postMessage({error: String(e?.message || e)}); }
};
