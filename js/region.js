// The region map file on the phone (2 Dec): an OpenStreetMap extract (.osm.pbf) that the person downloads once, for
// example a region of download.geofabrik.de or an area of extract.bbbike.org. The page keeps it in the Cache API and
// makes only the cells near a route from it (js/osm.js loadOSM, in js/region_worker.js). No map server is asked.
//
// The border: a cell is made only when its box with the margin is fully inside the file. A Geofabrik region is a
// polygon; its box (in the file header) also holds land outside the polygon, where the file has no data. So the
// .poly file of the region (next to the .osm.pbf on Geofabrik) gives the exact border; without it the box is used.
import { pbfInfo, blobSource, meets } from './osm_pbf.js';
import { DLAT, DLON, MARGIN } from './osm_filter.js';
const CACHE = 'cc700-region-v1', FILE = 'region/file.osm.pbf', META = 'region/meta.json';

// Osmosis polygon format: a name line, then sections (a name, "lon lat" lines, END); a name with "!" is a hole.
export function parsePoly(text) {
  const rings = []; let cur = null, hole = false;
  for (const line of text.split(/\r?\n/).slice(1)) {
    const t = line.trim(); if (!t) continue;
    if (t === 'END') { if (cur) { if (cur.length < 3) throw new Error('Polygon file: a ring has less than 3 points'); rings.push({hole, pts: cur}); cur = null; } continue; }
    if (cur) { const [lon, lat] = t.split(/\s+/).map(Number); if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('Polygon file: bad line ' + t); cur.push([lat, lon]); }
    else { hole = t.startsWith('!'); cur = []; }
  }
  if (!rings.some(r => !r.hole)) throw new Error('Polygon file: no outer ring');
  return rings;
}
const inRing = ([la, lo], pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
  const [ai, oi] = pts[i], [aj, oj] = pts[j]; if ((ai > la) !== (aj > la) && lo < (oj - oi) * (la - ai) / (aj - ai) + oi) c = !c; } return c; };
const inPoly = (p, rings) => rings.some(r => !r.hole && inRing(p, r.pts)) && !rings.some(r => r.hole && inRing(p, r.pts));

// Is the cell r, c with the margin fully inside the region? meta: {bbox [s, w, n, e], poly rings or null}.
export function regionCovers(meta, r, c) {
  const box = [r * DLAT - MARGIN, c * DLON - MARGIN, (r + 1) * DLAT + MARGIN, (c + 1) * DLON + MARGIN], [s, w, n, e] = box;
  if (meta.bbox && !(s >= meta.bbox[0] && w >= meta.bbox[1] && n <= meta.bbox[2] && e <= meta.bbox[3])) return false;
  if (!meta.poly) return !!meta.bbox;
  if (![[s, w], [s, e], [n, w], [n, e]].every(p => inPoly(p, meta.poly))) return false;
  return !meta.poly.some(ring => meets([...ring.pts, ring.pts[0]], box));    // no border line goes through the box
}

// files: the chosen files (one .osm.pbf, and/or one .poly). A .poly alone adds the border to the file on the phone.
export async function saveRegion(files) {
  const pbf = files.find(f => /\.pbf$/i.test(f.name)), polyFile = files.find(f => /\.poly$/i.test(f.name));
  if (!pbf && !polyFile) throw new Error('Choose a .osm.pbf file (and its .poly file)');
  const cache = await caches.open(CACHE);
  let meta = pbf ? null : await (await cache.match(META))?.json();
  if (!pbf && !meta) throw new Error('Choose the .osm.pbf file first');
  const poly = polyFile ? parsePoly(await polyFile.text()) : null;
  if (pbf) {
    const info = await pbfInfo(blobSource(pbf));
    if (!info.bbox && !poly) throw new Error('The file has no area box; add its .poly file');
    await navigator.storage?.persist?.().catch(() => false);              // ask the browser not to remove it
    await cache.put(FILE, new Response(pbf));
    meta = {name: pbf.name, size: pbf.size, time: info.time ? info.time * 1000 : pbf.lastModified, bbox: info.bbox, poly};
  } else meta = {...meta, poly};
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
      if (!res) throw new Error('The region map file is not on the phone any more; choose it again');
      const blob = await res.blob(), worker = new Worker(new URL('./region_worker.js', import.meta.url), {type: 'module'}), out = new Map();
      try {
        return await new Promise((ok, fail) => {
          worker.onmessage = ({data}) => {
            if (data.key) out.set(data.key, data); else if ('progress' in data) onProgress?.(data.progress);
            else if (data.error) fail(new Error('Region file: ' + data.error)); else if (data.stats) { out.stats = data.stats; ok(out); }
          };
          worker.onerror = e => fail(new Error('Region file: the converter stopped (' + (e.message || 'memory?') + ')'));
          worker.postMessage({blob, keys});
        });
      } finally { worker.terminate(); }
    },
  };
}
