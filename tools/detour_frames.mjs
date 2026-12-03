// Off-route fixes for the frame renderer: a GPS position off the route and the way-back line the unit draws there.
// The line comes from the real way-back core (firmware/wayback/wayback.c on the host, tools/wayback_core_host.mjs) with
// the flags of the device build and no last piece: each fix is one lookup, as the unit does on each frame.
import {decodeWaybackV4} from '../js/wayback_format.js';
import {runCore} from './wayback_core_host.mjs';

const KY = 111195;
// The progress (m along the route) of the route point nearest to (lat, lon), and the straight-line distance to it (m).
export function nearestRoute(route, lat, lon) {
  const kx = KY * Math.cos(route[0][0] * Math.PI / 180);
  let squared = Infinity, progress = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    const x = (lon - a[1]) * kx, y = (lat - a[0]) * KY, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * KY;
    const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
    const d = (x - t * dx) ** 2 + (y - t * dy) ** 2;
    if (d < squared) { squared = d; progress = (a[2] + t * (b[2] - a[2])) / 100; }
  }
  return {progress, offset: Math.sqrt(squared)};
}
// The lookup of one fix: the line of the unit (its first 32 points, e7), the last point of the whole way (the route point
// it ends at), the ride distance (m), and whether more than 32 points follow. Null when the unit would show no line (no
// stored street within 15 m, or no way back).
function lookup(bytes, header, latE7, lonE7, route) {
  const near = nearestRoute(route, latE7 / 1e7, lonE7 / 1e7), ask = maxPoints => runCore(bytes, header.routeId, [{latE7, lonE7, exitCm: 0, flags: 3, maxPoints}])[0];
  const tick = ask(33);
  if (!tick.mounted || tick.state !== 1) return null;
  const whole = tick.points.length > 32 ? ask(4096).points : tick.points;   // the unit reads 32 points per frame; the core has up to 4,096
  return {point: [latE7 / 1e7, lonE7 / 1e7], latE7, lonE7, progress: near.progress, offset: near.offset,
    points: tick.points.slice(0, 32), more: tick.points.length > 32, end: whole.at(-1), distance: Math.floor(tick.distanceDm / 10)};
}
// One fix per target: the stored street nearest to each straight-line distance from the route (within 10 m).
export function detourFrames(bytes, route, targets) {
  const {header, nodes} = decodeWaybackV4(bytes), best = targets.map(() => ({error: Infinity}));
  for (const n of nodes) {
    if (n.next < 0) continue;   // no next point: no way back from here
    const latE7 = header.lat0E7 + Math.floor(n.y * header.latE / 65536), lonE7 = header.lon0E7 + Math.floor(n.x * header.lonE / 65536);
    const {offset} = nearestRoute(route, latE7 / 1e7, lonE7 / 1e7);
    targets.forEach((target, i) => { const error = Math.abs(target - offset); if (error < best[i].error) best[i] = {error, latE7, lonE7, offset}; });
  }
  if (best.some(p => p.error > 10)) throw Error('No stored street within 10 m of a requested offset');
  return best.map(p => lookup(bytes, header, p.latE7, p.lonE7, route)).map((p, i) => { if (!p) throw Error('Way-back lookup returned no line at offset ' + best[i].offset.toFixed(0)); return p; });
}
// Up to count fixes around one distance (within tol m of it), evenly spaced over the stored streets; each one has a line.
export function detourCandidates(bytes, route, target, count, tol = 40) {
  const {header, nodes} = decodeWaybackV4(bytes), near = [];
  for (const n of nodes) {
    if (n.next < 0) continue;
    const latE7 = header.lat0E7 + Math.floor(n.y * header.latE / 65536), lonE7 = header.lon0E7 + Math.floor(n.x * header.lonE / 65536);
    if (Math.abs(nearestRoute(route, latE7 / 1e7, lonE7 / 1e7).offset - target) <= tol) near.push([latE7, lonE7]);
  }
  const out = [];
  for (let k = 0; k < count && near.length; k++) { const p = lookup(bytes, header, ...near[Math.floor(k * near.length / count)], route); if (p) out.push(p); }
  return out;
}
// A fix at a given position (degrees): the line from there, or null.
export function detourFix(bytes, route, lat, lon) { return lookup(bytes, decodeWaybackV4(bytes).header, Math.round(lat * 1e7), Math.round(lon * 1e7), route); }
