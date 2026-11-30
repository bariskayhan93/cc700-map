// Screen cells of the unit (cc27, design 8.5): the page selects the cells of each heading-up screen as the unit does
// (gl_cells in firmware/wayback/wb_grey.c) and bounds the unit pixel work of a line (rs_work in firmware/raster). The far
// map (js/far_map.js) proves and fits its cells with these. 30 Nov: the grey layer proof and fit are removed (no grey section).

// The screen at the stock level 15: 2.99 m per px at 51 degrees, 3.1 m per px at 55 degrees (29 Nov; 2.5 was assumed
// before): 740 m wide, 663 m ahead of the rider, 123 m behind.
const ONE = 4096, CELL = 4096, HALF_W = 5920, HALF_L = 6320, MID = 4352, MAX_CELLS = 24;

// sin(d degrees) x 4096, Bhaskara I, integer: the same values as gb_sin of the unit.
const isin = d => { const x = d % 180, p = x * (180 - x), s = Math.trunc(4 * ONE * p / (40500 - p)); return d % 360 < 180 ? s : -s; };

// The cell keys ((cy << 16) | cx) under the heading-up screen of a rider at (x, y) units with course (integer degrees,
// clockwise from north): 740 m wide, 663 m ahead, 123 m behind. Nearest cell centre first, at most 24. Equal to gl_cells.
export function greyCells(x, y, course) {
  const ux = isin(course), uy = isin(course + 90), ax = Math.abs(ux), ay = Math.abs(uy), r = CELL / 2 * (ax + ay);
  const mx = x + Math.trunc(ux * MID / ONE), my = y + Math.trunc(uy * MID / ONE);
  const hx = Math.trunc((HALF_L * ax + HALF_W * ay) / ONE) + 1, hy = Math.trunc((HALF_L * ay + HALF_W * ax) / ONE) + 1;
  const keys = [], d = [];
  for (let cy = (my - hy) >> 12; cy <= (my + hy) >> 12; cy++) {
    for (let cx = (mx - hx) >> 12; cx <= (mx + hx) >> 12; cx++) {
      const dx = cx * CELL + CELL / 2 - x, dy = cy * CELL + CELL / 2 - y, dd = dx * dx + dy * dy;
      if (cx < 0 || cy < 0 || Math.abs(dx * ux + dy * uy - MID * ONE) >= HALF_L * ONE + r || Math.abs(dx * uy - dy * ux) >= HALF_W * ONE + r) continue;
      if (keys.length === MAX_CELLS && dd >= d[MAX_CELLS - 1]) continue;
      let j = keys.length < MAX_CELLS ? (keys.push(0), d.push(0), keys.length - 1) : MAX_CELLS - 1;
      while (j > 0 && d[j - 1] > dd) { d[j] = d[j - 1]; keys[j] = keys[j - 1]; j--; }   // stable: equal distances keep the scan order
      d[j] = dd; keys[j] = ((cy << 16) | cx) >>> 0;
    }
  }
  return keys;
}

// Upper bound of rs_work for the line pts (way-back units) at unitsPerPx (40 = 2.5 m/px), any heading, with the anchor
// rounding of the view: per segment ceil((w + 1) * 1.01 * L) + 5w + 2 (L = length in px), plus n * w^2 for w >= 3.
export function lineWorkBound(pts, w = 4, unitsPerPx = 40) {
  let s = 0;
  for (let k = 1; k < pts.length; k++) s += Math.ceil((w + 1) * 1.01 * Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]) / unitsPerPx) + 5 * w + 2;
  return s + (w >= 3 ? pts.length * w * w : 0);
}

// Rider positions of the proof: a step grid (1,024 units = 64 m) over the layer cells and their 8 neighbours, each at
// `headings` courses. Fixed order: cells by key, then rows, columns, headings.
export function forEachScreen(cells, step, headings, visit) {
  const keys = new Set();
  for (const {key} of cells) {
    const cx = key & 0xFFFF, cy = key >>> 16;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (cx + i >= 0 && cy + j >= 0) keys.add((((cy + j) << 16) | (cx + i)) >>> 0);
  }
  // Interior cells repeat the same headings and offsets. Four cells of margin
  // cover the furthest screen corner. At a frame edge use the clipped selection.
  const interior = [];
  for (const key of [...keys].sort((a, b) => a - b)) {
    const cx = key & 0xFFFF, cy = key >>> 16;
    const reuse = cx >= 4 && cy >= 4 && cx < 65532 && cy < 65532;
    let i = 0;
    for (let y = 0; y < CELL; y += step) for (let x = 0; x < CELL; x += step) for (let h = 0; h < headings; h++, i++) {
      const course = Math.round(h * 360 / headings) % 360, px = cx * CELL + x, py = cy * CELL + y;
      if (!reuse) visit(px, py, course, 0, greyCells(px, py, course));
      else {
        interior[i] ??= greyCells(px, py, course).map(k => k - key);
        visit(px, py, course, key, interior[i]);
      }
    }
  }
}
