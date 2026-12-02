// Parity of the region converter (js/osm_pbf.js) with Overpass (2 Dec). For the cells along the routes: the elements of
// both sources and the cells that js/osm.js makes of them (buildCell, nodeCell). The public Overpass servers cannot answer
// at the time of the extract ([date:...]: out of memory or no history, 2 Dec), so edits after the extract show as
// differences; the tool names the elements that differ. The Overpass answers are kept in the cache directory.
// usage: node tools/pbf_parity.mjs extract.osm.pbf cacheDir route.json|r0,c0,r1,c1 [...]   (a box of cells: rows r0..r1, columns c0..c1)
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import {pbfRegion, bytesSource} from '../js/osm_pbf.js';
import {mapQuery, nodesQuery, buildCell, nodeCell} from '../js/osm.js';
import {overpassJSON} from '../js/overpass_client.js';
import {DLAT, DLON} from '../js/osm_filter.js';

const [pbf, dir, ...routes] = process.argv.slice(2);
const cells = new Set();
for (const f of routes.filter(x => /^\d+,\d+,\d+,\d+$/.test(x))) { const [r0, c0, r1, c1] = f.split(',').map(Number); for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.add(r + ',' + c); }
for (const f of routes.filter(x => !/^\d+,\d+,\d+,\d+$/.test(x))) for (const [la, lo] of JSON.parse(fs.readFileSync(f, 'utf8')).pts)
  for (const a of [la - 0.005, la + 0.005]) for (const o of [lo - 0.008, lo + 0.008]) cells.add(Math.floor(a / DLAT) + ',' + Math.floor(o / DLON));   // js/osm.js REACH
const t0 = performance.now(), region = await pbfRegion(bytesSource(fs.readFileSync(pbf)), cells);
const date = new Date(region.time * 1000).toISOString().replace('.000', '');
console.log(`${cells.size} cells; extract time ${date}; convert ${Math.round(performance.now() - t0)} ms; heap ${Math.round(process.memoryUsage().heapUsed / 1e6)} MB; rss ${Math.round(process.memoryUsage().rss / 1e6)} MB`, region.stats);
const fetchImpl = (u, o) => fetch(u, {...o, headers: {'User-Agent': 'cc700-map-parity-test/0.1'}});
fs.mkdirSync(dir, {recursive: true});
async function live(name, q) {
  const f = path.join(dir, name + '.json');
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const {json} = await overpassJSON(q, {fetchImpl, onWait: console.log});
  fs.writeFileSync(f, JSON.stringify(json.elements)); return json.elements;
}
const sha = x => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 12);
const ids = els => new Set(els.map(e => e.type[0] + e.id));
const drop = o => { const {t, ...rest} = o; return rest; };
// The elements that differ, and the objects that can cause it: the element; for a way, the nodes that are only in one
// node list or have another position.
function suspects(theirs, mine) {
  const tm = new Map(theirs.map(e => [e.type[0] + e.id, e])), mm = new Map(mine.map(e => [e.type[0] + e.id, e])), out = [];
  for (const k of new Set([...tm.keys(), ...mm.keys()])) {
    const o = tm.get(k), e = mm.get(k);
    if (o && e && JSON.stringify(o.tags) === JSON.stringify(e.tags) && JSON.stringify(o.nodes) === JSON.stringify(e.nodes) &&
      JSON.stringify(o.geometry) === JSON.stringify(e.geometry) && JSON.stringify(o.members) === JSON.stringify(e.members) &&
      JSON.stringify(o.center) === JSON.stringify(e.center) && o.lat === e.lat && o.lon === e.lon) continue;
    const s = new Set([k]);
    if (o?.nodes && e?.nodes) {
      const A = new Set(o.nodes), B = new Set(e.nodes);
      for (const n of [...A].filter(x => !B.has(x)).concat([...B].filter(x => !A.has(x)))) s.add('n' + n);
      if (o.geometry && e.geometry && o.nodes.length === e.nodes.length) o.geometry.forEach((g, i) => { if (g.lat !== e.geometry[i]?.lat || g.lon !== e.geometry[i]?.lon) s.add('n' + o.nodes[i]); });
    }
    for (const m of o?.members ?? []) if (m.geometry) s.add('w' + m.ref);   // a member way may have changed
    out.push({k, why: !o ? 'only PBF' : !e ? 'only Overpass' : Object.keys({...o, ...e}).filter(f => JSON.stringify(o[f]) !== JSON.stringify(e[f])).join('+'), s: [...s]});
  }
  return out;
}
const T = region.time;
async function edited(keys, name) {          // keys edited after the extract (or deleted: no answer)
  const f = path.join(dir, name + '.meta.json');
  let meta;
  if (fs.existsSync(f)) meta = JSON.parse(fs.readFileSync(f, 'utf8'));
  else {
    const by = t => keys.filter(k => k[0] === t).map(k => k.slice(1));
    const q = `[out:json][timeout:60];(${['n', 'w', 'r'].map(t => by(t).length ? `${{n: 'node', w: 'way', r: 'rel'}[t]}(id:${by(t).join(',')});` : '').join('')});out meta;`;
    meta = Object.fromEntries((await overpassJSON(q, {fetchImpl, onWait: console.log})).json.elements.map(e => [e.type[0] + e.id, e.timestamp]));
    fs.writeFileSync(f, JSON.stringify(meta));
  }
  return new Set(keys.filter(k => !meta[k] || Date.parse(meta[k]) / 1000 > T));
}
let same = 0, drift = 0, diff = 0;
for (const k of [...cells].sort()) {
  const [r, c] = k.split(',').map(Number);
  for (const [name, q, mine, make] of [['m', mapQuery(r, c), region.mapAnswer(r, c), els => buildCell(els, r, c)], ['n', nodesQuery(r, c), region.nodesAnswer(r, c), els => drop(nodeCell(els))]]) {
    const theirs = await live(name + k, q);
    if (sha(make(theirs)) === sha(make(mine))) { same++; continue; }
    const list = suspects(theirs, mine), after = await edited([...new Set(list.flatMap(x => x.s))], name + k);
    const open = list.filter(x => !x.s.some(y => after.has(y)));
    if (!open.length) { drift++; console.log(`${name} ${k}: ${list.length} elements differ, all edited after the extract`); continue; }
    diff++;
    console.log(`${name} ${k}: ${list.length} elements differ, ${open.length} not explained by later edits:`);
    for (const x of open.slice(0, 6)) console.log(`  ${x.k} ${x.why}`);
  }
}
console.log(`cells equal ${same}; differ only by edits after the extract ${drift}; differ otherwise ${diff}`);
