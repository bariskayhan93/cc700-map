# Turned street names: byte result (28 Nov 2026)

Result: the turned-name drawer costs 1,072 B of area 2. The target was 150-200 B. The drawer is in the source but is
off on the device (`label_font()` returns 0 in `firmware/mapdraw/map.c`), so the device build grows by +24 B only.

## Measured (tools/cc27_build.py, base `.local/cc25/ota_1_cc25.bin`)

| Build | Area 2 code | Growth vs b7daecd5 |
|---|---:|---:|
| b7daecd5 (on the unit) | 16,908 B | - |
| This commit, device (font off, names upright) | 16,932 B | +24 B |
| This commit, live font (measure only) | 17,980 B | +1,072 B (limit 18,404 B) |
| First version, live font | 18,020 B | +1,112 B |

Split, live font: glyph walk with pixel write 564 B; `text` with turned path, `u8`, `label_add` 852 B; `proj_pt` 60 B;
`draw_names` 124 B. Stack: `cc_iter` 400 B (limit 512), `max_frame` 496, `draw_names` 240.
Measure command: `tools/measure_turned_font.sh` (scratch copy, font pointer forced live; never flash that output).

## Why it is large
The glyph walk runs three passes over the bitmap of each glyph: box size, white halo, colour. Each pass calls the font's
glyph functions and decodes the bpp. Local rewrites (shared box check, halo loop, noinline, int locals) saved 40 B only.

## What this commit holds (works today on the device)
- Generator: anchor on the longest segment, direction bytes in class-12 style bits 16-31, 120 m gap, up to 40 names per
  block, 384 B label cap.
- Device: 24 collision boxes (was 12). Turned path present, inactive.
- Host: test font, `turn_json` case, 41 host tests, parity test 2/2, label tests 16/16.
- Known deviation: black ink is written as RGB565 1, not 0 (the host test reads 0 as "not painted").

## Gaps
- Font layout on the unit (LVGL v8 assumed) is not confirmed.
- No host images at 0/30/45/60/90 deg with a real word (the host font has only "L").
- Names per block on the home route: median 20, max 24. The 25-40 goal needs more candidate kinds (L1).
