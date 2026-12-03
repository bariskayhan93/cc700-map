# Way back: bytes per section and overlap with the far map (3 Dec)

Step 1 of the way-back plan. Host measurement with the page code. No firmware change. No device test.

Command: `REGION=Duesseldorf.osm.pbf node tools/section_bytes.mjs route.json`. Region: BBBike Duesseldorf (28 Nov). Routes: a 50.0 km piece and a full 114.1 km loop, both street-following and urban to suburban. Layers: names, signals, paths on. The route files stay out of the repository.

## Bytes per section, 50 km route

| Reach | Route + detail map | Way back | Far map | Far map street lines | Far map water and areas | File |
|---|---|---|---|---|---|---|
| 1 km | 348,160 | 310,864 | 254,997 | 109,422 | 145,575 | 914,021 |
| 2 km | 348,160 | 587,380 | 518,365 | 257,525 | 260,840 | 1,453,905 |
| 3 km | 348,160 | 832,664 | 772,375 | 394,465 | 377,910 | 1,953,199 |

"File" is the sum of the three columns before it; the elevation section and the section headers are not included. "Far map street lines" is the far map bytes minus a far map made with the same code without street ways. MEASURED.

The 114.1 km loop gives the same shares. Way back: 603,692 / 1,056,996 / 1,488,684 B. Far map: 487,476 / 930,932 / 1,353,496 B. Far map without streets: 287,881 / 497,230 / 695,659 B. MEASURED. The loop has a way back at all three reaches. Its extent is below the version 3 limit.

## Shares of the file, 50 km

| Reach | Way back | Far map street lines | Far map water and areas | Route + detail map |
|---|---|---|---|---|
| 1 km | 34 % | 12 % | 16 % | 38 % |
| 2 km | 40 % | 18 % | 18 % | 24 % |
| 3 km | 43 % | 20 % | 19 % | 18 % |

## Overlap

- The far map and the way back take their streets from the same routing snapshot (`js/far_map.js` `farSection`: `w.snapshot.ways`). READ.
- The way back stores the street nodes (2 m thinning) and the links between them: the tree link of each node and the extra links (`extras`, 5,499 at 1 km, 11,318 at 3 km). Tree links and extra links together are the stored street graph. READ, counts MEASURED.
- So the far map street lines are a second copy of streets that the way back already holds. The copy is 12 % (1 km) to 20 % (3 km) of the file. MEASURED as bytes. The geometric match per street is NOT MEASURED: streets that the far map draws but the way back does not store (no bicycle access, outside the ride reach) are a gap.
- The detail map also draws the streets near the route. It uses the stock decoder, so it cannot share data. This copy stays.

## Junction density

From the 114 km loop models (scratch, version 3): 54 to 57 % of the stored nodes are route nodes, junctions, ends of extra links or leaves. MEASURED. A junction-only way back keeps more than half of the nodes in this urban area and needs the geometry from another layer for the 15 m match. It removes at most about 45 % of the nodes here. ESTIMATE.

## What this means

- The largest single block that can go without loss of detail is the far map street copy: about 110 KB (1 km) to 390 KB (3 km) for 50 km. The far map then draws its streets from the way-back data. Water and areas stay in the far map.
- Needed for that: a draw class per stored link (main, minor, cycle, track, path: 3 bits), and a far map renderer that reads the way-back cells. Code room is 1,496 B. Draw time against the far map budget is NOT MEASURED.
- A denser way-back encoding (per-cell varints, 39 to 47 % less) and the street sharing add up. At 1 km: way back about 170 KB, far map about 146 KB. File about 670 KB instead of 914 KB. ESTIMATE.
- Join points: a join index per node costs about 1 to 2 B per node. At 50 km and 1 km this is roughly 50 to 100 KB before varints. ESTIMATE. The savings above pay for it.

## Gaps

- One region, urban to suburban. No rural route.
- No geometric match per street between the far map and the way back.
- Far map draw time from way-back cells is not measured.
- Layer defaults of the page are assumed (names, signals, paths).
