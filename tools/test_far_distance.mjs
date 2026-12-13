// js/far_map.js distanceMap (13 Dec): the far map measures the route distance exactly, so its edge is the reach that Way
// Back uses (docs/reports/wayback-coverage-loss-2026-12-13.md). Units: 16 per metre, as the far map frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import {distanceMap} from '../js/far_map.js';

const U = 16;
function brute(route, [px, py]) {
  let b = Infinity;
  for (let i = 1; i < route.length; i++) {
    const [ax, ay] = route[i - 1], [bx, by] = route[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L));
    b = Math.min(b, Math.hypot(px - ax - dx * t, py - ay - dy * t));
  }
  return b / U;
}
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
function randomRoute(n, stepM) {
  const pts = [[0, 0]]; let h = 0;
  for (let i = 1; i < n; i++) { h += (rnd() - 0.5) * 1.2; const [x, y] = pts.at(-1); pts.push([x + Math.cos(h) * stepM * U, y + Math.sin(h) * stepM * U]); }
  return pts;
}

test('exact where a decision depends on it (within 1,200 m and at the reach edge); never below the exact value', () => {
  for (const reach of [700, 1000, 2000, 3000]) for (let r = 0; r < 3; r++) {
    const route = randomRoute(400, 40), dist = distanceMap(route, reach);
    const xs = route.map(p => p[0]), ys = route.map(p => p[1]);
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], pad = (reach + 100) * U;
    let worst = 0, n = 0;
    for (let k = 0; k < 6000; k++) {
      const p = [box[0] - pad + rnd() * (box[2] - box[0] + 2 * pad), box[1] - pad + rnd() * (box[3] - box[1] + 2 * pad)];
      const want = brute(route, p);
      if (want > reach + 300) continue;
      const got = dist(p); n++;
      assert.ok(got >= want - 0.01, `below the exact value: ${got} < ${want}`);
      assert.equal(got <= reach, want <= reach, `reach ${reach}: inside/outside differs at ${want.toFixed(2)} m (got ${got.toFixed(2)})`);
      if (want <= 1200 || (want >= reach && want <= reach + 50)) worst = Math.max(worst, got - want);
    }
    assert.ok(n > 1000, 'enough points inside the reach');
    assert.ok(worst <= 0.01, `reach ${reach}: worst error ${worst.toFixed(3)} m where it decides`);
  }
});

test('a diagonal point 2,990 m from a straight route is inside the 3 km reach (the old chamfer gave about 3,200 m)', () => {
  const route = [[0, 0], [20000 * U, 0]], dist = distanceMap(route, 3000);
  const d = 2990 / Math.SQRT2 * U;
  for (const p of [[10000 * U, 2990 * U], [-d, d], [20000 * U + d, -d]]) {
    const v = dist(p);
    assert.ok(Math.abs(v - 2990) < 0.5, `got ${v}`);
  }
});

test('a single-point route and points outside the grid', () => {
  const dist = distanceMap([[0, 0]], 1000);
  assert.ok(Math.abs(dist([300 * U, 400 * U]) - 500) < 0.01);
  assert.equal(dist([1e9, 1e9]), 1e9);
});

test('a 70 km route at 3 km: build and 200,000 queries stay fast', () => {
  const route = randomRoute(7000, 10), t0 = performance.now(), dist = distanceMap(route, 3000);
  let s = 0;
  for (let k = 0; k < 200000; k++) s += dist(route[k % 7000].map((v, j) => v + (j ? 1500 : -900) * U));
  const ms = performance.now() - t0;
  assert.ok(Number.isFinite(s));
  assert.ok(ms < 8000, `took ${Math.round(ms)} ms`);
  console.log(`70 km, 3 km reach: ${Math.round(ms)} ms`);
});

test('a far line ends at the reach crossing, not at the last 20 m sample before it (2 km and 3 km)', async () => {
  const {buildFarCells, FAR} = await import('../js/far_map.js');
  const {makeFrame} = await import('../js/wayback_format.js');
  const lat = 51.2, route = [[lat, 6.70], [lat, 6.80]], m = 1 / 111320;
  // a residential street at 45 degrees from the route out to 5 km: the old run stopped up to 20 m short
  const way = {tags: {highway: 'residential'}, pts: Array.from({length: 51}, (_, k) => [lat + k * 100 * m / Math.SQRT2, 6.75 + k * 100 * m / Math.SQRT2 / Math.cos(lat * Math.PI / 180)])};
  const frame = makeFrame([[lat - 0.06, 6.6], [lat + 0.06, 6.9]]);
  for (const reach of [2000, 3000]) {
    const cells = buildFarCells({ways: [way], areas: [], route, frame, reachM: reach});
    let far = 0;
    for (const c of cells) for (const it of c.items) if (it.cls === FAR.MINOR) for (const [x, y] of it.pts) {
      far = Math.max(far, y);
    }
    const [, y0] = frame.toUnits(route[0]);
    const edge = (far - y0) / 16;
    assert.ok(Math.abs(edge - reach) <= 2, `reach ${reach}: far line ends at ${edge.toFixed(1)} m`);
  }
});

test('one border: the far map (distanceMap) and Way Back (corridor) agree on inside the reach (13 Dec review)', async () => {
  const {distanceMap} = await import('../js/far_map.js');
  const {corridor} = await import('../js/wayback_coverage.js');
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const segD = ([px, py], [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
  for (const reach of [1000, 2000, 3000]) {
    const route = [[5000, 5000]];
    for (let i = 0; i < 40; i++) { const [x, y] = route.at(-1); route.push([x + 200 + rnd() * 300, y + (rnd() - 0.5) * 600]); }
    const far = distanceMap(route.map(([x, y]) => [x * 16, y * 16]), reach), wb = corridor([route], reach);
    let checked = 0;
    for (let k = 0; k < 4000; k++) {
      const s = Math.floor(rnd() * (route.length - 1)), t = rnd(), a = route[s], b = route[s + 1];
      const ang = rnd() * 2 * Math.PI, r = reach * (0.8 + rnd() * 0.4);
      const p = [a[0] + (b[0] - a[0]) * t + r * Math.cos(ang), a[1] + (b[1] - a[1]) * t + r * Math.sin(ang)];
      const exact = Math.min(...route.slice(1).map((q, i) => segD(p, route[i], q)));
      if (Math.abs(exact - reach) <= 1) continue;                  // on the edge itself: either answer is right
      assert.equal(far([p[0] * 16, p[1] * 16]) <= reach, wb(p, p), `reach ${reach}: point ${exact.toFixed(1)} m from the route`);
      checked++;
    }
    assert.ok(checked > 3800);
  }
});
