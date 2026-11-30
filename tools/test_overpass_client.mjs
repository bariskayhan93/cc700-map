// node tools/test_overpass_client.mjs: the page's Overpass client (js/overpass_client.js), with a fake fetch and no wait.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {overpassJSON, resetOverpassClient, SERVERS, SLOT_WAIT_MS, BUSY_WAIT_MS, MAX_OPEN} from '../js/overpass_client.js';
const reply = (url, status, body = {elements: []}) => ({url, status, ok: status === 200, json: async () => body});
function fake(plan) {   // plan: host -> list of statuses, one used per call (the last one repeats)
  const calls = [];
  const fetchImpl = async url => { const h = new URL(url).hostname, l = plan[h] ?? [200]; calls.push(h); return reply(url, l.length > 1 ? l.shift() : l[0]); };
  return {calls, fetchImpl};
}
const host = i => new URL(SERVERS[i]).hostname;
const opts = (f, waits = [], notes = []) => ({fetchImpl: f.fetchImpl, sleep: async ms => { waits.push(ms); }, onWait: t => notes.push(t)});

test('a 429 waits once on that server, then sends again', async () => {
  resetOverpassClient();
  const f = fake({[host(0)]: [429, 200]}), waits = [], notes = [];
  const r = await overpassJSON('q', opts(f, waits, notes));
  assert.deepEqual(f.calls, [host(0), host(0)]);
  assert.deepEqual(waits, [SLOT_WAIT_MS]);
  assert.equal(r.server, host(0));
  assert.match(notes[0], /ausgelastet, warte 30 s/);
});
test('a second 429 and a 406 go to the next server; the server that answered is asked first next time', async () => {
  resetOverpassClient();
  const f = fake({[host(0)]: [429, 429], [host(1)]: [406], [host(2)]: [200]}), waits = [];
  assert.equal((await overpassJSON('q', opts(f, waits))).server, host(2));
  assert.deepEqual(f.calls, [host(0), host(0), host(1), host(2)]);
  assert.deepEqual(waits, [SLOT_WAIT_MS]);              // no wait after 406
  await overpassJSON('q', opts(f));
  assert.equal(f.calls.at(-1), host(2));
});
test('all servers refuse: the last error, no endless loop', async () => {
  resetOverpassClient();
  const f = fake({[host(0)]: [500], [host(1)]: [500], [host(2)]: [503]});
  await assert.rejects(overpassJSON('q', opts(f)), /Overpass 503/);
  assert.equal(f.calls.length, 4);   // 500, 500, then 503 twice (one busy retry)
});
test(`at most ${MAX_OPEN} requests are open at a time`, async () => {
  resetOverpassClient();
  let now = 0, peak = 0;
  const fetchImpl = async url => { peak = Math.max(peak, ++now); await new Promise(r => setTimeout(r, 5)); now--; return reply(url, 200); };
  await Promise.all(Array.from({length: 6}, () => overpassJSON('q', {fetchImpl})));
  assert.equal(peak, MAX_OPEN);
});
test('a 504 waits 10 s once on that server and sends again; a second 504 goes to the next server', async () => {
  resetOverpassClient();
  const f = fake({[host(0)]: [504, 200]}), waits = [], notes = [];
  assert.equal((await overpassJSON('q', opts(f, waits, notes))).server, host(0));
  assert.deepEqual(f.calls, [host(0), host(0)]);
  assert.deepEqual(waits, [BUSY_WAIT_MS]);
  assert.match(notes[0], /Fehler 504, warte 10 s/);
  resetOverpassClient();
  const g = fake({[host(0)]: [504, 502], [host(1)]: [200]}), w2 = [];
  assert.equal((await overpassJSON('q', opts(g, w2))).server, host(1));
  assert.deepEqual(g.calls, [host(0), host(0), host(1)]);
  assert.deepEqual(w2, [BUSY_WAIT_MS]);
});
