// The region files on the phone (2 Dec; several files 3 Dec): OpenStreetMap extracts (.osm.pbf) that the person
// downloads once, for example two BBBike cities next to each other, an area of extract.bbbike.org or a region of
// download.geofabrik.de. The page keeps them in the Cache API and makes only the cells near a route from them
// (js/osm.js loadOSM, in js/region_worker.js). No map server is asked.
//
// Each cell comes from one file: a file whose header box holds the cell with its margin (regionFile). Data from two files
// is never mixed in one cell. So two boxes must overlap by one cell with its margin (0.058 degrees of latitude, 0.088 of
// longitude); with less, a cell on the seam can be in neither box. BBBike Duesseldorf and Koeln overlap by 0.08 degrees
// of latitude (51.06..51.14; docs/research/region-files-2026-12-03.md). A Geofabrik region is a polygon inside its box,
// so the box holds land without data; js/street_gap.js finds a route that runs there.
import { pbfInfo, blobSource } from './osm_pbf.js';
import { DLAT, DLON, MARGIN } from './osm_filter.js';
const CACHE = 'cc700-region-v1', META = 'region/meta.json', LEGACY = 'region/file.osm.pbf';   // LEGACY: the one file before 3 Dec
const KM = 111.195;                                                      // km per degree of latitude

// The room (km) between the cell r, c with the margin and the edge of the box [s, w, n, e]; negative: not inside.
function room(b, r, c) {
  if (!b) return -Infinity;
  const [s, w, n, e] = [r * DLAT - MARGIN, c * DLON - MARGIN, (r + 1) * DLAT + MARGIN, (c + 1) * DLON + MARGIN];
  const k = Math.cos((s + n) / 2 * Math.PI / 180);
  return KM * Math.min(s - b[0], b[2] - n, k * (w - b[1]), k * (b[3] - e));
}
// Is the cell r, c with the margin inside the box of the file?
export const regionCovers = (meta, r, c) => room(meta.bbox, r, c) >= 0;
// The file that makes the cell r, c, or null: of the files whose box holds the cell, the one with the most room
// around it (for a polygon extract, a cell deep inside its box is more likely in the polygon); equal room: the
// first name. Rectangle extracts hold all data of the cell, so for them the choice changes nothing.
export function regionFile(files, r, c) {
  let best = null, most = -1;
  for (const f of files) {
    const m = room(f.bbox, r, c);
    if (m >= 0 && (m > most || (m === most && f.name < best.name))) { best = f; most = m; }
  }
  return best;
}
// The region for loadOSM: cellTime(r, c) is the data time (ms) of the file that makes the cell, null when no file holds
// it. convert(keys, onProgress) makes the cells, each from its file, one file after the other: convertFile(file, keys,
// onFraction) -> Map key -> {cell, nodes}, with stats (an array).
export function joinRegion(files, convertFile) {
  return {
    files, cellTime: (r, c) => regionFile(files, r, c)?.time ?? null,
    async convert(keys, onProgress) {
      const parts = new Map();
      for (const k of keys) { const f = regionFile(files, ...k.split(',').map(Number)); if (f) parts.set(f, [...parts.get(f) ?? [], k]); }
      const out = new Map(); out.stats = []; let done = 0;
      for (const [f, part] of parts) {
        const got = await convertFile(f, part, (x, text) => onProgress?.((done + x * part.length) / keys.length, text));
        for (const [k, v] of got) out.set(k, v);
        out.stats.push(...got.stats ?? []); done += part.length;
      }
      return out;
    },
  };
}

// The files on the phone: [{name, size, time (ms), bbox, key}], in the order they were added.
export async function regionFiles() {
  if (!globalThis.caches) return [];
  const m = await (await (await caches.open(CACHE)).match(META))?.json();
  return !m ? [] : m.files ?? [{...m, key: LEGACY}];
}
// Deletes each stored file that is not in the list: a replaced or removed file, or a file of an add that failed.
async function sweep(cache, files) {
  const used = [META, ...files.map(f => f.key)];
  for (const {url} of await cache.keys()) if (url.includes('/region/') && !used.some(k => url.endsWith('/' + k))) await cache.delete(url);
}
async function keep(cache, files) {                                      // the list first, then the files it no longer holds
  if (files.length) await cache.put(META, new Response(JSON.stringify({files}))); else await cache.delete(META);
  await sweep(cache, files);
  return files;
}
// Adds the .osm.pbf files among the chosen files; a file with the name of a stored file replaces it. Every file is checked
// before anything is stored. After an error (for example QuotaExceededError) the list is as it was.
export async function addRegionFiles(chosen) {
  const pbfs = chosen.filter(f => /\.pbf$/i.test(f.name));
  if (!pbfs.length) throw new Error('Choose a .osm.pbf file');
  const add = [], stamp = crypto.randomUUID();
  for (const [i, f] of pbfs.entries()) {
    const info = await pbfInfo(blobSource(f));
    if (!info.bbox) throw new Error(f.name + ': the file has no area box in its header');
    add.push({name: f.name, size: f.size, time: info.time ? info.time * 1000 : f.lastModified, bbox: info.bbox, key: `region/f/${stamp}-${i}.osm.pbf`});
  }
  await navigator.storage?.persist?.().catch(() => false);              // ask the browser not to remove them
  const cache = await caches.open(CACHE), old = await regionFiles(), byName = new Map(add.map(f => [f.name, f]));
  const files = [...old.map(f => byName.get(f.name) ?? f), ...add.filter(f => !old.some(o => o.name === f.name))];   // a replaced file keeps its place
  try {
    for (const [i, f] of add.entries()) await cache.put(f.key, new Response(pbfs[i]));
    return await keep(cache, files);
  } catch (e) { await sweep(cache, old).catch(() => {}); throw e; }
}
export async function removeRegionFile(name) {
  return keep(await caches.open(CACHE), (await regionFiles()).filter(f => f.name !== name));
}
// The region for loadOSM, or null when no file is on the phone. Each file is converted in its own worker (a stopped
// worker, for example out of memory, gives an error, not a broken page).
export async function openRegion() {
  const files = await regionFiles();
  return files.length ? joinRegion(files, convertInWorker) : null;
}
// Keep only the last imported file's block directory for this page session.
// Replacement imports get fresh cache keys, even for identical names and sizes.
let lastScan;
async function convertInWorker(file, keys, onProgress) {
  const directory = lastScan?.key === file.key ? lastScan.directory : null;
  const res = await (await caches.open(CACHE)).match(file.key);
  if (!res) throw new Error(`The map data file ${file.name} is gone from this phone. Load it again.`);
  const blob = await res.blob(), worker = new Worker(new URL('./region_worker.js', import.meta.url), {type: 'module'}), out = new Map();
  try {
    return await new Promise((ok, fail) => {
      worker.onmessage = ({data}) => {
        if (data.key) out.set(data.key, data); else if ('progress' in data) onProgress?.(data.progress, data.text);
        else if (data.error) fail(new Error('Map data: ' + data.error)); else if (data.stats) {
          lastScan = {key: file.key, directory: data.directory ?? directory};
          out.stats = data.stats;
          ok(out);
        }
      };
      worker.onerror = e => fail(new Error('Map data: the converter stopped (' + (e.message || 'out of memory?') + ')'));
      worker.postMessage({blob, keys, directory});
    });
  } finally { worker.terminate(); }
}
