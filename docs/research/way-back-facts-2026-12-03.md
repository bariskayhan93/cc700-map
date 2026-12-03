# Way back and rejoin: fact sheet, 3 Dec 2026

Status: research. No source file changed. No device contact. No coordinates or ride data.
Purpose: facts for a later design step. The step must keep two owner limits: the file must not grow, and map detail must not drop.
Marks: M = measured, E = estimated or derived, U = unknown. A cited number keeps the mark of its source.
Paths are relative to the repository root. Documents are under `docs/`.

## 1. Stock rejoin (what the stock unit does)

1. The stock unit has two parts. A matcher decides "off route". A planner then gives notices and tries to plan a way back.
   (`research/rejoin-planning-extraction.md:1-25`, `research/route-state-extraction.md:11-40`.) M by static disassembly, not by ride.
2. Candidate off-route value of one matcher call (`route-state-extraction.md:119-129`). M by disassembly.
   - Distance D from the position to the selected route point above 99 m: off route.
   - Otherwise a distance P of 150 m or more uses a heading test (angle above 30).
   - Otherwise heading and speed decide. The text calls these literals, not metres of a "150 leave / 60 rejoin" rule.
3. Commit rule (`route-state-extraction.md:150-170`). The off-route state commits after 11 equal candidates. A changed candidate resets the count.
   The count is per call, not per second. Back on route needs the first candidate of 0, so it clears at once.
4. Planner (`rejoin-planning-extraction.md:96-117`). It sends a notice, waits up to 14 or 15 counts, makes a request, retries up to 3 times,
   then gives a notice and a cool-down. It runs only when the route has points, point index is 2 or more, and the category is not 2.
5. What the stock unit draws: a red line from the rider to the route, with a "straight distance" value.
   Evidence: `docs/reports/ride-review-2026-11-14.md:69` (`StrghtDst`). Which route point the line ends at (nearest, ahead, next turn): U.
   The extraction reports do not state it. It would need a read of the draw path or a ride photo.
6. The "stored rejoin index" adjusts route progress after a replan (`research/progress-arrival-extraction.md:32`). Meaning in detail: U.
7. Stock zoom off route returns early, so a 50 m zoom-in stays (`research/code-room-2026-11-27.md`, section 1). The patch adds a zoom-out step. Cause from a static scan only (E).
8. Risk at a shared start and finish: the stock matcher chose point 720 of 721 (cited in `research/wayback-behaviour-2026-11-25.md`, Forward join). M.

## 2. Our way back today

### Data model (version 3, section type 1 of the route file)
- Sources: `js/wayback.js:1-55`, `js/wayback_tree.js`, `js/wayback_format.js`, `firmware/wayback/wayback.c:14-30`, `firmware/wayback/README.md:11-30`.
- The page runs a reverse shortest-path search from the route over bicycle-permitted streets. Policy is strict (`way-back-tree-plan-2026-11-16.md`, Decisions).
- It stores each street node within the reach. Reach is 1, 2 or 3 km air line; the ride limit is 6,000 m at 3 km (`REACH` in `js/wayback_tree.js`).
- Each node is 8 bytes (u64): X/2 (19 bits), Y/2 (19 bits), next minus index (13 bits signed), distance in 2 m steps (12 bits), grey flag.
  (`research/way-back-long-routes-2026-12-03.md` section 1.)
- One-way streets that the tree cannot use go into 8-byte "extra pieces" (a, b, length, two direction bits). Cells are 12-byte records.
- Frame: integer, 1/16 m units, one origin below the smallest node (`js/wayback_format.js:17-35`). Cell = 2,048 units = 128 m (`js/wayback_format.js:15`).
- The old design (exception lists per route km, 12-byte nodes) is retired. Version 1 forward mode was 2,782 B of code and did not fit (`wayback-behaviour-2026-11-25.md`).
- Thinning: Douglas-Peucker at 2 m, no piece longer than 850 stored units per axis (`js/wayback_thin.js:4-9`). 54 to 61 % of nodes are fixed anyway (M, long-routes doc).
- Stored node identity: none. A node holds a position and a next index. OSM node ids exist only while the page builds the graph (`js/wayback.js:53`).

### Device lookup (per frame)
1. The hook runs once per map frame, off route only. It needs 3,968 B of free stack (`wb8` otherwise) (`firmware/wayback/README.md:82-100`).
2. It opens the route file a second time, reads the 64 B section table, mounts a fresh engine for each frame (`WB_TICK_ONLY`, `wayback.c:6`).
3. It scans the 3 x 3 cells of 128 m around the rider and keeps pieces within 15 m (`WB_D2_LIMIT` 57,600 = 240 units squared, `wayback.c:19`).
4. Join choice: the piece with the shortest ride to the route among pieces within 2 m of the nearest (`WB_TIE`, `wayback.c:302-312`).
   The piece of the last frame stays a candidate up to 20 m and every other piece counts 5 m more (`WB_BONUS`, `wayback.c:312-313`).
5. The line follows the stored next values to the route. The join point is where the tree ends: the nearest route point by ride distance.
   Heading and speed have no effect. The line can end behind the rider (`firmware/wayback/README.md:25-27`).
6. A piece of an extra kind goes to the end with the lower cost (`wayback.c:387-420`).
7. At most 32 points are drawn, from the rider. A longer line shows `+` after the distance (README line 100-ish table).

### Cost
- Warm frame: 12 ms with 0 file reads, off route frame about 42 ms (way back 12 + detail map 6 + far map 24). M (`research/wayback-cache-2026-11-25.md`).
- Cold first frame: 90 to 130 reads, 115 to 165 ms (model). E. Riding with cache misses: U. Host reads per frame: p50 125 to 135, max 362 to 404 (M, host).
- Read cost: 1.2 ms per read (M, `current/cc27-system-reference-2026-11-19.md:158`). Limit for one way-back pass: 300 ms (`WBD_TIME_US`).
- Page cache: 48 pages of 1 KB, shared with the far map (`WBD_KEEP`). A last-piece memory in it would cost about 50 to 65 B of code (E).

### What the rider sees
Off route and within 15 m of a stored street: a violet line (white 7 px under dark purple 4 px) along streets to the route, plus the ride distance in metres.
Otherwise (no street, no GPS, read error, no file): the stock display and the stock red line stay. The core writes nothing and restores the stock state when unmounted.

## 3. Join-point behaviour problems and earlier studies

Source for H items: host replay of the real core, `research/wayback-behaviour-2026-11-25.md`. No ride has confirmed any of them (the owner has not confirmed the fault cases, `approach-review-2026-11-25.md` Gaps).

| Problem | Evidence | Status |
|---|---|---|
| Line goes to a route point behind a rider who rides forward | 44 % (Monaco), 48 % (rural), 16 % (Freiburg) of frames, parallel street test (H) | Open. No fix fits. |
| Ride distance jumps between two near pieces | Up to 1,182 m on clean tracks (H) | Largest cause fixed by `WB_TIE` (c79f246). Remaining: 285 near pieces with no shared node (dual carriageway look), 73 crossings, about 100 shared-node cases (3 m noise, H). |
| Jumps by exit edges (an extra piece shorter than the tree distance) | Rural: 98 of 98 extras. Largest jump 300.7 m to 9.1 m (H) | Fixed in the builder (410f32c). |
| Blink at the 15 m edge | Only for a still rider 12 to 18 m from a street (H) | Open. Hysteresis 15/20 m fails the correct-move test (turn lag up to 80 m). |
| Tunnel and bridge crossings (no shared node) | Monaco: many crossings have a tunnel piece | Tunnel mark rejected: jumps toward the route went from 4 to 47. Needs a new format bit. |
| Forward join (end ahead of the rider) | Extra ride p50 75 to 168 m, p90 255 to 360 m; Monaco has 126 frames with no join ahead (H) | Needs a trusted exit position (`FW_ROUTE_LEFT`, `fw.h:159`). Not started. Whether the value holds off route: U. |
| Rejoin at a point already ridden | The tree ignores ride order. Not measured as a count. | U (suspected, loops and out-and-back). |
| Shared start and finish, loops | The stock matcher picked point 720 of 721 (M). AGENTS.md forbids inferring arrival from proximity to the shared start and finish. | Rule: no new matching without a riding failure. |
| Off-graph riding (yard, field, bad GPS) | No line within 15 m gives `wb4` and the stock line | By design. Share of real frames: U. |
| 15 m street match failures | In the 2 Dec recorded ride set: not counted in the documents I read | U. |
| Bonus + `WB_TIE` on the device | Host: jumps 812 to 105 (3 m noise), turn lag 25 m. `WB_BONUS` is in the build (`wayback.c:8`) | Device result: U. |

Earlier recovery studies (15 to 16 Nov, `research/recovery-*.md`, `regional-recovery-replay-2026-11-15.md`):
- Ordered-visit recovery with turn rules and per-leg packages. Result: 13 structural candidates in 30 detours at 2 to 3 km with generation-time search (`recovery-feasibility-2026-11-15.md`). One of 30 with turn rules and a bounded device search (`recovery-transitions-2026-11-15.md`).
- Rejected: the package route (2.80 MB for 91 packages, 0 of 809 off-route frames recovered; the largest route that fits is about 35 km; `recovery-portals-2026-11-16.md`).
- Rejected: stateful device matching (trusted on-route position failed in 512 moments: 456 on a street that the loop uses twice, 50 after a gap over 5 s; `recovery-ordered-input-2026-11-16.md`).
- Kept: generation-time computation with a bounded lookup (`recovery-feasibility` first lines). This is the origin of the tree.
- Approach review (`approach-review-2026-11-25.md`): designs with a host harness and pinned output held. Hand-written hook code and rewrites for each image caused fix chains. The way-back core changed three times in three days (v1, v2, tree).
- Code review (`code-review-2026-11-25.md`): `wb_scan` is 980 B, `wb_km` 836 B, `wb_far` 780 B. No dead branch in them.
- Tag-based edge costs change the next link of 3 to 5 % of nodes (M); the rider benefit is U (`way-back-long-routes-2026-12-03.md` section 5).

## 4. Device limits

| Item | Value | Mark | Source |
|---|---|---|---|
| Code room, area 2 | 16,908 of 18,404 B used, 1,496 B free (27 Nov, ride image) | M (host link) | `research/code-room-2026-11-27.md` |
| Tail area | 3,224 B used, 212 B free before a 1,768 B reserve that the build does not allow | M | `code-review-2026-11-25.md` |
| Latest link seen in STATUS | 17,564 of 18,404 B, margin 840 B (cc28g) | M | `docs/STATUS.md:147` |
| Free code room by tools | LTO gives only 380 B and raises frames above 512 B | M | `research/code-room-levers-2026-11-26.md` |
| Largest function frame | 496 to 512 B (rule: 512 B) | M | `STATUS.md:147` |
| Stack | Deepest path 1,888 of 3,968 B; the stock calls keep at least 2,016 B | M | `code-room-2026-11-27.md` |
| Worker stack | 2,944 B was free once; a guard needs 3,072 B | M | `STATUS.md:94` |
| Heap, default capability | Minimum sampled free 1,263,328 B | M | `reports/ride-review-2026-11-14.md:155` |
| Heap, internal DMA byte-capable | Minimum sampled free 47,792 B | M | same |
| Largest free block | Never measured | U | `reports/firmware-mining-2026-11-13.md:353` |
| PSRAM | 1,357,216 B free; map canvas 122,880 B (240 x 256 RGB565) | M | `reports/implementation-phase-2026-11-15.md:201` |
| Way-back buffers | 4,096 B PSRAM buffer (`GL_BUF`); engine about 104 of 128 B | M | `wb_grey.h`, long-routes doc |
| Read cost | 1.2 ms per read; far map 25 ms draw, open 3 to 6 ms | M | `cc27-system-reference-2026-11-19.md:158`, `code-review-2026-11-25.md` |
| Map block time | about 390 ms per `cc_iter` call; stop at 400 ms | M | `cc27-system-reference-2026-11-19.md:159` |
| CPU budget per GPS fix | No stated budget. GPS is 1 Hz. The way-back stop is 300 ms. | U / E | `wb_device.c`, README |
| Block limits | 65,536 B serialized, 57,344 B decoded, 1,400 projection calls, 7,000 points | H | `js/map_budget.js:5-10` |
| Route file guard | 4,000,000 B. An application guard, not a proven device capacity | D | `js/cc27_file.js:8`, `current/map-limits.md` |
| Storage partition | 7,987,200 B; 6,412 KB free after the home pack | M | `cc27-system-reference-2026-11-19.md:111` |
| BLE | 5.7 KB/s from a Mac, not from a phone; 4,000,000 B takes about 12 min | M / E | `README.md:170` |
| Display | 240 x 256 px, 2.5 m per px, 122,880 B canvas | D / H | `cc27-system-reference-2026-11-19.md:32-33` |
| Way-back draw caps | 32 line points; grey caps 60,000 px and 2,048 points per screen | D | README, `wb_device.c` |
| Flash map pages | A new page at `0x3C380000` is safe only inside the image segment, and only if no boot writer remaps entry 0x38 | U | `research/stock-mmu-pages-2026-12-01.md` |

Rules from `AGENTS.md` that bind a new design: define normal behaviour, admission, unavailable state and restoration. Optional context must not remove native route records or ordinary guidance. Never invent a recovery distance or turn. Estimates are not hardware maxima.

## 5. Phone-side limits

- Build time (host, cached cells, handover build): 243 to 2,988 ms for seven test routes; the plain build 644 to 7,481 ms (M, `research/build-time-2026-11-28.md`).
- Way-back build time: not measured (it needs Overpass in that test). Phone timing: U.
- Region files: two BBBike city files (98 MB and 129 MB) built a Duesseldorf to Koeln route in a desktop browser: 15 cells, 54.5 s conversion (M, `research/region-files-2026-12-03.md`).
- Peak memory is one file converter at a time (each file has its own worker; E). Phone time and memory for two files: U. Cache API for 217 MB: U.
- A map cell is 0.05 x 0.08 degrees with a 0.004 degree margin; each cell comes from exactly one file.
- Format limits of version 3 (M/D, long-routes doc): the next link overflows at about 32 to 45 km of east-west extent in towns. Coordinates overflow at about 59 to 63 km of extent. A one-way route above about 59 km loses the way back. A loop of up to about 118 km fits at 3 km.
- Candidate for long routes: version 4 "modular node", same 8 B, +99 B code, same device reads (host prototype M). It does not make files smaller.
- Candidate B (per-cell varint bodies): the way-back section is 39 to 47 % smaller (M for 128 and 256 m cells; device cost U).

## 6. Bytes today for a 50 km route

Whole-file sizes are from `README.md:160-168` (rates of a 70 km test route through towns and fields, scaled to 50 km; a city route is about 1.75 times larger).

| Way-back reach | Whole file | Step over "off" |
|---|---:|---:|
| off (far map 700 m) | about 600 KB | 0 |
| 1 km | about 900 KB | about 300 KB |
| 2 km | about 1.35 MB | about 750 KB |
| 3 km | about 1.8 MB | about 1.2 MB |

- Way-back section alone, version 3 with 2 m thinning (E, `way-back-long-routes-2026-12-03.md` section 3): 0.26 to 0.33 MB at 1 km, 0.46 to 0.58 MB at 2 km, 0.65 to 0.79 MB at 3 km.
- The "step over off" includes the far map growth from 700 m to the reach, so it is larger than the way-back section alone.
- Per-km rates of the way-back section (M): loop 5.3 / 9.2 / 13.0 KB per km, small loop 6.5 / 11.6 / 15.7, west-east line 8.1 / 13.9 / 19.7 (1 / 2 / 3 km).
- Split of the "off" 600 KB between near map, far map at 700 m, route and climb chart: U. Base route without map: about 5.4 KB per km (0.38 MB for 70 km; `recovery-portals-2026-11-16.md`, M).
- Far map bytes alone and near map bytes alone at 1 / 2 / 3 km for a 50 km route: U. A page build with a per-section report would give them. The page's step 2 shows only the total.
- Longest mixed route under 4,000,000 B (E): about 220 / 150 / 110 km at 1 / 2 / 3 km with version 3. With candidate B: about 260 / 175 / 135 km.

## 7. Duplication between the three layers

New owner limit: total file size must not grow and map detail must not drop.

### What each layer stores
| Layer | Geometry | Frame | Cell grid | Simplification | Identity |
|---|---|---|---|---|---|
| Near (detail) map, scheme D | Styled lines, areas, names; zigzag deltas in a protobuf block (`firmware/mapdec/README.md:17-25`) | Page frame from `js/geo.js:24` (local metres, `frame(lat0)`), stock block format (`js/mapsec.js:4`) | Blocks by route span (about 1,500 m); no stored grid. 100 m cells exist only in the builder (`js/mapsec.js:11`) | 1.5 m for styled lines (`current/map-limits.md`) | None |
| Far map (CCFM) | Lines and areas beyond the detail reach of each class, up to the way-back reach (`js/far_map.js:2-3`) | The way-back frame, copied into its header (`js/far_map.js:5-6`, `205-207`) | 256 m cells (`CELL_SHIFT` 12, `far_map.js:18`), 0.5 m grid (`Q_SHIFT` 3) | Douglas-Peucker at 40 units = 2.5 m for lines, 12 m for areas (`far_map.js:20`), max 32 points per line, 2,048 B per cell body | None |
| Way back | Every bicycle-permitted street node within the reach, as node chains | Own integer frame, 1/16 m units (`js/wayback_format.js:17-35`) | 128 m cells (`wayback_format.js:15`) | 2 m (`js/wayback_thin.js:8`), junction and route nodes kept | A next index only. No OSM node id is stored |

### Duplication, in order of certainty
1. Way back and far map share the frame by design. The far builder imports `makeFrame` (`js/far_map.js:6`). Same origin, same units (M by reading code).
2. Way back and far map store the same streets twice in the ring between the detail reach and the way-back reach. The far map holds them as simplified lines (2.5 m, 0.5 m grid). The way back holds them as thinned nodes (2 m, 1/8 m grid). Byte size of the overlap: U.
3. Far map and near map overlap only by `OVERLAP_M` at the seam (`js/far_map.js:159`, `farStartM`). The far map draws nothing inside the detail reach of a class. So they are mostly disjoint (E).
4. Way back and near map overlap along the route corridor. The near map keeps streets 300 to 1,000 m out by class (`map-limits.md`), and the way back stores all permitted streets in the same corridor. Overlap bytes: U.
5. Different grids: way back 128 m, far map 256 m, near map block by route span. Different tolerances: 2 m, 2.5 m, 1.5 m. The same street has three different point sets. No point is shared.
6. Node identity is not stored in any layer. The page has OSM node ids at build time (`js/wayback.js:53`, `js/routing_snapshot.js`). Topology is therefore not recoverable from the far or near map on the device.

### Which layer could be the single source
- Only the way back holds topology, direction, access and distance to the route. It could be the source of street geometry for the ring beyond the near reach. This would remove the far map lines there. Not measured. Not designed.
- The near map cannot be a source: it uses the stock block decoder and entry format (`firmware/mapdec/mapdec.c`), has class styling, and its blocks are bound to route spans.
- The far map cannot be the source of way-back topology: its lines are simplified without junction nodes, cut at 256 m borders, capped per cell, and its classes are a drawing selection, not a bicycle-access selection (`way-back-long-routes-2026-12-03.md`, "Junction nodes only", rejected; it also breaks the rule that optional context must not remove native guidance).

### What blocks sharing today
- Thinning at 2 m keeps junctions but drops shape points. The far map would show a coarser street than it shows now only if the tolerances differ (2 m against 2.5 m: small). The 1/8 m storage is finer than the far map needs (0.5 m).
- Access policy: way back stores bicycle-permitted streets only. The far map shows roads by drawing class, including roads that a bicycle may not use (E; the exact class list is in `js/far_map.js`, not checked here).
- Cell grids differ (128 m against 256 m). The far reader takes cell bodies by key (`firmware/wayback/wb_far.c:90-113`, `gl_cells`, `GL_CELLS` 20). The way-back reader scans 3 x 3 cells. Two readers, no shared index (the cell index code `gl_cells` and `gl_bodies` is shared, `code-review-2026-11-25.md`).
- Node order: way-back nodes are in row order of cells, and next indices point across rows. A far-style draw from them needs a chain walk with reads (1.2 ms each).
- Format: the far map section has its own directory, bodies and 2,048 B body limit. A merged format changes both the far reader (`wb_far.c`) and the way-back core (`wayback.c`). Code room is 1,496 B in area 2 (M), so a merge must remove code.
- Near map: per-block encoding uses the stock decoder, so no near-map byte can carry node ids without a format version that the stock decoder accepts (U).
- Candidate B of the long-routes doc (per-cell varint bodies, 256 m cells) already uses the far-map body layout and the same grid. This is the nearest step to a shared grid. It stores about 40 % fewer way-back bytes. Far-map and way-back bodies could then share one cell directory (E, not designed).

## 8. Gaps to close before a design

1. Byte split of the file by section for a 50 km route at 1, 2 and 3 km (near, far, way back, route, climb chart). U.
2. Byte size of the street overlap between way back and far map, and between way back and near map. U.
3. Share of riding frames that end behind the rider on real rides, and how often the join is a point already ridden. U.
4. Cold and riding frame cost with the page cache. U.
5. Largest free heap block and CPU load per fix on the unit. U.
6. Which route point the stock red line ends at. U.
7. Phone build time and memory with the way back and region files. U.
