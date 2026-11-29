// Map legend, drawn by the unit's real code: tools/frame_host.c LEGEND renders three 240 x 256 pages (roads; ways and
// areas; route, names, far map) with the same raster operations, colours and stock fonts as on the screen. This
// driver composes the two pages side by side at twice the screen size into one PNG.
// usage: node tools/render_legend.mjs [docs/comparison/readme/legend.png]
//   CC700_CANVAS = the @napi-rs/canvas module directory; the base image is read from .local for the stock glyphs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = process.argv[2] || 'docs/comparison/readme/legend.png';
const require = createRequire(import.meta.url);
const {createCanvas} = require(process.env.CC700_CANVAS || path.join(root, '.local/render-check/node_modules/@napi-rs/canvas'));
const fontFile = path.join(os.tmpdir(), 'cc700-glyphs.bin');
fs.writeFileSync(fontFile, execFileSync('python3', ['-I', path.join(root, 'tools/font_widths.py'), '--glyphs'], {cwd: root, maxBuffer: 1 << 24}));
const exe = path.join(os.tmpdir(), 'cc700-frame-host-legend');
execFileSync('cc', ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-DHOST', ...['mapdraw', 'common', 'raster', 'view', 'wayback', 'elev'].map(d => `-Ifirmware/${d}`),
  'tools/frame_host.c', 'firmware/mapdraw/map.c', 'firmware/raster/raster.c', 'firmware/mapdraw/proj.c', 'firmware/wayback/wb_far.c', 'firmware/wayback/wb_cache.c',
  'firmware/wayback/wayback.c', 'firmware/wayback/wb_grey.c', 'firmware/wayback/wb_grey_draw.c', 'firmware/view/view.c', 'firmware/elev/elev.c', '-lm', '-o', exe], {cwd: root});
const S = 2, PAD = 12, GAP = 16;
const canvas = createCanvas(PAD * 4 + 480 * 3 + GAP * 2, PAD * 2 + 512), g = canvas.getContext('2d');
g.fillStyle = '#ffffff'; g.fillRect(0, 0, canvas.width, canvas.height);
let x = PAD;
for (const page of [1, 2, 3]) {
  const ppm = path.join(os.tmpdir(), `legend-${page}.ppm`);
  const stats = JSON.parse(execFileSync(exe, [], {input: `FONT ${fontFile}\nLEGEND ${page}\nOUT ${ppm}\n`, encoding: 'utf8'}).trim().split('\n').pop());
  if (stats.legend !== page) throw Error(`legend page ${page} failed`);
  const b = fs.readFileSync(ppm), start = b.indexOf(0x0a, b.indexOf(0x0a, b.indexOf(0x0a) + 1) + 1) + 1;   // after "P6\n240 256\n255\n"
  const src = createCanvas(240, 256), sg = src.getContext('2d'), img = sg.createImageData(240, 256);
  for (let k = 0; k < 240 * 256; k++) { img.data[k * 4] = b[start + k * 3]; img.data[k * 4 + 1] = b[start + k * 3 + 1]; img.data[k * 4 + 2] = b[start + k * 3 + 2]; img.data[k * 4 + 3] = 255; }
  sg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = false;                                       // the pixels stay square at twice the size
  g.drawImage(src, x, PAD, 240 * S, 256 * S);
  x += 240 * S + GAP;
  fs.rmSync(ppm, {force: true});
}
fs.writeFileSync(path.resolve(root, out), canvas.toBuffer('image/png'));
console.log(`${out}: ${canvas.width}x${canvas.height}`);
