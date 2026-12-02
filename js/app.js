import { loadOSM } from './osm.js';
import { saveRegion, regionMeta } from './region.js';
import { parseGPX, buildRoute } from './route.js';
import { nameImage, nameImageWidth } from './names.js';
import { readFile, draw } from './preview.js';
import { CC700 } from './ble.js';
import { previewGuidance } from './preview_guidance.js';
import {auditMapSection,budgetFailures,transitionPeak,TRANSITION_BUDGET} from './map_budget.js';
import { checkWayback } from './wayback.js';
import { cc27Flags, cc27Sections } from './cc27_file.js';
const $ = id => document.getElementById(id);
function say(id, text) {
  const node = $(id);
  if (node.textContent !== text) node.textContent = text;
}
// 30 Nov: the build shows its phase and an overall percent (bar and status line).
// Weights: map cells 0-60 %, route 60-75 %, handover map 75-80 %, way-back and far map 80-99 %.
let barPct = 0, barText = '';
function progress(pct, text) {
  barPct = Math.max(0, Math.min(100, Math.round(pct))); barText = text;
  const bar = $('buildBar'); bar.hidden = false; bar.value = barPct;
  say('sum', `${text} · ${barPct} %`);
}
const barDone = () => { $('buildBar').hidden = true; };
const Q = new URLSearchParams(location.search), DEBUG = Q.has('debug');   // ?debug: Bluetooth log + remote DevTools access
const log = s => { if (DEBUG) say('log', (new Date().toLocaleTimeString() + ' ' + s + '\n' + $('log').textContent).slice(0, 20000)); };
const ARROW = ['↑', '↰', '↖', '↱', '↗', '↶'];
const COURSE = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
let built, dev, gpxFile;
let building = false, sending = false, needsBuild = false;
let playbackFrame = null, playbackTime = null, playbackDistance = 0;
const km = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// The distance left as the patch writes it (firmware/elev/elev.c el_fmt_dist): tens of metres below 1 km, then 0.1 km, then whole km.
const deviceKm = m => { let t = Math.round(m / 10); return t < 100 ? `${t * 10} m` : (t = Math.round(m / 100)) < 1000 ? `${(t / 10).toFixed(1)} km` : `${Math.round(m / 1000)} km`; };
const decimal = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
$('log').hidden = !DEBUG;
if (self.caches) { caches.delete('cc700-roads-v2'); caches.delete('cc700-roads-v3'); caches.delete('cc700-osm-v1'); }   // road pack of earlier versions (90 MB)
const LAYERS = ['names', 'signals', 'stops', 'trams', 'rough', 'paths', 'details', 'lanes'];   // optional map layers
const ON = new Set(['names', 'signals', 'stops', 'trams', 'rough', 'paths', 'details', 'lanes']);    // default on

const upd = () => { $('sendBtn').disabled = !built || building || sending; };
$('gpx').onchange = () => {
  gpxFile = $('gpx').files[0];
  $('pos').value = 0;
  requestBuild();
};
$('speed').onchange = requestBuild;
// 2 Dec: the map data file on the phone (js/region.js); 1 MB = 2^20 B, as Geofabrik and BBBike.
const regionShow = (state, text, sub = '') => {
  $('regionInfo').dataset.state = state; say('regionInfo', text); say('regionSub', sub); $('regionHelp').open = state !== 'ready';
  $('gpx').disabled = state !== 'ready';                         // step 3 needs step 1
  if (!gpxFile) say('sum', state === 'ready' ? 'Choose a GPX track, or share one to this page.' : 'Load map data first.');
};
const regionText = m => [m.name.replace(/(-latest)?\.osm\.pbf$/i, ''), [(m.size / 1048576).toFixed(0) + ' MB',
  new Date(m.time).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}), ].join(' · ')];
regionMeta().then(m => m ? regionShow('ready', ...regionText(m)) : regionShow('none', 'Not loaded')).catch(e => regionShow('error', e.message));
$('regionFile').onchange = async () => {
  const files = [...$('regionFile').files]; $('regionFile').value = '';
  regionShow('saving', 'Saving…');
  try { regionShow('ready', ...regionText(await saveRegion(files))); if (gpxFile) requestBuild(); }
  catch (e) { regionShow('error', e.name === 'QuotaExceededError' ? 'Not enough storage on this phone' : e.message); }
};
// cc27 switches, each saved: way-back and far map (wayback), own lines (F_OWN), test text (F_TEXT), corner chart (type 3).
for (const [k, key] of [['wayback', 'cc700-wb2'], ['ownLines', 'cc700-own'], ['testText', 'cc700-text'], ['elevation', 'cc700-elev']]) {
  $(k).checked = true;   // default on
  try { if (localStorage.getItem(key) === '0') $(k).checked = false; } catch {}
  $(k).onchange = () => {
    try { localStorage.setItem(key, $(k).checked ? '1' : '0'); } catch {}
    requestBuild();
  };
}
// 2 Dec: file size of a 50 km route, from the measured rate of the 69.8 km test route (KB/km, all layers on): way back off
// 22.6 (full detail map), 1 km 18.0, 2 km 27.1, 3 km 35.8. A city route is about 1.75 times larger.
const KB_PER_KM = {off: 22.6, line1k: 18.0, line2k: 27.1, line3k: 35.8};
const reachOn = () => {                                          // the reach only with the way back; the size estimate
  $('waybackReach').disabled = !$('wayback').checked;
  say('sizeEst', `50 km ≈ ${Math.round(50 * KB_PER_KM[$('wayback').checked ? $('waybackReach').value : 'off'] / 50) * 50} KB`);
};
$('waybackReach').addEventListener('change', reachOn);
$('wayback').addEventListener('change', reachOn);
try { const r = localStorage.getItem('cc700-reach'); if (r === 'line1k' || r === 'line2k' || r === 'line3k') $('waybackReach').value = r; } catch {}
reachOn();
try { const t = localStorage.getItem('cc700-text-size'); if (t === '1' || t === '2') $('textSize').value = t; } catch {}
$('textSize').onchange = () => {
  try { localStorage.setItem('cc700-text-size', $('textSize').value); } catch {}
  requestBuild();
};
$('waybackReach').onchange = () => {
  try { localStorage.setItem('cc700-reach', $('waybackReach').value); } catch {}
  requestBuild();
};
for (const k of LAYERS) {
  try {
    const v = localStorage.getItem('cc700-' + k);
    $(k).checked = v === null ? ON.has(k) : v === '1';
  } catch { $(k).checked = ON.has(k); }
  $(k).onchange = () => {
    try { localStorage.setItem('cc700-' + k, $(k).checked ? '1' : '0'); } catch {}
    requestBuild();
  };
}
function requestBuild() {
  stopPlayback();
  needsBuild = true;
  built = null;
  $('out').hidden = true;
  upd();
  if (!building && !sending) void build();
}
async function build() {
  needsBuild = false;
  if (!gpxFile) return;
  building = true;
  const t0 = performance.now();
  const file = gpxFile, sw = { ownLines: $('ownLines').checked, testText: $('testText').checked, elevation: $('elevation').checked, textSize: +$('textSize').value };
  const speedKmh = Math.max(8, Math.min(45, +$('speed').value || 18));
  const layers = Object.fromEntries(LAYERS.map(k => [k, $(k).checked]));
  try {
    const gpx = parseGPX(await file.text(), file.name);
    if (needsBuild) return;
    if (gpx.pts.length < 2) throw new Error('GPX has no track points');
    // way-back from the map cells (30 Nov): the cells out to the reach + 200 m, no separate street request
    const wbMeters = $('wayback').checked ? {line1k: 1000, line2k: 2000, line3k: 3000}[$('waybackReach').value] + 200 : 0;
    const { lines, areas, water, rails, green, trams, wlines, signals, stops, landmarks, coverage, navigationLines, waybackCells, timing: osmTiming } =
      await loadOSM(gpx.pts, (f, text) => { if (!needsBuild) progress(60 * f, text); }, undefined,
        {coverageMeters: 1000, waybackMeters: wbMeters});
    if (needsBuild) return;
    const tOsm = performance.now();
    progress(60, 'Building the route');
    await new Promise(resolve => setTimeout(resolve, 30));
    if (needsBuild) return;

    const d = new Date(), z = n => String(n).padStart(2, '0');
    const id = z(d.getMonth() + 1) + z(d.getDate()) + z(d.getHours()) + z(d.getMinutes());
    const routeOpt = mapExtra => ({
      speedKmh, id, label: gpx.name, title: gpx.name, nameImage, measureName: nameImageWidth, areas, water, rails, green, wlines, navigationLines,
      trams: layers.trams ? trams : [], signals: layers.signals ? signals : [], stops: layers.stops ? stops : [],
      landmarks: landmarks || [],                                // cc27: the landmark types; 28 Nov: the conveniences too (osm.js POIS)
      map: { ...layers, blockFlags: cc27Flags(sw), ...mapExtra },
    });
    // The plain route (the full detail map) is the file without a far map. WP 6: the handover route (detail map near the
    // route only, the far map owns areas and the transition) is the file with a far map. 2 Dec: with the way-back on,
    // the handover route is made first and the plain route only when the file gets no far map (js/cc27_file.js).
    const checked = (x, what) => { x.model = readFile(x.file); const check = verify(x, x.model); if (check) throw new Error('Check failed' + what + ': ' + check); return x; };
    let plainRoute = null;
    const plain = () => plainRoute ??= checked(buildRoute(gpx, lines, routeOpt({})), '');
    const ho = $('wayback').checked ? checked(buildRoute(gpx, lines, routeOpt({ handover: true })), ' (handover)') : null;
    let r = ho ?? plain(), model = r.model;
    const tRoute = performance.now();
    // cc27 sections (way-back, far map, corner chart): appended after the check, so the route part of the file is the
    // verified one. Any failure keeps the plain route file.
    let wayback = '', wbWarn = [];
    if ($('wayback').checked || sw.elevation) {
      progress(80, 'Way-back data from the map cells');
      try {
        const c = await cc27Sections(ho ? () => plain().file : r.file, { wayback: $('wayback').checked, elevation: sw.elevation, reach: $('waybackReach').value, farRouteFile: ho?.file,
          cells: waybackCells, onStatus: (frac, text) => progress(80 + 19 * frac, text) });
        if (needsBuild) return;
        if (!c.report.handover) { r = plain(); model = r.model; }
        r.file = c.file;
        if (c.report.farBytes) model = { ...model, far: readFile(c.file).far };   // the preview draws the far map as the unit
        const km = c.report.reach ? (/(\d)k$/.exec(c.report.reach) || [0, '?'])[1] + ' km' : '';
        wayback = c.report.waybackBytes ? `way back ${km}` : '';
        wbWarn = [c.report.farReason && 'No far map: ' + c.report.farReason, c.report.waybackError && 'No way back: ' + c.report.waybackError].filter(Boolean);
        log(JSON.stringify({cc27: c.report}));
      } catch (e) {
        if (needsBuild) return;
        r = plain(); model = r.model;                                  // any failure keeps the plain route file
        wbWarn = ['No way back: ' + e.message];
        log(e.stack || e.message);
      }
    }
    built = { ...r, model, speedKmh, textSize: sw.textSize, name: `route_${id}.bin` };
    const s = t => ((t) / 1000).toFixed(1);
    const tEnd = performance.now(), timing = ` · time ${s(tEnd - t0)} s (map load ${s(tOsm - t0)}, route ${s(tRoute - tOsm)}, check and way-back ${s(tEnd - tRoute)})`;
    log(JSON.stringify({ms: {osm: Math.round(tOsm - t0), route: Math.round(tRoute - tOsm), wayback: Math.round(tEnd - tRoute), convertMs: Math.round(osmTiming.convertMs), cellsMade: osmTiming.fetched, cacheMs: Math.round(osmTiming.cacheMs)}}));
    // 2 Dec: one short status line; warnings on their own line; the details go to the log (?debug).
    const ev = r.navigationEvidence.warnings, g = r.navigationEvidence.streetGap;
    const warn = [...wbWarn, lines.length ? '' : 'No street data: no map and no street names.',
      ev.includes('no-street-data') ? `No street data from km ${(g.fromMeters / 1000).toFixed(1)} to ${((g.fromMeters + g.meters) / 1000).toFixed(1)}: no turn instructions there. Load map data that covers the route.` : '',
      ev.includes('sparse-unmatched-route') ? 'The GPX track has few points and does not follow the streets: turn instructions can be missing.' : ''].filter(Boolean);
    say('sum', [gpx.name, `${(r.distance / 1000).toFixed(1)} km`, `${(r.file.length / 1024).toFixed(0)} KB`, wayback, `${s(tEnd - t0)} s`].filter(Boolean).join(' · '));
    say('warn', warn.join('\n')); $('warn').hidden = !warn.length;
    log(`route ${id}${timing} · wider map context in ${r.mapStat.blocks.filter(b=>b.coverageFloor>0).length}/${r.mapBlocks} blocks` +
      (r.mapStat.reducedContextBlocks ? ` · far context limited in ${r.mapStat.reducedContextBlocks} blocks` : '') + (coverage.missingCells ? ' · outer map data partly missing' : ''));
    log(JSON.stringify({navigationEvidence:r.navigationEvidence}));
    log(JSON.stringify(r.mapStat));
    say('turnsN', `Turns (${r.sections.length})`);
    $('turns').replaceChildren(...r.sections.map(s => { const li = document.createElement('li'); li.textContent = `${s.type === 2 ? '🏁' : ARROW[s.dir]} ${s.text}`; return li; }));   // OSM names as text, never HTML
    const position = +$('pos').value;
    $('pos').max = r.distance;
    $('pos').value = Math.min(position, +$('pos').max);
    show();
    $('out').hidden = false;
  } catch (e) {
    built = null;
    if (!needsBuild) say('sum', e.message);
    log(e.stack || e.message);
  } finally {
    barDone();
    building = false;
    if (needsBuild) void build();
    upd();
  }
}
function verify(r, model) {
  if (model.secs.length !== r.sections.length) return 'sections';
  const base=new DataView(r.file.buffer,r.file.byteOffset,r.file.byteLength).getUint32(0x5c,true);
  const costs=auditMapSection(r.file.subarray(base));
  if(costs.some(c=>budgetFailures(c).length)||transitionPeak(costs)>TRANSITION_BUDGET) return 'map block too complex';
  if (r.file.length > 4_000_000) return 'file too large';
  if (model.blocks.length !== r.sections.length) return 'map index';
  return null;
}

function show(distance = +$('pos').value) {
  if (!built) return;
  const { section, entries, heading } = draw($('cv'), built.model, distance, { textSize: built.textSize });
  $('cv').title = `Abschnitt ${section + 1}, ${entries} Kartenelemente`;
  say('playDistance', `${km.format(distance / 1000)} / ${km.format(built.distance / 1000)} km`);
  showRide(distance, heading);
}

function showRide(distance, heading) {
  const { remaining, dir, finished, caption } = previewGuidance(built.sections, distance, built.distance);
  const inKm = remaining >= 1000;
  say('turnDistance', inKm ? decimal.format(remaining / 1000) : String(Math.round(remaining)));
  say('turnUnit', inKm ? 'km' : 'm');
  $('turnArrow').setAttribute('data-dir', String(dir));
  say('turnCaption', caption);

  say('rideSpeed', decimal.format(playbackFrame === null ? 0 : built.speedKmh));
  say('rideHeading', COURSE[Math.round(heading / 45) % COURSE.length]);
  say('rideRemaining', deviceKm(finished ? 0 : Math.max(0, built.distance - distance)));
  $('rideCompass').style.transform = `rotate(${-heading}deg)`;
  const progress = finished ? 1 : Math.max(0, Math.min(1, distance / built.distance));
  $('rideProgress').style.transform = `scaleX(${progress})`;
  $('rideProgress').parentElement.style.setProperty('--ride-progress', `${progress * 100}%`);
}

function stopPlayback() {
  if (playbackFrame === null) return;
  cancelAnimationFrame(playbackFrame);
  playbackFrame = playbackTime = null;
  say('play', 'Play');
  say('rideSpeed', '0.0');
}

function playbackTick(time) {
  playbackTime ??= time;
  const elapsed = time - playbackTime;
  if (elapsed >= 1000 / 15) {
    playbackTime = time;
    const end = +$('pos').max;
    const metersPerSecond = built.speedKmh / 3.6 * +$('playRate').value;
    playbackDistance = Math.min(end, playbackDistance + metersPerSecond * elapsed / 1000);
    $('pos').value = playbackDistance;
    show(playbackDistance);
    if (playbackDistance >= end) {
      stopPlayback();
      return;
    }
  }
  playbackFrame = requestAnimationFrame(playbackTick);
}

$('play').onclick = () => {
  if (playbackFrame !== null) {
    stopPlayback();
    return;
  }
  if (!built || +$('pos').max <= 0) return;
  if (+$('pos').value >= +$('pos').max) $('pos').value = 0;
  playbackDistance = +$('pos').value;
  playbackFrame = requestAnimationFrame(playbackTick);
  say('play', 'Pause');
  show(playbackDistance);
};
$('pos').oninput = () => {
  playbackTime = null;
  playbackDistance = +$('pos').value;
  show(playbackDistance);
};
$('playRate').onchange = () => { playbackTime = null; };
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPlayback();
});
$('sendBtn').onclick = async () => {             // one button: connect when necessary, then send
  if (!built || building || sending) return;
  const { name, file } = built;
  sending = true; upd();
  try {
    if (!dev?.dev?.gatt.connected) { say('dev', 'connecting …'); dev = new CC700(log); await dev.connect(); }
    const checked = await checkWayback(file);   // owner ruling (18 Nov): a mismatched way-back trailer is not sent
    const note = checked.status === 'dropped' ? ' The way-back data did not match the route file: sent without way-back data.' : '';
    const sent = checked.file, kb = (sent.length / 1024).toFixed(0);
    // The CC700 reports no free storage over BLE (not found in the protocol). The unit keeps a route only after its CRC
    // check, so a full storage shows as a failed send or a missing route: then the rider gets the reason and the fix.
    const before = await dev.routeList();
    const full = `Possible cause: the CC700 storage is full (route ${kb} KB, ${before.length} routes on the unit). Delete old routes on the CC700 and send again.`;
    say('dev', `sende ${kb} KB …`); $('sendProg').hidden = false;
    const t0 = performance.now();
    try {
      await dev.sendFile(name, sent, new DataView(sent.buffer, sent.byteOffset, sent.byteLength).getUint32(0, true), (i, n) => { $('sendProg').max = n; $('sendProg').value = i; });
    } catch (e) {
      log(e.stack || e.message);
      say('dev', `Route not saved (${e.message}). ` + (dev.dev?.gatt.connected ? full : 'Connection lost: hold the CC700 near the phone and send again.'));
      return;
    }
    const sec = (performance.now() - t0) / 1000, rate = ` (${kb} KB in ${sec.toFixed(0)} s, ${(sent.length / 1024 / sec).toFixed(1)} KB/s)`;
    log(JSON.stringify({send: {bytes: sent.length, ms: Math.round(sec * 1000)}}));
    const list = await dev.routeList();
    say('dev', list.includes(name) ? `Sent as new route ${name}${rate}. ${list.length} routes on the unit.${note}`
      : `Route not in the route list of the CC700: ${name}. ${full}`);
  } catch (e) { say('dev', 'Error: ' + e.message); log(e.stack || e.message); } finally {
    $('sendProg').hidden = true;
    sending = false;
    if (needsBuild) void build();
    upd();
  }
};
// GPX shared from another app (Web Share Target, see sw.js)
async function sharedGPX() {
  if (!Q.has('shared')) return;
  const c = await caches.open('cc700-share'), r = await c.match('shared.gpx'); if (!r) return;
  gpxFile = new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') || 'shared.gpx')); await c.delete('shared.gpx');
  history.replaceState(null, '', location.pathname + (DEBUG ? '?debug' : ''));
  requestBuild();
}
// GPX opened with the installed app (File Handling API, manifest file_handlers)
if ('launchQueue' in window) launchQueue.setConsumer(async p => {
  if (!p.files?.length) return;
  gpxFile = await p.files[0].getFile();
  $('pos').value = 0;
  requestBuild();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
if (DEBUG) window.cc700 = { get built() { return built; }, get dev() { return dev; } };
sharedGPX();
