// How often the route line covers a name or a POI symbol on the unit (simulation, not a device measurement).
// For each route file: a heading-up frame every STEP m along the route at the stock level 15 (2.99 m per px), the names
// and symbols placed as map.c draw_names() places them (js/map_labels.js placeLabels), then the route stroke over them
// (js/preview.js draw: 10 px behind the rider, 8 px ahead). A name or symbol is covered when the stroke touches its box
// (a name: its text box; a symbol: its 17 px disc).
// usage: node tools/label_route_cover.mjs route.bin [route.bin ...]
import fs from 'node:fs';
import {readFile} from '../js/preview.js';
import {placeLabels, poiSymbol} from '../js/map_labels.js';
import {brg} from '../js/geo.js';

const W = 240, H = 256, POSY = 0.85, MPP = 2.99, STEP = 25, LABEL = 12;
function sample(points, d) {
  let n = points.findIndex(p => p[2] >= d * 100);
  if (n < 0) n = points.length - 1;
  if (n === 0) return {point: points[0], next: 0};
  const a = points[n - 1], b = points[n], t = Math.min(1, (d * 100 - a[2]) / Math.max(1, b[2] - a[2]));
  return {point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], next: n};
}
// distance from segment ab to the rectangle r = [x0, y0, x1, y1] (0 when they meet)
function segRect(a, b, r) {
  const inside = p => p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3];
  if (inside(a) || inside(b)) return 0;
  const c = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
  const cross = (p, q, s, t) => { const d = (q[0] - p[0]) * (t[1] - s[1]) - (q[1] - p[1]) * (t[0] - s[0]); if (!d) return false;
    const u = ((s[0] - p[0]) * (t[1] - s[1]) - (s[1] - p[1]) * (t[0] - s[0])) / d, v = ((s[0] - p[0]) * (q[1] - p[1]) - (s[1] - p[1]) * (q[0] - p[0])) / d;
    return u >= 0 && u <= 1 && v >= 0 && v <= 1; };
  for (let i = 0; i < 4; i++) if (cross(a, b, c[i], c[(i + 1) % 4])) return 0;
  const ptRect = p => Math.hypot(Math.max(r[0] - p[0], 0, p[0] - r[2]), Math.max(r[1] - p[1], 0, p[1] - r[3]));
  const ptSeg = (p, s, t) => { const dx = t[0] - s[0], dy = t[1] - s[1], l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / l)) : 0;
    return Math.hypot(p[0] - s[0] - u * dx, p[1] - s[1] - u * dy); };
  return Math.min(ptRect(a), ptRect(b), ...c.map(p => ptSeg(p, a, b)));
}
export function cover(file) {
  const {secs, blocks} = readFile(file), all = secs.flat(), len = all.at(-1)[2] / 100;
  const out = {frames: 0, names: 0, icons: 0, namesCovered: 0, iconsCovered: 0, symbolNames: 0, symbolNamesCovered: 0, coveredText: new Map()};
  for (let d = 0; d <= len; d += STEP) {
    let section = 0; secs.forEach((p, i) => { if (p[0]?.[2] <= d * 100) section = i; });
    const {point: me, next} = sample(all, d), h = brg(sample(all, d - 30).point, sample(all, d + 30).point) * Math.PI / 180;
    const k = Math.cos(me[0] * Math.PI / 180), sin = Math.sin(h), cos = Math.cos(h);
    const project = p => { const e = (p[1] - me[1]) * 111320 * k / MPP, n = (p[0] - me[0]) * 111320 / MPP;
      return [Math.trunc(W / 2 + e * cos - n * sin), Math.trunc(H * POSY - e * sin - n * cos)]; };
    const labels = (blocks[section] ?? []).filter(e => (e.style & 15) === LABEL).map(e => ({style: e.style, label: e.label, points: [project(e.center)]}));
    const near = p => Math.abs(p[0] - W / 2) < 600 && Math.abs(p[1] - H / 2) < 600;
    const behind = [...all.slice(0, next), me].map(project), ahead = [me, ...all.slice(next)].map(project);
    const hits = r => [[behind, 5], [ahead, 4]].some(([pl, hw]) => pl.some((p, i) => i && (near(p) || near(pl[i - 1])) && segRect(pl[i - 1], p, r) < hw));
    out.frames++;
    for (const l of placeLabels(labels, true)) {
      const [x, y] = l.points[0];
      const covered = hits(l.icon ? [x - 8, y - 8, x + 9, y + 9] : l.box);   // the disc: centre x + 0.5, radius 8.5
      if (!l.icon && poiSymbol(l.style)) { out.symbolNames++; if (covered) out.symbolNamesCovered++; }
      if (l.icon) { out.icons++; if (covered) out.iconsCovered++; } else { out.names++; if (covered) out.namesCovered++; }
      if (covered) { const t = (l.icon ? 'icon ' : '') + (l.label || ''); out.coveredText.set(t, (out.coveredText.get(t) || 0) + 1); }
    }
  }
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) for (const f of process.argv.slice(2)) {
  const r = cover(fs.readFileSync(f)), pc = (a, b) => b ? (100 * a / b).toFixed(1) + ' %' : '-';
  console.log(`${f}: ${r.frames} frames; names ${(r.names / r.frames).toFixed(1)}/frame, covered ${pc(r.namesCovered, r.names)}; symbols ${(r.icons / r.frames).toFixed(2)}/frame, covered ${pc(r.iconsCovered, r.icons)}; names beside a symbol ${(r.symbolNames / r.frames).toFixed(2)}/frame, covered ${pc(r.symbolNamesCovered, r.symbolNames)}`);
  console.log('  most covered:', [...r.coveredText].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, n]) => `${t} ${n}`).join('; '));
}
