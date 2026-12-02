// The region map file on the phone (2 Dec): an OpenStreetMap extract (.osm.pbf) that the person downloads once, for
// example a region of download.geofabrik.de or an area of extract.bbbike.org. The page keeps it in the Cache API and
// makes only the cells near a route from it (js/osm.js loadOSM, in js/region_worker.js). No map server is asked.
//
// A cell is made only when its box with the margin is inside the box in the file header. A Geofabrik region is a
// polygon inside that box, so the box holds land without data; js/street_gap.js finds a route that runs there.
import { pbfInfo, blobSource } from './osm_pbf.js';
import { DLAT, DLON, MARGIN } from './osm_filter.js';
const CACHE = 'cc700-region-v1', FILE = 'region/file.osm.pbf', META = 'region/meta.json';

// Is the cell r, c with the margin inside the box [s, w, n, e] of the file?
export function regionCovers(meta, r, c) {
  const [s, w, n, e] = [r * DLAT - MARGIN, c * DLON - MARGIN, (r + 1) * DLAT + MARGIN, (c + 1) * DLON + MARGIN], b = meta.bbox;
  return !!b && s >= b[0] && w >= b[1] && n <= b[2] && e <= b[3];
}
// files: the chosen files; the .osm.pbf among them is kept.
export async function saveRegion(files) {
  const pbf = files.find(f => /\.pbf$/i.test(f.name));
  if (!pbf) throw new Error('Choose a .osm.pbf file');
  const info = await pbfInfo(blobSource(pbf));
  if (!info.bbox) throw new Error('The file has no area box in its header');
  await navigator.storage?.persist?.().catch(() => false);                // ask the browser not to remove it
  const cache = await caches.open(CACHE), meta = {name: pbf.name, size: pbf.size, time: info.time ? info.time * 1000 : pbf.lastModified, bbox: info.bbox};
  await cache.put(FILE, new Response(pbf));
  await cache.put(META, new Response(JSON.stringify(meta)));
  return meta;
}
export async function regionMeta() {
  if (!globalThis.caches) return null;
  return (await (await caches.open(CACHE)).match(META))?.json() ?? null;
}
// The region for loadOSM, or null when no file is on the phone. convert runs in a worker (a stopped worker, for example
// out of memory, gives an error, not a broken page).
export async function openRegion() {
  const meta = await regionMeta(); if (!meta) return null;
  return {
    meta, time: meta.time, covers: (r, c) => regionCovers(meta, r, c),
    async convert(keys, onProgress) {
      const res = await (await caches.open(CACHE)).match(FILE);
      if (!res) throw new Error('The map data file is gone from this phone. Load it again.');
      const blob = await res.blob(), worker = new Worker(new URL('./region_worker.js', import.meta.url), {type: 'module'}), out = new Map();
      try {
        return await new Promise((ok, fail) => {
          worker.onmessage = ({data}) => {
            if (data.key) out.set(data.key, data); else if ('progress' in data) onProgress?.(data.progress);
            else if (data.error) fail(new Error('Map data: ' + data.error)); else if (data.stats) { out.stats = data.stats; ok(out); }
          };
          worker.onerror = e => fail(new Error('Map data: the converter stopped (' + (e.message || 'out of memory?') + ')'));
          worker.postMessage({blob, keys});
        });
      } finally { worker.terminate(); }
    },
  };
}
