// The climb chart of the unit in the preview: a port of el_draw (firmware/elev/elev.c) on the route profile of the page.
// Rows y 237..255. The next 3 km is a lens of 96 px from the rider with grade colours; the ridden part and the rest of the
// route share the other columns. Differences: spans come from the profile points (the unit reads the elevation section
// cells: 4.464 m fine, L / 576 coarse), so a column can differ by a pixel.
import { rgb565 } from './map_style.js';
const LENS_M = 3000, LENS_PX = 96, Y0 = 237, Y1 = 255;
const win = (L, P) => L > LENS_M && P > L - LENS_M ? L - LENS_M : P;
const lensX0 = (L, P) => !L ? 0 : L <= LENS_M ? Math.floor(240 * P / L) : Math.min(144, Math.floor(144 * P / (L - LENS_M)));
const lensX1 = (L, P) => L <= LENS_M ? 240 : lensX0(L, P) + LENS_PX;
const riderX = (L, P) => L <= LENS_M ? Math.floor(240 * P / L) : lensX0(L, P) + Math.floor((P - win(L, P)) * LENS_PX / LENS_M);
function edge(L, P, lx0, lx1, x) {                     // distance at the left edge of column x
  const w = win(L, P);
  if (x <= lx0) return lx0 ? x * w / lx0 : 0;
  if (L <= LENS_M) return P + (x - lx0) * (L - P) / (240 - lx0);
  if (x <= lx1) return Math.min(L, w + (x - lx0) * LENS_M / LENS_PX);
  if (lx1 >= 240) return L;
  return w + LENS_M + (x - lx1) * (L - w - LENS_M) / (240 - lx1);
}
// profile [{distance m, elevation m}] in route order -> elevation in dm at d (linear), null outside
function at(P, d) {
  let lo = 0, hi = P.length - 1;
  if (d < P[0].distance || d > P[hi].distance) return null;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].distance <= d) lo = m; else hi = m; }
  const a = P[lo], b = P[hi], t = b.distance > a.distance ? (d - a.distance) / (b.distance - a.distance) : 0;
  return 10 * (a.elevation + (b.elevation - a.elevation) * t);
}
function span(P, d0, d1) {                             // [lo, hi] dm over [d0, d1), sampled every 5 m and at the points
  let lo = Infinity, hi = -Infinity;
  const take = e => { if (e != null) { lo = Math.min(lo, e); hi = Math.max(hi, e); } };
  for (let d = d0; d < d1; d += 5) take(at(P, d));
  for (const p of P) if (p.distance >= d0 && p.distance < d1) take(10 * p.elevation);
  return lo <= hi ? [lo, hi] : null;
}
const grade = (P, d) => { const a = at(P, d), b = at(P, d + 100); return a != null && b != null ? b - a : 0; };   // dm per 100 m
function gcol(gx, gn) {
  return gx >= 90 ? '#b5122e' : gx >= 60 ? '#e8541e' : gx >= 30 ? '#f2a900' : gn <= -60 ? '#1460b8' : gn <= -30 ? '#4aa3e8' : '#3b4049';
}
const yOf = (e, lo, rng) => Math.max(238, Math.min(Y1, Math.trunc(Y1 - (e - lo) * 17 / rng)));
const mix = (g, x, y, h, c, a) => { g.globalAlpha = a / 256; g.fillStyle = rgb565(c); g.fillRect(x, y, 1, h); g.globalAlpha = 1; };

// g: 240 x 256 canvas context after the map; L route m; P rider m.
export function drawElevBand(g, profile, L, P) {
  P = Math.min(P, L);
  const lx0 = lensX0(L, P), lx1 = lensX1(L, P), w = win(L, P);
  g.fillStyle = 'rgba(255,255,255,0.72)'; g.fillRect(0, Y0, 240, Y1 - Y0 + 1);   // scrim 184/256
  const ls = span(profile, w, Math.min(L, w + LENS_M)), rs = span(profile, 0, L);
  let llo = 0, lrng = 0, rlo = 0, rrng = 0;
  if (ls) { llo = Math.floor(ls[0] / 50) * 50; lrng = Math.ceil(Math.max(200, ls[1] - llo) / 100) * 100; }
  if (rs) { let [lo, hi] = rs; if (hi - lo < 400) { lo = Math.trunc((lo + hi) / 2) - 200; hi = lo + 400; } rlo = lo; rrng = hi - lo; }
  for (let x = 0; x < 240; x++) {
    const d0 = edge(L, P, lx0, lx1, x), d1 = edge(L, P, lx0, lx1, x + 1);
    if (d0 >= L || d1 <= d0) continue;
    const zone = x < lx0 ? 'past' : x < lx1 ? 'lens' : 'ctx', s = span(profile, d0, d1);
    if (!s) continue;
    const [s0, sr] = zone === 'lens' && lrng ? [llo, lrng] : [rlo, rrng];
    if (!sr) continue;
    let c = '#c9ccd1', a = 230;
    if (zone === 'ctx') { c = '#8c9198'; a = 154; }
    if (zone === 'lens') { let gx = 0, gn = 0; for (let d = d0; d < d1; d += 25) { const r = grade(profile, d); gx = Math.max(gx, r); gn = Math.min(gn, r); } c = gcol(gx, gn); a = 154; }
    let yt = yOf(s[1], s0, sr); const yb = yOf(s[0], s0, sr);
    if (yt > yb - 1) yt = Math.max(238, yb - 1);
    if (yb < Y1) mix(g, x, yb + 1, Y1 - yb, c, a);
    g.fillStyle = rgb565(c); g.fillRect(x, yt, 1, yb - yt + 1);
  }
  for (let x = 0; x < 240; x++) if (x >= lx0 && x < lx1) { g.fillStyle = rgb565('#202327'); g.fillRect(x, Y0, 1, 1); } else mix(g, x, Y0, 1, '#202327', 141);
  g.fillStyle = rgb565('#6d7279');
  if (L > LENS_M && lx1 < 240) for (let y = 238; y <= Y1; y += 2) g.fillRect(lx1, y, 1, 1);   // dotted lens end
  g.fillStyle = rgb565('#202327');
  for (const k of [1, 2]) { const x = L <= LENS_M ? Math.floor(240 * 1000 * k / L) : lx0 + 32 * k; if (x < lx1) g.fillRect(x, 238, 1, 3); }   // 1 and 2 km ticks
  const x = Math.max(1, Math.min(239, riderX(L, P)));    // rider mark: white edge, 9 px triangle, 2 px line
  g.fillStyle = '#ffffff'; g.fillRect(x - 2, Y0, 4, Y1 - Y0 + 1);
  for (let y = 0; y < 5; y++) g.fillRect(x - (5 - y), Y0 + y, 2 * (5 - y) + 1, 1);
  g.fillStyle = rgb565('#1f6fe0');
  for (let y = 0; y < 5; y++) g.fillRect(x - (4 - y), Y0 + y, 2 * (4 - y) + 1, 1);
  g.fillRect(x - 1, Y0, 2, Y1 - Y0 + 1);
}
