# December 13 ride and navigation changes

## Why the map may have disappeared

The rider returned to the start. The saved route ends 55.13 m away. This ride used the deployed version and predates the changes below.

| Local log time | Observation |
|---|---|
| 17:54:47–50 | 720 active points, PIndex 700 through 703, YawFlag 0 and sArriveEndStep 1. |
| 17:54:50 | Notice 9, popup 4, period 5000. The notice text log entry appears empty. The aligned FIT fix was about 95 m from the start and 56 m from the finish. |
| 17:54:51 | First zero active point count, then repeated insufficient-point messages. |
| 17:54:55 | Route file closed, road plan uninitialized, NavigationEndParaInit, notice and popup cleared. About 84 m from start and 35 m from finish. |

Navigation shut down before the return to the start. A completion popup followed by loss of the active route is a plausible explanation. There is no screen capture to establish which frame went blank, whether text was drawn or whether rendering failed while guidance was still active.

The [extracted state 1 rule](../research/progress-arrival-extraction.md) allows completion at remaining value 75 or below even before the last two indices. If the 720 points are the final window and indexing starts at zero, indices 702 and 703 correspond to the 18th and 17th points from the end. Summing successive distances from those points in the decoded native route gives 76.62 and 71.84 m. That would fit the timing. Neither the window alignment nor the actual remaining argument is confirmed. StrghtDst is a separate field. No change to matching or arrival.

The deployed binary contains nearby detail streets at both ends. To reproduce locally, run the following from the repo root with the saved binary path as the argument. Each endpoint has two distinct blocks with qualifying vertices, with 5 street records near the start and 11 near the finish. This checks stored geometry only. It cannot show which blocks were loaded.

```sh
node --input-type=module - path/to/route.bin <<'JS'
import {readFileSync} from 'node:fs'
import {readFile} from './js/preview.js'
import {hav} from './js/geo.js'
const {secs,blocks}=readFile(new Uint8Array(readFileSync(process.argv[2])))
for (const p of [secs[0][0],secs.at(-1).at(-1)]) {
  const counts=[...new Set(blocks)].map(b=>b.filter(e=>
    [5,6,7,8,10].includes(e.style&15) &&
    [e.center,...e.points].some(q=>hav(p,q)<=100)).length).filter(Boolean)
  console.log(counts.length,counts.reduce((s,n)=>s+n,0))
}
JS
```

## Rebuild options

Both options default off and are skipped for GPX files with waypoints. Keep the original route for comparison and restoration.

- **Prefer later rejoins** can skip planned distance. For a covered connector between clear ordered visits, compare the cost of reaching a later join plus the remaining route with returning to the earlier one. Shared branches retain their ordinary paths. Ambiguity or insufficient coverage keeps ordinary recovery. This encodes a fixed direction, so a rider deliberately heading back may disagree with it. No change to far map reach. On cached Düsseldorf cells the generator reported 13, 22 and 23 eligible links on D2 at 1, 2 and 3 km and none on Burg. These counts do not measure successful recoveries. A host replay of the C lookup held direction across eight noisy fixes inside one connector. Switching between pieces, parallel roads, missed route visits, incomplete access or restriction data, and the full Lotzweg detour remain open. No live heading or departure inference.
- **Count down to 7 m before isolated sharp turns** targets a point on the approach while retaining the corner. Ambiguous exits and closely spaced decisions keep normal timing. Rebuilding the decoded 22.56 km ride with cached navigation lines kept the same 52 arrow codes and 143,360 bytes. Two cue positions moved from 1202 to 1196 m and 22184 to 22178 m. Original GPX unavailable. Independently, the default generator recognizes sustained fork approaches up to 3 m off the mapped junction. The 2.5 m offset fixture distinguishes a selected 15° branch from its 30° neighbour in either road order and keeps straight travel silent. This does not resolve live GPS selection between parallel roads.

Run `node --test tools/test_wayback_forward.mjs tools/test_route_production_noise.mjs`. Map data © OpenStreetMap contributors.

## Bounded ride check

Use compatible existing firmware. Preserve the selected route ID and original files byte for byte. Use unused IDs for a control and a rebuild with both options, on a familiar short loop without waypoints. Verify an eligible connector exists before testing recovery. Limit each pass to 15 minutes. Use a mounted recorder synchronized with FIT and logs.

1. If nearest-return switching causes reversals, the rebuilt connector should hold its intended arrow across the old tie. Check both boundaries and a nearby parallel road for wrong switches.
2. If endpoint placement contributes to late countdowns, the sharp cue should advance relative to steering while the fork still indicates the correct exit. Record early dismissal as failure.
3. If completion explains the blank view, loss should coincide with the notice and zero active points. A blank view with active points and no notice calls for a separate rendering investigation.

Stop safely on lost guidance or restart. Preserve logs, FIT, video and any crash evidence. Remove only the new test files, restore the original selection and any changed original bytes from backup, restart and verify the original map and guidance.
