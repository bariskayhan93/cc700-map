# Way Back step 3 · Which way did the rider approach?

**Keep both paths and choose the route target first.** A short history of matched positions can help distinguish approaches on a long street. It cannot establish that the rider is moving, which visit they missed or which stop they must reach. Leave automatic switching off. This is a PC experiment with no changes to production generation or firmware.

## Tour D2 replay

Used the [step 2 map and coverage rule](wayback-coverage-2026-12-13.md), including the handover to detail streets. Retained only origins where both paths passed, checked source edges and reversibility for the two approaches, then matched both chains to the decoded format 4 file and repeated coverage on its geometry. All remaining pairs passed identity and coverage. These are selected test cases. The proximity check cannot prove the correct street is displayed or the final snap is rideable.

| Far and recovery km | Both covered | Excluded by source or direction checks | Replayed | 4 distinct pieces | 4 fixes | Movement counter | Counter at low speed |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | 136 | 55 | 81 | 11 | 62 | 60 | 48 |
| 2 | 159 | 68 | 91 | 12 | 70 | 65 | 59 |
| 3 | 162 | 71 | 91 | 10 | 68 | 64 | 57 |

Last four columns count support for continuing at the intended junction when riding away from the ordinary join. Speed was 18 km/h except the last column at 7.2 km/h. Each fix had a rotating 3 m offset. The [replay](../../tools/wayback_direction_study.mjs) fed up to 21 synthetic one-second positions along each decoded approach to the host C matcher, carrying its previous piece preference. No recorded rides, actual guidance changes or avoided U-turns were measured.

The [counter](../../tools/wayback_direction.mjs) counts three gains of at least 3 m each in ordinary return distance, with at least 10 m net gain in 20 seconds. Piece changes must follow the tree in reverse. The current distance must be within 2 m of its peak and 5 m of the fork value. These are trial thresholds. Four consecutive fixes at low speed span only 6 m without noise. At 3 km neither four-fix nor four-piece history supported any slow trial at the junction. The counter supported 71 at some point and 57 at the final fix. Latching the first vote would risk choosing an earlier fork.

### Failure cases at 3 km

- With clean positions at 18 km/h the counter supported 73 of 91, four fixes 72 and four distinct pieces 12. The counter also flagged a different fork earlier in two trials, rising to three with the 3 m offset.
- Arriving from the proposed connection produced zero counter votes. Stationary rotating offsets of 3 m and 8 m also produced zero.
- **Steady drift fooled the counter at 77 of 91 forks.** A stationary rider's simulated position started up to 20 m away on the ordinary path and moved toward the fork by 1 m each second. These observations are identical to slow travel. This adversarial test gives no estimate of real drift frequency.

## Admission and fallback

The [device adapter](../../firmware/wayback/wb_device.c#L187) supplies no trusted exit. The [target screen](wayback-target-screen-2026-12-13.md) assumes the ordinary join was the exit and tests a target up to 1 km ahead with no supplied stops. The source passed integrity checks with 7,916 blocked node entries and zero restriction relations. Shared source nodes, direction and access checks still leave gaps in turn permissions, source completeness and ordered visits. No blanket exclusion of forest tracks or bicycle exceptions was added.

For a future trial, require a trusted last route visit, an eligible forward target before any required stop, verified connections, final fitted coverage and independent movement evidence before using a direction vote. Preserve ordinary guidance where verified and covered. Otherwise hide recovery distance, turn and line while leaving native navigation intact. Clear preference on stale or lost fixes, a broken chain, reversal, rejoin or file change. Restore only after fresh evidence. Never extend Way Back past the fitted far map.

## Generation and device cost

One cached-input host run overlapping tests. Times in ms, rounded. Pair checks include source checks, decoded indexing, both geometry checks and packing both trial tables. The matcher replay is offline evaluation and excluded from generation.

| km | Far build | Map index | Format 4 encode incl. grey | Decode | Pair checks | Format 4 bytes | Counter table bytes | History table bytes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 908 | 53 | 136 | 8 | 39 | 66,832 | 648 | 1,620 |
| 2 | 2,124 | 106 | 365 | 27 | 203 | 110,523 | 728 | 1,820 |
| 3 | 2,462 | 118 | 544 | 45 | 145 | 167,507 | 728 | 1,820 |

Source edge indexing took another 280 ms once. These stages exclude source preparation, tree building, initial screening and coverage, packaging, retries and transfer. See step 2 for cold preparation. Reuse the fitted map index and tree identities before considering another generation pass. Timing variation warrants isolated repeated runs.

The counter replay reads a sorted 8-byte record per candidate (piece key, directed extra and quantized distance), at most seven binary search probes here. Nine 32-bit state fields would occupy 36 bytes before validity and identity handling. The table lacks file validation, target metadata and cell addressing. The host also reads the winning tree parent, absent from normal matcher output. Existing [work storage](../../firmware/wayback/wayback.h#L24) is 18,564 bytes plus a separate 128-byte device engine allocation. No spare space is assumed. Device reads, decode transitions, stack, raster timing and UI impact remain unmeasured.

**Next test.** Replay a required stop and repeated route visit with trusted exit progress, including the earlier forks and drift. Check whether an independent movement signal is available. If absent, keep the target decision independent of this counter.

## Reproduce

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Use the original local inputs below or substitute the rebuilt detail binary and cached source JSON from step 2. All 152 host tests passed.

```sh
node --max-old-space-size=7000 tools/wayback_coverage_study.mjs .local/tour-d2/full/route.bin .local/routing-pbf-20261115/duesseldorf.osm.pbf direction
node --test tools/test_wayback*.mjs tools/test_far*.mjs
```
