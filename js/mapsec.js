// Map section of the route file for the cc27 unit: styled lines, areas, names and symbols, coded in scheme D
// (js/map_codec.js), one block per group of route sections.
import { fu, fs, fb, u32le, sc, Bytes } from './pb.js';
import { hav, frame, lineLen } from './geo.js';
import { prepareDisplayLines, clipDisplayLine, chainRuns } from './map_geometry.js';
import { labelName, landmarkName, prepareLabelCandidates, labelsForBlock, clearOfRoute, nameClear, besideCovered, SYMBOL_CLEAR, POI_TYPE, LANDMARK_TEXT, NAME_KIND } from './map_labels.js';
import { canonicalEntries } from './map_order.js';
import {estimateBlock,budgetFailures,transitionPeak,MAP_BUDGET,TRANSITION_BUDGET,BUDGET_VERSION} from './map_budget.js';
import { encodeBlockD, entryOf } from './map_codec.js';
const AHEAD = 300, BEHIND = 400;   // BEHIND: the map follows the position (patch v4), also backwards and at the finish
const CELL = 2097152, cell = (x, y) => (x + CELL / 2) * CELL + (y + CELL / 2);   // grid key of 100 m cells (|x|, |y| < 1,048,576 cells)
class Corridor {                              // route window, densified, with headings; grid lookup
  constructor(pts, F, reach = 500) {
    this.F = F; this.G = new Map(); const P = pts.map(p => F.m(p[0], p[1]));
    for (let i = 1; i < P.length; i++) {
      const [ax, ay] = P[i - 1], [bx, by] = P[i]; const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.floor(L / 20)), h = Math.atan2(by - ay, bx - ax);
      for (let k = 0; k < n; k++) { const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n; this.add(x, y, h); }
    }
    if (P.length) this.add(P[P.length - 1][0], P[P.length - 1][1], 0);
    this.rings = Math.ceil(reach / 100) + 1;
    this.zone = new Set();                     // cells within ~500 m of the window: everything else is "far" at once
    for (const k of this.G.keys()) { const x = Math.floor(k / CELL) - CELL / 2, y = k % CELL - CELL / 2; for (let dx = 1-this.rings; dx < this.rings; dx++) for (let dy = 1-this.rings; dy < this.rings; dy++) this.zone.add(cell(x + dx, y + dy)); }
    this.box = P.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [1e18, 1e18, -1e18, -1e18]);
  }
  within(R) {                                 // -> (x, y) => within R m of the route; 10 m raster, made once per R
    if (this.wR && this.wR[0] === R) return this.wR[1];
    const C = 10, x0 = this.box[0] - R - C, y0 = this.box[1] - R - C, w = Math.ceil((this.box[2] - this.box[0] + 2 * R) / C) + 3, h = Math.ceil((this.box[3] - this.box[1] + 2 * R) / C) + 3;
    const g = new Uint8Array(w * h), r = Math.floor(R / C);
    for (const v of this.G.values()) for (const [x, y] of v) { const cx = Math.floor((x - x0) / C), cy = Math.floor((y - y0) / C);
      for (let dy = -r; dy <= r; dy++) { const dx = Math.floor(Math.sqrt(r * r - dy * dy)), row = (cy + dy) * w; g.fill(1, row + cx - dx, row + cx + dx + 1); } }
    const f = (x, y) => { const cx = Math.floor((x - x0) / C), cy = Math.floor((y - y0) / C); return cx >= 0 && cy >= 0 && cx < w && cy < h && g[cy * w + cx] === 1; };
    this.wR = [R, f]; return f;
  }
  add(x, y, h) { const k = cell(Math.floor(x / 100), Math.floor(y / 100)); (this.G.get(k) || this.G.set(k, []).get(k)).push([x, y, h]); }
  // 30 Nov (speed): near(x, y, lim)[0] <= lim without the nearest point: the same cells and the same distances, stops at
  // the first point within lim
  // A 100 m cell is 'in' when one route point is within lim - 1 cm of all four corners, 'out' when no route point is
  // within lim + 1 cm of the cell square; only a mixed cell tests the point itself (made once per cell and lim).
  within1(x, y, lim) {
    const gx = Math.floor(x / 100), gy = Math.floor(y / 100);
    if (!this.zone.has(cell(gx, gy))) return false;
    const cache = (this.wc ??= new Map()).get(lim) || this.wc.set(lim, new Map()).get(lim), ck = cell(gx, gy);
    let st = cache.get(ck);
    if (st === undefined) { st = this.cellState(gx, gy, lim); cache.set(ck, st); }
    return st === 1 ? true : st === 0 ? false : this.within1Scan(x, y, gx, gy, lim);
  }
  cellState(gx, gy, lim) {
    const x0 = gx * 100, y0 = gy * 100, x1 = x0 + 100, y1 = y0 + 100, R = Math.min(this.rings, Math.ceil(lim / 100) + 1); let anyNear = false;   // the ring cap of near()
    for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) {
      const v = this.G.get(cell(gx + dx, gy + dy)); if (!v) continue;
      for (const [a, b] of v) {
        const far = Math.hypot(Math.max(a - x0, x1 - a), Math.max(b - y0, y1 - b));
        if (far <= lim - 0.01) return 1;
        if (!anyNear && Math.hypot(Math.max(x0 - a, 0, a - x1), Math.max(y0 - b, 0, b - y1)) <= lim + 0.01) anyNear = true;
      }
    }
    return anyNear ? 2 : 0;
  }
  within1Scan(x, y, gx, gy, lim) {
    for (let r = 0; r <= this.rings; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy += (dx === -r || dx === r || r === 0) ? 1 : 2 * r) {
        const v = this.G.get(cell(gx + dx, gy + dy)); if (!v) continue;
        for (const [a, b] of v) if (Math.hypot(x - a, y - b) <= lim) return true;
      }
      if (r * 100 > lim + 100) break;
    }
    return false;
  }
  near(x, y, maxd = 1e9) {                    // -> [distance m, route heading rad]; stops beyond maxd
    const gx = Math.floor(x / 100), gy = Math.floor(y / 100); let best = [1e9, 0];
    if (!this.zone.has(cell(gx, gy))) return best;
    for (let r = 0; r <= this.rings; r++) {
      // the cells of ring r only, in the order of the full square (same result on equal distances)
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy += (dx === -r || dx === r || r === 0) ? 1 : 2 * r) {
        const v = this.G.get(cell(gx + dx, gy + dy)); if (!v) continue;
        for (const [a, b, h] of v) {
          const dx = x - a, dy = y - b;
          if (Math.abs(dx) >= best[0] || Math.abs(dy) >= best[0]) continue;
          const d = Math.hypot(dx, dy); if (d < best[0]) best = [d, h];
        }
      }
      if (best[0] < r * 100 || r * 100 > maxd + 100) break;
    }
    return best;
  }
}
function box(pts, F) { let b = [1e18, 1e18, -1e18, -1e18]; for (const p of pts) { const [x, y] = F.m(p[0], p[1]); b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; } return b; }
export { frame };

// ---------- styled map ----------
// Entry field 2 = style: bits 0-3 class, bits 4-6 level + 2, bit 7 bridge, bit 8 tunnel (patch/src/map.c).
// An entry is a polyline (roads, rails, tram, rivers) or an area [outer ring, holes...] as [centre = first point, points...].
const S = { BUILT: 1, GREEN: 2, WATER: 3, WLINE: 4, MAJ: 5, MIN: 6, SRV: 7, PTH: 8, RAIL: 9, CYC: 10, TRAM: 11, LABEL: 12, SIG: 13, STOP: 14 };
export { S as MAP_CLASS };
const SR = { [S.MAJ]: 1000, [S.MIN]: 550, [S.SRV]: 350, [S.PTH]: 300, [S.CYC]: 350, [S.RAIL]: 450, [S.TRAM]: 450, [S.WLINE]: 600 };   // range from the route (m); WLINE = AREA_R: rivers reach as far as the water fills (20 Nov)
const AREA_R = 600, MAXPTS = 60, BLOCK_LEN = 1500;
// WP 6 handover (24 Nov, docs/research/map-layers-2026-11-24.md): with a far map in the file the detail map keeps only the
// near part. No area fills (the far map owns them), no widening to 1 km. Main roads, rails and trams end at
// HANDOVER_LONG_M, every other line class at HANDOVER_M (25 Nov, option a: trams in the middle of big city roads stay in
// view; rails and trams have no far class, so beyond 450 m they are not drawn). js/far_map.js starts each far line at
// the same reach, so nothing is drawn twice and nothing is left out between the two maps.
export const HANDOVER_M = 300, HANDOVER_LONG_M = 450;
const LONG = new Set([S.MAJ, S.RAIL, S.TRAM]);
function lineClass(L) {
  const k = L.kind & 0x7f;
  return k === 8 ? S.SRV : k === 1 ? S.MAJ :   // A1: motorways grey and thin, landmarks only
     k === 2 || k === 3 ? S.MIN : k === 4 ? S.SRV : k === 5 || k === 6 ? (L.fl & 32 ? S.CYC : S.PTH) : k === 7 ? S.PTH : k === 9 ? S.RAIL : 0;
}
// bit 9: rough surface (tracks). Class 12 label: the points carry the UTF-8 name (4 bytes per int32, 0-terminated). 13 signal, 14 tram stop: one point.
// level: OSM layer + 2; a bridge or tunnel without a layer tag is one level above or below the ground (F1)
const lvOf = fl => { const v = (fl >> 2) & 7; return v && v !== 2 ? v : fl & 1 ? 3 : fl & 2 ? 1 : 2; };
const styleOf = (cls, fl = 0) => cls | (lvOf(fl) << 4) | (fl & 1 ? 0x80 : 0) | (fl & 2 ? 0x100 : 0) | (fl & 64 ? 0x200 : 0) | (fl & 128 ? 0x800 : 0);   // bit 11: far from the route (A2: thinner, lighter)
const FAR = 150, FAR_MAJ = 300, DOT_R = 300;   // A2 from FAR m; main roads from FAR_MAJ (25 Nov: one boundary with the 300 m reach of the other classes)
// A name entry. The name font has ASCII only. Style bits 12-14: the kind of the name (NAME_KIND: water, green, POI).
// Bits 16-31: the direction (dlat, dlon) of spec Part 1; the unit does not read it since 28 Nov.
function lentry(c, name, dir = [0, 0], kind = 0) {
  const b = [...new TextEncoder().encode(labelName(name))];
  if (b.length) b.push(0); while (b.length % 8) b.push(0);
  const dv = new DataView(new Uint8Array(b).buffer), v = []; for (let i = 0; i < b.length; i += 4) v.push(dv.getInt32(i, true));
  return [...fu(2, (S.LABEL | (2 << 4) | kind | ((dir[0] & 0xff) << 16) | ((dir[1] & 0xff) << 24)) >>> 0), ...fs(3, sc(c[0])), ...fs(4, sc(c[1])), ...fu(5, v.length / 2), ...Array.from({ length: v.length / 2 }, (_, i) => fb(6, [...fs(1, v[2 * i]), ...fs(2, v[2 * i + 1])])).flat()];
}
// cc27 block switches (firmware/common/types.h): the last entry of each block, class 15, no points, lat = 0x7F434346 (above
// 2^30: never a latitude), lon = the flags (F_OWN 1, F_TEXT 2, legacy strip flag 4). The stock code skips it.
export const BLK_FLAGS_MAGIC = 0x7F434346;
// The text size of the names in the block flags (bits 7-8: 0 12 px, 1 14 px, 2 16 px; 3 and no flags: 12 px).
export const textSize = flags => { const s = (flags | 0) >> 7 & 3; return s > 2 ? 0 : s; };
export function flagsEntry(flags) { return [...fu(2, 15), ...fs(3, BLK_FLAGS_MAGIC), ...fs(4, flags | 0), ...fu(5, 0)]; }
function sentry(style, pts) {
  const [c, ...ps] = pts;
  return [...fu(2, style), ...fs(3, sc(c[0])), ...fs(4, sc(c[1])), ...fu(5, ps.length), ...ps.flatMap(q => fb(6, [...fs(1, sc(q[0])), ...fs(2, sc(q[1]))]))];
}
function clipRing(r, [x0, y0, x1, y1]) {                 // Sutherland-Hodgman, local metres
  let P = r;
  for (const [ax, lim, keep] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const o = [];
    for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length], ia = (A[ax] - lim) * keep >= 0, ib = (B[ax] - lim) * keep >= 0;
      if (ia) o.push(A); if (ia !== ib) { const t = (lim - A[ax]) / (B[ax] - A[ax]); o.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); } }
    P = o; if (P.length < 3) return null;
  }
  return P;
}
// A2 (25 Nov: split, was whole runs only): the run cut where it crosses FAR m from the route, sampled every 15 m, so a
// road steps down near -> A2 -> far map (main 10/7 -> 6/4 at 300 m -> 4 px at 450 m) instead of one jump at the handover. A piece under
// FAR_MIN_M joins the piece before it (no style flicker). -> [{pts, far}]
const FAR_MIN_M = 30;
function splitFar(run, cor, lim = FAR) {
  const isFar = q => cor.near(...cor.F.m(q[0], q[1]), lim)[0] > lim, out = [];
  let cur = { pts: [run[0]], far: isFar(run[0]) };
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1], b = run[i], n = Math.max(1, Math.ceil(hav(a, b) / 15));
    for (let k = 1; k < n; k++) { const t = k / n, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (isFar(q) !== cur.far) { cur.pts.push(q); out.push(cur); cur = { pts: [q], far: !cur.far }; } }
    if (isFar(b) !== cur.far && i < run.length - 1) { cur.pts.push(b); out.push(cur); cur = { pts: [b], far: !cur.far }; }
    else cur.pts.push(b);
  }
  out.push(cur);
  const merged = [];
  for (const p of out) { const last = merged.at(-1);
    if (last && (lineLen(p.pts) < FAR_MIN_M || last.far === p.far)) last.pts.push(...p.pts.slice(1)); else merged.push(p); }
  if (merged.length > 1 && lineLen(merged[0].pts) < FAR_MIN_M) { merged[1].pts = [...merged[0].pts, ...merged[1].pts.slice(1)]; merged.shift(); }
  return merged.filter(p => p.pts.length >= 2);
}
// 30 Nov (speed): the line list of styledEntries, made once per data, options and frame, with a 1 km grid of the line
// boxes. near(window) gives the indices of the lines whose box meets the window, ascending (the order of the list), so
// the blocks see the same lines in the same order as the scan over the whole list (lim <= contextRadiusCap).
function lineIndex(data, o, F) {
  const key = (o.rough === false ? 1 : 0) + (o.paths === false ? 2 : 0), memo = data.lineIdx ??= new Map(), had = memo.get(key);
  if (had && had.F === F) return had;
  const lines = [...(data.lines || []).map(L => ({ L, cls: lineClass(L), fl: (L.fl || 0) & (o.rough === false ? ~64 : -1) })).filter(x => o.paths !== false || x.cls !== S.PTH), ...(data.displayRails || []).map(L => ({ L, cls: S.RAIL, fl: L.fl || 0 })),
    ...(data.displayTrams || []).map(L => ({ L, cls: S.TRAM, fl: L.fl || 0 })), ...(data.displayWlines || []).map(L => ({ L, cls: S.WLINE, fl: 0 }))];
  const G = 1000, grid = new Map(), k = (x, y) => cell(x, y);
  lines.forEach(({ L, cls }, i) => { if (!cls) return; const b = L.box || (L.box = box(L.pts, F));
    for (let x = Math.floor(b[0] / G); x <= Math.floor(b[2] / G); x++) for (let y = Math.floor(b[1] / G); y <= Math.floor(b[3] / G); y++) (grid.get(k(x, y)) || grid.set(k(x, y), []).get(k(x, y))).push(i); });
  const near = w => { const got = new Set();
    for (let x = Math.floor(w[0] / G); x <= Math.floor(w[2] / G); x++) for (let y = Math.floor(w[1] / G); y <= Math.floor(w[3] / G); y++) for (const i of grid.get(k(x, y)) || []) got.add(i);
    return [...got].sort((a, b) => a - b); };
  const made = {F, lines, near}; memo.set(key, made); return made;
}
function styledEntries(data, cor, o = {}, coverageFloor = 0, contextRadiusCap = 1000) {
  const F = cor.F, out = [], [bx0, by0, bx1, by1] = cor.box, reach = cls => o.handover ? Math.min(SR[cls], LONG.has(cls) ? HANDOVER_LONG_M : HANDOVER_M) : SR[cls];
  const nearBox = (b, m) => !(b[2] < bx0 - m || b[0] > bx1 + m || b[3] < by0 - m || b[1] > by1 + m);
  // areas: built-up, green, water; each [outer, holes...] clipped to the window, holes joined by a doubled edge (even-odd fill)
  // Fills use the 600 m window. A block with a context cap below 600 m cuts its fills at the cap (D1, 18 Nov). A cut ring has no outline (bit 10).
  const areaR = contextRadiusCap < AREA_R ? contextRadiusCap : Math.max(AREA_R, Math.min(contextRadiusCap, coverageFloor));
  const win = [bx0 - areaR, by0 - areaR, bx1 + areaR, by1 + areaR];
  for (const [cls, list] of o.handover ? [] : [[S.BUILT, data.areas], [S.GREEN, data.green], [S.WATER, data.water]]) for (const A of list || []) {
    if (!nearBox(A.box, areaR)) continue;
    const outer = clipRing(A.m[0], win); if (!outer) continue;
    const rings = [outer, ...A.m.slice(1).map(r => clipRing(r, win)).filter(Boolean)];
    const o = rings[0], pts = [...o, o[0]];
    for (const h of rings.slice(1)) pts.push(...h, h[0], o[0]);
    const cut = rings[0].length !== A.m[0].length || rings[0].some((q, i) => q !== A.m[0][i]);   // F3: clipped at the window
    out.push(sentry(styleOf(cls) | (rings.length > 1 || cut ? 0x400 : 0), pts.map(p => F.g(...p))));   // bit 10: no outline   // bit 10: has holes (no outline: the join edge would show)
  }
  // lines
  const {lines, near: nearLines} = lineIndex(data, o, F);
  const groups = new Map();
  for (const i of nearLines([bx0 - contextRadiusCap, by0 - contextRadiusCap, bx1 + contextRadiusCap, by1 + contextRadiusCap])) {
    const { L, cls, fl } = lines[i];
    if (!cls) continue; const lim = Math.min(contextRadiusCap, Math.max(reach(cls), coverageFloor)), b = L.box; if (!nearBox(b, lim)) continue;
    for (const run of clipDisplayLine(L, q => cor.within1(...F.m(...q), lim))) {
      for (const { pts, far } of cls === S.MAJ ? splitFar(run, cor, FAR_MAJ) : cls === S.MIN || cls === S.SRV ? splitFar(run, cor) : [{ pts: run, far: false }]) {
        const st = styleOf(cls, fl | (far ? 128 : 0));
        if (cls >= S.MAJ && cls <= S.TRAM) { if (!groups.has(st)) groups.set(st, []); groups.get(st).push(pts); }   // joined below (A2)
        else for (let s = 0; s < pts.length - 1; s += MAXPTS - 1) out.push(sentry(st, pts.slice(s, s + MAXPTS)));
      }
    }
  }
  // A2: same-style runs of classes 5 to 11 join at an exact shared end point, at most MAXPTS points per joined run
  for (const [st, rs] of groups) for (const r of chainRuns(rs, q => sc(q[0]) + ',' + sc(q[1]), MAXPTS))
    for (let s = 0; s < r.length - 1; s += MAXPTS - 1) out.push(sentry(st, r.slice(s, s + MAXPTS)));
  // The same source anchor and priority survive adjacent block windows.
  if (o.names !== false) for (const l of labelsForBlock(data.labelCandidates || [], (...q) => cor.near(...q),o.mapBudget?.labelBytes)) {
    const entry=lentry(l.q, l.name, [0, 0], l.kind || 0);   // no direction bytes: the unit does not read them (3-4 B a name)
    if (o.poiSymbols!==false && POI_TYPE[l.landmark?.type]) data.poiLabels.set(entry,l.landmark);
    out.push(entry);
  }
  // one dot per junction or stop: OSM has a signal node per approach and a stop node per platform
  for (const [cls, list, gap] of [[S.SIG, data.signals, 30], [S.STOP, data.stops, 60]]) { const got = [];
    for (const p of list || []) { const q = F.m(p[0], p[1]);
      if (cor.near(...q, DOT_R)[0] > DOT_R || got.some(g => Math.hypot(g[0] - q[0], g[1] - q[1]) < gap)) continue;
      got.push(q); out.push(sentry(styleOf(cls), [p, p])); } }
  return out;
}
// Prepared display lines of one source (plan T3, 28 Nov): the plain and the handover build of a route pass the same source
// arrays and the same frame, so the second build reuses them. The frame is compared by value (frame() makes a new object).
const PREPARED = new WeakMap();   // source lines array -> {key, rails, trams, wlines, parts}
function preparedDisplay(data, F) {
  const src = data.lines || [], key = JSON.stringify([F.m(0, 1), F.m(1, 0)]), hit = PREPARED.get(src);
  if (hit && hit.key === key && hit.rails === data.rails && hit.trams === data.trams && hit.wlines === data.wlines) return hit.parts;
  const parts = { lines: prepareDisplayLines(src, F),
    rails: prepareDisplayLines((data.rails || []).map(pts => ({pts, fl: pts.fl || 0})), F),
    trams: prepareDisplayLines((data.trams || []).map(pts => ({pts, fl: pts.fl || 0})), F),
    wlines: prepareDisplayLines((data.wlines || []).map(pts => ({pts})), F) };
  PREPARED.set(src, { key, rails: data.rails, trams: data.trams, wlines: data.wlines, parts });
  return parts;
}
export function buildStyledSection(sections, data, F) {
  // Areas in metres. Green and water keep their OSM name (28 Nov): one label candidate inside the area, with its kind bits.
  const toM = (rs, cls, kind = 0) => ({ m: rs.map(r => r.map(q => F.m(q[0], q[1]))), box: box(rs[0], F), name: rs.name || '', cls, kind });
  const P = preparedDisplay(data, F);
  const D = { ...data, landmarks:data.landmarks || [], poiLabels:new WeakMap(), lines: P.lines, displayRails: P.rails, displayTrams: P.trams, displayWlines: P.wlines,
    areas: (data.areas || []).map(a => toM(a, S.BUILT)), green: (data.green || []).map(a => toM(a, S.GREEN, NAME_KIND.green)), water: (data.water || []).map(a => toM(a, S.WATER, NAME_KIND.water)) };
  const all = sections.flat();
  const routeCor = new Corridor(all, F);
  // 1 Dec: a symbol or a landmark name within reach of the route line moves off it (the unit draws the route on top), on
  // its own side of the route; a symbol keeps SYMBOL_CLEAR, a name its nameClear. A symbol keeps its name only when the
  // route line does not cross the name in any frame on the route (besideCovered); else the symbol only.
  const rnear = (...q) => routeCor.near(...q), routeM = all.map(p => F.m(p[0], p[1])), size = textSize(data.opt?.blockFlags);
  D.landmarks = D.landmarks.map(p => {
    const m = F.m(...p.q), sym = POI_TYPE[p.type], c = clearOfRoute(m, sym ? SYMBOL_CLEAR : nameClear(landmarkName(p.type, p.name), size), rnear);
    const name = sym && labelName(p.name) && labelName(p.name) !== LANDMARK_TEXT[p.type] ? labelName(p.name) : '';
    const drop = name && besideCovered(c, name, routeM, rnear, size);
    return c === m && !drop ? p : { ...p, q: F.g(...c), ...(drop ? { name: '' } : {}) }; });
  // Names: the lines of the map, rivers and canals with a name (water lines), the POIs, and the named green and water areas.
  const namedLines = [...D.lines.map(L => ({...L, cls: lineClass(L)})), ...(data.wlines || []).filter(w => w.name).map(w => ({ name: w.name, cls: S.WLINE, pts: w }))];
  const namedAreas = [...D.green, ...D.water].filter(a => a.name);
  D.labelCandidates = data.opt?.names === false ? [] : prepareLabelCandidates(namedLines, F, (...q) => routeCor.near(...q), data.routeNames || new Set(),
    { landmarks: D.landmarks, areas: namedAreas, rbox: routeCor.box, size });
  if (data.opt?.poiSymbols!==false) D.labelCandidates=D.labelCandidates.filter(({landmark:p})=>
    !POI_TYPE[p?.type] || (labelName(p.name) && labelName(p.name)!==LANDMARK_TEXT[p.type]));
  const win = (i, j) => { const a = sections[i][0][2] - BEHIND * 100, b = sections[j].at(-1)[2] + AHEAD * 100; return all.filter(p => p[2] >= a && p[2] <= b); };
  const rough = [];
  // A5: rough parts of the route (tracks): class 15 with bit 15, the route shape; the patch draws dots over the route
  for (const [a, b] of data.opt?.rough === false ? [] : data.rough || []) for (let s = a; s < b; s += 30000) {
    let ps = all.filter(p => p[2] >= s && p[2] <= Math.min(b, s + 30000)).map(p => [p[0], p[1]]); if (ps.length < 2) continue;
    while (ps.length > 24) ps = ps.filter((_, i) => i % 2 === 0 || i === ps.length - 1);
    const e = [...fu(2, 15 | (2 << 4) | 0x8000), ...fs(3, sc(ps[0][0])), ...fs(4, sc(ps[0][1])), ...fu(5, ps.length), ...ps.flatMap(q => fb(6, [...fs(1, sc(q[0])), ...fs(2, sc(q[1]))]))];
    rough.push({a:s,b:Math.min(b,s+30000),entry:e});
  }
  const limits = {...MAP_BUDGET};
  for (const [key,value] of Object.entries(data.opt?.mapBudget || {})) {
    if (!(key in limits) || !Number.isFinite(value) || value < 0 || value > limits[key])
      throw new Error('Cannot increase or invalidate map budget: ' + key);
    limits[key] = value;
  }
  const make = (i,j,floor=0,cap=1000) => {
    const cor = new Corridor(win(i,j),F,1000);
    const es = styledEntries(D,cor,data.opt || {},floor,cap);
    const a=sections[i][0][2]-BEHIND*100,b=sections[j].at(-1)[2]+AHEAD*100;
    for (const r of rough) if(a<=r.b && b>=r.a) es.push(r.entry);
    const entries=canonicalEntries(es);
    if (Number.isInteger(data.opt?.blockFlags)) entries.push(flagsEntry(data.opt.blockFlags));   // cc27: always the last entry
    const cost=estimateBlock(entries);
    return {i,j,entries,cost,coverageFloor:floor,contextRadiusCap:cap,omittedProtectedEntries:0,stoppedBy:[]};
  };
  const groups=[];
  for(let i=0;i<sections.length;) {
    let g=make(i,i),fail=budgetFailures(g.cost,limits),contextLimitedBy=[];
    // A native section is indivisible. Preserve all geometry within 300 m;
    // reduce only distant context when splitting sections cannot make it fit.
    for (const cap of [800,600,450,350,300]) {
      if(!fail.length)break;
      contextLimitedBy=[...new Set([...contextLimitedBy,...fail])];
      g=make(i,i,0,cap);fail=budgetFailures(g.cost,limits);
    }
    if(fail.length)throw new Error(`Map section ${i+1} exceeds protected 300 m context budget: ${fail.join(', ')}`);
    g.contextLimitedBy=contextLimitedBy;
    while(g.j+1<sections.length) {
      if((sections[g.j+1].at(-1)[2]-sections[i][0][2])/100>BLOCK_LEN){g.stoppedBy=['routeSpan'];break;}
      const candidate=make(i,g.j+1,0,g.contextRadiusCap),failures=budgetFailures(candidate.cost,limits);
      if(failures.length){g.stoppedBy=failures;break;}
      g={...candidate,contextLimitedBy:g.contextLimitedBy};
    }
    groups.push(g);i=g.j+1;
  }
  if(transitionPeak(groups.map(g=>g.cost))>TRANSITION_BUDGET)
    throw new Error('Map protected baseline exceeds any-block transition budget');
  // Geometry inside the protected minimum is never pruned or simplified to fit.
  // Admit outer context only with spare capacity in every independent budget.
  for(let n=0;n<groups.length;n++) {
    for(const floor of data.opt?.handover ? [] : [600,800,1000].filter(r=>r<=groups[n].contextRadiusCap)) {
      const g=groups[n],candidate=make(g.i,g.j,floor,g.contextRadiusCap),failures=budgetFailures(candidate.cost,limits);
      const costs=groups.map((b,i)=>i===n?candidate.cost:b.cost);
      if(transitionPeak(costs)>TRANSITION_BUDGET)failures.push('transitionBytes');
      if(failures.length){g.expansionStoppedBy=failures;break;}
      groups[n]={...candidate,stoppedBy:g.stoppedBy,contextLimitedBy:g.contextLimitedBy};
    }
  }
  // Fit optional symbols after block boundaries and road coverage are settled.
  const symbols=(data.opt?.poiSymbols===false ? [] : D.landmarks).filter(p=>POI_TYPE[p.type]).map(p=>({p,m:F.m(...p.q)}))
    .sort((a,b)=>a.m[0]-b.m[0] || a.m[1]-b.m[1] || POI_TYPE[a.p.type]-POI_TYPE[b.p.type]);
  for (const [at,g] of groups.entries()) {
    if (!symbols.length) break;
    const cor=new Corridor(win(g.i,g.j),F,1000);
    const candidates=symbols.map(symbol=>({...symbol,distance:cor.near(...symbol.m,300)[0]}))
      .filter(symbol=>symbol.distance<=300).sort((a,b)=>a.distance-b.distance);
    if (!candidates.length) continue;
    const costs=groups.map(group=>group.cost);
    const fit=count=>{
      const changes=new Map(candidates.slice(0,count).map(({p})=>{
        const name=data.opt?.names===false || p.name===LANDMARK_TEXT[p.type] ? '' : p.name;
        return [p,{name,type:POI_TYPE[p.type]}];
      }));
      const entries=g.entries.map(e=>{
        const p=D.poiLabels.get(e), change=changes.get(p);
        if (!change) return e;
        changes.delete(p);
        return lentry(p.q,change.name,[change.type,0],NAME_KIND.poi);
      });
      const flags=Number.isInteger(data.opt?.blockFlags)?entries.pop():null;
      for (const [p,{type}] of changes) entries.push(lentry(p.q,'',[type,0],NAME_KIND.poi));
      const ordered=canonicalEntries(entries);
      if (flags) ordered.push(flags);
      const cost=estimateBlock(ordered);
      costs[at]=cost;
      return budgetFailures(cost,limits).length || transitionPeak(costs)>TRANSITION_BUDGET ? null : {entries:ordered,cost};
    };
    // Try all first. Back off only when this block is under pressure.
    let count=candidates.length, admitted=fit(count);
    if (!admitted) {
      let low=0, high=count;
      while (high-low>1) {
        const mid=Math.floor((low+high)/2), result=fit(mid);
        if (result) { low=mid; admitted=result; }
        else high=mid;
      }
      count=low;
    }
    if (admitted) Object.assign(g,admitted);
    g.poiSymbols=count;
  }
  const stat={styled:true,budgetVersion:BUDGET_VERSION,limits,transitionLimitBytes:TRANSITION_BUDGET,
    transitionPeakBytes:transitionPeak(groups.map(g=>g.cost)),minimumContextMeters:300,handover:data.opt?.handover?HANDOVER_M:0,omittedProtectedEntries:0,
    reducedContextBlocks:groups.filter(g=>g.contextRadiusCap<1000).length,
    blocks:groups.map(({entries,...report})=>report)};
  const body = new Bytes(), offs = new Array(sections.length).fill(0);
  for (const {i,j,entries:es} of groups) {
    const m = encodeBlockD(es.map(e => entryOf(e)));
    const o = body.n; body.push(u32le(m.length)).push(m);
    for (let t = i; t <= j; t++) offs[t] = o;
  }
  const idx = [...fu(1, sections.length), ...offs.flatMap(o => fb(2, fu(1, o)))];
  const sec = new Bytes().push(u32le(idx.length)).push(idx).push(body.bytes).bytes;
  return { bytes: sec, blocks: groups.length, maxBlock: Math.max(0,...groups.map(g => g.entries.length)), stat };
}
