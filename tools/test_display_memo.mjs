// node tools/test_display_memo.mjs: the handover build reuses the display lines of the plain build (same source and frame).
// Counts prepareDisplayLines calls with a load hook (no change to the production file). Needs the cached cells in .local.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {register} from 'node:module';
const ROOT = new URL('../', import.meta.url).pathname.replace(/\/$/, '');
const hooks = `export async function load(url, context, nextLoad) {
  const r = await nextLoad(url, context);
  if (url.endsWith('/js/map_geometry.js')) {
    const src = String(r.source), head = 'export function prepareDisplayLines(lines, F, {tolerance = 1.5} = {}) {';
    if (!src.includes(head)) throw new Error('hook: prepareDisplayLines header changed');
    r.source = src.replace(head, 'export function prepareDisplayLines(...a) { globalThis.__prep = (globalThis.__prep || 0) + 1; return prepareImpl(...a); } function prepareImpl(lines, F, {tolerance = 1.5} = {}) {');
  }
  return r;
}`;
register('data:text/javascript,' + encodeURIComponent(hooks));
globalThis.navigator ??= {onLine: false};
globalThis.fetch = async () => { throw new Error('test_display_memo: network disabled'); };
const {buildCell, loadOSM} = await import(`${ROOT}/js/osm.js`);
const {buildRoute} = await import(`${ROOT}/js/route.js`);
const {cc27Flags} = await import(`${ROOT}/js/cc27_file.js`);
const CELLS = `${ROOT}/.local/study/m90/cells`;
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
const gpxOf = name => {
  const txt = fs.readFileSync(`${ROOT}/.local/routes-north/${name}.gpx`, 'utf8');
  return {name, wpts: [], pts: [...txt.matchAll(/<trkpt[^>]*lat="([-\d.]+)"\s+lon="([-\d.]+)"[^>]*>(?:\s*<ele>([-\d.]+)<\/ele>)?/g)].map(m => [+m[1], +m[2], m[3] ? +m[3] : null])};
};
const gpx = gpxOf('Route 400m North');
const osm = await loadOSM(gpx.pts, null, store, {coverageMeters: 1000});
const base = {speedKmh: 18, id: 'timing', label: gpx.name, title: gpx.name, nameImage, areas: osm.areas, water: osm.water, rails: osm.rails,
  green: osm.green, wlines: osm.wlines, navigationLines: osm.navigationLines, trams: osm.trams, signals: osm.signals, stops: osm.stops,
  landmarks: osm.landmarks, noF9: true, map: {styled: true, codec: 'd', blockFlags: cc27Flags(), ground: false, water: false, rails: false,
    names: true, signals: true, stops: true, trams: true, rough: true, paths: true, details: true, lanes: true}};
const count = () => { const n = globalThis.__prep || 0; globalThis.__prep = 0; return n; };
const results = [];
const check = (name, fn) => { try { fn(); results.push(`PASS ${name}`); } catch (e) { results.push(`FAIL ${name}: ${e.message.split('\n')[0]}`); } };
count();
buildRoute(gpx, osm.lines, base);
const plainCalls = count();
buildRoute(gpx, osm.lines, {...base, map: {...base.map, handover: true}});
const handoverCalls = count();
check('plain and handover build of the same route: 4 + 0 calls (lines, rails, trams, wlines once)', () => {
  assert.equal(plainCalls, 4, 'plain build calls');
  assert.equal(handoverCalls, 0, `handover build calls (plain ${plainCalls}, handover ${handoverCalls})`);
});
// another frame (lat0 shifted by 0.0001 deg): nothing is reused
const shifted = {...gpx, pts: gpx.pts.map(([la, lo, el]) => [la + 0.0001, lo, el])};
buildRoute(shifted, osm.lines, base);
const otherFrame = count();
check('another frame F: prepared again (4 calls)', () => assert.equal(otherFrame, 4, 'calls with another F'));
for (const line of results) console.log(line);
if (results.some(l => l.startsWith('FAIL'))) process.exitCode = 1;
