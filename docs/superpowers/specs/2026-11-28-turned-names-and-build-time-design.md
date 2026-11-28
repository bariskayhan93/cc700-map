# Design: turned street names (B) and page build time

Date: 28 Nov 2026. Status: owner approved approach B ("yes design b, try under 150-200 B") and the build-time work
("plan recommended improvements for build, do not over-engineer; first map generation: OSM server call and building map").
Evidence: comparison page and reports in the session scratchpad (`labelcmp/`, `rotmine/report.md`, `timing/`).

## Part 1. Turned street names

### Intent
A name lies along its street, in one straight line, so the rider sees which street it names. Owner feedback (26 Nov):
upright names cover 2-3 streets and only about 2 names show.

### Approaches
| | Approach | Trade-off | Result |
|---|---|---|---|
| A | Staircase: upright letters stepped along the street | 40-80 B; hard to read at 30-60 deg | Rejected (comparison page, 45 deg) |
| B | Turned text: whole name rotated to the street direction | Own glyph drawer needed; stock has no rotate (mining) | **Chosen** |

### Goals
- G1 Each street name is one straight line along its street on the screen. Text reads left to right; a vertical name
  reads bottom to top.
- G2 Up to 24 names on the screen (24 collision boxes; was 12).
- G3 Up to 40 names per block from the generator (was 12); 120 m gap between different names (was 230 m); 450 m for the
  same name (unchanged).
- G4 Area 2 code growth: target 150-200 B (area 2 has 1,496 B free). Over 200 B: stop and report before any cut.

### Non-goals
- No curved text. No anti-aliasing beyond what the font gives free. No new font. No POI or water/green name change here
  (separate items).
- L4 (`FW_FONT_UNIT`) is dropped: its line is 18 px, not smaller.

### Data (generator, `js/map_labels.js`)
- Anchor: the middle of the longest straight segment (two consecutive points of the simplified display line) of that
  street within 300 m of the route. Simplified points sit at bends and junctions, so the anchor sits between them.
- Direction: the label entry (class 12) carries the segment direction as two signed bytes in style bits 16-31:
  `dlat`, `dlon` in units of 1e-5 deg (about 1.1 m), scaled so the larger one is 100. No new field, no new entry type.
- Old route files: style bits 16-31 are 0. The device then draws the name upright as today (fallback).

### Device (`firmware/mapdraw/map.c`, `text`)
1. Project the anchor and the anchor plus the offset with the projection the map already uses. The screen vector gives
   cos and sin (fixed point, `rs_isqrt` or an equal existing square root). No sine table, no heading read: the
   projection already holds the map rotation.
2. Flip: if dx < 0, or dx = 0 and dy > 0, negate the vector.
3. Glyphs: the font of the label descriptor (`FW_LABEL_FONT`, 0x3c38a570 + 0), through the font's own glyph functions
   (descriptor, bitmap). Each set pixel (value >= half of the bpp maximum) goes to the rotated screen position. First
   pass white at the 4 neighbours (halo), second pass the label colour. No holes on the host images at 0, 30, 45, 60
   and 90 deg (the builder picks the sampling step).
4. Collision: the screen-aligned box of the rotated text, plus 3 px. 24 boxes. HUD corner rule unchanged.
5. Host build: `host_text` gets the same rotated path, so `tools/test_device_parity.mjs` checks placement and boxes.

### Normal, admission, fallback, restoration
- Normal: entry with a non-zero offset -> turned name.
- Admission: offset non-zero, font pointer non-null, glyph bpp is 1, 2, 4 or 8, projected vector length >= 4 px.
- Fallback: any admission check fails -> the upright `tx_halo` path of today.
- Restoration: checked per label per frame. No state kept between frames.

### Gates
- Host: `tools/test_map_labels.mjs`, `tools/test_device_parity.mjs`, `tools/test_renderer_host.py`; host images at
  5 angles (owner looks at them).
- Bytes: `tools/cc27_build.py` area 2 before and after; G4 stack (label state grows by 96 B).
- Unit, after owner approval: one RAM read of the font struct at the `FW_LABEL_FONT` pointer (glyph function pointers,
  bpp) before the flash; then a stationary test on a north route with `m` test text, and the restore step of
  `cc700-device-state`.

### Left to the builder
Fixed-point width, sampling step, exact byte split. Keep within G4.

## Part 2. Page build time (OSM server calls and map build)

### Intent
A route builds faster on the phone, mainly the first load of new cells (server) and the map build.

### Measured (host, timing study)
- Cells: two Overpass requests per cell (ways, then nodes), one after the other (`js/osm.js:236`, `:253`).
- Way-back and far map queries start only after both route builds (`js/app.js:140`).
- Map build, home route: 8.4 s; `styledEntries` 5.7 s, 101 `make` calls for 14 blocks (`js/mapsec.js:441-483`).
- `prepareDisplayLines` runs again in the handover build (0.3-1.0 s, `js/mapsec.js:419`).
- Gap: no phone timing and no server time.

### Steps (in this order; each is one commit with a before/after number)
- T0 Measure: the page log gets server ms, cache ms, plain build ms, handover build ms, way-back ms
  (`js/app.js:160`, `js/osm.js`). No behaviour change.
- T1 Server: the ways and nodes requests of one cell run together (`Promise.all`). Two requests at a time is the
  Overpass fair-use limit; no more.
- T2 Server: start the way-back and far Overpass queries before the route builds and await them after. Same output.
- T3 Build: keep the prepared display lines of the plain build for the handover build when the frame `F` is the same.
- T4 Build (only if T0-T3 leave the map build as the largest part): the growth loop (`js/mapsec.js:463`) tries the
  largest span first and steps back. Kept only if the 7 north routes give byte-identical files.

### Non-goals
No worker threads, no new cache format, no cell format change, no change to block limits or output bytes.

### Gate
Byte-identical route files on the 7 north routes (SHA-256, bytes 0-3 skipped: timestamp) after each step;
`node` and `python` test suites as today.
