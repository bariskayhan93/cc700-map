// One Overpass client for the page (30 Nov). The public servers limit each address to a few slots; a client that sends
// again at once after a 429 gets blocked (Overpass maintainers: wait 30 s or more). Rules:
// - at most MAX_OPEN requests at a time for the whole page (map cells, node cells, way-back, far map): the ways and
//   nodes of one cell go together, as before; nothing more runs in parallel;
// - the servers in turn, the last server that answered first;
// - 429 (no free slot): wait SLOT_WAIT_MS once on that server, then send again; a second 429 goes to the next server;
// - 502, 503, 504 (server or gateway busy, 30 Nov: maps.mail.ru gives 504 now and then): wait BUSY_WAIT_MS once on
//   that server, then send again; the other public servers refuse this client, so one 504 must not end a build;
// - any other refusal (406, 403, a remark, a timeout): the next server at once.
// onWait(text) tells the page what the client does (shown in the status line); sleep is for the tests.
// Checked 30 Nov: maps.mail.ru answers (8 slots); openstreetmap.fr only white-listed use (429); overpass-api.de 406 to
// this client; overpass.private.coffee does not answer (shut down, OSM forum). The list keeps the first three.
export const SERVERS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter'];
export const SLOT_WAIT_MS = 30000, BUSY_WAIT_MS = 10000;
const HOST = u => new URL(u).hostname;
export const MAX_OPEN = 2;
let first = 0, open = 0;
const waiting = [];

async function send(query, {fetchImpl, timeoutMs, onWait, sleep}) {
  let err = null;
  for (let k = 0; k < SERVERS.length; k++) {
    const i = (first + k) % SERVERS.length, url = SERVERS[i];
    for (let waited = false; ;) {
      let status = 0;
      try {
        const res = await fetchImpl(url, {method: 'POST', body: new URLSearchParams({data: query}), signal: AbortSignal.timeout(timeoutMs)});
        status = res.status;
        const j = res.ok ? await res.json() : {};
        if (res.ok && !j.remark) { first = i; return {json: j, live: SERVERS.includes(res.url), server: HOST(url)}; }
        err = new Error('Overpass ' + (j.remark || res.status));
      } catch (e) { err = e; }
      const busy = status === 502 || status === 503 || status === 504;
      if ((status !== 429 && !busy) || waited) break;
      waited = true;
      const ms = busy ? BUSY_WAIT_MS : SLOT_WAIT_MS;
      onWait?.(`Server ${HOST(url)} ${busy ? 'Fehler ' + status : 'ausgelastet'}, warte ${ms / 1000} s …`);
      await sleep(ms);
    }
    if (k + 1 < SERVERS.length) onWait?.(`Server ${HOST(url)}: ${err.message}; nächster Server …`);
  }
  throw err;
}

export async function overpassJSON(query, {fetchImpl = globalThis.fetch, timeoutMs = 110000, onWait = null, sleep = ms => new Promise(ok => setTimeout(ok, ms))} = {}) {
  if (open < MAX_OPEN) open++; else await new Promise(ok => waiting.push(ok));   // a freed slot passes straight to the next waiter
  try { return await send(query, {fetchImpl, timeoutMs, onWait, sleep}); }
  finally { const next = waiting.shift(); if (next) next(); else open--; }
}
export function resetOverpassClient() { first = 0; }   // tests
