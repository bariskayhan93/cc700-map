# Handover: way back format 4, image build and unit test (3 Dec)

For the next session on the machine that has the stock image. Read this file, `AGENTS.md`,
`docs/current/way-back-format4-design-2026-12-03.md` and `docs/research/way-back-format4-results-2026-12-03.md`.

## State at `c34d774` (pushed)

- Page: format 4 encoder and decoder are in `js/wayback_format.js`. The page still sends version 3:
  `WAYBACK_FORMAT = 3` in `js/wayback.js`.
- Firmware: `firmware/wayback/wayback.c` reads format 4 only. The version 3 reader is removed (code room). The frozen
  version 3 core is in `tools/wayback_v3/` for host tests only.
- Host acceptance: all 7 checks of design section 8 pass. Section 36 to 37 % smaller. Linked area 2: 18,052 of
  18,404 B (352 B free). Largest new stack frame 160 B.
- No image is built. No unit test is done. Decode time on the unit is not measured (ESTIMATE 1 to 5 ms per frame).
- `tools/patch/release` is the old release (`956e2010`). It does not contain the format 4 reader.

## Rules for this session

- Commit as `bariskayhan93 <83955254+bariskayhan93@users.noreply.github.com>` (set with `git config --local`). The
  global git user of the machine can be a work address: do not use it.
- Remote: GitHub `bariskayhan93/cc700-map` only. The owner pushes.
- Public repository: no coordinates, ride data, route files or `.local` content in committed files.
- Docs and commit messages in ASD-STE100 style. Commit messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- A command that writes to the unit (`patch_device.py --apply`, `esptool`, `flash.sh`) runs only after the owner
  says yes for that step.
- Unset `LD_PRELOAD` for the C host harnesses.

## Step 1: build the test image

The stock app image V1.415 must be at `.local/re-20261120/flash/ota_0_stock.bin` (or give `--stock`).

```sh
python3 -I -B tools/cc27_build.py --diag          # test image with the WB_DIAG rows; writes .local/cc27/
```

Record the printed `image_sha256`, `code_bytes`, `max_frame` and `source_dirty` (must be false). The `--diag` image
adds the frame time `w<ms>` and the reads `r<n>` to the test text. The ride image (no `--diag`) does not.

Then make the patch folder and install it with the tested install path (`README.md`, "Install and recover";
`docs/current/patch-install-recover.md`). `patch_build.py source STOCK OUT` builds from `firmware/` (needs the Xtensa
toolchain); `patch_build.py diff` makes the folder; `patch_device.py install <folder>` prints the esptool calls and
`--apply` runs them. Do not overwrite `tools/patch/release` before the unit test passes.

## Step 2: make format 4 routes

On the test machine only, set `WAYBACK_FORMAT = 4` in `js/wayback.js`. Do not commit this. Make one route file per
reach (1, 2 and 3 km) and send them. Turn on the "test text" switch on the page (block flag `F_TEXT`).

## Step 3: stationary off-route check, one per reach

Hypothesis: the format 4 reader on the unit gives the same line and distance as the host core, within the frame time.
Observation: the way-back line, the text row and the test text. Duration: about 2 minutes per reach, stationary.
Restoration: `python3 -I -B tools/patch_device.py recover` selects stock `ota_0` again. Removing the route file also
gives the stock display.

Stand 50 to 100 m off the route on a street that the route does not use. Record per reach:

| Item | Accept |
|---|---|
| Line | Follows stored streets to the route, at most 32 points, no line across blocks |
| Distance | Text `<n>m` plausible against the map; `?m` only if the distance is unknown |
| Code | No `wb<code>`. Codes: 1 no file, 2 GPS, 3 on route, 4 no street within 15 m, 5 read failed, 6 lock, 7 no data (for example a version 3 file), 8 stack low, 9 open, 11 work memory failed |
| Frame time `w` | Record the value. No accept limit yet (host estimate 1 to 5 ms) |
| Reads `r` | Record cold (first frame) and warm values. Host: cold p50 10 to 14, warm p50 0 |
| Normal ride display | Back on the route: the stock display returns |

Also check once with an old version 3 file: expect `wb7` and the stock red line, no crash.

Normal boot is not acceptance. Keep any crash output (core dump, boot log) in `.local/` and report it. Do not claim a
cause from a backtrace alone.

## Step 4: after the check

- Pass: commit `WAYBACK_FORMAT = 4`, add the unit values to the results doc (section for the unit test), build the
  ride image (no `--diag`) and the release patch folder. The owner then resends saved routes: version 3 files show
  only the stock red line on the new image.
- Fail: `patch_device.py recover`, record the test text and what was seen, and reproduce on the host
  (`tools/wayback_core_host.mjs`, `tools/test_wayback_v4_core.mjs`) before any firmware change.

## Gaps that stay open

- A bit flip in the cell directory can hide a cell (also in version 3).
- Rural routes and the build time on a phone are not measured.
- The 244 km and 263 km routes were not run through the page (expect a reach step-down).
- Other backlog: Bluefy test (iPhone or M1 Mac), faster send, snap sparse tracks to OSM streets, more POI symbols.
