# Way Back step 2 · Keep the return on the map

**Recommendation.** Fit the far map first. Keep Way Back within its final reach and check every piece through the handover to detail streets. Use the same rule for ordinary recovery. A shorter map must shrink the available returns too. If neither return qualifies, leave native navigation intact and suppress the recovery line, turn and distance. Restore guidance when a fresh match has a verified path. Clear the approach preference on a gap or rejoin.

This is a PC study. The [file builder](../../js/cc27_file.js#L35) can currently pair 3 km recovery with 2 km of far map under file pressure. It can also emit recovery alone when far data is missing. The last two rows below simulate those combinations. No production behaviour changed.

## Tour D2

Rebuilt detail from the [review inputs](navigation-review-2026-12-13.md#5-evidence-and-limits) using the current generator, placeholder name images and zero elevations. The old file had no street classes in its detail blocks. Rebuilding yielded 1,827 native records instead of 1,822, 1 cm less reported length and one extra candidate per reach compared with [step 1](wayback-target-screen-2026-12-13.md). Same hypothetical target 1 km past the ordinary join, no supplied stops. Each row examines only origins with a potential forward saving.

| Recovery / far km | Origins | Forward outside | Forward street gap | Forward passes | Ordinary passes | Neither passes |
|---|---:|---:|---:|---:|---:|---:|
| 1 / 1 | 208 | 4 | 36 | 168 | 164 | 12 |
| 2 / 2 | 241 | 0 | 45 | 196 | 192 | 12 |
| 3 / 3 | 247 | 0 | 48 | 199 | 197 | 13 |
| 3 / 2 | 247 | 6 | 45 | 196 | 192 | 18 |
| 3 / absent | 247 | — | — | 0 | 0 | 247 |

At 3 km, 162 origins pass both checks, 37 only forward, 35 only ordinary and 13 neither. Even equal radii can leave holes. No far lines were removed by the fitting budget on this run.

The [screen](../../tools/wayback_coverage.mjs) checks the connecting edge and existing suffix to the graph terminal. Each segment must stay within the final radius of the native route and within 10 m of decoded street geometry. This trial tolerance can credit a parallel road. It uses all detail blocks together and may credit an unloaded block. Each accepted interval has both ends within the radius of one line segment, which covers its interior by convexity. Split across seams and count unresolved intervals of 0.5 m or less as gaps. Outside takes precedence. No credit for the route overlay, rail, water or green areas. This measures geometric context only. It cannot certify the correct street, the terminal snap, actual frame visibility or final thinned Way Back geometry.

## Why preserve both choices

Of the 199 forward passes at 3 km, 132 had a hypothetical gain above 100 m. At 190 the first piece also has a reverse directed link. At 164 the entire ordinary chain can additionally be traversed in reverse. A rider arriving from the ordinary join and one arriving from the proposed connection can therefore need opposite answers at the same point. Also, 54 origins have upstream users and 19 proposals depend on another proposed edit. Avoid a permanent pointer swap.

Trace the generator's split pieces back to unique directed source edges, rejecting ambiguous identities. All 199 chains resolved under that check. Six included grade 2 tracks and 45 included a street with an explicit bicycle exception to one-way traffic. These counts include either travel direction. Keep these connections eligible. A crossing needs shared source identity. The 24 chains touching exit-only edges and 13 with access flags need further review. Categories overlap. The snapshot passed integrity and the graph reported 7,916 blocked node entries and 143,588 edges. Zero restriction relations were available in the snapshot. Turn legality, missing permissions, actual forest crossing conditions, required visits and rider intention remain unverified. Synthetic tests cover conflicting approaches and repeated visits. There was no recorded approach replay.

## Generation time

One cold Node host run, with some overlap with tests. Source preparation took 40.99 s including 25.37 s PBF conversion. Graph construction took 1.52 s and detail generation 2.25 s. The research tool spent another 266 ms once reconstructing edge identities. It reused a single 3 km snapshot and bounding frame across all trials.

| km | Far bytes | Far build ms | Decode and index ms | Forward coverage ms | Edge audit ms |
|---|---:|---:|---:|---:|---:|
| 1 | 87,044 | 946 | 49 | 26 | 17 |
| 2 | 160,608 | 1,188 | 52 | 40 | 20 |
| 3 | 245,009 | 1,189 | 55 | 55 | 18 |

These stages exclude tree construction, candidate discovery, ordinary fallback checks, final packaging and transfer. They do not predict phone latency or the cost of checking every origin. No new file fields or device work shipped. Device memory, transition peaks, stack, raster time and UI space remain unmeasured.

**Next experiment.** Carry source IDs through fitting, reuse the fitted cells and memoize coverage of shared return suffixes once per final reach. Compare against decoded format 4 and active detail blocks. Replay both approaches with the last few distinct matched pieces and a required stop. Measure cold and warm generation including retries before deciding whether to ship. Preserve native records, nearby detail and existing budgets.

## Reproduce

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). All 147 host tests passed.

```sh
node --max-old-space-size=7000 tools/wayback_coverage_study.mjs .local/tour-d2/full/route.bin .local/routing-pbf-20261115/duesseldorf.osm.pbf
node --test tools/test_wayback*.mjs tools/test_far*.mjs
```
