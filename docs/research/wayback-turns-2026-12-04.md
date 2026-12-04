# Wayback turn instructions: research (4 Dec 2026)

Status: research only. No source file changed. No device contact. No commit.
Marks: R = read in this repository or in the local stock image. E = estimate. G = gap (no evidence yet).

## 1. Answer

Yes. The unit can show one next turn on the way-back line. It needs no file format change and no phone change. It uses only the stored line that it already reads. Estimated new code: 150 to 250 B (E). Area 2 has 352 B free (R `docs/current/handover-format4-device-test-2026-12-03.md:12`). The test-text code must move under `WB_DIAG` first, or the change does not fit.

## 2. What the rider sees now

- Stock UI strings, English (R, local stock image `.local/re-20261120/flash/ota_0_stock.bin`, at 0x13ea3c, 0x13e579, 0x13eaf1, 0x13e7bb): "Off course", "Current position is far from the new route", "Please connect to the app to re-plan the route", button "Stop Planning".
- Mapping of these strings to the screen and to notice numbers: G4. Notice 8 is the start warning, with its text at 0x3c31e579 (R `docs/reports/popup-and-sensor-followup.md:14-16`).
- Way-back line, violet, with the ride distance text, when a stored street lies within 15 m (R `firmware/wayback/README.md`, section "Unavailable state").
- The "re-plan" string needs the app. The way-back line needs no app. The turn text fills that gap.

## 3. Findings that change the design (ranked)

1. **Format 4 head bits are not free.** Bits 3 and up of the node head hold the distance delta: `js/wayback_format.js:125` (`kind | grey | zig(dd) * 8`) and `firmware/wayback/wayback.c:166` (`v[2] >> 3`). The format 4 design says "rest reserved (0)" at `docs/current/way-back-format4-design-2026-12-03.md:44`. That design text is wrong. A turn code in the head byte needs a format change or extra bytes.
2. **The tree ignores turn restrictions.** The build keeps them as `unsupportedRestrictions: 'keep'`, and the comment says "the tree has no turn rules" (`js/wayback.js:54`). An instruction can name a turn that is forbidden (G).
3. **Only 32 points are read.** `firmware/wayback/wb_device.c:11` (`WBD_POINTS 32`). A turn beyond point 32 is not shown. The distance covered by 32 points is not measured (G).
4. **The device point API has no distance.** `wb_read_point` returns coordinates only (`firmware/wayback/wayback.h:34`). The turn distance needs the stored ride distance of the turn vertex. The API needs one more output.
5. **Text position is unchecked.** The text at (6, 6) can lie under a stock widget (`firmware/wayback/README.md:149`).

## 4. Approaches

| | Approach | File bytes | Device code (E) | Verdict |
|---|---|---|---|---|
| A | Device finds the next bend of the stored line (section 5) | 0 | 150 to 250 B, plus 20 B for the API output | Phase 1. Simplest. Recommended. |
| B | Phone finds junction turns from OSM node identity, stores a sparse turn list in a new field | about 1 to 2 B per turn (E) | about 200 B: parse list, match to walk | Phase 2, if A gives too many false turns. Fits the AGENTS rule that OSM node identity sets topology. |
| C | Reuse the stock navigation card: callbacks for icon, distance and caption (`0x42061744`, `0x42061788`, `0x42061548`, `docs/research/guidance-validity-2026-11-15.md`) | 0 | large | Reject for now. Stale pixels, a 300 m gate and a cue hide while off route. |
| D | Replace the stock popup text | 0 | unknown | Reject until G4 is closed. |

## 5. Approach A: contract

Normal behaviour. The line is shown (state `WB_LINE`). The walk tests each interior vertex k of the first 32 points, with p[k-1], p[k], p[k+1]:

- `in = p[k] - p[k-1]`, `out = p[k+1] - p[k]`, in integer 1/16 m units. X is east and Y is north (`firmware/wayback/wayback.c:90-101`).
- `cross = in.x*out.y - in.y*out.x`, `dot = in.x*out.x + in.y*out.y`.
- Bend of 45 degrees or more: `dot >= 0` and `|cross| >= dot`. Left if `cross > 0`. Right if `cross < 0`. Integer only, no float, no `atan`.
- Skip a vertex when the incoming segment is shorter than a minimum length. Set the value on the host (proposal: 5 m).
- Phase 1 does not show U-turns (G2).

Turn distance. Ride distance at the rider minus ride distance at the vertex. Both come from the stored `dist`, in decimetres (`firmware/wayback/wayback.c:212`, `o->dist = 20u * v[2]`). Geometry is not used for distance.

Text. The first turn only: for example `123m L 40m`. The existing `<n>m` distance stays first.

Admission. `WB_LINE` and at least one bend in the 32 points.

Unavailable state. No bend in the 32 points: the text shows the distance only, as today. No line: the stock display, as today.

Restoration. No state is kept between frames. Removing the file restores the stock display (R `firmware/wayback/README.md`, section "Restoration").

Never invent. Each turn is a stored vertex of the stored line. The `+` marker stays when the line is cut at 32 points.

Main risk. Stored vertices come from a 2 m thinning (`js/wayback_thin.js`). A curve on one street can give a bend that is not a junction. The host check (section 6) counts these (G3).

## 6. Host check before any device test

1. Prototype the vertex test in a short script. Run it on the way-back lines of the four north test routes at 1, 2 and 3 km.
2. Compare each turn with the OSM graph. A real turn sits on a node with three or more ways, or on a way change. Count the false turns (G3).
3. Check that the turn distance equals the tree distance difference within 2 m.
4. Check the text width in the text row.
5. Report the counts. The owner sets the limit for false turns.

## 7. Device test (only after owner approval)

- Hypothesis: the bend of the stored line gives the correct text on the unit.
- Observation: the text row, at a stationary spot 50 to 100 m off route, at a known bend.
- Duration: about 2 minutes per reach.
- Restoration: `python3 -I -B tools/patch_device.py recover`.
- Acceptance (proposal): the direction matches the drawn line. The distance matches the line within 10 %. No `wb<code>` appears.

## 8. Gaps

- G1. Turn restrictions are not used (`js/wayback.js:54`).
- G2. U-turns are not shown in phase 1.
- G3. False turns on curved single streets: no count yet.
- G4. Notice numbers for the stock strings: no mapping yet.
- G5. Whether the native cue hide (`docs/research/guidance-validity-2026-11-15.md`) is in image 4b0835bb: not checked.
- G6. No ride data from an off-route episode with the way-back line.
- G7. Distance covered by 32 points: not measured.
- G8. Code size of approach A: estimate only.

## 9. Decisions for the owner

1. Approach A now, approach B later if G3 is high? (Recommended.)
2. Keep the stock off-route popup while the turn text shows? (Recommended for phase 1. Hiding it needs the G4 mapping and a gate on the popup event.)
