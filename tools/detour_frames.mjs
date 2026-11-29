// Choose a stored street at each requested straight-line distance from the route.
// Each frame is an independent GPS fix. The device has no trusted exit at lookup.
import {decodeWayback} from '../js/wayback_format.js';
import {runCore} from './wayback_core_host.mjs';

export function detourFrames(bytes, route, targets) {
  const {header: h, nodes} = decodeWayback(bytes);
  const ky = 111195, kx = ky * Math.cos(route[0][0] * Math.PI / 180);
  const best = targets.map(() => ({error: Infinity}));
  for (const n of nodes) {
    if (n.next < 0) continue;
    const latE7 = h.lat0E7 + Math.floor(n.y * h.latE / 65536);
    const lonE7 = h.lon0E7 + Math.floor(n.x * h.lonE / 65536);
    const point = [latE7 / 1e7, lonE7 / 1e7];
    let squared = Infinity, progress = 0;
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], b = route[i];
      const x = (point[1] - a[1]) * kx, y = (point[0] - a[0]) * ky;
      const dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky;
      const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
      const dist = (x - t * dx) ** 2 + (y - t * dy) ** 2;
      if (dist < squared) { squared = dist; progress = (a[2] + t * (b[2] - a[2])) / 100; }
    }
    const offset = Math.sqrt(squared);
    targets.forEach((target, i) => {
      const error = Math.abs(target - offset);
      if (error < best[i].error) best[i] = {error, point, progress, offset, latE7, lonE7};
    });
  }
  if (best.some(p => p.error > 10)) throw Error('No stored street within 10 m of a requested offset');
  const ticks = runCore(bytes, h.routeId, best.map(p => ({...p, flags: 3, maxPoints: 33})));
  return best.map((p, i) => {
    const tick = ticks[i];
    if (!tick.mounted || tick.state !== 1) throw Error('Way-back lookup returned no line at offset ' + p.offset);
    return {...p, points: tick.points.slice(0, 32), more: tick.points.length > 32, distance: Math.floor(tick.distanceDm / 10)};
  });
}
