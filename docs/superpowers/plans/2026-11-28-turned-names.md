# Turned Street Names Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each street name is drawn as one straight line along its street on the CC700 map.

**Architecture:** The generator stores the street direction in style bits 16-31 of each class-12 label entry. The device projects the anchor and anchor + direction, gets the screen vector, and draws the glyphs of the stock label font rotated, pixel by pixel. Old files (bits 16-31 = 0) keep today's upright path.

**Tech Stack:** JS (page generator, node tests), C for ESP32-S3 area 2 (`firmware/`), host C builds (`tools/renderer_host.c`), `tools/cc27_build.py`.

**Spec:** `docs/superpowers/specs/2026-11-28-turned-names-and-build-time-design.md` (Part 1)

## Global Constraints

- Area 2 growth: 150-200 B target. Over 200 B: stop and report; do not cut a function to fit.
- 24 collision boxes; 40 names per block; 120 m gap between different names; 450 m for the same name.
- Flip: dx < 0, or dx = 0 and dy > 0 -> negate the vector (text reads left to right, vertical reads bottom to top).
- Admission: offset non-zero, font pointer non-null, bpp in {1, 2, 4, 8}, projected vector length >= 4 px. Else the upright `tx_halo` path.
- No state between frames. JS `placeLabels` and C `text` change in the same commit (`tools/test_device_parity.mjs`).
- No device command (read, flash, install) without the owner's go. Stop and report instead.
- Commit messages in ASD-STE100. Do not push.

## Review Focus

- A street that runs exactly north-south on a heading-up screen (dx = 0): must read bottom to top. Test in Task 2.
- An old route file (bits 16-31 = 0): must draw upright exactly as today. Test in Task 2 (parity trace unchanged for 0 offset).
- A name near the screen edge after rotation: its rotated box must stay inside the canvas, else skip. Test in Task 2.
- A one-segment street shorter than 20 m: still gets a direction (no 0/0 vector). Test in Task 1.
- Direction bytes for a segment where |dlat| or |dlon| is 0: the larger one is still 100, the other 0. Test in Task 1.

---

### Task 1: Generator — anchor on the longest straight segment, direction bytes, new counts

**Files:**
- Modify: `js/map_labels.js` (candidate anchor at `:83`, spacing at `:90`, cap at `:97`)
- Modify: `js/mapsec.js` (class-12 entry style; find with `grep -n "LABEL" js/mapsec.js`)
- Test: `tools/test_map_labels.mjs`

**Interfaces:**
- Produces: `labelDirection(a, b) -> [dlat, dlon]` in `js/map_labels.js`; a, b are `[lat, lon]`; result: signed ints, max(|dlat|,|dlon|) = 100, units 1e-5 deg before scaling; `[0, 0]` only when a = b.
- Produces: class-12 style = `12 | (lvl bits as today) | ((dlat & 0xff) << 16) | ((dlon & 0xff) << 24)`.

- [ ] **Step 1: Write failing tests** in `tools/test_map_labels.mjs`:
  - `labelDirection([51,7],[51.001,7])` deep-equals `[100, 0]`; `([51,7],[51,7.002])` -> `[0, 100]`; `([51,7],[50.999,6.999])` -> `[-100, -100]`.
  - A candidate street with points `[[51,7],[51,7.0001],[51,7.004],[51.0001,7.0041]]`: anchor = midpoint of the 2nd segment (longest).
  - `labelsForBlock` returns up to 40 (build 50 spaced candidates, expect length 40).
  - Two different names 130 m apart both kept; 110 m apart: one kept.
- [ ] **Step 2: Run** `node tools/test_map_labels.mjs`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement** `labelDirection`, the longest-segment anchor, spacing `230 -> 120`, `.slice(0,12) -> .slice(0,40)`, and the style bits in the class-12 entry.
- [ ] **Step 4: Run** `node tools/test_map_labels.mjs`. Expected: PASS. Do not commit yet (Task 2 changes C in the same commit, rule L7).

### Task 2: Device and host — turned glyph drawer

**Files:**
- Modify: `firmware/mapdraw/map.c:102-127` (`label_state_t` 12 -> 24 boxes, `text`)
- Modify: `tools/renderer_host.c:25-45` (arrays 12 -> 24; host font stub; rotated path calls the same C code)
- Modify: `firmware/common/fw.h` (font glyph function types; host defines)
- Test: `tools/test_device_parity.mjs`, `tools/test_renderer_host.py`

**Interfaces:**
- Consumes: Task 1 style bits 16-31.
- Produces: `static void text(pt_t p, uint32_t i, uint16_t col, label_state_t *state)` (same signature); new `static void tx_turn(int32_t x, int32_t y, int32_t c, int32_t s, uint16_t col, const char *t)` in `map.c`, c and s in 1/256 units.
- Font: LVGL v8 layout assumed: `lv_font_t { bool (*get_glyph_dsc)(const void *font, void *dsc, uint32_t letter, uint32_t next); const uint8_t *(*get_glyph_bitmap)(const void *font, uint32_t letter); ... }`, `lv_font_glyph_dsc_t { uint16_t adv_w, box_w, box_h; int16_t ofs_x, ofs_y; uint8_t bpp; }`. Task 3 confirms it on the unit before any flash.

- [ ] **Step 1: Write failing host tests** in `tools/test_renderer_host.py`, with a host test font of one glyph "L" (box 3x5, 1 bpp):
  - c=256, s=0 at (50,50): set pixels equal the glyph pixels shifted to (50,50).
  - c=0, s=-256 (vector up): the glyph is rotated 90 deg; the pixel set equals the expected list (write it out in the test).
  - Halo: every colour pixel has white at its 4 neighbours unless that neighbour is a colour pixel.
  - Flip: vector (0, +10) draws the same pixels as vector (0, -10).
  - Fallback: entry with style bits 16-31 = 0 gives the same `label_trace` as before this change (record the value first, on the unchanged code).
  - Edge: a rotated box crossing the canvas edge is skipped (no pixels, no box).
- [ ] **Step 2: Run** `python3 tools/test_renderer_host.py` and `node tools/test_device_parity.mjs`. Expected: new cases FAIL, old ones PASS.
- [ ] **Step 3: Implement** in `text`: read dlat/dlon from `e->style >> 16`; project anchor and anchor + (dlat, dlon)·k (k: a step of about 30 m) with the same projection as `draw_names` (`P` or `probe`); length by `rs_isqrt`; flip rule; admission checks; rotated box (screen-aligned bounding box + 3 px) into the 24 boxes; `tx_turn` = two passes over the glyph bitmap (white halo at 4 neighbours, then colour), pixel on if value >= half of the bpp maximum, through the canvas pixel writer the raster module already uses. Pick the sampling step so the 45 deg host image has no holes inside strokes.
- [ ] **Step 4: Run** `node tools/test_map_labels.mjs`, `node tools/test_device_parity.mjs`, `python3 tools/test_renderer_host.py`. Expected: PASS.
- [ ] **Step 5: Bytes.** Run `python3 tools/cc27_build.py` as for image b7daecd5 (see `docs/research/code-room-2026-11-27.md`) before and after. Record area 2 bytes and G4 stack. Over 200 B growth: stop, report the split per part, do not commit.
- [ ] **Step 6: Commit**

```bash
git add js/map_labels.js js/mapsec.js firmware/mapdraw/map.c firmware/common/fw.h tools/renderer_host.c tools/test_*.mjs tools/test_*.py
git commit -m "Map names: turned text along the street, 24 boxes, 40 names per block (area 2 +<N> B)"
```

### Task 3: Unit check (owner go required)

- [ ] **Step 1:** Stop. Report to the owner: area 2 bytes, host results, and this test: hypothesis "the label font at `*(0x3c38a570)` has the LVGL v8 glyph functions and bpp 1/2/4/8"; observation: RAM read of 32 B at the font pointer and 12 B of one glyph descriptor; no write. Then a stationary flash on a north route with the `m` test text, bounded to one session; restoration: write image b7daecd5 back (receipt `.local/cc27-pack/install-area2-20261127T001000Z`).
- [ ] **Step 2:** Only after the go: run the RAM read and the install steps the owner approves.
