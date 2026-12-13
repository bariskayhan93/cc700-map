# CC700 navigation review · 13 December 2026

See the [implementation results and ride procedure](wayback-ride-2026-12-13.md). This review and the companion research studies describe earlier snapshots.

Reviewed source at `2be26e5`. **Prioritize reaching the rider’s next intended target.** Test the choice on the phone first, retaining format 4 and bounded lookup. A missed-turn preview should show where the line rejoins and how much riding remains to that target. Physical connectivity is a prerequisite.

This is a focused review of the GPX, offline source, recovery, preview and transfer paths, including the firmware reader and adapter. No firmware, page, device or production budget changes. Host checks cannot establish how often a rider encounters a problem.

## What should Way Back aim for?

I interpret the target as an upcoming point on the intended route, preserving required stops and the order of visits. Automatically taking the shortest path to the finish could erase a planned loop.

**Reproduced with the current generator at 1, 2 and 3 km.** A rider travelling east misses a turn at A. The route runs 100 m north, 200 m east and 100 m south to B, then continues east. At 80 m east of A the graph offers 80 m back to A or 120 m ahead to B. [The reverse search](../../js/wayback_tree.js#L138) gives both joins an initial cost of zero and selects A. If B is the intended target and the bypass is acceptable, that means 480 m to B versus 120 m straight ahead. **A join 40 m farther away saves 360 m.** This synthetic test checks the generator’s next pointer, before encoding or GPS selection. If a required stop lies on the detour, B is ineligible as a shortcut.

The [previous study](../research/join-behaviour-simulation-2026-12-03.md#3-scores-measured) charged for retracing before the exit but gave no credit for the route metres saved between A and B. Here returning to A scores zero extra metres under that rule. Its heading test could only choose among existing pieces. Neither result settles the target question.

1. **Measure the opportunity offline.** For each known exit and intended target, rank legal, connected joins by ride to join plus ordered route distance from join to the same target. Keep the actual ride to join separate for display and reach limits. Compare with today’s tree at all three reaches. Report avoidable reversals, metres saved, skipped stops, lost lines and target changes per episode. Include a parallel road, a dead end requiring reversal, a forest crossing, a river bridge and both visits of an out-and-back.
2. **Try the smallest implementation first.** On the phone, seed each eligible join with its remaining route distance to the target for the reference search. Keep competing paths when the cheapest total exceeds the ride limit. Compile a single direction only where plausible visits and approaches agree, verifying downstream chains, absence of cycles, extra pieces and decoded C selection. Recompute real distances. Aim for no new fields or device search. Changed chains can still change file size and rendering cost.
3. **Test sustained motion only where choices differ.** Replay four and five successive reliable observations advancing along connected streets. Compare at different GPS sampling rates and vertex densities. Ignore stationary jitter and repeated fixes. Count how often the evidence arrives before the choice and whether a second useful path actually exists. A counter cannot create a missing alternative. Only consider storing alternatives at those junctions if the gain warrants measured device costs.
4. **Fallback and reset.** With ambiguous visits or no clear benefit retain a verified ordinary return without promising forward progress. With no verified return keep native guidance and omit recovery distance and turns. Clear directional evidence on a gap, reversal or rejoin. Require fresh evidence to restore a preference. Leave native matching unchanged.

## 1. Two different ways to get a wrong purple line

### A disconnected road can become a destination

[wayback_tree.js](../../js/wayback_tree.js#L124) samples the route every 5 m. Every graph vertex within 8 m of a sample can start the reverse search at distance zero. The graph uses real shared IDs between streets, but its final connection to the GPX uses proximity. The tree can therefore end on a different level, behind a fence or on the opposite side of a divided road.

**Reproduced at all three reaches.** In local metres the route follows (0,0) to (100,0). A separate directed edge goes from (50,95) to (50,5). Four IDs, no shared node. The tree stored 90 m at the origin and zero at the disconnected endpoint. Moving the endpoint to (50,10) excluded both nodes. This is a generator counterexample, not an observed ride failure. Reducing the radius would still accept a crossing at identical coordinates.

**First fix to prototype.** Associate the ordered GPX with original directed segments at build time. Reuse [SegmentIndex and associateSegment](../../tools/recovery_association.mjs) and [buildRouteVisits](../../tools/recovery_planner.mjs) as comparison tools. Test consecutive segment continuity, heading, level and competing matches. Seed only a confirmed shared vertex or a split point on the matched edge. Keep distinct visits for out-and-back and loop routes. Test an actual connecting ramp as a positive control. Withhold an ambiguous connection and try the next supported one. A remaining path must still pass access and distance checks. [OSRM's match service](https://project-osrm.org/docs/v5.24.0/api/#match-service) offers a useful precedent for exposing ambiguity and unmatched observations.

This improves physical connectivity. It cannot guarantee a forward rejoin. [The device adapter](../../firmware/wayback/wb_device.c#L187) supplies no trusted exit progress. Keep that gap explicit. The [819-episode study](../research/join-behaviour-simulation-2026-12-03.md) found that extra windows raised record counts and often worsened distances. Leave stationary matching and arrival logic alone.

### Direction and access can disappear before encoding

[The live policy](../../js/recovery_graph.js#L34) admits some explicit bicycle restrictions through the broad street default. Exit-only paths return both directions before the one-way check. The stricter policy earlier in the file is a different function. Node checks alone cannot correct a way restriction.

I scanned nine Düsseldorf cells, rows 1023–1025 and columns 83–85, with the converter's margin. Of 92,808 unique highway way IDs, 47,765 passed the page's motorroad and bike policy including exit-only ways. Among those admitted were

- 7 tagged `bicycle=private`, 4 destination and 4 unknown
- 20 with conditional bicycle prohibitions and 5 with conditional general access
- 28 forward and 48 backward `use_sidepath` tags
- 24 exit ways with effective one-way value `yes` admitted both ways.

Groups may overlap. These are policy inputs before barrier cuts, tree selection or a rider query. They do not prove a specific line was ridden or establish legal access. [OSM access](https://wiki.openstreetmap.org/wiki/Key:access) distinguishes mode and conditional rules. [OSM one-way conventions](https://wiki.openstreetmap.org/wiki/Key:oneway) include bicycle overrides.

### Keep bicycle access distinct from difficulty

Of the 47,765 admitted ways, 9,181 had explicit general one-way tags (`yes`, `1`, `true` or `-1`). **763 explicitly cancelled that direction for bikes** with `oneway:bicycle=no/0/false`. Preserve these overrides. [German StVO, Anlage 2, items 9 and 9.1](https://www.gesetze-im-internet.de/stvo_2013/anlage_2.html) distinguishes streets opened to opposing bicycle traffic. A general one-way tag alone cannot tell us whether local signage has been fully mapped. Audit conflicting bicycle lane and directional tags before cutting connections. Check separately mapped cycleways for real shared connections.

Of 747 grade-2 tracks, 585 passed and 162 failed. Among failures 90 had `bicycle=no`, 62 had `access=private` (groups can overlap), and **one gravel track had explicit bicycle permission but failed the MTB difficulty threshold** (`mtb:scale=2`). These are way counts across the sample, including non-forest tracks. The reported forest crossing remains unidentified.

Keep grade-2 eligibility. Record permission, difficulty and through connectivity separately on the phone. Test riding straight across a junction independently from turning onto the track. A difficulty exclusion on a side road must not sever the continuing road. Require shared node identity for turns and check barriers and restrictions independently. Preserve ordinary guidance if an alternate is unsupported. Compare optional difficult links in preview before changing default routing.

### What would stricter rules cost?

I replayed the saved public Düsseldorf Tour D2 native route, 20.443 km and 1,822 points. I used the same nine converted cells for all reaches here, rows 1024–1026 and columns 83–85. The comparison withheld private, destination, unknown and conditional access/vehicle/bicycle/one-way cases, removed directions tagged bicycle use_sidepath and applied explicit one-way direction to exits, respecting bicycle overrides. This deliberately conservative sensitivity test omits other rules and leaves the 8 m seed rule unchanged.

| Reach | Current stored positions | Trial | Lost | Retained with longer distance (>1 cm) | Of those, >100 m longer |
|---|---:|---:|---:|---:|---:|
| 1 km | 15,813 | 15,741 | 72 | 8 | 5 |
| 2 km | 27,323 | 27,259 | 64 | 16 | 13 |
| 3 km | 41,597 | 41,506 | 91 | 16 | 13 |

Directed edges fell from 143,588 to 143,404. Positions are exact coordinate keys in the unthinned model including chain nodes. Each reach has its own ride limit and chain closure. A lost position can reappear with a longer allowed ride. **The 0.22% loss at 3 km is a reason to run the next experiment.** It measures neither area coverage nor the probability of successful recovery. A single cut could remove the only bridge for a neighbourhood. Inspect every loss cluster and compare sampled origins in city, village, forest and river cases before adoption.

## 2. Architecture that preserves device simplicity

1. **Separate drawing from traversal.** Let one source observation produce independent display attributes and directed riding permissions with reason codes. Preserve nearby detail on excluded roads. Apply direction before the exit-only rule. Unsupported restrictions should remain visible as uncertainty.
2. **Preserve source gaps.** [navsource.js](../../js/navsource.js#L15) quarantines conflicting ways, but [osm.js](../../js/osm.js#L347) forwards only merged ways and computes completeness from missing cells and node versions. Carry conflict IDs, missing references, access-node coverage and extract identity through to the recovery audit. Test overlapping extracts with disagreeing way and barrier tags in both load orders. A passing reconstructed snapshot cannot recover discarded evidence.
3. **Compile turn restrictions on the phone.** [PBF selection](../../js/osm_pbf.js#L177) retains area and POI relations. [cellAnswer](../../js/wayback.js#L88) supplies no turn relations. Even with relations, [splitGraph](../../js/wayback_tree.js#L58) drops way identity. Preserve from/via/to membership and bicycle exceptions, then use an incoming-edge-aware reference search on the host. A single next pointer can represent the result only where the continuation works for every admitted approach, including extra pieces and mid-edge starts. Recompute upstream chains after cuts. Withhold unresolved approaches and check for snaps onto neighbouring roads. [OSM restrictions](https://wiki.openstreetmap.org/wiki/Relation:restriction) can span via ways. Treat missing members and unsupported forms separately from an unrestricted junction.
4. **Retain bounded lookup.** Compare against the decoded format 4 output and actual C picker. Test invalid GPS, stale fixes, ambiguous origins and stable rejoin. No supported path means no purple distance or turn. Keep the map and ordinary navigation, clear recovery state on rejoin and resume only on fresh evidence. Confirm native cue suppression independently.

The [latest documented release](../../README.md#L196) uses 17,992 of 18,404 B in area 2, leaving 412 B there. That says nothing about free stack or heap. Keep the 4,000,000 B file guard and the [reliability contract](../current/map-reliability-contract.md). Compare native records and names byte-for-byte, nearby geometry, encoded section sizes, decoded and transition peaks, stack, projection, raster time and UI space separately. No device performance inference from these tests.

## 3. Smaller fixes worth shipping independently

| Priority | Evidence and consequence | Change and acceptance check |
|---|---|---|
| High | [sw.js](../../sw.js) redirects a shared GPX to `./?shared=1`. A fresh install caches `./`. An offline exact-key harness hit root and index and missed the redirect. [Cache.match](https://developer.mozilla.org/en-US/docs/Web/API/Cache/match) includes the query by default. | On failed navigation to the known share URL, serve the cached root while retaining the URL. Test first-ever share in airplane mode, then a second share. Keep manual import available. Cache only successful app responses and retire old app versions without deleting maps or shared files. |
| High | [street_gap.js](../../js/street_gap.js) treats a 5×5 grid neighbourhood as a 200 m distance test. A 1,112 m equatorial track from (0,0) to (0,0.01) with only a parallel line 289 m away at latitude 0.0026 returned zero missing metres. | Use the grid to find candidates and check actual point-to-segment distance. Test 199/201 m and shifted grid origins. Keep this a missing-data warning, never routing evidence. |
| High | [osm.js](../../js/osm.js#L288) batches required and optional cells. A rejected conversion or cache write can abort the build even with usable mandatory data. [cc27_file.js](../../js/cc27_file.js#L27) also retries a smaller reach against the same global missing-cell flag. | Track required keys by reach. Inject an outer-only failure and quota error. Reuse verified mandatory data and check 2/1 km independently. Display the actual retained reach. Never relax a mandatory failure. |
| Medium | [app.js](../../js/app.js#L149) names files by minute. Its success check accepts a name already present before sending. [ble.js](../../js/ble.js#L57) maps list timeout to an empty list. A failed verification can look like full storage. | Reserve unused eight-digit names for the attempt and retries. Separate unreadable list, absent entry and newly listed entry. Test duplicate-minute builds, late acknowledgements and lost list response. Say “unverified” when evidence is missing. A name alone cannot verify contents. |
| Medium | [README](../../README.md#L156) still describes v3 limits alongside a v4 release. [STATUS](../STATUS.md) describes November. [app.js](../../js/app.js#L169) can show 3 km recovery while the far map fell to 2 km. | Generate one release summary from the build receipt and constants. Show both effective reaches when different. Label boot, stationary check and ride verification separately. |

## 4. New rider features, in order

**1. Preview missed turns.** On the phone, tap a junction and see what happens if you take another branch. Sample a short distance along each directed alternative, run the decoded picker, then show the actual return line, its endpoint and any repeated-visit ambiguity. Compare remaining distance to a chosen target. Label any experimental alternative separately. Admit only audited connections within the encoded reach. Show “No verified return” for missing evidence. Close to restore the normal preview. Start with the D2 loss clusters. This also turns field reports into repeatable test cases without adding device UI.

**2. Jump to the hardest stretch.** [route.js](../../js/route.js#L449) already computes rough intervals, then exposes a total. Preserve the ranges for the phone and intersect them with valid elevation spans. Offer a jump to the longest rough climb with start/end kilometre marks. [GraphHopper path details](https://docs.graphhopper.com/openapi/routing) illustrate segment-level surface data. If heights are missing show surface alone. Unknown surface stays unknown. Return to the saved preview position on close. No new native cues or automatic rerouting.

**3. Compare reach before sending.** Show the extra supported branches, actual padded bytes and approximate send time for each successful reach. Use one immutable source snapshot, compute sequentially on demand and retain only the selected file. Use measured phone transfer history or show size alone. Restore the last valid selection after cancellation. A [phone run](../research/send-and-build-times-2026-12-04.md) took 99.7 s cold and 62 s to send 436 KB. Avoid regenerating source data just to compare options.

**Performance experiment.** D2 PBF phases took 10.03, 7.87 and 4.16 s on this host. Passes two and three already skip blocks. Cache a file-specific directory of block types, node ID ranges and spatial bounds during the first scan. Benchmark a second, neighbouring uncached route and a route over the 16-cell batch boundary. Require identical source and output, measure cache size and peak memory, discard stale indexes and fall back to the full scan. This cannot speed up an already cached cell or guarantee a faster first build.

## 5. Evidence and limits

Node 24.22.1, 137 targeted tests passed, zero skipped. Run with `node --test tools/test_{wayback*,route_cues,ble_send,region*,osm_pbf}.mjs` in zsh. The additional probes above were separate from those tests. The offline probe used mocked fetch and exact URL keys, not Android. No full validation suite, BLE transfer, flash, new ride or deployment.

Local reproduction files under `.local/review-dec13/` include `mine.mjs`, `replay.mjs`, `out`, `replay.log` and `tests`. Run from the repository root with Node and use `--max-old-space-size=7000` for replay. Local data remains untracked. Düsseldorf extract SHA-256 `a6359554bd2114e293241e82b2a14f569f5d584746f76ae64c8ef27443713d50`, D2 route binary `0da1ce3deb1b6e0ec2e461be54caefe912dd4422dc0f0929b9a21e172911c3aa`. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
