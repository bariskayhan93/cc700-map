// node tools/build_hash.mjs: builds the 7 north routes (plain and handover) from the cached cells
// in .local/study/m90/cells and prints one line per route: SHA-256 of each file, bytes 0-3 skipped
// (header timestamp, route.js). Timing goes to stderr so stdout stays comparable with diff.
import fs from 'node:fs';
import crypto from 'node:crypto';
const ROOT = new URL('../', import.meta.url).pathname.replace(/\/$/, '');
const CELLS = `${ROOT}/.local/study/m90/cells`;
const ROUTES = ['Test_Route_Home_DenseCity', 'Route 400m North', 'Route_2200m_N', 'Test_900m_N', 'Test_Route_N5', 'Test_Opladener_200m_N', 'Route_142m_N'];
globalThis.navigator ??= {onLine: false};
let fetchCalls = 0;
globalThis.fetch = async () => { fetchCalls++; throw new Error('build_hash: network disabled'); };   // cached cells only
const {buildCell, loadOSM} = await import(`${ROOT}/js/osm.js`);
const {buildRoute} = await import(`${ROOT}/js/route.js`);
const {cc27Flags} = await import(`${ROOT}/js/cc27_file.js`);
const nameImage = s => new Uint8Array(2 + 40 + Math.ceil(Math.min(400, 7 * s.length + 4) / 4) * 16);
const memo = new Map();
const store = {
  get: async k => {
    if (k.startsWith('n')) return {v: 2, t: Date.now(), sig: [], stop: [], lm: []};
    if (memo.has(k)) return memo.get(k);
    const f = `${CELLS}/${k}.json`; if (!fs.existsSync(f)) return undefined;
    const [r, c] = k.split(',').map(Number); const cell = {t: Date.now(), v: 9, ...buildCell(JSON.parse(fs.readFileSync(f, 'utf8')), r, c)};
    memo.set(k, cell); return cell;
  }, put: async () => {},
};
const sha = b => crypto.createHash('sha256').update(b.subarray(4)).digest('hex');   // bytes 0-3: header timestamp (route.js)
for (const name of ROUTES) {
  const txt = fs.readFileSync(`${ROOT}/.local/routes-north/${name}.gpx`, 'utf8');
  const gpx = {name, wpts: [], pts: [...txt.matchAll(/<trkpt[^>]*lat="([-\d.]+)"\s+lon="([-\d.]+)"[^>]*>(?:\s*<ele>([-\d.]+)<\/ele>)?/g)].map(m => [+m[1], +m[2], m[3] ? +m[3] : null])};
  const osm = await loadOSM(gpx.pts, null, store, {coverageMeters: 1000});
  const base = {speedKmh: 18, id: 'timing', label: gpx.name, title: gpx.name, nameImage, areas: osm.areas, water: osm.water, rails: osm.rails,
    green: osm.green, wlines: osm.wlines, navigationLines: osm.navigationLines, trams: osm.trams, signals: osm.signals, stops: osm.stops,
    landmarks: osm.landmarks, noF9: true, map: {styled: true, codec: 'd', blockFlags: cc27Flags(), ground: false, water: false, rails: false,
      names: true, signals: true, stops: true, trams: true, rough: true, paths: true, details: true, lanes: true}};
  const t0 = performance.now(); const r1 = buildRoute(gpx, osm.lines, base);
  const t1 = performance.now(); const r2 = buildRoute(gpx, osm.lines, {...base, map: {...base.map, handover: true}});
  const t2 = performance.now();
  console.log(`${name}\tplain ${sha(r1.file)}\thandover ${sha(r2.file)}\tbytes ${r1.file.length} ${r2.file.length}`);
  console.error(`${name} server ${Math.round(osm.timing.serverMs)} ms cache ${Math.round(osm.timing.cacheMs)} ms plain ${Math.round(t1 - t0)} ms handover ${Math.round(t2 - t1)} ms`);
}
if (fetchCalls) { console.error(`build_hash: ${fetchCalls} fetch call(s) attempted`); process.exitCode = 1; }
