// The cc27 route file on the page: the block switches for buildRoute (map.blockFlags) and the sections after the route
// bytes (way-back type 1, elevation type 3, far map type 4; js/wayback_embed.js). Pure code: the page and the tests use it.
import {addWayback, waybackSource, REACH_CHAIN} from './wayback.js';
import {elevationSection} from './elevation_section.js';
import {SECTION, embedSections} from './wayback_embed.js';
import {mapContext} from './wayback_coverage.js';
import {REACH} from './wayback_tree.js';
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
// way-back section (type 1). Always reduce recovery and map reach together.
// If no covered recovery fits, try the ordinary 700 m map, then the native route and chart.
export async function cc27Sections(routeFile, {wayback = true, forward = false, elevation = true, reach = 'line3k', fileLimit = FILE_LIMIT, cells = null, onStatus = null} = {}) {
  const report = {}, e = elevation ? elevationSection(routeFile) : null, tail = e ? [{type: SECTION.ELEV, bytes: e}] : [];
  if (elevation) report.elevationBytes = e ? e.length : 0;
  const make = s => s.length ? embedSections(routeFile, s) : routeFile, over = `file over ${fileLimit.toLocaleString('en-GB')} B`;
  const attempts = wayback && REACH[reach] ? REACH_CHAIN.slice(REACH_CHAIN.indexOf(reach)) : [];
  if (wayback && !attempts.length) report.waybackError = 'unknown reach';
  onStatus?.(0, 'Way-back data from the map cells');
  // A verified smaller corridor can survive a missing outer cell.
  const available = cells && !cells.complete && cells.completeMeters>=1200
    ? {...cells,complete:true,meters:Math.min(cells.meters,cells.completeMeters)} : cells;
  let source, graph;
  for (const candidate of [...attempts, null]) {
    const r = candidate ?? 'line1k', fm = candidate ? REACH[r].air : OFF_FAR_M;
    try {
      // A smaller attempt can reuse the complete larger source and street graph.
      if (!source) source = await waybackSource(routeFile, {reach: r, cells:available});
      const ws = {...source, reach: r, graph, forward};
      if (!cells?.far) throw Error('no far map data');
      const far = farSection(ws, cells.far, undefined, fm);
      if (!far) throw Error('no far map cell');
      const sections = [{type: SECTION.FAR, bytes: far.bytes}, ...tail];
      let w;
      if (candidate) {
        if (routeFile.length + far.bytes.length > fileLimit) throw Error(over);
        ws.context = mapContext(routeFile, far.bytes, ws.route, fm);
        w = await addWayback(routeFile, {source: ws});
        graph = w.graph;
      }
      if (w) sections.unshift({type: SECTION.WAYBACK, bytes: w.wayback});
      const file = make(sections);
      if (file.length > fileLimit && w?.stats.forwardLinks)
        return cc27Sections(routeFile, {wayback, elevation, reach: candidate, fileLimit, cells, onStatus});
      if (file.length > fileLimit) throw Error(over);
      Object.assign(report, {waybackBytes: w?.bytes ?? 0, farBytes: far.bytes.length, farReachM: fm, reach: candidate, stats: w?.stats ?? null,
        farCells: far.cells, farRemovedLines: far.removedLines, farRemovedAreas: far.removedAreas, farReason: null});
      if (w) report.waybackError = null;
      return {file, sections: sections.map(s => s.type), report};
    } catch (err) {
      if (candidate) report.waybackError = err.message;
      report.farReason = err.message;
      if (!available?.complete || !cells.far) break;
    }
  }
  const file = make(tail);
  if (file.length > fileLimit) throw new Error('file too large');
  return {file, sections: tail.map(s => s.type), report};
}

// Compare on demand using the same loaded cells. Keep only the selected binary.
export async function compareSmaller(routeFile, selected, {cells, elevation, forward = false, cancelled = () => false}) {
  const index = REACH_CHAIN.indexOf(selected.report.reach);
  if (index < 0) return [];
  const summary = ({file, report}) => ({reach: report.reach, bytes: file.length, farMeters: report.farReachM ?? 0});
  const rows = [summary(selected)];
  for (const reach of [...REACH_CHAIN.slice(index + 1), null]) {
    if (cancelled()) return [];
    const result = await cc27Sections(routeFile, {cells, elevation, forward, wayback: !!reach, reach: reach ?? 'line1k'});
    if (cancelled()) return [];
    if (result.report.reach === reach || (!reach && !result.report.reach)) rows.push(summary(result));
  }
  return rows;
}
