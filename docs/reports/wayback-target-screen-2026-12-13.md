# Way Back step 1 · Finding forward connections cheaply

**Decision.** Reuse the existing tree for candidate discovery. Do not generate a second map or change the device yet. The [navigation review](navigation-review-2026-12-13.md) identified an 80 m return that costs 480 m to the next target. The new [host tool](../../tools/wayback_target.mjs) finds the 120 m forward path in that example at every reach. It reports 350 m of potential saving after allowing for the route sample spread, compared with 360 m from exact geometry.

## Düsseldorf Tour D2, 20.443 km

For this sensitivity test assume each origin's ordinary join is the missed exit and the target is 1 km farther along the planned route, capped at its end. No required stops were supplied. This is a hypothetical target for each origin. We have no measured rider intent or exit history.

| Reach | Stored nodes | Directed alternatives examined | Origins with potential gain | Gain over 100 m | Median gain among winners | Shared by upstream paths | Alternative uses another proposed change |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 km | 15,813 | 559 | 207 | 123 | 145 m | 60 | 27 |
| 2 km | 27,323 | 708 | 240 | 156 | 164 m | 70 | 35 |
| 3 km | 41,597 | 806 | 246 | 162 | 188 m | 71 | 37 |

These are unthinned model nodes, including split points. Counts across reaches overlap. The last two columns can overlap too. At 3 km, moving the target from 250 to 500 to 1,000 to 2,000 m gives 120, 191, 246 and 316 candidates. Longer horizons permit more shortcuts, including potentially unwanted ones. None of these counts measures frequency, successful rides or avoided U-turns.

## Generation time

Node host timings in milliseconds. Each cell gives the median from two separate cached graph runs as a pair, in run order. Within each run one warm-up was followed by five tree builds or eleven scans. The scan includes terminal lookup and selection for a single 1 km horizon. It excludes reporting, dependency counting and any production validation or encoding.

| Reach | Existing tree | Additional scan |
|---|---:|---:|
| 1 km | 306 / 352 | 0.68 / 0.79 |
| 2 km | 356 / 642 | 1.42 / 2.00 |
| 3 km | 423 / 807 | 1.21 / 3.54 |

A separate uncached nine-cell run took 37.67 s through snapshot preparation, including 25.67 s of PBF conversion. Graph construction added 2.44 s. Some of that run overlapped host tests. The same candidate counts were obtained. Source loading and graph construction happen once for all reaches here. No phone or end-to-end file generation timing is implied. Measure cold and warm phone time including validation, thinning and encoding before adoption.

## Method and admission gaps

Resolve each next-pointer chain once. At each off-route node examine directed extra pieces leading to a different terminal, then follow that neighbour's existing chain. Never add a link by coordinate. Compare the two rides plus remaining route to the same target. Reject over-limit rides, joins beyond the target and skips over supplied stops. Use the earliest alternative and latest ordinary sample for scoring. Reject absent samples or a terminal span over 20 m as a research heuristic. No such rejection occurred here. Nearby visits can still be confused. Keep the highest positive saving per node. The scan takes linear work in nodes and extra pieces with no stops, plus a stop-list scan per eligible direction if supplied.

The current tree uses shared OSM identities for street links but retains the 8 m GPX seed approximation. Extra-piece flags and lengths alone cannot prove through permission, directional cost, barriers, exit-only status, turn restrictions or source completeness. No independent audit of those inputs, repeated visits, bicycle exceptions or forest crossings yet. A qualifying extra piece may already be picked by the device. This is a limited search of available connections, not an optimal path solver.

**Next gate.** Trace candidates back to original directed edges, verify ordered visits and replay opposing approaches before choosing any new pointers. Reject changes that invalidate upstream chains or exceed reach. Compare decoded format 4 and actual picker results with the baseline. Account separately for map generation time, encoded bytes, memory peaks, stack, raster and UI. On uncertainty discard the preference and retain verified ordinary recovery. If no verified path exists omit recovery guidance and preserve native navigation. Reset on gaps or rejoin. This host tool writes no route file and installs no state.

## Reproduction

Use the route and PBF hashes in the [review](navigation-review-2026-12-13.md#5-evidence-and-limits). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

```sh
node --max-old-space-size=7000 tools/wayback_target.mjs .local/tour-d2/full/route.bin .local/routing-pbf-20261115/duesseldorf.osm.pbf
node tools/wayback_target.mjs .local/review-dec13/d2.json
node --test tools/test_wayback*.mjs
```

The optional private cache contains the same native route and graph as JSON with node IDs, points and directed edges including exit flags. The first command works without it. All 134 Way Back tests passed, including seven new cases.
