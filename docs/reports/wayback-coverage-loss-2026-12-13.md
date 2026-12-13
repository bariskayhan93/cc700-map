# Way Back coverage loss · 13 December review study

**Result.** The 13 Dec rule "keep Way Back on the map" removes 11.5 points of Way Back coverage (91.0 % → 79.5 % of
nearby rideable streets with a line, 11 owner routes, 3 km). Two mismatches cause almost all of it. Both have small fixes.
With the two fixes, coverage is 89.4 %, the level of the reach corridor alone. Conditional tags, `optional_sidepath` and
the route list are not significant. Bollards and other barriers are a separate, older loss; opening them needs a format
capacity change first.

**Implemented (13 Dec, owner: "far map is the border of Way Back").** Production coverage is now **91.68 %**
(13 Dec map rule 79.52 %; no map rule, as on 4 Dec, 91.02 %). Files against the 4 Dec code: −3.0 to +0.3 %. No route steps down its reach. Commits:

| Commit | Change |
|---|---|
| 12562aa | One exact reach: `distanceMap` exact within 1,200 m and at the reach edge (M1); far runs end at the reach crossing; no drawn-street test within `HANDOVER_M` 300 m (M2); the Way Back tree uses only edges inside the border (`withinMap`) |
| db050cb | A full format 4 cell drops its farthest data (extras first, then nodes with their upstream chain) instead of failing the reach |
| 16fa813 | Bollards, cycle barriers and entrances pass by the OSM default; gates, lift gates, kerbs and closed or conditional barriers stay blocked |
| 1da6891 | App cache v84 |

With 1 km, 2 km or 3 km selected, the far map and the Way Back corridor use the same `REACH[r].air`; nothing of Way Back
is stored outside the far map. Far-map areas also lie under the detail band: by design, because the detail map has no
area fills (`js/mapsec.js:97`). Far lines overlap the detail lines by 20 m (`OVERLAP_M`) at the seam only.

Per route (covered %, production): D2 83.9, D3 90.3, Burg 93.4, 70 km 92.7, Home dense 91.3, 400 m North 88.6,
2200 m North 91.9, dense 92.5, urban 90.2, rural 96.9, Lotzweg 77.4. Study files against the 13 Dec map rule: D2 507 → 536 KB, 70 km 1,920 → 2,084 KB,
urban 2,170 → 2,265 KB. Far-map build 0.4–3.3 s per route on the PC. Tests: 610 of 610 pass.

Whole route files: 4 Dec code (`2be26e5`, the last code before 13 Dec; worktree run of `.local/size13/run.mjs`, same
GPX) against now (`a905afe`), bytes as the page writes them.

| Route | km | off | 1 km reach | 2 km reach | 3 km reach |
|---|---:|---:|---:|---:|---:|
| dense | 43.6 | 671,744 → 655,360 (−2.4 %) | 978,944 → 954,368 (−2.5 %) | 1,343,488 → 1,302,528 (−3.0 %) | 1,576,960 → 1,531,904 (−2.9 %) |
| 70 km | 69.8 | 831,488 → 819,200 (−1.5 %) | 1,150,976 → 1,142,784 (−0.7 %) | 1,679,360 → 1,671,168 (−0.5 %) | 2,191,360 → 2,162,688 (−1.3 %) |
| rural | 87.1 | 622,592 → 618,496 (−0.7 %) | 843,776 → 835,584 (−1.0 %) | 1,146,880 → 1,146,880 (0.0 %) | 1,445,888 → 1,449,984 (+0.3 %) |
| urban | 102.6 | 1,368,064 → 1,347,584 (−1.5 %) | 1,753,088 → 1,724,416 (−1.6 %) | 2,060,288 → 2,027,520 (−1.6 %) | 2,342,912 → 2,306,048 (−1.6 %) |

Against 4 Dec the files are 0–3 % smaller. The 13 Dec map rule (19:17, never released) made them 2–9 % smaller still;
this fix gave most of that back with the coverage (`.local/size13/*.log` against `*.after.log`). Coverage of the 4 Dec
code is not measured exactly: its nearest variant here (no map rule, barrier rule of 17 Nov) is 91.0 %, so against 4 Dec
coverage is about the same (91.0 → 91.7 %), with one exact reach for the far map and Way Back.

Longest route under the 4,000,000 B guard at 3 km (linear): dense 114 km, 70 km route 129 km, urban 178 km, rural 240 km.
The page estimate (`js/app.js` KB_PER_KM) now uses the 70 km rates of this table.

Still open: no ride check; the forest-track exit gap and disconnected areas within 1 km (step 5 below).

Host study only. No firmware, device, BLE or ride. Tool: [`tools/access_loss_study.mjs`](../../tools/access_loss_study.mjs).
Data: Düsseldorf extract of 1 Dec (`duesseldorf-regbez-261201-internal.osm.pbf`), placeholder name images, reach 3 km.

## Metric

Rider samples every 10 m on all ways that the far map may draw (`bikeWay` not null), from 30 m to 3 km from the route.
A sample is covered when a stored Way Back piece is within 15 m (the unit search radius). The metric counts where the
unit can show a line. It does not check that the line is the best way.

## Results (sample-weighted, 11 routes)

| Variant | What it is | Covered |
|---|---|---:|
| none | Before 13 Dec: no map context | 91.02 % |
| inside | Only the 3 km corridor rule | 89.42 % |
| **full** | **13 Dec production: corridor + drawn street** | **79.52 %** |
| far+ | full, far map with the exact outer edge (fix M1) | 82.80 % |
| far+svc | far+, hidden service roads count as drawn | 87.28 % |
| **far+band** | **far+, no drawn test within 500 m of the route (fix M1 + M2)** | **89.42 %** |
| pre | full, rule applied to the graph before the tree | 85.22 % |
| all | far+svc + pre | 89.58 % |
| bar+fix | far+svc, bollard / cycle_barrier / entrance passable | 88.89 %, Burg does not fit |
| gate+fix | bar+fix, gates also passable | 90.63 %, 3 routes do not fit |

Per route (covered %): none / full / far+band

| Route | km | none | full | far+band |
|---|---:|---:|---:|---:|
| Tour D2 | 20.4 | 87.1 | 75.6 | 82.4 |
| Tour D3 | 21.1 | 89.4 | 78.8 | 86.9 |
| Wersten–Wupper–Burg | 32.9 | 92.2 | 76.2 | 90.5 |
| 70 km | 69.8 | 91.6 | 74.0 | 89.9 |
| Home dense city | 14.9 | 90.7 | 84.1 | 89.2 |
| 400 m North | 1.5 | 87.6 | 73.8 | 85.9 |
| 2200 m North | 3.1 | 90.7 | 84.1 | 89.4 |
| dense | 43.6 | 91.2 | 83.8 | 90.3 |
| urban | 102.6 | 88.8 | 78.6 | 87.8 |
| rural | 87.1 | 97.5 | 87.4 | 96.7 |
| Lotzweg | 0.8 | 77.8 | 70.5 | 75.9 |

The loss is largest 2–3 km from the route: D2 78.8 % → 56.5 %, urban 82.8 % → 59.4 %, rural 96.5 % → 76.7 %.

## Causes of the 13 Dec loss

The rule drops a segment that is not near a drawn street. It also drops every segment upstream of it (the chain to the
route must be complete). On the 70 km route this cascade removes 442 km of segments. The far-map fit removed no line on
9 of 11 routes, so the fit is not the cause.

**M1 — far-map edge short of the reach.** `js/far_map.js:89` (distanceMap) uses the exact distance only when the grid value
is 1,200 m or less. Beyond that, the chamfer value is up to 8 % too large. At 3 km the far map stops at 2.7–2.9 km. Way Back
uses the exact 3 km corridor (`js/wayback_coverage.js`). All dropped segments far from the route lie at 2.7–3.0 km. The
same error applies to the 2 km reach. The comment there names only the inner handover limit.

**M2 — detail map hides streets that Way Back uses.** `js/osm.js:38` and `:180` hide unnamed service roads without a
`service` tag and service roads under 50 m. `bikeWay` admits them, so Way Back routes on them. In the first 300 m these are
the dropped segments, and their cascade removes the streets behind them.

The corridor rule alone (none → inside) costs 1.6 points. It removes chains that leave 3 km and come back. This is the
intended 13 Dec behaviour (no line on a blank map).

## Cost of the fixes

| | 70 km | urban | D2 |
|---|---:|---:|---:|
| File today (full) | 1,920 KB | 2,170 KB | 507 KB |
| With far+band | 2,055 KB | 2,243 KB | 530 KB |
| Before 13 Dec (none) | 2,042 KB | 2,235 KB | 531 KB |

The far map grows 3–9 % with the exact edge. Way Back grows back to its size before 13 Dec. Build time: the simple exact
edge (exact distance in the band 0.9–1.1 × reach) raised far-map time from 1.2 s to 3.7 s (D2) and 2.2 s to 6.6 s (D3) on
the PC. Use an exact distance transform (vector propagation of the nearest route point, the same two passes as the
chamfer) to keep the time near today's value. Not built yet.

## Other rules measured

**Conditional access (`bikeWayPolicy`, 13 Dec).** At most 0.36 points (D3). Up to 120 ways per corridor carry a
`:conditional` key. Ignoring them or a smarter reading gives the same result. Keep the rule.

**`optional_sidepath` and `destination`.** No `optional_sidepath` way in any corridor; 0–10 `destination` ways. The fix of
13 Dec restores correct behaviour but changes almost nothing in this region. Düsseldorf uses `use_sidepath` (914 ways
in one corridor); those stay removed, as the law requires.

**Barriers (`js/recovery_transitions.js:14`, since 17 Nov).** Every barrier node without an explicit `bicycle=yes` blocks
the graph. On D2: 2,088 kerbs, 1,850 gates, 1,371 bollards, 433 lift gates, 322 cycle barriers. OSM documents bollards,
cycle barriers and entrances as passable for bicycles by default. Opening them gives −0.1 to +3.2 points (median +1.6) against far+svc. Kerbs change
nothing (the map cells keep no `kerb` value). Gates give +0.3 to +2.2 points more but can be locked. Opening barriers makes
some 256 m cells exceed the format 4 limit (2,048 B or 512 entries): Burg at 3 km with bollards open, three routes with
gates open. In production the whole route then steps down to 2 km. So a barrier change needs per-cell overflow handling
first (drop the lowest-value nodes in the full cell, not the reach of the whole route).

**Coverage gaps before 13 Dec.** 2–12 % of samples within 1 km had no line even before 13 Dec. Almost all of them lie on a
way the graph admits. Causes (reverse search from the route): no connection (most; barrier cuts and private service
areas), the exit-way rule (forest tracks without a bicycle tag, known gap), ride over 6 km (rare).

**Pre-filter idea.** Building the tree on the drawn graph saves only 0.1–0.3 points over the fixes above. Not worth the
extra code.

## Route list (item 7 of the review)

Mined from the stock image (`UploadFileList`, `0x420ad5f8`): the answer header is `42, sub, total (u16), page, pages`, then
the names. The names of one answer are limited by the MTU ("Up_filename=%s,len=%d,MTU=%d"); further pages follow
"Start_Index". `js/ble.js:66` compares the low byte of the total with the names of the first answer. Leftover
`TEMP_route_*` files are in `/littlefs/TMP`, not in the route folder (stock function at `0x4200c1dc`). With at most 5 routes
(about 100 B) and the measured MTU of 258 B or more, one answer holds all names. Risk low; no change. During a ride the
unit answers nothing ("is riding,stop"); the send then stops with the list error.

## Recommended approach (order)

1. **M1:** exact far-map outer edge at 2 and 3 km, with an exact distance transform. Test: far-map edge within 32 m of the
   reach on D2 and D3; build time not above today + 10 %.
2. **M2:** no drawn-street test within 500 m of the route (the detail band); keep it beyond. Together with 1: 89.4 %.
   The purple line itself shows the street there, and the detail map shows the streets around it.
3. Keep the corridor rule and the conditional rule.
4. Owner decision, after a format change: bollards, cycle barriers and entrances passable by OSM default. Gates stay
   blocked.
5. Separate study: the forest-track exit gap and disconnected areas within 1 km.

Every change needs a rebuild of the GPX and a ride check. No firmware change. Map data © OpenStreetMap contributors.

## Reproduce

`node --max-old-space-size=10000 tools/access_loss_study.mjs <pbf> <cacheDir> out.json <gpx...>`. Since 12562aa every
variant uses the exact far edge, the band rule and the barrier rule of production; the "full" row is production.
Each route takes 15 s to 3 min.
