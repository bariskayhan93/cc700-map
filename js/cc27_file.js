// The cc27 route file on the page: the block switches for buildRoute (map.blockFlags) and the sections after the route
// bytes (way-back type 1, elevation type 3, far map type 4; js/wayback_embed.js). Pure code: the page and the tests use it.
import {addWayback, waybackSource, REACH_CHAIN} from './wayback.js';
import {elevationSection} from './elevation_section.js';
import {SECTION, embedSections} from './wayback_embed.js';
import {farSection} from './far_map.js';

export const F_OWN = 1, F_TEXT = 2, F_AA = 8, F_CYC = 16, F_PROJ = 64;   // firmware/common/types.h
export const FILE_LIMIT = 4_000_000;                 // page guard of a route file
export const OFF_FAR_M = 700;                        // far map reach with the way back off (2 Dec: screen corners stay full)

// The flags of every map block.
// textSize: 0, 1, 2 = names in 12, 14, 16 px (2 Dec, bits 7-8, F_SIZE_SHIFT in types.h).
export function cc27Flags({ownLines = true, testText = true, textSize = 0} = {}) {
  return (ownLines ? F_OWN | F_AA | F_PROJ : 0) | (testText ? F_TEXT : 0) | (textSize & 3) << 7;   // cc28b: own lines smooth; 23 Nov: own projection (map.c needs F_OWN)
}

// The route file with its sections (2 Dec: one design). routeFile is the handover route (map.handover: detail map near
// the route only); the far map (type 4) shows the rest out to the reach, OFF_FAR_M when the way back is off. wayback adds the
// way-back section (type 1). elevation: the type 3 lens chart; it stays in every case. Over the file limit the far map
// drops to 2 km, then the reach steps down 3 -> 2 -> 1 km. A failed way back gives the file of way back off (far map
// OFF_FAR_M, from the street source that was loaded; 3 Dec: a way back over its format area keeps the far map); without
// a far map the file keeps only the route and the chart.
// report.waybackError / report.farReason say why a section is missing.
export async function cc27Sections(routeFile, {wayback = true, elevation = true, reach = 'line3k', fileLimit = FILE_LIMIT, cells = null, onStatus = null} = {}) {
  const report = {}, e = elevation ? elevationSection(routeFile) : null, tail = e ? [{type: SECTION.ELEV, bytes: e}] : [];
  if (elevation) report.elevationBytes = e ? e.length : 0;
  const make = s => s.length ? embedSections(routeFile, s) : routeFile, over = `file over ${fileLimit.toLocaleString('en-GB')} B`;
  for (let r = wayback ? reach : 'line1k'; r;) {
    let w = null, ws;
    onStatus?.(0, 'Way-back data from the map cells');
    try { ws = await waybackSource(routeFile, {reach: r, cells}); } catch (err) { report.waybackError = err.message; if (!wayback) break; wayback = false; r = 'line1k'; continue; }
    if (wayback) try { w = await addWayback(routeFile, {source: ws}); } catch (err) { report.waybackError = err.message; wayback = false; }
    const src = cells?.far; let far = null; report.farReason = src ? null : 'no far map data';
    const reachM = wayback ? {line1k: 1000, line2k: 2000, line3k: 3000}[w.reach] : OFF_FAR_M;
    for (const fm of reachM > 2000 ? [reachM, 2000] : [reachM]) {
      try { far = src && farSection(ws, src, undefined, fm); } catch (err) { report.farReason = err.message; far = null; }
      if (!far) { report.farReason ??= 'no far map cell'; break; }
      const sections = [...(wayback ? [{type: SECTION.WAYBACK, bytes: w.wayback}] : []), {type: SECTION.FAR, bytes: far.bytes}, ...tail];
      const file = make(sections);
      if (file.length > fileLimit) { report.farReason = over; continue; }
      Object.assign(report, {waybackBytes: wayback ? w.wayback.length : 0, farBytes: far.bytes.length, farReachM: fm, reach: wayback ? w.reach : null, stats: w?.stats ?? null,
        farCells: far.cells, farRemovedLines: far.removedLines, farRemovedAreas: far.removedAreas, farReason: null}, wayback ? {waybackError: null} : {});
      return {file, sections: sections.map(s => s.type), report};
    }
    if (!wayback) break;
    if (!far) {                                          // no far map: the way back alone
      const sections = [{type: SECTION.WAYBACK, bytes: w.wayback}, ...tail], file = make(sections);
      if (file.length <= fileLimit) { Object.assign(report, {waybackBytes: w.wayback.length, farBytes: 0, reach: w.reach, stats: w.stats}); return {file, sections: sections.map(s => s.type), report}; }
    }
    report.waybackError = `${over} with ${w.reach}`;
    r = REACH_CHAIN[REACH_CHAIN.indexOf(w.reach) + 1];
    if (!r) { wayback = false; r = 'line1k'; }
  }
  const file = make(tail);
  if (file.length > fileLimit) throw new Error('file too large');
  return {file, sections: tail.map(s => s.type), report};
}
