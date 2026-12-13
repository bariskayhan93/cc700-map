# Way Back ride trial · Düsseldorf Tour D2

**Use the forward file only for the marked Lotzweg detour in the stated direction.** It contains one recovery path. Ordinary recovery elsewhere and reverse travel are unavailable in this file. The control has ordinary Way Back. Both contain identical native navigation and far map bytes. No firmware changes or device tests have been made.

## One pass per file

1. Use a device already running a compatible format 4 build. Back up the original route files with exact names and contents and record the selected route. Keep independent navigation available. Inspect TourD2.gpx and the separate Lotzweg.gpx overlay beforehand. Check signs, access and conditions locally. Abandon the test if uncertain.
2. Load only control/route_12131551.bin through the usual route transfer. The forward file uses the same ID and filename. Never load both together. Confirm nearby streets and normal guidance on the map before leaving. A successful boot alone is insufficient.
3. Follow D2 in order to Lohauser Deich at km 11.539 (51.2784329, 6.7159607). Take the marked branch east, then south via Lotzweg for 767 m to the D2 rejoin at km 12.273 (51.2739308, 6.718016). Continue on D2. Use a mounted recorder or observer. Limit observation to 10 minutes from departure per file. Stop safely for missing streets, unexpected reversals, jumps, a freeze or restart. Preserve logs, crash evidence and the exact file.
4. Repeat with forward/route_12131551.bin alone. The hypothesis is that a fixed forward join removes the early instruction to ride back. Around 100 m into the detour the control should show about 97 m back and the trial about 666 m ahead. At 300 m expect about 297 m back versus 466 m ahead. Record line direction, disappearances, distance jumps and whether ordinary guidance resumes after rejoining. Check while stopped.
5. After either pass or an abort, remove the test copy, restore the saved original files byte for byte under their original names, cold restart, reselect the original route and check ordinary map detail and navigation. No flashing is involved.

## What changed in generation

The page pairs Way Back with the far map at 3, 2 or 1 km, starting at the requested reach. Encoded recovery segments must remain in the corridor and within 10 m of encoded detail or far streets. A gap also removes dependent paths. If no pair fits, the generator tries a 700 m map without recovery, then retains native records and any available chart. Regenerate with complete cells to restore coverage. Nearby parallel streets can satisfy the geometric check. It cannot prove connectivity or screen visibility.

Permitted grade 2 tracks remain eligible. The generator respects explicit bicycle exceptions to one-way travel, direction restrictions and private access. Unknown or conditional bicycle permissions can leave gaps. Ordinary recovery still uses proximity seeds, so disconnected crossings remain a risk. Source turn restriction relations are incomplete.

## Forward selection and limits

The host selector minimizes ride distance plus remaining route distance to a common target, bounded by the next required stop. It needs a trusted exit, first edge and ordered visits. It withholds ambiguous joins, ties and paths outside coverage. This trial supplies OSM exit 35507924, first node 1668926246 and one eligible join 35507931 on a route with no stops. The branch follows ways 34323856 and 5134508. The target is 1 km beyond departure and the ride limit is 2 km. Competing joins were tested synthetically.

Automatic switching remains disabled. The device supplies no trusted exit, drift can fool movement history, and two side branches share the return path. Globally redirecting that path would change other riders’ guidance. The host stability tests assume a trusted decision. They cannot establish live flicker behaviour.

## Local measurements

Using duesseldorf-regbez-261201-internal.osm.pbf, source preparation took 35.4 s for D2 and 27.3 s for Burg. Browser route builds took about 1.87 s each. Additional section generation from cached cells measured as follows.

| Route | Reach | Seconds | File bytes | Checked pieces |
|---|---:|---:|---:|---:|
| D2 | 1 km | 2.94 | 290816 | 8571 |
| D2 | 2 km | 3.41 | 401408 | 15084 |
| D2 | 3 km | 4.22 | 532480 | 21941 |
| Burg | 1 km | 3.33 | 212992 | 4299 |
| Burg | 2 km | 3.82 | 282624 | 7192 |
| Burg | 3 km | 3.79 | 364544 | 11221 |

All 68,308 decoded pieces passed the same coverage predicate. At 3 km the check reduced D2 from 25,756 pieces to 21,941 and Burg from 14,676 to 11,221. Two paired runs per setting measured mean added Way Back generation time of 15 ms and 191 ms respectively, excluding far map construction. These small host samples do not predict phone timings.

The 389120-byte trial passed the host C replay at 5 m spacing and with rotating 3 m error at 2 m and 5 m spacing. All 584 samples at least 60 m from both ends returned a line. Maximum distance error was 4.74 m. replay.csv contains the noisy 5 m run. Simulated invalid fix and on-route flags cleared the line, then a fresh off-route fix restored it. Independent lookups with supplied flags do not test real departure detection, rendering, device memory or timing.

For a local rerun with the prepared caches and six binaries, run `node tools/wayback_ride.mjs .local/ride-dec13` from the repository. The ride kit excludes private source data and caches. Map data © OpenStreetMap contributors (https://www.openstreetmap.org/copyright).
