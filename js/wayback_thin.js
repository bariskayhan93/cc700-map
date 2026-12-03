// Fewer shape points in a version 3 way-back section (30 Nov). The same format, the same unit code: only the points
// between fixed points go. Fixed: route points (no next), points with no or more than one incoming piece, ends of
// extra pieces, and points where the grey flag changes. Between two fixed points the line is simplified with
// Douglas-Peucker at TOL_M, and no piece is longer than MAX_AXIS per axis (the 3 x 3 cell search of the unit,
// MAX_PIECE_UNITS of js/wayback_format.js). Kept points keep their position, distance and grey flag.
// 70 km route at 3 km (30 Nov): 203,759 -> 97,321 points, 1,919,968 -> 1,068,464 B; 0 of 3,380 sharp corners removed;
// 3,000 off-route fixes on the host core: a line in every case, ride distance median 0.2 m, p95 1.4 m.
export const TOL_M = 2;
const MAX_AXIS = 850;   // stored units (1/8 m): 1,700 units of 1/16 m

export function thinWayback(bytes, tolM = TOL_M) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== 0x42574343 || v.getUint16(4, true) !== 3) throw new Error('thinWayback needs a version 3 way-back section');
  if (!(tolM > 0)) return bytes;
  const N = v.getUint32(48, true), C = v.getUint32(52, true), E = v.getUint32(56, true), off = 64 + (C + 1) * 12, eo = off + N * 8;
  if (bytes.length !== eo + E * 8) throw new Error('way-back size does not match the sections');
  const raw = new Array(N), X = new Int32Array(N), Y = new Int32Array(N), nx = new Int32Array(N).fill(-1), grey = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const b = v.getBigUint64(off + i * 8, true); raw[i] = b;
    X[i] = Number(b & 0x7ffffn); Y[i] = Number((b >> 19n) & 0x7ffffn); grey[i] = Number(b >> 63n);
    let d = Number((b >> 38n) & 0x1fffn); if (d & 0x1000) d -= 0x2000; if (d) nx[i] = i + d;
  }
  const u24 = o => bytes[o] | bytes[o + 1] << 8 | bytes[o + 2] << 16;
  const ends = [];
  for (let j = 0; j < E; j++) ends.push(u24(eo + j * 8), u24(eo + j * 8 + 3));
  const keep = thinKeep(X, Y, nx, grey, ends, tolM);
  const ni = new Int32Array(N + 1); let M = 0;
  for (let i = 0; i < N; i++) { ni[i] = M; if (keep[i]) M++; }
  ni[N] = M;
  const out = new Uint8Array(64 + (C + 1) * 12 + M * 8 + E * 8), o = new DataView(out.buffer);
  out.set(bytes.subarray(0, 64)); o.setUint32(48, M, true);
  for (let c = 0; c <= C; c++) {
    const p = 64 + c * 12;
    o.setUint32(p, v.getUint32(p, true), true); o.setUint32(p + 4, ni[v.getUint32(p + 4, true)], true); o.setUint32(p + 8, v.getUint32(p + 8, true), true);
  }
  for (let i = 0; i < N; i++) {
    if (!keep[i]) continue;
    let b = raw[i] & ~(0x1fffn << 38n);
    if (nx[i] >= 0) {
      let j = nx[i]; while (!keep[j]) j = nx[j];
      const d = ni[j] - ni[i];
      if (d === 0 || d < -4096 || d > 4095) throw new Error('thinWayback: next does not fit');
      b |= BigInt(d & 0x1fff) << 38n;
    }
    o.setBigUint64(off + ni[i] * 8, b, true);
  }
  const xo = off + M * 8;
  for (let j = 0; j < E; j++) {
    const s = eo + j * 8, t = xo + j * 8, A = ni[u24(s)], B = ni[u24(s + 3)];
    out[t] = A & 255; out[t + 1] = A >> 8 & 255; out[t + 2] = A >> 16;
    out[t + 3] = B & 255; out[t + 4] = B >> 8 & 255; out[t + 5] = B >> 16;
    out[t + 6] = bytes[s + 6]; out[t + 7] = bytes[s + 7];
  }
  return out;
}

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
