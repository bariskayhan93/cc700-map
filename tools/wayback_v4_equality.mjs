// Format 4 core against the frozen version 3 core (3 Dec, way-back-format4-design-2026-12-03.md section 8). Host only.
// usage: node tools/wayback_v4_equality.mjs model.json...   (a model dump: {nodes: [{p: [lat, lon], nx, d}], extras})
//        node tools/wayback_v4_equality.mjs --long model.json copies east|north   (copies side by side: a long file)
// Prints one JSON line per file with counts only (no coordinates). Rider points: 4,000 near random stored nodes
// (offsets up to about 20 m), 40 rides of 100 points along next links, and 600 points on 256 m cell borders and corners.
import fs from 'node:fs';
import {encodeWaybackV3, encodeWaybackV4, decodeWaybackV4, makeFrame} from '../js/wayback_format.js';
import {thinWayback} from '../js/wayback_thin.js';
import {runCore} from './wayback_core_host.mjs';

const DEVICE = ['WB_TICK_ONLY', 'WB_TIE', 'WB_BONUS'];
const id = new Uint8Array(16).fill(7), flag = (a, b) => ((a[0] + a[1] + b[0]) >> 9) & 1;
const load = f => { const m = JSON.parse(fs.readFileSync(f)); return {nodes: m.nodes.map(x => ({point: x.p, next: x.nx, dist: x.d})), extras: m.extras}; };
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const dedupe = pts => pts.filter((q, i) => !i || q[0] !== pts[i - 1][0] || q[1] !== pts[i - 1][1]);

export function riderPoints(model, frame, seed = 12345) {
  const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32, N = model.nodes.length, pts = [];
  const e7 = (la, lo) => [Math.round(la * 1e7), Math.round(lo * 1e7)];
  for (let i = 0; i < 4000; i++) { const p = model.nodes[Math.floor(rnd() * N)].point; pts.push(e7(p[0] + (rnd() - 0.5) * 0.0004, p[1] + (rnd() - 0.5) * 0.0006)); }
  const rides = [];
  for (let r = 0; r < 40; r++) {
    let j = Math.floor(rnd() * N);
    for (let k = 0; k < 100; k++) {
      const p = model.nodes[j].point;
      rides.push(e7(p[0] + (rnd() - 0.5) * 0.00015, p[1] + (rnd() - 0.5) * 0.0002));
      if (model.nodes[j].next >= 0 && rnd() < 0.7) j = model.nodes[j].next;
    }
  }
  const border = [];
  for (let i = 0; i < 600; i++) {                       // a node, then its X and/or Y moved to the nearest 256 m border
    let [X, Y] = frame.toUnits(model.nodes[Math.floor(rnd() * N)].point);
    if (i % 3 !== 1) X = Math.round(X / 4096) * 4096 + (i % 5 === 0 ? -1 : 0);
    if (i % 3 !== 0) Y = Math.round(Y / 4096) * 4096;
    border.push(frame.toE7(Math.max(0, X), Math.max(0, Y)));
  }
  return {pts, rides, border};
}

function compare(a, b) {
  let exact = 0, dup = 0, other = 0, lines = 0, setSame = 0, otherSetDiff = 0; const ex = [];
  a.forEach((x, i) => {
    const y = b[i];
    if (x.state === 1) lines++;
    const same = x.candHash === undefined || (x.cands === y.cands && x.candHash === y.candHash);
    if (same) setSame++;
    const head = x.state === y.state && x.reason === y.reason && x.distanceDm === y.distanceDm;
    if (head && JSON.stringify(x.points) === JSON.stringify(y.points)) exact++;
    else if (head && JSON.stringify(dedupe(x.points)) === JSON.stringify(dedupe(y.points))) dup++;
    else { other++; if (!same) otherSetDiff++; if (ex.length < 2) ex.push({v3: [x.state, x.reason, x.distanceDm, x.points.length], v4: [y.state, y.reason, y.distanceDm, y.points.length]}); }
  });
  return {n: a.length, lines, exact, dupVertex: dup, other, candSetSame: setSame, otherWithDifferentSet: otherSetDiff, ex};
}
const lineOf = ([latE7, lonE7], keep = 0) => ({latE7, lonE7, flags: 3, maxPoints: 32, keep});
// The device keeps the last piece (WB_BONUS): each core gets its own last piece, as on the unit.
function ride(bytes, pts, opts) {
  const out = []; let keep = 0;
  for (const p of pts) { const r = runCore(bytes, id, [lineOf(p, keep)], opts)[0]; out.push(r); keep = r.state === 1 ? (r.piece & 0xFFFFFF) + 1 : 0; }
  return out;
}

function equality(file) {
  const model = load(file), f3 = thinWayback(encodeWaybackV3(model, id, flag)), f4 = encodeWaybackV4(model, id, flag, {frame: 'origin'});
  const f4m = encodeWaybackV4(model, id, flag), frame = makeFrame(model.nodes.map(n => n.point)), {pts, rides, border} = riderPoints(model, frame);
  const res = {file: file.split('/').pop(), bytesV3: f3.length, bytesV4: f4m.length, cells: decodeWaybackV4(f4).header.cellCount};
  for (const [name, defines] of [['host', []], ['device', DEVICE]]) {
    const all = [...pts, ...border].map(p => lineOf(p));
    const a = runCore(f3, id, all, {defines, cands: true}), b = runCore(f4, id, all, {defines, cands: true});
    res[name] = compare(a, b);
  }
  // the rides with the kept piece (device), 400 points: one process per point, so a sample
  const rs = rides.filter((_, i) => i % 10 === 0);
  res.deviceKeep = compare(ride(f3, rs, {defines: DEVICE}), ride(f4, rs, {defines: DEVICE}));
  // the middle-latitude frame (the file that the page sends): the distance against version 3
  const m = runCore(f4m, id, pts.map(p => lineOf(p)), {defines: DEVICE}), o = runCore(f3, id, pts.map(p => lineOf(p)), {defines: DEVICE});
  const dd = []; let stateSame = 0;
  m.forEach((x, i) => { if (x.state === o[i].state) stateSame++; if (x.state === 1 && o[i].state === 1) dd.push(Math.abs(x.distanceDm - o[i].distanceDm)); });
  res.midFrame = {stateSame, n: m.length, distDiffDmP50: pct(dd, 0.5), distDiffDmP95: pct(dd, 0.95), distDiffDmMax: pct(dd, 1)};
  // reads per off-route frame with the page cache: cold (empty cache each frame) on the random points, warm on the rides
  for (const [k, list, cache] of [['cold', pts.slice(0, 1000), 'cold'], ['warm', rides, 'warm']]) {
    const r3 = runCore(f3, id, list.map(p => lineOf(p)), {defines: DEVICE, cache}), r4 = runCore(f4, id, list.map(p => lineOf(p)), {defines: DEVICE, cache});
    const off = r4.map((x, i) => x.state === 1 || r3[i].state === 1);
    const sel = (r, key) => r.filter((_, i) => off[i]).map(x => x[key]);
    res['reads_' + k] = {frames: off.filter(Boolean).length, v3: [pct(sel(r3, 'reads'), 0.5), pct(sel(r3, 'reads'), 0.95), pct(sel(r3, 'reads'), 1)],
      v4: [pct(sel(r4, 'reads'), 0.5), pct(sel(r4, 'reads'), 0.95), pct(sel(r4, 'reads'), 1)], v4calls: [pct(sel(r4, 'calls'), 0.5), pct(sel(r4, 'calls'), 1)],
      v3calls: [pct(sel(r3, 'calls'), 0.5), pct(sel(r3, 'calls'), 1)], v4cells: [pct(sel(r4, 'decodes'), 0.5), pct(sel(r4, 'decodes'), 0.95), pct(sel(r4, 'decodes'), 1)]};
  }
  return res;
}

// Copies of one model side by side: a long synthetic file. Copy k must answer as copy 0 for the same rider offset.
function long(file, copies, dir) {
  const base = load(file), N = base.nodes.length, nodes = [], extras = [];
  let lo = Infinity, hi = -Infinity;
  for (const n of base.nodes) { const v = dir === 'east' ? n.point[1] : n.point[0]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const step = (hi - lo) * 1.02;
  for (let k = 0; k < copies; k++) {
    for (const x of base.nodes) nodes.push({point: dir === 'east' ? [x.point[0], x.point[1] + k * step] : [x.point[0] + k * step, x.point[1]], next: x.next < 0 ? -1 : x.next + k * N, dist: x.dist});
    for (const e of base.extras) extras.push({...e, a: e.a + k * N, b: e.b + k * N});
  }
  const model = {nodes, extras};
  let v3 = 'fits'; try { thinWayback(encodeWaybackV3(model, id, flag)); } catch (e) { v3 = e.message; }
  const f = encodeWaybackV4(model, id, flag), d = decodeWaybackV4(f), frame = makeFrame(model.nodes.map(n => n.point), {mid: true});
  let mx = 0, my = 0; for (const n of d.nodes) { mx = Math.max(mx, n.x); my = Math.max(my, n.y); }
  const {pts} = riderPoints(base, makeFrame(base.nodes.map(n => n.point)), 99), P = 500, use = pts.slice(0, P);
  const all = []; for (let k = 0; k < copies; k++) for (const [a, b] of use) all.push(dir === 'east' ? [a, b + Math.round(k * step * 1e7)] : [a + Math.round(k * step * 1e7), b]);
  const out = runCore(f, id, all.map(p => lineOf(p)), {defines: DEVICE});
  let stateSame = 0, lines = 0, within2m = 0, both = 0;
  for (let k = 0; k < copies; k++) for (let i = 0; i < P; i++) {
    const a = out[i], b = out[k * P + i];
    if (b.state === 1) lines++;
    if (a.state === b.state) stateSame++;
    if (a.state === 1 && b.state === 1) { both++; if (Math.abs(a.distanceDm - b.distanceDm) <= 20) within2m++; }
  }
  return {file: file.split('/').pop(), copies, dir, extentKm: [+(mx / 16000).toFixed(1), +(my / 16000).toFixed(1)], v3, bytesV4: f.length, cells: d.header.cellCount,
    maxBody: Math.max(...d.cells.map(c => c.end - c.off)), points: all.length, lines, stateSameAsCopy0: stateSame, bothLines: both, distWithin2m: within2m, lonU: frame.lonU};
}

if (process.argv[1] && process.argv[1].endsWith('wayback_v4_equality.mjs')) {
  const a = process.argv.slice(2);
  if (a[0] === '--long') console.log(JSON.stringify(long(a[1], Number(a[2]), a[3])));
  else for (const f of a) console.log(JSON.stringify(equality(f)));
}
