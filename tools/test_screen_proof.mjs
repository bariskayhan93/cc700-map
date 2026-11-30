// tools/test_screen_proof.mjs: the screen cells and the work bound of js/screen_proof.js against the unit C code (cc27 Task 7):
// gl_cells (wb_grey.c), rs_work (raster.c) and vw_map (view.c) through tools/screen_host.c. Synthetic data only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {greyCells, lineWorkBound} from '../js/screen_proof.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'screen-proof-'));
process.on('exit', () => { try { fs.rmSync(work, {recursive: true, force: true}); } catch {} });
const exe = path.join(work, 'grey');
const W = d => path.join(root, 'firmware', d);
execFileSync('cc', ['-std=gnu11', '-O1', '-g', '-Wall', '-Wextra', '-Werror', '-DHOST', '-fsanitize=address,undefined',
  '-fno-sanitize-recover=all', '-I', W('common'), '-I', W('raster'), '-I', W('view'), '-I', W('wayback'),
  path.join(root, 'tools/screen_host.c'), W('wayback/wb_grey.c'), W('wayback/wayback.c'), W('raster/raster.c'),
  W('view/view.c'), '-lm', '-o', exe], {stdio: ['ignore', 'pipe', 'pipe']});
const batch = lines => execFileSync(exe, ['batch'], {input: lines.join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 26}).trim().split('\n');
let seed = 12345;
const rand = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;

test('greyCells equals the C cell selection for 2,000 positions and 16 headings', () => {
  const asks = [];
  for (let i = 0; i < 2000; i++) {
    const x = i < 40 ? Math.floor(rand() * 8000) : Math.floor(rand() * 400000), y = i < 40 ? Math.floor(rand() * 8000) : Math.floor(rand() * 400000);
    for (let h = 0; h < 16; h++) asks.push([x, y, h < 15 ? Math.round(h * 22.5) : Math.floor(rand() * 360)]);
  }
  const got = batch(asks.map(([x, y, c]) => `c ${x} ${y} ${c}`));
  let n = 0;
  asks.forEach(([x, y, c], i) => { assert.equal(greyCells(x, y, c).join(' '), got[i], `${x} ${y} ${c}`); n += got[i] ? 1 : 0; });
  assert(n > 31000, 'most positions select cells');
});

// The anchors that the stock projection gives at 2.5 m/px, heading-up, rider at screen (120, 216), rounded to pixels.
const anchors = (course, scale = 2.5) => [[0, 0], [16384, 0], [0, 16384], [16384, 16384]].map(([dx, dy]) => {
  const c = course * Math.PI / 180, e = dx / 16, n = dy / 16;
  return [Math.round(120 + (e * Math.cos(c) - n * Math.sin(c)) / scale), Math.round(216 - (e * Math.sin(c) + n * Math.cos(c)) / scale)];
});
test('at the stock level 15 (2.99 to 3.1 m per px) the selected cells cover the whole screen at every heading', () => {
  // 29 Nov: the rider at (120, 216) of a 240 x 256 canvas; positions well inside a layer (the frame edge clips the selection)
  let worst = 100;
  for (const mpp of [2.99, 3.1]) for (let x = 20000; x < 60000; x += 5999) for (let y = 20000; y < 60000; y += 5993) for (let deg = 0; deg < 360; deg += 15) {
    const sel = greyCells(x, y, deg), ux = Math.sin(deg * Math.PI / 180), uy = Math.cos(deg * Math.PI / 180);   // ahead; right = (uy, -ux)
    assert.ok(sel.length <= 24);
    let hit = 0, n = 0;
    for (let px = 4; px < 240; px += 8) for (let py = 4; py < 256; py += 8) {
      n++;   // a screen point in layer units: (216 - py) ahead of the rider, (px - 120) to its right
      const gx = x + (216 - py) * mpp * 16 * ux + (px - 120) * mpp * 16 * uy, gy = y + (216 - py) * mpp * 16 * uy - (px - 120) * mpp * 16 * ux;
      if (sel.some(k => gx >= (k & 0xFFFF) * 4096 && gx < (k & 0xFFFF) * 4096 + 4096 && gy >= (k >>> 16) * 4096 && gy < (k >>> 16) * 4096 + 4096)) hit++;
    }
    worst = Math.min(worst, 100 * hit / n);
  }
  assert.equal(worst, 100, `worst coverage ${worst.toFixed(1)} %`);
});

test('rs_work of the drawn screen points is never above lineWorkBound at 2.5 m/px', () => {
  const cases = [];
  for (let i = 0; i < 6000; i++) {
    const ux = 60000 + Math.floor(rand() * 20000), uy = 60000 + Math.floor(rand() * 20000), course = Math.floor(rand() * 360);
    const n = 2 + Math.floor(rand() * 31), pts = [[ux + Math.floor(rand() * 8000) - 4000, uy + Math.floor(rand() * 8000) - 4000]];
    for (let k = 1; k < n; k++) {
      const step = i % 3 === 0 ? rand() * 64 : rand() * 6400, a = rand() * 2 * Math.PI;
      pts.push([Math.round(pts[k - 1][0] + step * Math.cos(a)), Math.round(pts[k - 1][1] + step * Math.sin(a))]);
    }
    cases.push({ux, uy, course, pts});
  }
  const got = batch(cases.map(c => `w ${c.pts.length} ${c.ux} ${c.uy} ${anchors(c.course).flat().join(' ')} ${c.pts.flat().join(' ')}`));
  let sumWork = 0, sumBound = 0;
  cases.forEach((c, i) => {
    const [ok, w] = got[i].split(' ').map(Number), bound = lineWorkBound(c.pts);
    assert.equal(ok, 1);
    assert(w <= bound, `case ${i}: work ${w} above the bound ${bound}`);
    sumWork += w; sumBound += bound;
  });
  assert(sumWork / sumBound > 0.6, `the bound is not loose: ${(sumWork / sumBound).toFixed(3)}`);
});
