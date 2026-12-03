// Device-like frames of a public route (docs/comparison/), from the real drawing code of the unit (tools/frame_host.c).
// Nothing private leaves this machine: the route is a public tour, the only network requests are its OpenStreetMap cells.
//   1. The real page (Chromium) makes the route file with the cc27 options, as a rider would get it: OUT/route.bin.
//   2. For each rider position: the map block, the far map and the elevation section of that file go to frame_host,
//      which draws the 240 x 256 map canvas. Its raw pixels go into the page's device frame (turn card, bottom panel).
//   3. OUT/device-<at>.png: each frame at --scale; OUT/sheet.png: all frames side by side.
// usage: node tools/render_frames.mjs OUT --at '400:caption;1200:caption' [--scale 2] [--per-row 3] [--zoom 15] [--north-up] [--gpx FILE] [--region FILE.osm.pbf] [--text-size 0|1|2]
//   on route: --at are metres along the route.
//   --detour: off route. --at are metres from the route (the stored street nearest to each) or 'lat,lon' positions.
//        The unit draws no turn card, the stock red line to the route, the way-back line (real core) and two test rows.
//   --candidates N (with --detour): N fixes within 40 m of each distance, to choose examples from; one sheet per distance.
//   The map level is the stock 15 (2.99 m per px at the latitude of Düsseldorf); the stock zooms to 16 within 100 m of a turn.
//   CC700_PLAYWRIGHT = playwright module; the base image is read from .local for the stock glyphs.
import {detourFrames, detourCandidates, detourFix, nearestRoute} from './detour_frames.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {readFile} from '../js/preview.js';
import {previewGuidance} from '../js/preview_guidance.js';
import {readSections} from '../js/wayback_embed.js';
import {decodeBlockD} from '../js/map_codec.js';
import {parse} from '../js/pb.js';
import {brg} from '../js/geo.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const [OUT, ...args] = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i < 0 ? dflt : args[i + 1]; };
if (!OUT || !args.includes('--at')) throw Error("usage: render_frames.mjs OUT --at '400:caption;1200:caption' [--scale 2] [--per-row 3] [--zoom 15] [--north-up] [--gpx FILE] [--region PBF] [--detour] [--candidates N]");
const PLAYWRIGHT = process.env.CC700_PLAYWRIGHT || `${os.homedir()}/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.mjs`;
const TOUR = path.join(root, '.local/tour-d3-data');
const MU = 2 ** 31 / 180;                                                       // map units per degree
const SCALE_LABEL = {13: '500 m', 14: '200 m', 15: '100 m', 16: '50 m', 17: '20 m'};   // the stock table (docs/research/stock-zoom-2026-11-26.md)
const offRoute = args.includes('--detour'), candidates = +opt('--candidates', 0), northUp = args.includes('--north-up');
const scale = +opt('--scale', 3), zoom = +opt('--zoom', 15);
const at = opt('--at').split(';').map(s => { const [d, caption] = s.split(':'); return {d, caption: caption ?? ''}; });   // d: metres, or 'lat,lon'
fs.mkdirSync(OUT, {recursive: true});

// ---- 1. the route file, made by the real page ----
async function buildRouteFile() {
  const {chromium} = await import(PLAYWRIGHT);
  const inputGpx = opt('--gpx', null);
  const gpxFile = inputGpx || path.join(os.tmpdir(), `cc700-public-tour-${process.pid}.gpx`);
  if (!inputGpx) {
    const gpx = JSON.parse(fs.readFileSync(path.join(TOUR, 'gallery/river/route.json'), 'utf8'));
    const eleFile = path.join(TOUR, 'gallery/river/ele.json');   // the public track has no heights: the SRTM 30 m terrain of its points
    if (gpx.pts.every(p => !p[2]) && fs.existsSync(eleFile)) { const ele = JSON.parse(fs.readFileSync(eleFile, 'utf8')); gpx.pts = gpx.pts.map((p, i) => [p[0], p[1], ele[i]]); }
    const track = gpx.pts.map(([lat, lon, ele]) => `      <trkpt lat="${lat}" lon="${lon}"><ele>${ele}</ele></trkpt>`).join('\n');
    fs.writeFileSync(gpxFile, `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="cc700-map"><trk><name>Tour D3</name><trkseg>\n${track}\n</trkseg></trk></gpx>\n`);
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({serviceWorkers: 'block'});
    const faults = [];
    page.on('pageerror', e => faults.push(e.message));
    await page.route(/^https?:\/\/(?!localhost:7781\/)/, route => route.abort());   // nothing leaves this machine (2 Dec: map data from the region file)
    await page.route('http://localhost:7781/**', async route => {   // the page itself, from the working tree
      const p = new URL(route.request().url()).pathname;
      if (!(p === '/index.html' || /^\/js\/[a-z0-9_]+\.js$/.test(p))) return route.fulfill({status: 404, body: ''});
      await route.fulfill({path: path.join(root, p.slice(1)), contentType: p.endsWith('.js') ? 'text/javascript' : 'text/html'});
    });
    await page.goto('http://localhost:7781/index.html?debug');
    await page.waitForFunction(() => window.cc700);
    const region = opt('--region', null);                 // the .osm.pbf map data file
    if (region) {
      await page.locator('#regionFile').setInputFiles(region);
      await page.waitForFunction(() => /ready|error/.test(document.getElementById('regionInfo').dataset.state), null, {timeout: 600000});
      console.log(await page.textContent('#regionInfo') || await page.textContent('#regionFiles'));
    }
    await page.evaluate(size => {   // every map layer on; the reach of 3 km (cc27 is the only target); the text size 0, 1, 2 (12, 14, 16 px)
      for (const k of ['names', 'signals', 'stops', 'trams', 'rough', 'paths', 'details', 'lanes', 'ground', 'water', 'rails', 'elevation', 'wayback', 'ownLines', 'testText']) { const b = document.getElementById(k); if (b) b.checked = true; }
      document.getElementById('waybackReach').value = 'line3k';
      document.getElementById('textSize').value = size;
      document.getElementById('gpx').dispatchEvent(new Event('change'));
    }, opt('--text-size', '0'));
    await page.locator('#gpx').setInputFiles(gpxFile);
    await page.waitForFunction(() => window.cc700.built === null, null, {timeout: 15000}).catch(() => {});
    let last = '', end = Date.now() + 900000;
    while (Date.now() < end) {
      const status = await page.locator('#sum').textContent();
      if (status !== last) { console.log('  page:', status.slice(0, 220)); last = status; }
      if (await page.evaluate(() => !!window.cc700.built)) break;
      if (/fehlgeschlagen|nicht geladen/i.test(status)) throw Error(status);
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    const result = await page.evaluate(async () => {
      const built = window.cc700.built; if (!built) throw Error('the page did not finish');
      const blob = new Blob([built.file]);
      const b64 = await new Promise(resolve => { const fr = new FileReader(); fr.onload = () => resolve(fr.result.split(',')[1]); fr.readAsDataURL(blob); });
      return {base64: b64, sections: built.sections, distance: built.distance, mapBlocks: built.mapBlocks, mapStat: built.mapStat,
        log: document.querySelector('#log').textContent.split('\n').filter(l => l.includes('"cc27"')).pop() ?? ''};
    });
    fs.writeFileSync(path.join(OUT, 'route.bin'), Buffer.from(result.base64, 'base64'));
    const cc27 = result.log ? JSON.parse(result.log.slice(result.log.indexOf('{"cc27"'))).cc27 : null;
    fs.writeFileSync(path.join(OUT, 'route.json'), JSON.stringify({sections: result.sections, distance: result.distance, mapBlocks: result.mapBlocks, mapStat: result.mapStat, cc27}, null, 1));
    console.log(`route.bin ${result.base64.length * 3 / 4 | 0} B, ${result.distance.toFixed(0)} m, ${result.mapBlocks} map blocks, report ${JSON.stringify(cc27)}, page errors ${JSON.stringify(faults)}`);
  } finally { await browser.close(); if (!inputGpx) fs.rmSync(gpxFile, {force: true}); }
}
if (args.includes('--gpx') && fs.existsSync(path.join(OUT, 'route.bin'))) throw Error('--gpx requires a fresh output directory');
if (!fs.existsSync(path.join(OUT, 'route.bin'))) await buildRouteFile();
const file = fs.readFileSync(path.join(OUT, 'route.bin'));
const info = JSON.parse(fs.readFileSync(path.join(OUT, 'route.json'), 'utf8'));
const model = readFile(file), secs = model.secs, all = secs.flat();
const sections = readSections(file), far = sections.find(s => s.type === 4), elev = sections.find(s => s.type === 3), wb = sections.find(s => s.type === 1);
if (!far) throw Error('the route file has no far map');   // no elevation section (a GPX without heights): the unit draws no lens
if (offRoute && !wb) throw Error('the route file has no way-back section');

// the raw scheme D entries of each map block (styles with the kind and symbol bits, text bytes, point counts)
const blockBytes = (() => {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength), mapOffset = v.getUint32(0x5c, true), start = mapOffset + 4 + v.getUint32(mapOffset, true), out = [];
  for (const [field, , value] of parse(file.subarray(mapOffset + 4, start))) {
    if (field !== 2) continue;
    const offset = start + (Object.fromEntries(parse(value).map(([f, , x]) => [f, x]))[1] ?? 0);
    out.push(file.subarray(offset + 4, offset + 4 + v.getUint32(offset, true)));
  }
  return out;
})();

// ---- 2. one frame ----
const fontFile = path.join(os.tmpdir(), 'cc700-glyphs.bin');
fs.writeFileSync(fontFile, execFileSync('python3', ['-I', path.join(root, 'tools/font_widths.py'), '--glyphs'], {cwd: root, maxBuffer: 1 << 24}));
const frameHost = path.join(os.tmpdir(), 'cc700-frame-host');
execFileSync('cc', ['-std=c11', '-O2', '-Wall', '-Wextra', '-DHOST', ...['mapdraw', 'common', 'raster', 'view', 'wayback', 'elev'].map(d => `-Ifirmware/${d}`),
  'tools/frame_host.c', 'firmware/mapdraw/map.c', 'firmware/raster/raster.c', 'firmware/mapdraw/proj.c', 'firmware/wayback/wb_far.c', 'firmware/wayback/wb_cache.c',
  'firmware/wayback/wayback.c', 'firmware/wayback/wb_grey.c', 'firmware/view/view.c', 'firmware/elev/elev.c', '-lm', '-o', frameHost], {cwd: root});
const sample = (points, d) => {   // the point at d metres along [lat, lon, cm] points, and the index of the first point ahead
  let next = points.findIndex(p => p[2] >= d * 100); if (next < 0) next = points.length - 1; if (next === 0) return {point: points[0], next};
  const a = points[next - 1], b = points[next], t = Math.min(1, (d * 100 - a[2]) / Math.max(1, b[2] - a[2]));
  return {point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], next};
};
const hex = words => { const b = new Uint8Array(words.length * 4), v = new DataView(b.buffer); words.forEach((w, i) => v.setInt32(i * 4, w, true)); const end = b.indexOf(0); return Buffer.from(end < 0 ? b : b.subarray(0, end)).toString('hex'); };
function frame(key, caption, fix) {
  const progress = fix ? fix.progress : Number(key);                 // metres along the route: the rider's, or the nearest route point off route
  // Off route the device treats the rider as being at the rejoin point (unit photos of 21 Nov): the route's colours change
  // there, the remaining distance and the progress bar count from there. fix.end is the last point of the whole way.
  const splitProgress = fix ? nearestRoute(all, fix.end[0] / 1e7, fix.end[1] / 1e7).progress : progress;
  const rider = fix || sample(all, progress);
  const blockIndex = Math.max(0, secs.reduce((best, points, i) => points[0][2] <= progress * 100 ? i : best, 0));
  const before = sample(all, Math.max(0, progress - 30)).point, after = sample(all, Math.min(info.distance, progress + 30)).point;
  const rejoin = fix?.end;                                                   // off route: the route point the whole way ends at, beyond the 32 drawn points; the stock line goes there
  const heading = fix ? brg(fix.point, [rejoin[0] / 1e7, rejoin[1] / 1e7]) : brg(before, after);   // off route: facing the route
  const entries = decodeBlockD(blockBytes[blockIndex]).filter(e => e.style || e.lat || e.lon || e.pts.length);
  const cmd = [`Z ${zoom}`, `R ${northUp ? 0 : 1}`, `HEAD ${heading}`, `RIDER ${Math.round(rider.point[0] * MU)} ${Math.round(rider.point[1] * MU)}`, `FONT ${fontFile}`,
    `FAR ${path.join(OUT, 'route.bin')} ${far.offset} ${far.size} ${Math.round(rider.point[0] * 1e7)} ${Math.round(rider.point[1] * 1e7)}`,
    ...(fix || !elev ? [] : [`ELEV ${path.join(OUT, 'route.bin')} ${elev.offset} ${elev.size} ${Math.round(progress)}`]), `BLOCK ${entries.length}`];
  for (const e of entries) {
    if ((e.style & 15) === 12 && !e.pts.some(p => p[0] || p[1])) cmd.push(`L ${e.style} ${e.lat} ${e.lon} -`);
    else if ((e.style & 15) === 12) cmd.push(`L ${e.style} ${e.lat} ${e.lon} ${hex(e.pts.flat())}`);
    else cmd.push(`E ${e.style} ${e.lat} ${e.lon} ${e.pts.length} ${e.pts.flat().join(' ')}`);
  }
  if (fix) cmd.push(`DETOUR ${fix.points.length} ${fix.points.flat().join(' ')}`, `REJOIN ${Math.round(rejoin[0] / 1e7 * MU)} ${Math.round(rejoin[1] / 1e7 * MU)}`);
  cmd.push(`ROUTE ${all.length} ${sample(all, splitProgress).next} ${all.flatMap(p => [Math.round(p[0] * MU), Math.round(p[1] * MU)]).join(' ')}`);
  // the test rows of an F_TEXT block: off route "<way-back metres>m[+] u<stock distance left> z<level>" at (6, 6); the map time at (6, 24)
  const left = Math.round(info.distance - splitProgress);
  cmd.push(...(fix ? [`ROW6 ${fix.distance}m${fix.more ? '+' : ''} u${left} z${zoom}`] : []), 'ROW24 m18', `SCALE ${SCALE_LABEL[zoom] ?? ''}`, `OUT ${path.join(OUT, `frame-${key}.ppm`)}`);
  const input = cmd.join('\n') + '\n';
  let out;
  try { out = execFileSync(frameHost, [], {input, encoding: 'utf8', maxBuffer: 1 << 26}); }
  catch (err) { fs.writeFileSync(path.join(OUT, `frame-${key}.cmd`), input); throw Error(`frame_host failed (${err.status}): ${err.stderr}`); }
  const stats = JSON.parse(out.trim().split('\n').pop());
  return {key, caption, fix, progress, splitProgress, blockIndex, heading, stats, ppm: fs.readFileSync(path.join(OUT, `frame-${key}.ppm`))};
}
// ---- 3. the device frame around each canvas ----
const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = source.match(/<style>([\s\S]*?)<\/style>/)[1];
const display = source.slice(source.indexOf('      <div class="device-screen">'), source.indexOf('      <div class="playback">'));
const headings = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
let frames;
if (!offRoute) frames = at.map(a => frame(a.d, a.caption));
else if (candidates) {   // a sheet per distance to choose from
  const bytes = file.subarray(wb.offset, wb.offset + wb.size);
  for (const a of at) {
    const fixes = detourCandidates(bytes, all, Number(a.d), candidates);
    const sheet = fixes.map((f, i) => frame(`${a.d}-${i}`, `${f.offset.toFixed(0)} m off · ${f.distance} m back${f.more ? '+' : ''}`, f));
    await sheetOf(sheet, `candidates-${a.d}.png`);
    for (const f of sheet) console.log(`${a.d} m: fix ${f.key} ${f.fix.point[0].toFixed(6)},${f.fix.point[1].toFixed(6)}: ${f.fix.offset.toFixed(0)} m off, ${f.fix.distance} m back${f.fix.more ? '+' : ''}, block ${f.blockIndex}, ${JSON.stringify(f.stats)}`);
  }
  process.exit(0);
} else {
  const bytes = file.subarray(wb.offset, wb.offset + wb.size), explicit = at.map(a => a.d.includes(','));
  const byOffset = detourFrames(bytes, all, at.filter((a, i) => !explicit[i]).map(a => Number(a.d)));
  let k = 0;
  frames = at.map((a, i) => {
    const fix = explicit[i] ? detourFix(bytes, all, ...a.d.split(',').map(Number)) : byOffset[k++];
    if (!fix) throw Error('no way-back line at ' + a.d);
    return frame(explicit[i] ? a.d : fix.offset.toFixed(0), a.caption || `${fix.offset.toFixed(0)} m from the route · ${fix.distance} m back by street`, fix);
  });
}
for (const f of frames) console.log(`${f.key}: block ${f.blockIndex}, heading ${f.heading.toFixed(0)}, ${JSON.stringify(f.stats)}`);

function frameHtml(f) {
  const raw = f.ppm.subarray(f.ppm.indexOf(0x0a, f.ppm.indexOf(0x0a, f.ppm.indexOf(0x0a) + 1) + 1) + 1).toString('base64');   // after "P6\n240 256\n255\n"
  const state = previewGuidance(info.sections, f.progress, info.distance), inKm = state.remaining >= 1000, heading = northUp ? 0 : f.heading;
  const set = (html, id, value) => html.replace(new RegExp(`(<(?:span|small|div|strong|dd)[^>]*id="${id}"[^>]*>)[^<]*`), `$1${value}`);
  let html = display.replace('<canvas id="cv"', `<canvas data-raw="${raw}" id="cv"`);
  if (offRoute) html = html.replace('(km)', '(m)');                          // off route the stock shows the unit of the distance left without a number (unit photos)
  const at = offRoute ? f.splitProgress : f.progress;                // the device counts from the rejoin point when off route
  const values = {turnDistance: inKm ? (state.remaining / 1000).toFixed(1) : Math.round(state.remaining), turnUnit: inKm ? 'km' : 'm', turnCaption: state.caption,
    rideSpeed: '18.0', rideHeading: headings[Math.round(heading / 45) % 8], rideRemaining: offRoute ? '' : ((info.distance - at) / 1000).toFixed(2)};
  for (const [id, value] of Object.entries(values)) html = set(html, id, value);
  return html.replace('data-dir="0"', `data-dir="${state.dir}"`).replace('id="rideCompass"', `id="rideCompass" style="transform:rotate(${-heading}deg)"`)
    .replace('class="ride-track"', `class="ride-track" style="--ride-progress:${at / info.distance * 100}%"`)
    .replace('id="rideProgress"', `id="rideProgress" style="transform:scaleX(${at / info.distance})"`);
}
async function sheetOf(list, sheetName) {
  const perRow = Math.min(list.length, +opt('--per-row', 6)), sheetW = (240 * scale + 12 + 18) * perRow - 18 + 24;   // the sheet: perRow frames of 240 * scale px
  const html = `<!doctype html><meta charset="utf-8"><style>${css}
    body{margin:0;background:#fff;color:#16212c;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
    .frames{display:flex;flex-wrap:wrap;gap:18px;padding:12px;width:${sheetW}px;box-sizing:content-box}
    .cell{width:${240 * scale + 12}px} .cell p{margin:6px 0 0;font-size:${Math.max(12, 7 * scale)}px;text-align:center;color:#455564}
    .device-screen{width:${240 * scale}px!important;margin:0!important;border-width:${2 * scale}px!important;border-radius:${2 * scale}px!important}
    ${offRoute ? '.turn-card{display:none!important} .map-remaining{display:block!important}' : ''}
    .map-scale,.map-compass${offRoute ? '' : ',.map-remaining'}{display:none!important}
  </style><div class="frames">${list.map(f => `<div class="cell"><p>${f.caption}</p>${frameHtml(f)}</div>`).join('')}</div>
  <script>
    for (const c of document.querySelectorAll('canvas[data-raw]')) { const bin = atob(c.dataset.raw), w = 240, h = 256, ctx = c.getContext('2d'), img = ctx.createImageData(w, h);
      for (let i = 0; i < w * h; i++) { img.data[i * 4] = bin.charCodeAt(i * 3); img.data[i * 4 + 1] = bin.charCodeAt(i * 3 + 1); img.data[i * 4 + 2] = bin.charCodeAt(i * 3 + 2); img.data[i * 4 + 3] = 255; }
      ctx.putImageData(img, 0, 0); }
    document.documentElement.dataset.ready = 'true';
  </script>`;
  const {chromium} = await import(PLAYWRIGHT);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport: {width: sheetW + 24, height: 200}, deviceScaleFactor: 1});   // fullPage: the sheet's own height
    const fileHtml = path.join(OUT, sheetName.replace(/\.png$/, '.html')); fs.writeFileSync(fileHtml, html);
    await page.goto(pathToFileURL(fileHtml).href); await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
    await page.evaluate(() => document.fonts.ready);
    const cells = page.locator('.cell');
    for (let i = 0; i < list.length; i++) await cells.nth(i).locator('.device-screen').screenshot({path: path.join(OUT, `device-${list[i].key}.png`), scale: 'css'});   // 240 x 320 CSS px at --scale
    await page.screenshot({path: path.join(OUT, sheetName), fullPage: true});
  } finally { await browser.close(); }
  for (const f of list) fs.rmSync(path.join(OUT, `frame-${f.key}.ppm`), {force: true});
}
await sheetOf(frames, 'sheet.png');
console.log(`wrote ${frames.length} frames to ${path.relative(root, OUT)}`);
