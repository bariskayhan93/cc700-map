# Handoff: next steps after 28 Nov 2026

For the next agent. Do the tasks in order. Each task has a goal, exact steps, a pass check and a stop rule.
Do not skip a check. Do not start the next task before the check of this task passes. When a stop rule fires: stop,
write what you saw, and ask the owner. Do not guess and do not "fix" by removing features.

## 0. Rules (read first, apply always)

1. Read `AGENTS.md`. Write reports and commit messages in ASD-STE100 (short sentences, one claim each).
2. Device commands (flash read, write, install, restore) only after the owner says "go" for that exact command.
   Before each one, write: hypothesis, what you will observe, time limit, restore command.
3. Keep the Mac awake during device writes: `caffeinate -i <command>`.
4. Flash only images built by `tools/cc27_build.py` from a clean tree. `tools/measure_turned_font.sh` is removed (29 Nov: the turned drawer is gone).
5. Do not push. Commit only the files you changed (`git add <file>`, never `git add -A`).
   Do not commit `esp32-s3_technical_reference_manual_en.md`.
6. Area 2 limit: 18,404 B. Report the area 2 number of every image you build.
7. One task = one commit. Message ends with `Co-Authored-By: <your model name>`.

## Unit state on 29 Nov at 17:47 UTC: the POI symbol image

The unit runs the POI symbol image from `ota_1`: SHA-256
`0dfde64bbc4f4ef0773bfae0ee1501a1fe0d3de7beca8c0114bb1f2a7086c875` (build mark cc27-9641de4, clean tree). Area 2 uses
17,432 B of 18,404 B (`max_frame` 496 unchanged). The image paints a small S, + or W for shop, church and drinking water
after the names, and fills lakes above green areas. Flash readback passed; the 30 s capture shows a boot from
`0x440000` without a crash. Receipt: `.local/cc27-pack/install-symbols-20261129T174511Z/`.

The three north test routes were rebuilt by the page with symbol records (12 / 20 / 65, all icon-only): N2c
`fe5abb0b...`, N3 `93982961...`, N4 `3743d74f...`, same byte sizes and the same native records as the files they
replace. 431 blocks verified; boot clean; the owner's route untouched. Receipt:
`.local/cc27-pack/storage-symbol-routes-20261129T174739Z/`.

Restore the image to the name build `ab2a4578` with `run_cc27.py restore-symbols --apply` (unit must hold the symbol
image). Restore the routes from `.local/cc56-symbols/restore` (the name build files). Get the owner's go before either.

Not verified on the unit: that the symbols are painted and readable at a stationary point. N5 and the owner's route
still carry no symbol records (older page builds).

## Unit test on 29 Nov at 04:09 UTC (replaced by the section above)

The unit then ran the name image from `ota_1`. Its SHA-256 is
`ab2a4578791a57e0d89755f034cda657375546acbec1c712f9c01b735e26c6fb` (build mark cc27-927574c). Area 2 uses 17,036 B.
Flash readback passed. The 30 s serial capture shows one commanded reset and a boot from `0x440000`.
The capture contains no crash or serial read error. The map with the new names still needs a stationary check.
Receipt: `.local/cc27-pack/install-names-20261129T040902Z/`.

The three north routes were replaced on 29 Nov at 04:12 UTC with the name build (water, green, POI names with kind
bits): N2c `73bb0909...`, N3 `85de2157...`, N4 `cd789077...`. They replace the 0c94bd37-era files `b1393d3a...`,
`78693df8...`, `e908e707...`. Write verified block by block; boot clean. 5 routes on the unit, the owner's route
untouched. Receipt: `.local/cc27-pack/storage-labels-routes-20261129T041056Z/`.

Restore the firmware image `0c94bd37` with
`caffeinate -i .local/mining-venv/bin/python -I -B .local/wayback/device/run_cc27.py restore-labels --apply`
(unit must hold NAMES ab2a4578). Get the owner's go before the restore.
Restore the routes from `.local/cc55-names/restore` (the 0c94bd37-era files; same pattern as `apply.py` there).

## State at handoff before the test

- Unit: ota_1 = image b7daecd5 (area 2 16,908 B). Restore image of that unit state: `run_cc27.py restore-zoom` writes
  zoom image 2d03d449. Receipt: `.local/cc27-pack/install-area2-20261127T001000Z`.
- Device script: `.local/wayback/device/run_cc27.py <step>` (dry run) and `... <step> --apply` (real). Steps and their
  pre-checks are in the `steps` table near line 600 and the text table near line 530. `install-area2` is the pattern to
  copy: it checks the old SHA on the unit, writes, verifies, boots.
- main: pushed (name feature 927574c, unit state f70de17, 29 Nov).
- Results: `docs/research/build-time-2026-11-28.md`, `docs/research/turned-names-bytes-2026-11-28.md`.

## Task 1. Flash the label commit (24 boxes, more names) to the unit

Goal: the unit shows up to 24 upright names; no crash.
1. `python3 -I -B tools/cc27_build.py --base .local/cc25/ota_1_cc25.bin --output .local/cc52-labels`.
   Check: area 2 = 16,932 B (+-8). Else stop.
2. Run the tests. All must pass:
   - `CC700_PATCH_SRC=$PWD/firmware/mapdraw/map.c python3 tools/test_renderer_host.py` (41)
   - `node tools/test_device_parity.mjs` (2), `node tools/test_map_labels.mjs` (16)
3. In `run_cc27.py` add `LABELS = .../cc52-labels/ota_1_cc27.bin`, its SHA, step `install-labels` (unit must hold
   b7daecd5, the `AREA2` constant) and step `restore-area2` (unit must hold LABELS; write AREA2 back). Copy the
   `install-area2` / `restore-zoom` lines. Run `python3 run_cc27.py --self-test`. Must pass.
4. Dry run `install-labels`. Show the owner the output. Wait for "go".
5. After go: `caffeinate -i python3 run_cc27.py install-labels --apply`. Check: phase verified, boot clean, no crash in
   30 s. Then the route files: build the 4 north routes on the page (new generator) and send them as before
   (`storage-names` pattern). Ask the owner for a stationary look at route N2 400 m.
6. Restore on any crash or wrong map: `caffeinate -i python3 run_cc27.py restore-area2 --apply`.
7. Update memory/notes: unit state = LABELS image SHA, restore = `restore-area2`.

## Task 2. Check the label font layout offline (no device)

Goal: know if the font at `*(0x3c38a570)` has the LVGL v8 layout, without a RAM read. 0x3c... is DROM: the data is in
the flash image file.
1. Parse the segments of `.local/cc51-area2/ota_1_cc27.bin` (ESP32 image header: 24 B, then per segment 4 B load addr +
   4 B length). Find the segment that holds 0x3c38a570. Read the 4 B pointer there. Map that pointer the same way.
2. At the font struct, print 40 B. LVGL v8 `lv_font_t`: get_glyph_dsc fn ptr (0x42... or 0x40...), get_glyph_bitmap fn
   ptr, line_height (int16 at +8, expected 10-24), base_line (+10), subpx (+12), then a `dsc` pointer.
3. Follow `dsc` (`lv_font_fmt_txt_dsc_t`): glyph_bitmap ptr, glyph_dsc ptr, cmaps, kern, bpp field (expect 1, 2, 4 or 8),
   bitmap_format (expect 0 = plain).
4. Write the values in `docs/research/label-font-layout-2026-11-xx.md`. Pass: both fn ptrs in code range, bpp in
   {1,2,4,8}, format 0. Else stop: turned names stay off.

## Task 3. (closed 28 Nov) The owner's direction replaces it
Names stay upright in the stock 12 px font with exact widths, and the names of POIs, green areas and water come too
(owner: "go everything. POI, green, water names too"; area 2 to stay at or below 17,200 B). Done: area 2 = 17,036 B,
kind bits 12-14 with colours, cell version 10 (area names), node version 3 (more POI types), name order, area anchors.
Report: `docs/research/label-font-layout-2026-11-28.md`. A cheaper turned drawer is not needed; section 7 of the
report has the notes for anyone who revives turned names.

## Task 3-old. Research: a cheaper turned drawer (target <= 400 B, no device)

Goal: turned names under 400 B, or a proof that it cannot be done. Measure with `tools/measure_turned_font.sh`
(output `$S/cc27_live/manifest.json`, read the area 2 code size).
Ideas, measure each one alone, keep only the ones that save bytes:
- a. If Task 2 shows bitmap_format 0 and known bpp: read the bitmap directly from `dsc` (skip the font function calls).
- b. One pass: draw the halo and the colour in the same walk (halo pixels white only where the canvas pixel is not
  already the label colour). This removes one of the three walks.
- c. Box from adv_w sum x line_height (no box pass). Note: changes the collision box; the parity test must then change
  in JS `placeLabels` too, in the same commit.
- d. Draw the text upright into a small RAM buffer once (stock `tx_halo` path into an off-screen canvas), then copy the
  buffer rotated. Check if the stock draw can target another canvas. This can remove the own glyph walk completely.
- e. No halo for turned names (owner decision; ask first).
Report: a table idea / bytes / behaviour change. Stop at the report; the owner decides.

## Task 4. More names per block (L1, generator only; partly done 28 Nov)

Goal: 25-40 names per block on the home route. Today: median 20, max 24.
Add candidates in `js/osm.js` `prepareLabelCandidates`: path/track/cycleway names (classes 8, 10), water and green
names (placed inside the area, 20 m from the edge). Priority: route streets, water, green, other streets, paths.
Check: `node tools/test_map_labels.mjs` passes; count per block on the 7 north routes with `tools/build_hash.mjs`
(print label counts); label bytes stay <= 384 B per block (`js/map_budget.js:8`). Report the counts table.

## Task 5. Build time T4 (only if the owner says go)

Goal: faster map build. The growth loop in `js/mapsec.js:463` tries the largest span first, then steps back.
Pass: `node tools/build_hash.mjs | diff - .local/build_hash_base.txt` gives no output (byte-identical), and the time of
the home route is lower. Else revert.

## Open items (not planned yet, owner decides order)
Dark grey past route (`#4a4f57`, hook `wb_rt`, estimate 150-250 B); POI icons (60-100 B, the POI names exist since
28 Nov); elevation bar optimise only (`firmware/elev/elev.c`, output byte-identical); B2 byte work on outer roads and
areas; 70 km route measurement; ride test. Details: `docs/superpowers/specs/2026-11-28-labels-route-elevation-decisions.md`.
The unit state after the name image is flashed goes in the section at the top (record it in its own commit).

## Known test failures before this work (not caused by it)
`tools/test_route_historical.mjs` (2 cases), `tools/edge_test.mjs` (undefined path), `tools/test_route.mjs` (TypeError,
not checked on an older commit), `tools/test_preview_layout.mjs` (needs CC700_BROWSER).
