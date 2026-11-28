# Page build time, 28 Nov 2026

## Result

The handover build is 18 to 58 percent faster on all seven north routes. The plain build did not change beyond noise.
Route bytes are identical before and after. The map build is still the largest phase. Step T4 needs a separate go.

## Scope

- Commits: 38ad968 (T0 timing), a23c665 (T1 parallel requests), 3c31e51 (T3 display lines reuse).
- T2 (way-back and far queries during the route build) was not done. See Gaps.
- Measured on the host only, from cached cells. No phone timing.

## Host timing, ms

Source: `node tools/build_hash.mjs`, median of 3 runs for each side. Before is commit 4c11622. After is commit 3c31e51.

| Route | Plain before | Plain after | Handover before | Handover after |
|---|---:|---:|---:|---:|
| Test_Route_Home_DenseCity | 7509 | 7481 | 3919 | 2988 |
| Route 400m North | 628 | 644 | 461 | 243 |
| Route_2200m_N | 1795 | 1703 | 1291 | 703 |
| Test_900m_N | 1415 | 1427 | 1190 | 497 |
| Test_Route_N5 | 1335 | 1415 | 788 | 491 |
| Test_Opladener_200m_N | 1823 | 1788 | 1134 | 772 |
| Route_142m_N | 4984 | 5036 | 2463 | 2015 |

Server ms, cache ms: 0 in every run. The cached cells need no request and the store is a stub.
Way-back ms: not measured. The way-back query needs Overpass.

## Requests with an empty cache

Source: stub fetch, no network. Each cell sends one ways request and one nodes request.

| Route | Cells | Rounds before | Rounds after |
|---|---:|---:|---:|
| Test_Route_Home_DenseCity | 5 | 10 | 5 |
| Route 400m North | 2 | 4 | 2 |
| Route_2200m_N | 4 | 8 | 4 |
| Test_900m_N | 4 | 8 | 4 |
| Test_Route_N5 | 2 | 4 | 2 |
| Test_Opladener_200m_N | 3 | 6 | 3 |
| Route_142m_N | 5 | 10 | 5 |

A round is one request pair. Before T1 the two requests of a cell ran one after the other. After T1 they run together.
The number of requests is the same. Real request time is not measured.

## Gaps

- No phone timing.
- No Overpass timing. Server time per request is unknown.
- No way-back timing.
- T2 not done: the way-back and far queries need the route as built (`js/wayback.js`, `loadWaybackSnapshot` input).
- Plain build timings vary by up to about 8 percent between runs.

## Next

The plain build is the largest phase: 7.5 s for the home route on the host. T4 (growth loop, `js/mapsec.js`) needs a separate go.
