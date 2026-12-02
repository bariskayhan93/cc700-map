// Map data along the route (2 Dec): the longest stretch of the track with no street line within RADIUS metres. Inside
// the map data every point of a ridden track has a street near it, also on a coarse GPX (the owner's 4 routes: 0 m).
// A long stretch means the map data does not cover the route there: outside the loaded file, or a gap in OpenStreetMap.
// This replaces a region border file: it guards what the route needs, for every source.
import { frame, hav } from './geo.js';
const RADIUS = 200, CELL = 100, SAMPLE = 20;
export const STREET_GAP_WARN = 500;                 // metres
// track [[lat, lon]], lines [{pts: [[lat, lon]]}] -> {meters, fromMeters} (route metres from the start)
export function streetGap(track, lines) {
  if (track.length < 2) return {meters: 0, fromMeters: 0};
  const F = frame(track[0][0]), has = new Set(), key = (x, y) => Math.floor(x / CELL) + ',' + Math.floor(y / CELL);
  for (const l of lines) {
    let prev = null;
    for (const p of l.pts) {
      const [x, y] = F.m(p[0], p[1]); has.add(key(x, y));
      if (prev) { const n = Math.ceil(Math.hypot(x - prev[0], y - prev[1]) / (CELL / 2)); for (let k = 1; k < n; k++) has.add(key(prev[0] + (x - prev[0]) * k / n, prev[1] + (y - prev[1]) * k / n)); }
      prev = [x, y];
    }
  }
  const R = Math.ceil(RADIUS / CELL), near = (x, y) => { const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) if (has.has((cx + i) + ',' + (cy + j))) return true; return false; };
  let d = 0, run = 0, runFrom = 0, best = {meters: 0, fromMeters: 0};
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i], len = hav(a, b), n = Math.max(1, Math.ceil(len / SAMPLE));
    for (let k = 0; k < n; k++) {
      const [x, y] = F.m(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n), at = d + len * k / n;
      if (near(x, y)) run = 0; else { if (!run) runFrom = at; run += len / n; if (run > best.meters) best = {meters: Math.round(run), fromMeters: Math.round(runFrom)}; }
    }
    d += len;
  }
  return best;
}
