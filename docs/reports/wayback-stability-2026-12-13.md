# Way Back step 4 · Stable rejoin decisions

**Choose once per verified fork, revalidate the path on every fix.** The current device remembers a street piece but lacks a trusted departure visit. The [PC prototype](../../tools/wayback_stability.mjs) separates changing street matches from the lifetime of a directed return plan. It does not change firmware, native matching, the map file or production generation.

## Why waiting at the fork fails

Repeated the [D2 replay](wayback-direction-2026-12-13.md) with timing counters. Each row uses the ordinary approach, 1 Hz positions and a rotating 3 m offset. Both chains passed the same reach and decoded geometry checks. Counts refer to trials with a movement vote at the intended fork. Early means at least one second before reaching the junction, solely a diagnostic threshold. Lost means a vote disappeared at least once before or at arrival.

| km | Trials | Speed km/h | Any vote | Early | Two consecutive | Two early | Lost |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | 81 | 18 | 60 | 30 | 30 | 0 | 0 |
| 2 | 91 | 18 | 65 | 31 | 31 | 0 | 0 |
| 3 | 91 | 18 | 64 | 38 | 38 | 0 | 0 |
| 1 | 81 | 7.2 | 63 | 63 | 44 | 26 | 41 |
| 2 | 91 | 7.2 | 72 | 69 | 51 | 26 | 47 |
| 3 | 91 | 7.2 | 71 | 70 | 52 | 27 | 49 |

At 18 km/h the rider travels 5 m per sample, the entire final approach tolerance. Even clean trials had zero double confirmations early. Conversely, 73 of 91 stationary drift trials at 3 km had two early votes. Delaying by one frame cannot solve either problem. Evaluate the intended visit and direction upstream. Reject late proposals.

## Policy under test

1. Preserve a verified, covered ordinary return while waiting. Require a trusted departure visit, target no later than the next outstanding stop, a verified directed plan joining between departure and target, independent motion, direction support and enough lead time. A missing stop list differs from a confirmed empty list.
2. Hold the same plan and ordered join through noisy votes and piece changes. Take the line, turn and distance from the newly verified current path each time. The caller must validate the full remaining path against final far coverage and nearby detail, including access, barriers and topology.
3. On reversal, loss of validation, changed visit or plan, or a gap of at least five seconds, abandon the choice. Use a valid ordinary return or suppress recovery. Hide recovery immediately on stale or unmatched GPS and rejoin. Preserve native navigation. Require a new trusted decision before another forward choice. This deliberately sacrifices some availability after a transient fault.

The [tests](../../tools/test_wayback_stability.mjs) enumerate 4,096 sequences of six observations with four possible inputs per observation, plus targeted cases. At most one forward interval per decision occurred. Ordinary guidance can still disappear when its own evidence fails. The tests do not establish pixel stability, smooth distances, or a correct decision ID generator.

The policy holds up to nine scalar fields, performs constant comparisons and adds no map generation pass. Input verification, identity storage, upstream lookup, memory transitions, device stack, display and latency costs remain open. No production budget increase is assumed.

## Evidence still needed

The timing replay measured votes. The policy tests supplied synthetic trusted inputs separately. The device currently lacks trusted exit progress. Before integration, derive stable route and decision IDs independent of piece jitter, validate visit order on loops and stops, measure usable lead distance and replay recorded motion through and beyond a fork. Compare lost opportunities, unavailable time, target changes and stale instructions. A changed map or a true rejoin must invalidate prior evidence.

Reproduce with the [step 3 commands](wayback-direction-2026-12-13.md#reproduce). The output now includes early, twice, twiceEarly and lost. All 157 host tests passed.
