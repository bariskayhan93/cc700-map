# Code review parts 2 and 3 · 13 December 2026 (page code at a905afe)

**Result.** The local check `tools/validate_local.py` does not run 12 of the 79 Node test files, among them every test
of the Way Back border. The page code has no import cycle, no file that the page loads and the service worker does not keep, and no
dead function. Two rules are defined twice, so they can drift apart: the Way Back border (far map against Way Back) and
the bicycle access values (ways against nodes). The code to remove is small: 3 tools that nothing uses (240 lines; 2 more were wrongly listed, see Done) and
one retired page module (`js/overpass_client.js`). Firmware: no change since the 4 Dec release; the 25 Nov review
(`docs/research/code-review-2026-11-25.md`) stays valid.

Scope: `js/` (43 files, 5,970 lines; the page loads 40 of them, 5,838 lines), `tools/` (209 files: 106 tests, 103
other, 12,077 lines), `sw.js`, `index.html`. Method: import graph from `js/app.js`, export use over `js/`, `tools/` and
`index.html`, references of each tool in code, tests and docs (`git ls-files`). No behaviour change in this review.

## Part 2: architecture

Ranked by risk.

0. **The local check misses 12 test files.** `tools/validate_local.py:67` names each Node test file. Not in the list:
   `test_bike_way`, `test_far_distance`, `test_far_map`, `test_overpass_client`, `test_preview_layout`,
   `test_wayback_band`, `test_wayback_coverage`, `test_wayback_direction`, `test_wayback_forward`,
   `test_wayback_stability`, `test_wayback_target`, `test_wayback_trim`. All pass with `node --test tools/test_*.mjs`
   (610 of 610), but a release check with `validate_local.py` does not run them. Fix: run `tools/test_*.mjs` with a
   glob, as the Python tests already do (`unittest discover`).
1. **The Way Back border has two implementations.** The far map decides "inside the reach" with `distanceMap`
   (`js/far_map.js:66`, 32 m grid plus an exact search near the edge). Way Back decides it with `corridor`
   (`js/wayback_coverage.js`, exact segment distance). Today both give the same edge (`tools/test_far_distance.mjs`
   checks the far side only). A later change to one of them breaks the owner rule "the far map is the border of Way
   Back" without a failing test. Fix: one test that samples points around a route and asserts
   `distanceMap(p) <= reach` if and only if `corridor` accepts p (tolerance 1 m).
2. **The bicycle access values are defined twice.** `js/recovery_graph.js:5` and `js/recovery_transitions.js:5` both
   define `allowed` = yes, designated, official, permissive. Ways also accept `optional_sidepath` and `destination`
   (`BIKE_OK`, 13 Dec); nodes do not, so a barrier with `bicycle=destination` blocks. Fix: export one set from
   `recovery_graph.js` and use it in `recovery_transitions.js`; decide if `destination` opens a barrier (owner).
3. **The map rule of Way Back runs two times.** The tree uses only edges inside the border (`withinMap`,
   `js/wayback.js`), and the encoder checks every final piece again (`encodeWaybackV4` with `context`). Keep both: the
   encoder check covers the thinned and quantised pieces, which the tree does not see. No fix.
4. **Host-only modules are in `js/`.** `js/overpass_client.js` (52 lines; the page stopped using Overpass on 30 Nov) is
   used only by `tools/pbf_parity.mjs` and its test. `js/wayback_target.js` (68 lines, host research of 13 Dec) is used
   only by two tools. `js/` is the page code. Fix: move `wayback_target.js` to `tools/`; remove `overpass_client.js`
   with the parity tool (part 3).
5. **Two navigation policies in `js/route.js`.** The page always builds with `legacy`; `junction-evidence-v1` is
   selected only by host tools. No fix now: the ride test decides which one stays.
6. **No cycle, no gap in the offline list.** 0 import cycles. Every file that the page loads is in `sw.js`;
   `js/region_worker.js` is in `sw.js` and is loaded as a worker, not imported. No fix.

## Part 3: code to remove

| Item | Where | Size | Proposal |
|---|---|---:|---|
| Tools that no file names | `tools/label_route_cover.mjs`, `measure_line_widths.py`, `patch_loader_host.py`, `recovery_session_audit.py`, `wayback_draw_svg.mjs` | 542 lines | Remove (last change 14 Nov – 2 Dec; no test, no doc, no code uses them) |
| Overpass client | `js/overpass_client.js`, `tools/test_overpass_client.mjs`, `tools/pbf_parity.mjs` | 52 lines + tools | Remove: the page reads region files since 30 Nov; parity was checked then |
| Study variant far+ | `tools/access_loss_study.mjs` (`EXACT_FAR`) | about 10 lines | Remove: since 12562aa it equals `full` |
| Own graph filter in the study tool | `tools/access_loss_study.mjs:175` | 4 lines | Use `withinMap` from `js/wayback_coverage.js` |
| Exports that only their own file uses | 12, for example `coverGaps` (`js/wayback.js:85`), `lo_hi` (`js/route.js:9`), `unionArea` | 0 B | Keep: no gain |
| Tools named only in docs | 17 tools, 2,210 lines (for example `section_bytes.mjs`, `access_loss_study.mjs`) | — | Keep: the reports name them to reproduce their numbers |
| Firmware | test text (F_TEXT, at least 120 B) | — | Keep until the ride tests end (owner, 23 Nov); grey draw code already removed (12753c5) |

## Done (13 Dec, owner: "do all fixes and removals")

| Finding | Change |
|---|---|
| 0 | `tools/validate_local.py` runs every `tools/test_*.mjs` with a glob; run of 13 Dec: node pass, the other steps as on 4 Dec (python 264 OK, 5 skipped; historical known failures) |
| 1 | `tools/test_far_distance.mjs`: 4,000 points per reach (1, 2, 3 km); `distanceMap` and `corridor` give the same inside answer except within 1 m of the edge |
| 2 | One set `BIKE_ALLOWED` in `js/recovery_graph.js`, imported by `js/recovery_transitions.js`. `bicycle=destination` on a barrier still blocks |
| 4 | `js/wayback_target.js` → `tools/wayback_target_path.mjs`; `js/overpass_client.js`, `tools/test_overpass_client.mjs`, `tools/pbf_parity.mjs` removed |
| Part 3 | Removed `tools/label_route_cover.mjs`, `measure_line_widths.py`, `wayback_draw_svg.mjs`. **Kept** `patch_loader_host.py` (`tools/test_patch_loader.py`, `tools/cc700_replay.py` import it) and `recovery_session_audit.py` (`tools/test_recovery_audit.py`): the first search missed Python imports. Study tool: far+ removed, `pre` uses `withinMap` |

App cache v86. Node tests: 606 of 606 (5 Overpass tests removed, 1 border test added).

Owner decision of 13 Dec, option B: `destination` (in `bicycle`, `vehicle` or `access`) closes a street for Way Back, as
it already closed a node or barrier (`bikeWayPolicy`, reason `destination-only`). The far map still draws the street
(`bikeWay` keeps it). This undoes the Way Back part of `39adc35`.

## Gaps

- No speed profile of the page on a phone; the review measures structure only.
- The size and line numbers are for a905afe; `docs` holds 12 MB and `.git` 90 MB (pictures), not code.
