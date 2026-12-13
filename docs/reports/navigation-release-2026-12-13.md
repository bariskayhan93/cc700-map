# Cycling navigation implementation and roadmap · December 13

## What changes for a rider

These are generator and app changes. Refresh the app to v83, rebuild from the GPX and transfer under a new name. Keep the old file for comparison and restoration. Both new options default off and skip GPX files with waypoints. Existing routes retain their encoded decisions.

| Area | Implemented | Evidence and limits |
|---|---|---|
| Way Back | Recovery stays within the far map. When coverage needs to shrink, the two step down together through 3, 2 and 1 km. With recovery off the 700 m band is far context. Nearby detail keeps its footprint. | A missing optional source can fall back to mandatory data alone. Missing mandatory data still stops the build. |
| Later rejoins | An isolated path can favor a later visit if the connecting ride costs no more than the planned distance skipped, within reach and supported by mapped approaches, departures and coverage. Shared roads keep ordinary recovery. | The [shared junction regression](navigation-field-2026-12-13.md) now holds one target across five noisy fixes. The earlier rule changed 13/22/23 D2 links. Removing it leaves zero eligible links on D2 and Burg. At 1/2/3 km all six rebuilt files matched ordinary recovery byte for byte. The positive case is synthetic. |
| Turns | Selected fork arms are checked before merging close headings. Sustained approaches tolerate small offsets. Rounded corners use the bend entrance where supported. The optional sharp-turn lead preserves the physical corner and avoids nearby competing decisions. | The 18 m radius test moved from metre 94 to 82. The reconstructed ride retained 52 arrows and 143,360 bytes. Two cues moved 6 m earlier. Screen latency remains unmeasured. |
| Finish and route review | Phone preview can inspect a separate finish, longest rough climb with complete heights or a rough stretch. Returning restores the preview position. Street warnings measure distance to segments. | The old ride ended navigation before returning to the start. Stored streets were present near both ends. Popup and shutdown timing support a completion hypothesis. No screen recording proves the display cause. Arrival and matching are unchanged. |
| Map files and import | Optional size comparison measures padded files for smaller reaches and Off. The app reuses PBF block bounds within the session and warns on cache write failure. | D2 used 276/384/504 KiB in the latest runs. Choosing 2 instead of 3 km saved 120 KiB in these files. Size comparison adds work only when selected. |
| Transfer and offline app | Offline sharing handles redirects, transfer reserves unused names and stops if the initial list cannot be read. Missing verification after sending is reported. BLE packets stay at 200 bytes. | A filename match cannot prove contents. Android sharing and device list handling need field checks. |
| Research tools | Host simulations compare ordered targets, direction and stability with injected departure evidence. C replay now carries the previous piece across fixes with the device's tie and retention settings. | The [Lotzweg study](wayback-ride-2026-12-13.md) is a host experiment. The device does not infer a live target from those tests. |

## Release evidence

The connected unit's boot selection matched ota_1. The device checksum across the 3,777,216-byte image matched the local release, whose SHA-256 starts with 4b0835bb. Firmware and patch contents are unchanged. This check does not establish map acceptance. No ride tested this revision.

The Node run passed 596 of 597 tests. The generated offline README was stale. After regeneration all four README tests passed, including the failing check. All seven focused Way Back tests passed. No unresolved failure from that run.

## Next releases in priority order

1. **Validate the rider experience.** Follow the [15-minute comparison](navigation-field-2026-12-13.md) with a mounted camera, FIT and logs. Separate popup teardown from a blank active map. Compare countdown, steering and card dismissal on sharp turns, forks and bends. Preserve the baseline and restore it after the trial.
2. **Make target-aware recovery useful on common roads.** Test complete connected alternatives on D2, Burg and a known eligible field route across all reaches. Require ordered route visits, shared OSM nodes, permitted transitions, access, barriers and source completeness. Reject shortcuts that bypass required stops. Compare reversals, target changes, missed rejoins and missing guidance against ordinary recovery with reverse travel, jitter, sparse fixes, parallel roads, loops and crossings. Require an actual improvement before enabling shared roads. Evaluate bounded live selection only if stored choices cannot resolve the case.
3. **Improve cue accuracy on real tracks.** Obtain original GPX and independent turn labels. Noisy and sparse versions yielded 25 and 3 turns against 15 on the control. Measure false cues and missed exits separately. Avoid global countdown offsets. Investigate rendering only if synchronized evidence shows a delay while guidance is active.
4. **Increase useful coverage per transferred byte.** Compare identical routes with mandatory guidance and local detail held constant. Track actual bytes, connected returns, phone build cost and transfer retries. Verify offline sharing and interrupted sends on Android. Keep the current packet size unless measurements justify a change.
5. **Gate new device features on evidence.** Evaluate a missed-turn preview and clearer recovery state after target selection is reliable. Measure decoded and transition memory, stack, raster time and UI space separately. Preserve the original image, routes and crash evidence. Require verified restoration and an actual guided ride before calling a firmware change accepted.

Further evidence is in the [navigation follow-up](remaining-navigation-2026-12-13.md) and [turn study](turn-timing-2026-12-13.md). Map data © OpenStreetMap contributors.
