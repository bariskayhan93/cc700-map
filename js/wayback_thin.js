// Fewer shape points in a way-back section (30 Nov; format 4 uses it, 3 Dec). Only the points between fixed points go.
// Fixed: route points (no next), points with no or more than one incoming piece, ends of extra pieces, and points where
// the grey flag changes. Between two fixed points the line is simplified with Douglas-Peucker at TOL_M, and no piece is
// longer than MAX_AXIS per axis (the 3 x 3 cell search of the unit, V4.PIECE of js/wayback_format.js). Kept points keep
// their position, distance and grey flag. The 2 m thinning of the version 3 file (thinWayback) is in tools/wayback_v3_ref.mjs.
// 70 km route at 3 km (30 Nov): 203,759 -> 97,321 points, 1,919,968 -> 1,068,464 B; 0 of 3,380 sharp corners removed;
// 3,000 off-route fixes on the host core: a line in every case, ride distance median 0.2 m, p95 1.4 m.
export const TOL_M = 2;
const MAX_AXIS = 850;   // stored units (1/8 m): 1,700 units of 1/16 m

// The kept points of a way-back point set (3 Dec: shared by version 3 and format 4). X, Y: stored units (1/8 m); nx: next
// index or -1; grey: the flag of the piece to next; ends: the node indices of the extra-piece ends. The result does not
// depend on the node order: each chain between two fixed points is simplified once.
export function thinKeep(X, Y, nx, grey, ends, tolM = TOL_M) {
  const N = X.length, indeg = new Uint8Array(N), pred = new Int32Array(N).fill(-1), fixedEnd = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (nx[i] >= 0) { if (indeg[nx[i]] < 255) indeg[nx[i]]++; pred[nx[i]] = i; }
  for (const i of ends) fixedEnd[i] = 1;
  const fixed = i => nx[i] < 0 || indeg[i] !== 1 || fixedEnd[i] || grey[pred[i]] !== grey[i];
  const tol = tolM * 8, keep = new Uint8Array(N).fill(1);
  if (!(tolM > 0)) return keep;
  for (let i = 0; i < N; i++) {
    if (!fixed(i)) continue;
    const ch = [i]; let j = nx[i];
    while (j >= 0 && !fixed(j)) { ch.push(j); j = nx[j]; }
    if (j >= 0) ch.push(j);
    if (ch.length < 3) continue;
    const k = new Uint8Array(ch.length); k[0] = k[ch.length - 1] = 1;
    for (const st = [[0, ch.length - 1]]; st.length;) {
      const [a, b] = st.pop(); if (b - a < 2) continue;
      const ax = X[ch[a]], ay = Y[ch[a]], bx = X[ch[b]], by = Y[ch[b]], L = Math.hypot(bx - ax, by - ay) || 1;
      let m = -1, md = tol;
      if (Math.abs(bx - ax) > MAX_AXIS || Math.abs(by - ay) > MAX_AXIS) m = (a + b) >> 1;
      else for (let q = a + 1; q < b; q++) { const d = Math.abs((bx - ax) * (ay - Y[ch[q]]) - (ax - X[ch[q]]) * (by - ay)) / L; if (d > md) { md = d; m = q; } }
      if (m > 0) { k[m] = 1; st.push([a, m], [m, b]); }
    }
    for (let q = 1; q < ch.length - 1; q++) if (!k[q]) keep[ch[q]] = 0;
  }
  return keep;
}
