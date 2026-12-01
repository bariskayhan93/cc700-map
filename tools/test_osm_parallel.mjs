// node tools/test_osm_parallel.mjs: the ways and nodes requests of one cell run together (stub fetch, stub store).
import assert from 'node:assert/strict';
const {buildCell, loadOSM} = await import('../js/osm.js');
const NAMES_V = 11, NODES_V = 3;                     // as js/osm.js (28 Nov: cells with names, node cells with the conveniences)
const TRACK = [[52.5203, 13.4005]], KEY = '1050,167', DELAY = 100;   // one cell with this track, no coverage cells
const WAY = {type: 'way', id: 1, nodes: [1, 2], tags: {highway: 'residential', name: 'Teststraße'},
  geometry: [{lat: 52.5201, lon: 13.4001}, {lat: 52.5205, lon: 13.4010}]};
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const setOnline = online => Object.defineProperty(globalThis, 'navigator', {value: {onLine: online}, configurable: true, writable: true});
let calls, inflight, maxInflight, failNodes;
globalThis.fetch = async (url, opts) => {
  const kind = opts.body.get('data').includes('node[highway=traffic_signals]') ? 'nodes' : 'ways';
  calls.push(kind); inflight++; maxInflight = Math.max(maxInflight, inflight);
  try {
    await sleep(DELAY);
    if (kind === 'nodes' && failNodes) throw new Error('nodes request failed');
    return {ok: true, status: 200, json: async () => ({elements: kind === 'ways' ? [WAY] : []})};
  } finally { inflight--; }
};
const reset = () => { calls = []; inflight = 0; maxInflight = 0; failNodes = false; };
const emptyStore = {get: async () => undefined, put: async () => {}};
const cachedStore = () => ({
  get: async k => k.startsWith('n') ? {v: NODES_V, t: Date.now(), sig: [], stop: [], lm: []}
    : {t: Date.now(), v: NAMES_V, ...buildCell([WAY], ...k.split(',').map(Number))},
  put: async () => {},
});
const results = [];
const check = async (name, fn) => { try { await fn(); results.push(`PASS ${name}`); } catch (e) { results.push(`FAIL ${name}: ${e.message.split('\n')[0]}`); } };

setOnline(true);
await check('cell ways and nodes requests run together, under 150 ms', async () => {
  reset(); const t0 = performance.now();
  await loadOSM(TRACK, null, emptyStore, {coverageMeters: 0});
  const ms = performance.now() - t0;
  assert.deepEqual(calls.sort(), ['nodes', 'ways'], 'both requests sent');
  assert.equal(maxInflight, 2, 'both requests in flight at the same time');
  assert.ok(ms < 150, `total ${Math.round(ms)} ms, expected < 150 ms`);
});
await check('a failed nodes request keeps the ways data and does not throw', async () => {
  reset(); failNodes = true;
  const osm = await loadOSM(TRACK, null, emptyStore, {coverageMeters: 0});
  assert.ok(osm.lines.length > 0, 'ways data present');
  assert.equal(osm.signals.length, 0, 'no signals without nodes');
});
await check('offline with cached cells: no request starts', async () => {
  reset(); setOnline(false);
  const osm = await loadOSM(TRACK, null, cachedStore(), {coverageMeters: 0});
  assert.equal(calls.length, 0, 'fetch calls');
  assert.ok(osm.lines.length > 0, 'cached ways data present');
  setOnline(true);
});
for (const line of results) console.log(line);
if (results.some(l => l.startsWith('FAIL'))) process.exitCode = 1;
