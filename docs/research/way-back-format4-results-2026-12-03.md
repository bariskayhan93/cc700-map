# Way back format 4: deliverable 1 results (3 Dec)

Design: `docs/current/way-back-format4-design-2026-12-03.md`. Marks: MEASURED (host run), ESTIMATE (not measured).
No device was used. No image was flashed. No firmware image file was built (the stock image is not on this machine).

## Answer

- Format 4 is built: the page encoder and decoder (`js/wayback_format.js`) and the unit reader
  (`firmware/wayback/wayback.c`). The page still sends version 3 (`WAYBACK_FORMAT = 3` in `js/wayback.js`).
- All host acceptance checks of design section 8 pass. One check has a qualification: the line points are the same as
  version 3 except at ties, where the pick depends on the visit order (check 1).
- The way-back section is 36 to 38 % smaller (MEASURED). Reads per off-route frame are lower than version 3 (MEASURED).
- The unit reader fits: area 2 links to 18,052 of 18,404 B, 352 B free (MEASURED). Keeping the version 3 reader as
  well does not fit (section 4).
- Remaining: the firmware image and one stationary off-route check per reach on the unit (section 7).

## 1. Acceptance (design section 8)

| Check | Result | Mark |
|---|---|---|
| 1. Format 4 core against version 3 core | Same state and reason at every point. Same candidate set at every point (37,000 points on 8 files). Line and distance the same at 96.7 to 99.0 % of the points; the rest are order ties (below) | MEASURED |
| 2. Section smaller than version 3 | 50 km: -36.0 to -37.0 %. 114 km: -36.0 to -37.1 % (1, 2, 3 km) | MEASURED |
| 3. 244 km and 263 km files build and read | Yes: 248 x 8.5 km and 11.3 x 264.5 km. Version 3 refuses both (`x`, `y`) | MEASURED |
| 4. Reads per off-route frame, page cache, cold and warm | Cold p50 10 to 14 against 17 to 23; warm p50 0 against 0, maximum 8 to 14 against 18 to 25 | MEASURED |
| 5. Decode time and cells per frame | Host 4.7 us per body (with the stdio read). 8 to 10 body decodes per frame (p50), at most 21 | MEASURED |
| 6. Code size, linked, `-DCC26_AREA2` | 18,052 of 18,404 B (352 B free) with the version 3 reader removed | MEASURED |
| 7. Stack, 512 B frame rule | Largest new frame 160 B (`wb_scan`). Deepest path 1,440 of 3,968 B (review gate G4) | MEASURED |

Order ties (check 1). The two cores visit the same pieces in another order: version 3 visits 3 x 3 cells of 128 m in
model order, format 4 visits 1 to 4 cells of 256 m in chain order. The pick rule is order dependent in two cases:

- Without `WB_TIE` (host build): two pieces with the same squared distance; the first one wins. The distance is then the
  same. Most of these are a shared node: one line has the node two times (`dupVertex` below).
- With `WB_TIE` (unit build): two pieces within 2 m and the same ride; the rule keeps the first one. The ride distance
  can differ (example: 92.0 m against 95.1 m). Both pieces are valid under the rule.

No difference came from a different candidate set (`otherWithDifferentSet` = 0 on every file).

| Model (reach) | Bytes v3 | Bytes v4 | Host: exact / dup / other | Unit build: exact / dup / other |
|---|---:|---:|---|---|
| small loop 57 km, 1 km | 446,328 | 274,997 | 4,528 / 46 / 26 | 4,446 / 68 / 86 |
| small loop 57 km, 2 km | 806,504 | 503,332 | 4,556 / 16 / 28 | 4,515 / 21 / 64 |
| small loop 57 km, 3 km | 1,094,536 | 683,984 | 4,523 / 19 / 58 | 4,473 / 25 / 102 |
| loop 114 km, 1 km | 706,180 | 437,128 | 4,554 / 28 / 18 | 4,524 / 36 / 40 |
| loop 114 km, 2 km | 1,258,916 | 784,824 | 4,533 / 24 / 43 | 4,488 / 29 / 83 |
| loop 114 km, 3 km | 1,783,452 | 1,115,197 | 4,554 / 12 / 34 | 4,511 / 12 / 77 |
| ew 38 km, 3 km | 909,596 | 568,641 | 4,534 / 13 / 53 | 4,471 / 26 / 103 |
| ns 33 km, 3 km | 692,544 | 434,603 | 4,528 / 18 / 54 | 4,456 / 29 / 115 |

4,600 points per file: 4,000 near random stored nodes (offsets up to about 20 m) and 600 on 256 m cell borders and
corners. These model files use a test grey flag; the bytes with the real grey flags are in section 2.

The middle-latitude frame (the file that the page will send) against version 3: the same state at 99.3 to 99.8 % of
the points; distance difference p50 0 m, p95 2.6 to 3.7 m. The rest are pieces near the 15 m limit or ties.

## 2. Bytes (real routes, real grey flags)

`REGION=<Duesseldorf extract>.osm.pbf node tools/section_bytes.mjs l50.route.json loop.route.json` (route files of the long-routes study, scratch).
Sum = route + way back + far map (no chart, no trailer).

| Route, reach | Way back v3 | Way back v4 | Change | Sum v3 | Sum v4 |
|---|---:|---:|---:|---:|---:|
| 50 km, 1 km | 310,864 | 195,835 | -37.0 % | 914,021 | 798,992 |
| 50 km, 2 km | 587,380 | 375,163 | -36.1 % | 1,453,905 | 1,241,688 |
| 50 km, 3 km | 832,664 | 533,123 | -36.0 % | 1,953,199 | 1,653,658 |
| 114 km, 1 km | 603,692 | 379,826 | -37.1 % | 1,824,352 | 1,600,486 |
| 114 km, 2 km | 1,056,996 | 673,387 | -36.3 % | 2,721,112 | 2,337,503 |
| 114 km, 3 km | 1,488,684 | 952,219 | -36.0 % | 3,575,364 | 3,038,899 |

Largest cell body: 1,832 B (loop, 3 km, test grey flag), under the 2,048 B limit. The long synthetic files are
3,906,286 and 3,997,016 B for the way back alone: at 3 km such a route goes over the 4,000,000 B file limit, so the page
steps down the reach (ESTIMATE from the bytes; not run through the page).

## 3. Layout decisions made in the build (changes against design section 3)

| Design | As built | Why |
|---|---|---|
| Absolute distance in 2 m steps, own varint | Zigzag delta from the previous node of the body, in the head varint (bits 3 and up) | The unit decodes the whole body, so the value is absolute after the decode; no walk. 38 % smaller instead of 27 % (MEASURED, small loop 1 km) |
| Next index: global index | Reference `local * 9 + neighbour` (3 x 3 cells) | A piece is at most 1,700 units, so the next node is in the same or a neighbour cell. No global search on the unit; fewer bytes. The piece id stays global (`first + local`) |
| Reserved head bits | None | The distance uses them. Deliverable 2 can use the header flags (the reader refuses flags it does not know) |
| No check | One check byte per body over the body, the cell key and the 64 header bytes | A bit flip in a body or in the header gives no line or a prefix of the good line, never another point (MEASURED, below) |
| Extras: global index of end b | Reference as for next; end a and the flags in one varint; a first global extra index per cell | Same reason as the next reference |
| Decoded-cell cache 4 to 8 cells | 4 slots of 4,128 B and one 2,048 B body buffer: `WB_WORK_BYTES` 18,564 B PSRAM for each frame | 2 to 16 slots give the same decodes per frame (114 km, 3 km: mean 10.85 against 10.83); the frame needs many different cells, not the same cells again |
| Node order | Chain order: a node is followed by its next node where possible | The other order (a node after its next) gave the version 3 order at shared nodes more often (98.2 % exact against 96.7 %) but 4 % more bytes |

Contract (design section 5) as built: normal behaviour and the match are unchanged. Admission: magic, version 4,
flags 0, route identity, scales, sizes, counts, sentinel; each body on its read: size, check byte, ranges, cut body,
bytes after the last entry. Unavailable state: a read or decode failure gives `WB_READ`; a failed work allocation
gives code 11; both show the stock red line. Restoration: unchanged (the reader writes nothing).

Damaged data (MEASURED, `tools/test_fuzz_readers.mjs`, grid fixture): 20,000 single bit flips in the bodies: 0 lines
with another point; 35,878 frames got a prefix of the good line (the walk stops at the damaged cell, as a failed read in
version 3). A scratch variant of `tools/fuzz_readers.c` with the flips in one part: 5,000 flips in the header gave 0
wrong lines. Gap: 5,000 single bit flips in the directory gave 1,083
frames with another line. A damaged key can hide its cell; the frame then takes another stored piece within 15 m (stored
nodes, tree distance). Version 3 has the same gap in its cell table. A directory check needs the whole directory in
each frame (60 KB at 114 km): not done.

## 4. Code size and the version 3 reader

Area 2 link (the link step of `tools/cc27_build.py`: LTO, `-DCC26_AREA2`, gc-sections; scratch script, the stock image
is not needed for this step):

| Build | Area 2 code | Free of 18,404 B |
|---|---:|---:|
| Version 3 reader (HEAD before this work) | 17,448 B | 956 B |
| Format 4 reader only | 18,052 B | 352 B |

The free room was 956 B before this work, not 1,496 B (the 27 Nov value; later changes used 540 B). The version 3
reader parts are about 1,450 B linked (`wb_scan` 960, `wb_mount` 357, `node_parse` 84, `load_node` 48). Both readers
need more than 19,000 B (ESTIMATE from these sizes): over the limit. Decision: the unit image reads format 4 only. Old route files then show the stock
red line (owner decision in design section 6). `tools/wayback_size.py` (object, no LTO): 3,276 B against 2,640 B.

Stack (MEASURED, `.su` of the link and review gate G4): `wb_scan` 160 B (version 3: 496 B), `wb_cell` 112 B, `wb_mount`
96 B, `wbd_core` 240 B. Deepest path 1,440 B of 3,968 B (27 Nov: 1,888 B).

## 5. Reads, cells and decode time

`node tools/wayback_v4_equality.mjs <model.json>`: the unit build (`WB_TICK_ONLY`, `WB_TIE`, `WB_BONUS`), reads through
`wb_cache.c` (48 pages of 1 KB) with a fresh mount per frame, as the unit. Cold: an empty cache each frame (1,000 random
points, about 830 off-route frames). Warm: 40 rides of 100 points along next links. Values: p50, p95, max file reads.

| Model | Cold v3 | Cold v4 | Warm v3 | Warm v4 | v4 decodes per frame (cold) |
|---|---|---|---|---|---|
| small 1 km | 17, 21, 25 | 10, 13, 15 | 0, 0, 18 | 0, 0, 8 | 9, 13, 18 |
| loop 3 km | 21, 27, 32 | 14, 18, 23 | 0, 1, 25 | 0, 0, 14 | 10, 14, 18 |
| ew 3 km | 23, 28, 33 | 14, 18, 24 | 0, 2, 25 | 0, 1, 14 | 10, 15, 21 |

Reader calls through the cache (memory copies) are higher: p50 135 to 172 against 101 to 116. A decode counts each body
read, also for the 32-point walk. Decode time: `wayback_host --bench` (gcc -O2, x86-64) 4,711 ns per body including
the stdio read, 7,559 bodies of the 114 km 3 km file. Unit decode time: NOT MEASURED. ESTIMATE: 20 to 50 times the host
time, about 1 to 5 ms per frame for 10 bodies, against the 300 ms frame limit (`WBD_TIME_US`).

## 6. Tests

New: `tools/test_wayback_format4.mjs` (7), `tools/test_wayback_v4_core.mjs` (7: the fixture lines, the thinned and the
middle-latitude files, cell borders and corners, a 1,928 B body, a route-only cell, a model without extras, damaged
bodies, refusals, the self test, 244 km and 263 km synthetic files). Changed for format 4: `tools/test_wayback_device.mjs`
(+ code 11 test), `tools/test_fuzz_readers.mjs` (+ bit flip check). The version 3 tests run on the frozen core
(`tools/wayback_v3`). All are in `tools/validate_local.py`.

Commands (all with `env -u LD_PRELOAD`):

- `node --test tools/test_wayback_*.mjs tools/test_fuzz_readers.mjs tools/test_wb_cache.mjs tools/test_far_unit.mjs`: 142 pass, 2 skipped.
- `python3 -I -m unittest discover -s tools -p "test_*.py"`: 238 run; 2 errors (`test_font_widths`, `test_patch_loader`) are the same without this work (missing private inputs).
- `python3 -I tools/review_gate.py --since 269dc6f`: G2, G3, G4, G5 pass; G1 fails on a tracked binary that is older than this work; G8 needs `.local/cc26-pack`.
- `node tools/wayback_v4_equality.mjs out/<model>.model.json` and `--long out/ew.line3k.model.json 7 east`, `--long out/ns.line3k.model.json 9 north` (model dumps of the long-routes study, scratch).

## 7. Remaining

- Firmware image: `tools/cc27_build.py` needs `.local/re-20261120/flash/ota_0_stock.bin`, which is not on this
  machine. Build it there; the receipt must show `code_bytes` 18,052 (or the value of that tree) and the frame check.
- Unit, after the image: one stationary off-route check per reach (line, distance, test text `w` and reads). Normal boot
  is not acceptance. Then set `WAYBACK_FORMAT = 4` in `js/wayback.js` and resend the routes.
- Rural routes, phone build time and memory: not measured. Decode time on the unit: not measured.
- The directory has no check (section 3).
