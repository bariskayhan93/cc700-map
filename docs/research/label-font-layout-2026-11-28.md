# Street names: smaller upright font instead of turned names (28 Nov 2026)

Owner's direction (28 Nov): the goal of a name is to show where the street is; big text hides the street. With a
smaller font the names stay upright and nothing is spent on rotation. Later on 28 Nov the owner widened the task:
the names of POIs, green areas and water come too, and the area 2 code stays at or below 17,200 B.

Result, measured on the flash image only (no device):
- The stock firmware has a 12 px text font. On the 93 real labels of the three north test routes a name is 35%
  narrower and 12.5% lower than today, so the rectangle it covers shrinks by about 43%.
- Rotation costs nothing to drop: the dormant turned drawer is already removed by the compiler (identical image with
  the source deleted). Switched on it would cost +1,048 B.
- A defect of today's names came out of the measurement: the collision box is narrower than the drawn text for 66 of
  the 93 labels (6 px on average, up to 29 px). Names can overlap or run off the canvas edge. The exact width fixes it.

Implemented state (28 Nov late, one build): area 2 = 17,036 B of the 18,404 B limit (164 B under the owner's 17,200 B),
`max_frame` 496 unchanged, IROM tail 3,224 B used / 1,980 B free. The names draw in the stock 12 px font with exact
widths, upright. Style bits 12-14 of a label entry carry the kind (water, green, POI); the unit colours a name by its
kind. The page sends the names of green and water areas, of named water lines and of more POI types.

Handoff tasks: Task 2 (font layout) passes. Task 3 (cheaper turned drawer) is not needed with this direction.

## 1. Font layout (handoff Task 2): confirmed from the stock code and the image

Read from `.local/cc52-labels/ota_1_cc27.bin` (the image on the unit, sha 0c94bd37) and the stock functions:

| Struct | Fields |
|---|---|
| `lv_font_t` | +0 get_glyph_dsc, +4 get_glyph_bitmap, +8 line_height u16, +10 base_line u16, +16 dsc pointer |
| dsc | +0 glyph_bitmap, +4 glyph records (16 B each), +8 cmaps (24 B each), +12 kern_dsc, +16 kern_scale u16, +18 bit field: cmap number 9 bits, bpp 4 bits, kern classes 1 bit, bitmap format 2 bits |
| glyph record | +0 bitmap index u32, +4 advance (1/16 px), +8 box_w u16, +10 box_h u16, +12 ofs_x i16, +14 ofs_y i16 |
| cmap | +0 range_start u32, +4 range_length u16, +8 glyph_id_start u32, +12 unicode_list, +16 offset list, +20 list_length u16, +22 type u8 (2 = consecutive glyph ids, the ASCII table of every text font) |

Stock functions: 0x4201b64c (label descriptor init: default font 0x3c1e6f98), 0x42020cd0 (get_glyph_dsc: writes
`adv_w` in whole pixels), 0x42020c7c (get_glyph_bitmap: `glyph_bitmap + record index`), 0x42020bac (glyph id).
Correction to the handoff: the label descriptor 0x3c38a570 is PSRAM run-time state, not DROM. Its default font is a
literal of the stock code, so the image file is enough.

Pass criteria: both function pointers in code range, bpp in {1, 2, 4, 8}, format 0. All 18 `lv_font_t` of the image
pass. Every stock font is plain (bitmap format 0: bits from the top of each byte, rows not padded); none is compressed.
An earlier inventory of mine called five of them compressed: it read the format at bits 18-19 instead of 30-31.

## 2. Text fonts of the stock firmware

| Address | Line | Base | bpp | Cap height | Width on the 93 real labels | Stock name (probable) |
|---|---:|---:|---:|---:|---:|---|
| 0x3c2fb97c | 14 | 3 | 2 | 8 px | 5.11 px per character | 12 px normal |
| 0x3c1e6f98 | 16 | 3 | 4 | 10 px | 7.81 px per character | default label font: today's name font (ASCII only, kerned) |
| 0x3c308410 | 16 | 3 | 2 | 9 px | 6.21 px per character | 14 px medium (condensed) |
| 0x3c29188c | 18 | 4 | 2 | - | - | 16 px (remaining-km unit) |
| 0x3c2a54d8 | 20 | 4 | 2 | - | - | 18 px (remaining-km number) |
| 0x3c34f32c | 22 | 4 | 4 | - | - | other family, ASCII |
| 0x3c2bd2f4 | 23 | 5 | 2 | - | - | - |

The names come from the stock strings `/littlefs/FONT/SHS_N_10`, `SHS_N_12`, `SHS_M_14`, `SHS_M_16`, `SHS_M_18` next to
the font pointers, and from the glyph proportions. No `/FONT` directory exists on the unit's storage, so the built-in
fonts are the only ones. There is no 10 px font in the image: 12 px is the smallest, and it is smaller than the 10%
asked for. Sizes come in steps; exactly 10% would need an own font in the image (about 1.3 KB of data for ASCII), not
worth it.

## 3. Bytes (tools/cc27_build.py, scratch copies, nothing flashed)

| Build | Area 2 code | Free of 18,404 B |
|---|---:|---:|
| Installed image 0c94bd37: upright, 16 px, turned drawer dormant | 16,932 B | 1,472 B |
| Turned drawer switched on (measured on 28 Nov with the former measure script, since removed) | 17,980 B | 424 B |
| 12 px font, exact box (sum of the glyph advances) | 17,000 B | 1,404 B |
| Implemented build: 12 px exact box + the kind colours (name_rgb) | 17,036 B | 1,368 B (164 B under the 17,200 B the owner set) |
| Turned drawer deleted from the source, both fonts | the same images (same sha) | - |

The way-back line already switches the stock label font this way (`FW_LABEL_FONT`, `firmware/common/fw.h`), with two
other stock fonts. The names set the same pointer around `tx_halo` and restore it after. The address of the name font
lives in `fw.h` (`FW_NAME_FONT`), as the address rule (G8) requires.

Two build rules came up while adding the kind colours: a `switch` over the kind compiles to a jump table, and a chain
of comparisons to a lookup table - both land in a read-only data section, and the linker script of area 2 refuses any
data there ("no writable globals or instruction-bus byte data"). The kinds are three style flag bits instead, so the
colour choice is plain bit tests.

## 3a. The kinds (28 Nov late)

Bits 12-14 of the style of a label entry: `F_WATER 0x1000`, `F_GREEN 0x2000`, `F_POI 0x4000` (fw.h holds the addresses,
map.c holds the bit tests in `name_rgb`). Colours: water 0x1f6fd0, green 0x2a8f2a, POI 0xa52a2a, street black
(OPS[23]). `js/map_labels.js` holds the same values (`NAME_KIND`, `NAME_COLOUR`); `tools/test_map_labels.mjs` compares
them with the firmware text.

The page side:
- Map cells are version 10 now: green and water areas and water lines carry their OSM name (`js/osm.js buildCell`).
- Node cells are version 3: the three landmark types of cc27 plus the conveniences of a ride (pharmacy, bakery, bike
  shop, repair station, WC, ATM, station, viewpoint, fuel, hospital), `POIS` in `js/osm.js`. A landmark shows its OSM
  name (else the type word); a convenience shows the type word (`SUPPLY_TEXT`).
- The name order of a block (first wins; 40 names, 384 B): streets the route uses or crosses, water (areas then
  rivers), landmarks, green areas, other streets by class and length, conveniences, paths and cycleways.
- Area names sit inside the area, at least 20 m from its edge, out of holes, with 60 m of room where the area allows
  it, within 300 m of the route (`areaPosition`). Streets need a straight stretch; water lines and paths may bend.
- The preview colours a name by its kind; the checkbox now reads "Namen (Straßen, Gewässer, Parks, POI)".

## 4. What the smaller font changes on the map

Simulation with the placement rules of `text()` in `firmware/mapdraw/map.c`, the labels of N2c, N3 and N4 (93 label
positions), rider on a 40 m grid, 4 headings, zoom 15 and 16: 128,184 frames.

| | Today | 12 px font, exact box |
|---|---:|---:|
| Names per frame | 1.24 | 1.64 |
| Canvas covered, average | 4.42% | 3.86% |
| Busiest frame, per route | 21.8 / 28.4 / 27.6% | 17.6 / 21.1 / 21.8% |
| Box too narrow for the drawn text | 66 of 93 labels, worst 29 px | 0 |

With a fixed 5 px box the 12 px font would be too narrow for 27 of 93 (worst 10 px), so the exact width is part of
the change, not an option. The stock function returns whole pixels per glyph, and this font has no kerning, so the
sum of the record advances is exactly the width the stock renderer draws.

True-scale previews (stock glyph bitmaps, real map geometry, the halo of `tx_halo`): `.local/turned-names/`
`font-sizes.png` (the fonts side by side), `preview-N2c-z15.png`, `preview-N2c-z16.png` (today left, 12 px right,
1:1 above and 3x below). They contain street names: local only, not for git. In both preview frames today's build
cuts names at the right canvas edge (the box passed the edge check, the text did not fit); with exact widths they
fit, and one more name is drawn.

## 5. Recommendation (carried out on 28 Nov)

1. Names stay upright. Drop turned names. The direction bytes stay in the route files (unread); the page needs no
   change for that, the three test routes and the owner's route stay as they are.
2. Names in the stock 12 px font with exact widths: implemented, with the kind colours and the page names above.
3. If 12 px is too small on the unit: the 14 px medium font (0x3c308410, same line height as today, 21% narrower)
   is the same change with another address and the line constants.

## 6. What the change touches (state: implemented, host-tested; device check follows)

- `firmware/mapdraw/map.c`: `text()` counts the width from the glyph records of the font (16 B records, ASCII
  32..126, 6 px for other characters), line height 14, `FW_LABEL_FONT` set before `tx_halo` and restored after.
  The turned code (`label_font`, `glyphs`, `turned`, `u8`, `put`) is deleted; `proj_pt` stays for the anchors.
  `draw_names` colours a name by its kind (`name_rgb`).
- `firmware/common/fw.h`: `FW_NAME_FONT` (the address, G8 rule); the `lv_font_t` types are gone (nothing reads them).
- `tools/renderer_host.c`: `host_name_adv` with the 95 widths, `host_text` checks the font, the turned cases are gone.
- `tools/font_widths.py` prints the name font widths as one hex digit each; `tools/test_font_widths.py` compares the
  tables of `js/map_labels.js` and `tools/renderer_host.c` with the base image.
- `js/map_labels.js`: the exact width, the kinds, the colours, the order, `areaPosition`; `js/mapsec.js` writes the
  kind bits into the label entries and passes the named areas and water lines; `js/osm.js` carries the names (cell
  version 10, node version 3) and a fourth data server; `js/preview.js` colours by kind; `sw.js` v25.
- Expected and measured: 17,036 B, `max_frame` 496 unchanged.

Device check, once the owner says go (rules of the handoff):
- Hypothesis: the stock renderer draws the names in the 12 px font; they are readable, cover less of the map, and
  water, green and POI names come in their own colours.
- Observe: stationary on N2 400 m (zoom 15) and on N3: names upright, 14 px line, none cut at an edge, none on top
  of each other, way-back line and test rows in their usual fonts.
- Limit: 10 minutes, then stop.
- Restore: area 2 restore to 0c94bd37, the image now on the unit.

## 6a. Later images (29 Nov)

The 12 px names and the kind colours are in every image since. On top of them came lake fills above green areas, names
at a clipped canvas side, and POI symbols: a class 12 entry with the POI flag and a subtype in bits 16-17 (1 shop, 2
church, 3 drinking water) paints an S, + or W after the names; a zero-pair entry paints the icon alone and a proper
name is tried to its right, then its left. The area 2 size of the symbol image (cc27-9641de4) is 17,432 B.

## 7. For anyone who revives turned names

- The `lv_font_t` types and the `FW_ADV_PX` macro are gone from `firmware/common/fw.h` (28 Nov); a turned drawer would
  bring them back. The advance of the stock glyph function is already in whole pixels, so a drawer that shifts it by 4
  again squeezes every glyph: read the advances from the records, as `text()` does now.
- Reading the bitmaps directly is possible: every stock font is plain.

## 8. Limits of this research

- Nothing was run on the device. Legibility of 12 px text on the unit's screen is not verified; the stock UI uses this
  size, and the 1:1 preview reads, but the owner has to look at the unit.
- The preview is a simulation: glyph bitmaps and map geometry are real; line joins, dashes, anti-aliasing and the
  stock opacity are approximated.
- Today's font is kerned; its "true width" in the table ignores kerning, so today's error figures are approximate.
  The 12 px font has no kerning, so its figures are exact.
- The frame simulation draws the labels of one block per frame, north-up and 3 more headings, zoom 15 and 16 only.

Local scripts (not in git): `.local/turned-names/` `fonts.py`, `render_fonts.py`, `font_xrefs.py`, `coverage.mjs`,
`frame.mjs`, `preview.py`, `variants/make.py` (variant sources), `measure.sh` (byte counts).
