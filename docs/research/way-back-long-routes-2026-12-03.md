# Way back for long routes: format limits and candidate designs, 3 Dec 2026

Status: research, host only. No source file changed. No device contact. No commit.
Inputs: the BBBike Duesseldorf extract (30 map cells, about 28 km x 34 km of usable cells), the rural and city lab files in
`.local/lab/`, and synthetic long files made from copies of real models. The report holds no coordinates and no ride data.
Scratch scripts and outputs are outside the repository (session scratch folder).

Evidence marks: M = measured with a command in this study. C = cited from a file or commit. D = derived by arithmetic
from M or C values (the arithmetic is shown). "Not measured" = no evidence.

## Answer

1. Two version 3 fields overflow on long routes: the node coordinates (X and Y) and the next link. The distance field,
   the extra-piece fields, the cell keys and the counts do not overflow at any route length that the page can make.
2. The next link can overflow first. The page checks it before the 2 m thinning, so the limit is the number of raw nodes
   in one 128 m cell row. In towns this happens at about 32 to 45 km of east-west extent. Rural routes reach the
   coordinate limit first, at about 59 to 63 km of extent per axis.
3. Recommended first step: version 4 with a "modular node". Each node stores its position modulo 256 m and an absolute
   24-bit next index. The record stays 8 bytes. The core rebuilds the full position from the cell or from the previous
   node, because a piece is at most 1,700 units per axis. The host prototype gives the same output as the version 3 core
   on 8,000 rider points, with the same reads. It also reads a 244 km and a 263 km synthetic file. Code: +99 B.
4. Version 4 does not make files smaller. The 4,000,000 B file limit then becomes the binding limit for long routes.
   A second step, per-cell varint bodies (like the far map), makes the way-back section 39 to 47 % smaller. It needs a
   larger firmware change.
5. Tag-based edge costs change the next link of 3 to 5 % of stored nodes. They add 18 to 206 m of ride at the 90th
   percentile. There is no evidence yet that riders prefer the result.

## 1. Which version 3 fields overflow

Version 3 node (C, `js/wayback_format.js` `encodeWaybackV3`, `firmware/wayback/wayback.c` `node_parse`): one u64 with
X/2 (19 bits), Y/2 (19 bits), next minus index (signed 13 bits), distance in 2 m steps (12 bits) and the grey flag.

| Field | Width | Limit | Overflows at | Mark |
|---|---|---|---|---|
| X, Y | 19 bits of 1/8 m | 2^20 units of 1/16 m = 65,536 m from the origin | Node extent per axis above 65.2 km (origin margin 334 m north-south, 350 m east-west at 51 degrees). With the air reach on both sides: route extent above about 59.2 km (3 km), 61.2 km (2 km), 63.2 km (1 km) | C, D |
| Next link | signed 13 bits, -4096..4095 | node positions apart in cell order | More than 4,095 raw nodes between a node and its next. Nodes are in row order of 128 m cell rows, so the gap is about the raw node count of one cell row | C, M |
| Distance | 12 bits of 2 m | 8,190 m | Never with the current reach: the ride limit is 6,000 m at 3 km (`REACH` in `js/wayback_tree.js`). Measured maximum 5,999 m | C, M |
| Extra length | 13 bits of 0.1 m | 819.1 m | Never: edges are split at 100 m (`SPLIT_M`) | C |
| Cell key | (Y >> 11) << 16 or X >> 11, u32 | 65,536 cells per axis | Never before X, Y: X < 2^20 gives X >> 11 < 512 | C, D |
| Node count, extra index | u24 | 16,777,215 | Not before about 7,600 km of route: the raw layout has about 2,200 nodes per km at 3 km (loop: 250,249 nodes, 114 km) | C, M, D |
| Core candidate id | bits 0-22 | 8,388,607 nodes | Same as above | C |
| Core grid | `wb_units`: X, Y < 2^24 | 1,048 km per axis | Not a limit for 250 km routes | C |

The next link is checked on the raw (unthinned) layout. `waybackFromSnapshot` encodes, then thins
(`thinWayback(encodeWaybackV3(...))`). Thinning only shortens the gaps.

Raw next gap against the largest cell row (M, `s3_stats.mjs`, Duesseldorf extract):

| Route (shape) | Reach | Route km | Extent km (E-W x N-S) | Largest row, raw nodes | Largest raw next gap | Largest gap after thinning |
|---|---|---:|---|---:|---:|---:|
| ew (west-east line) | 1 km | 38.05 | 34.0 x 4.4 | 2,989 | 3,087 | 1,649 |
| ew | 3 km | 38.05 | 35.2 x 8.5 | 3,202 | 3,313 | 1,796 |
| ns (south-north line) | 3 km | 33.10 | 11.6 x 29.2 | 1,317 | 1,467 | 695 |
| loop | 3 km | 114.08 | 31.5 x 27.2 | 2,703 | 2,840 | 1,433 |
| small loop | 3 km | 57.05 | 18.6 x 17.7 | 2,151 | 2,346 | 1,141 |

The largest gap follows the largest row. A west-east route puts the whole route into a few rows.

Nodes per km of row (M for the counts, D for the ratio, `nb.mjs` on the lab files and the table above):

| Data | Largest row / extent | Raw gap 4,095 reached at (D) |
|---|---:|---:|
| Duesseldorf ew, 3 km | 3,202 / 35.2 km = 91 per km | about 45 km E-W |
| Freiburg city lab file, 3 km | 813 / 6.4 km = 127 per km | about 32 km E-W |
| Rural lab file, 3 km | 219 / 10.1 km = 22 per km | about 186 km E-W, so the 65 km coordinate limit comes first |

Synthetic check (M, `long.mjs`): two copies of the ew 3 km model side by side give 77.1 km x 8.5 km. The official
encoder fails with `node does not fit version 3: x`. After thinning the largest gap is 3,453, so a check after thinning
would pass the gap but not the coordinates.

The page error text (`js/wayback.js` line 139, commit 44ff834) names "next link or distance". The distance part cannot
occur with the current reach. The README row "The streets must fit in 65.5 km per axis" misses the next link case.

Route length against extent (D): a loop of length L has at most L/2 extent per axis. A one-way route can have almost L.
So a loop of up to about 118 km can fit at 3 km, but a one-way route above about 59 km fails. Measured cases (C, commit
458e6ec): a 186 km rural loop kept the way back at 2 km (file 3,887,104 B); a 255 km rural route lost it (format).

What the page does on an overflow (C, `js/wayback.js` `waybackFromSnapshot`, `js/cc27_file.js`): the format error moves
to the next smaller reach (3, 2, 1 km). If 1 km also fails, the file has no way back and the far map stays at 700 m.

## 2. Candidate designs

### A. Version 4 "modular node" (recommended first)

Node, one u64: bits 0-11 X mod 4096, bits 12-23 Y mod 4096 (1/16 m units, so a 256 m period), bits 24-47 next node
index (0xFFFFFF = no next), bits 48-59 distance in 2 m steps, bit 60 grey, bits 61-63 spare. Header, cell table and
extra records stay as in version 3.

How the core gets the full position:

- A node in a scanned cell: the full value within 2,048 units of the cell centre. The cell key gives the centre.
- The next node and the extra end `b`: the full value within 2,048 units of the known node. A piece is at most 1,700
  units per axis (`MAX_PIECE_UNITS`, `thinWayback` `MAX_AXIS`), so the answer is unique.
- The line walk (`wb_read_point`): the engine keeps the units of the current walk node (+8 B, engine about 104 of 128 B).

One frame and one origin stay. The limits become 1,048 km per axis (`wb_units`) and 16.7 million nodes. The next field
has no gap limit. Precision can stay at 1/16 m (version 3 stores 1/8 m). The spare bits can carry a one-way or tunnel
mark later (`wayback-behaviour-2026-11-25.md` found no free bit in version 3).

Host prototype (M; scratch copy of `wayback.c`, scratch encoder; the repository is unchanged):

| Check | Result |
|---|---|
| Scratch port of the version 3 layout and the 2 m thinning | Byte-equal to `encodeWaybackV3` + `thinWayback` on ew 3 km and loop 3 km |
| Version 4 core on the version 4 file against the version 3 core on the version 3 file, 4,000 rider points near stored nodes, ew 3 km | 4,000 of 4,000 equal (state, reason, distance, all points). Reads p50 131, max 398, the same for both |
| The same, loop 3 km | 4,000 of 4,000 equal. Reads p50 125, max 404, the same for both |
| 6 copies of ew 3 km side by side: 244.5 km x 8.5 km, 403,002 nodes, 4,490,296 B | Version 3 refuses (`x`; after thinning 63,909 next gaps above 4,095). Version 4 core: 7,543 lines in 9,000 points; 8,995 of 9,000 states equal to copy 0; reads p50 129, max 362 |
| 8 copies of ns 3 km stacked north: 21.4 km x 263 km, 411,107 nodes | Version 3 refuses (`y`). Version 4 core: 10,323 lines in 12,000 points; 11,989 of 12,000 states equal to copy 0; reads p50 135, max 400 |

The copies are not exact translations (the unit grid rounds, and a shift in latitude changes the metres per degree of
longitude), so a few states at the 15 m edge differ. This is a test of the format, not of street quality.

Code size (M; Xtensa GCC, the cc26 `CFLAGS` with `-ffunction-sections -DCC26_AREA2`, object `.text`, no LTO):
version 3 core 2,964 B, version 4 core 3,063 B, so +99 B. No new undefined symbol. The linked size is not measured.
Room (C, README "Code room"): area 2 uses 17,448 of 20,172 B.

Known effect of one frame over a long north-south file (D): `lon_u` comes from the cosine of the origin latitude. Over
263 km of latitude at 51 degrees, cos changes by about 5.5 %. The 15 m match circle then becomes an ellipse of about
14.2 to 15.8 m at the far end. The page can take the cosine of the middle latitude instead. This halves the error and
needs no firmware change, because `lon_u` is a header field. The far map uses the same frame code today.

### B. Per-cell varint bodies (second step, if file size blocks long routes)

Each cell body holds its nodes as zigzag varint deltas from the cell corner and the previous node, a head varint (distance
step from the next node, grey flag, "next is the following node"), and a next reference only when the next is not the
following node. Nodes in a cell are in chain order, so about half of them need no reference. Extras are varints. A
directory like the far map (key and body offset, 8 B) replaces the 12 B cell records. This is the OsmAnd routing idea
(box-relative delta coding, see Prior art).

Way-back section bytes (M, `s3_stats.mjs`; B adds about 4 B per cell for a first-node index, D):

| Model | Version 3 / A (2 m thinning) | B, 128 m cells, 1/8 m | B, 256 m cells, 1/8 m | B, 256 m cells, 0.5 m | Largest 256 m body |
|---|---:|---:|---:|---:|---:|
| loop 3 km (114 km) | 1,484,116 | 1,088,081 | 879,994 | 792,455 | 1,069 B |
| small loop 1 km (57 km) | 371,088 | 257,098 | 216,693 | 194,781 | 688 B |
| ew 3 km (38 km) | 748,716 | 536,962 | 443,593 | 398,696 | 1,138 B |

B with 256 m cells is 40 to 42 % smaller at 1/8 m and 46 to 48 % smaller at 0.5 m (before the 4 B per cell, D:
loop 3 km 879,994 + 7,575 x 4 = 910,294 B, 39 % smaller). Share of nodes per chain-follow: 0.49 to 0.52 (M).

Device side: a 256 m cell body is at most 1,138 B in these files, under the 2,048 B body limit of the far map reader. The
rider needs 1 to 4 cells instead of 3 x 3 (D: the near limit is 1,940 units and a cell is 4,096 units). A line walk that
leaves a cell must decode the next cell body. RAM: one body buffer; the frame already has a 4,096 B PSRAM buffer
(`GL_BUF`). The page cache (48 x 1 KB) holds the bodies. Reads per frame, decode time and code size of B are not
measured. Reference sizes in area 2 today (M, same compiler): `gl_bodies` 565 B, `gl_var` 56 B, `gl_unzig` 22 B. B can
reuse them, but `wb_scan` and `wb_read_point` must be written again.

### C. Thinning tolerance

Way-back bytes with the same format (M, `thinWayback` with other tolerances):

| Model | 2 m | 4 m | 6 m |
|---|---:|---:|---:|
| loop 3 km | 1,484,116 | 1,342,348 (-9.6 %) | 1,286,428 (-13.3 %) |
| ew 3 km | 748,716 | 678,420 (-9.4 %) | 651,044 (-13.0 %) |

A stored piece can then be up to the tolerance away from the street, and the 15 m match loses that margin. A tolerance
that grows only beyond 1 km of the route gives less than the table. Not measured. Small gain; keep 2 m unless a file is
just over the limit.

### D. Interim without firmware: one 65 km window

The page keeps only the route part inside the best 65 km x 65 km window and drops every node whose next chain leaves the
window. A rider outside the window gets `WB_NO_STREET` and the stock display. This keeps the contract and needs no
firmware. It gives a way back on part of a long route only. Bytes and coverage are not measured.

### Rejected or not worth it now

- Frames per route section (route km): the device must choose a section, and sections overlap on loops and at a shared
  start and finish. A section tree leads only to its own route part, so the answer is not the nearest route. It also
  stores overlap twice. One frame with modular coordinates (A) removes the need.
- Tiles with cell-local node ids (Valhalla style): the next must name a cell and a local index, and the walk must look up
  that cell. A gives the same range with a global u24 index and no lookup.
- Wider absolute fields only: the 64-bit record has no free bit. A 9 or 10 byte record costs +12 to +25 % bytes. A gives
  more range at 8 B.
- Coarser stored coordinates (1/4 or 1/2 m with the same 19 bits): 131 or 262 km per axis, but the next gap stays.
- Junction nodes only, geometry from the far map: after thinning, 54 to 61 % of the nodes are fixed anyway (route nodes,
  junctions, leaves, extra ends; M, `s5_share.mjs`). The far map has no lines within the detail reach (300 m), uses a
  2.5 m simplification, and its caps can remove lines. The way back would then depend on an optional layer. This breaks
  the rule that optional context must not remove native guidance.
- Compact routing labels (interval routing, Thorup-Zwick): there is one target set (the route), so the routing table is
  already one next per node. Chain order in B is the cheap part of interval routing.

## 3. Bytes for 50, 100 and 200 km

The way-back section grows with route km. Per km rates of the version 3 section (M, D):

| Data | 1 km | 2 km | 3 km |
|---|---:|---:|---:|
| Duesseldorf loop (114 km) | 5.3 KB/km | 9.2 KB/km | 13.0 KB/km |
| Duesseldorf small loop (57 km) | 6.5 KB/km | 11.6 KB/km | 15.7 KB/km |
| Duesseldorf ew (38 km) | 8.1 KB/km | 13.9 KB/km | 19.7 KB/km |
| 70 km test route, page (C, `js/wayback_thin.js`) | not measured | not measured | 15.3 KB/km |

Way-back section estimates (D: loop rate x km for the low value, small loop rate x km for the high value; B = A x 0.61):

| Route | A, 1 km | A, 2 km | A, 3 km | B, 3 km |
|---|---:|---:|---:|---:|
| 50 km | 0.26-0.33 MB | 0.46-0.58 MB | 0.65-0.79 MB | 0.40-0.48 MB |
| 100 km | 0.53-0.65 MB | 0.92-1.16 MB | 1.30-1.57 MB | 0.79-0.96 MB |
| 200 km | 1.05-1.30 MB | 1.85-2.33 MB | 2.60-3.14 MB | 1.59-1.92 MB |

The whole route file also holds the route, the detail map, the far map and the climb chart. Measured whole files (C):
70 km at 3 km 2,560,000 B; 186 km rural at 2 km 3,887,104 B; 255 km rural with the way back off 2,351,104 B. The README
rates for a mixed route are about 12, 18, 27 and 36 KB per km for off, 1, 2 and 3 km.

Longest mixed route under 4,000,000 B (D: 4,000,000 B divided by the README rate per km. For B, the way-back part of the
rate is 15.3 KB/km at 3 km (cited), 0.71 x that at 2 km and 0.40 x that at 1 km (loop ratios above), and B saves 40 % of it):

| Reach | A (= version 3 bytes) | B |
|---|---:|---:|
| 1 km | about 220 km | about 260 km |
| 2 km | about 150 km | about 175 km |
| 3 km | about 110 km | about 135 km |

For the 255 km rural route (D): way back off is 9.2 KB/km. The 186 km rural file adds 11.7 KB/km at 2 km. A 2 km way back
for 255 km is then about 5.3 MB, over the limit. At 1 km, with about half that increment, the file is about 3.8 MB, close to
the limit. So A may keep a 1 km way back for 255 km rural; B gives margin. A page build of the 186 km and 255 km routes with the
version 4 encoder settles this.

Send time (D, README 5.7 KB/s): 4,000,000 B takes about 12 minutes over Bluetooth.

## 4. Device cost, firmware impact, migration

| | A, modular node | B, varint bodies | D, window |
|---|---|---|---|
| Reads per frame (host, fresh mount, no cache) | same as version 3: p50 125-135, max 362-404 (M) | not measured | same as version 3 |
| RAM | engine +8 B, stack unchanged (no new local buffer) | one body buffer (PSRAM `GL_BUF` exists) | none |
| Code | +99 B object (M) | not measured; rewrite of scan and walk | none |
| Firmware change | `node_parse`, `load_node`, `wb_scan` (cell centre), `wb_commit` (walk start), `wb_read_point`, version check | new core reader | none |
| Page change | encoder, thinning on version 4 bits, error text, README row | new encoder | window choice in `js/wayback.js` |
| Migration | version 4: old firmware refuses it (`wb_mount` returns 0, text `wb7`, stock display; the far map is a separate section and stays). New firmware refuses version 3 unless both are kept (cost not measured). Send version 4 files only after the image ships | same as A, larger | none |
| Risk | the core cannot detect a node in the wrong cell or a piece over 1,700 units; the encoder must keep its checks and host tests | decoder bugs; body size cap | partial coverage |

Behaviour contract of A (unchanged from version 3):

- Normal behaviour: a line only along stored pieces, from the piece within 15 m, with the ride distance of the tree.
- Admission: `wb_mount` checks magic, version 4, route identity, scales, section sizes and the sentinel. A next index out
  of range fails the read (`WB_READ`), as today.
- Unavailable state: no piece within 15 m, a read error, or a refused file gives `WB_NONE` and the stock red line.
- Restoration: removing the file or `wb_unmount` restores the stock behaviour. The core writes nothing.

No invented line: A and B change only the encoding. Every drawn point is a stored node.

## 5. Generation quality: tag-based edge costs

Test (M, `s4_weight.mjs`): tree A with weights only on admitted edges. Main roads (trunk, primary, secondary) x1.5,
x1.1 with a cycle lane tag; tertiary x1.2 (x1.0 with a lane); cycleway or `bicycle=designated` x0.85; service x1.2;
unpaved surface or track grade 2-3 x1.3; steps x3. The stored distance stays true metres along the chosen path, so the
format and the core do not change. The strict bicycle policy is unchanged.

| Route | Reach | Next changed | Stored nodes lost / gained | Extra ride p50 / p90 / p99 / max |
|---|---|---:|---|---|
| small loop | 1 km | 3.0 % | 448 / 151 | 0 / 18 / 199 / 436 m |
| small loop | 3 km | 4.3 % | 333 / 163 | 3 / 119 / 360 / 855 m |
| ew | 1 km | 3.4 % | 213 / 189 | 0 / 40 / 157 / 468 m |
| ew | 3 km | 4.8 % | 233 / 374 | 11 / 206 / 406 / 1,061 m |

Evidence needed before a change:

- Ground truth: on recorded detours, the way the owner actually rode back, against both trees.
- Tag completeness: the share of main roads with a cycle lane tag and of tracks with a surface tag in the target regions.
  A missing tag counts as "no lane" and pushes riders off a road that has one.
- Consistency: the core chooses the end of an extra piece and applies `WB_TIE` by metres, not by cost. A weighted tree
  can disagree with that choice. A replay with the jump harness of `wayback-behaviour-2026-11-25.md` must show no new
  jumps.
- The ride distance on the screen stays metres. A longer line must be acceptable to the owner.

## Prior art

| System | Idea | Fit for this unit |
|---|---|---|
| Valhalla tiles (`baldr/graphid.h`) | GraphId = 3 bits level, 22 bits tile, 21 bits id in the tile; three tile levels of 4, 1 and 0.25 degrees | Tile-local ids remove the global range limit. A gets the same with modular coordinates and a global index, without a tile lookup |
| OsmAnd OBF routing (`OBF.proto`) | `RouteDataBox` tree; root box absolute, children delta; points as sint32 deltas from the box corner, then from the previous point; ids in a delta-coded `IdTable`; separate `basemapBoxes` | Basis of B. The basemap layer is the "coarse far data" idea; here the far map already plays that part for display only |
| Flow-field tiles (games, for example Emerson, "Crowd Pathfinding and Steering Using Flow Field Tiles", Game AI Pro, 2013) | Per tile: a direction field to the goal and an integration (distance) field; tiles joined by portals | Tree A is a flow field on the street graph. Per-tile storage with local data is the same idea as B |
| Interval and compact routing | Node numbering (DFS order) makes the next hop implicit | Chain order in B: about half of the nodes need no next reference |
| Garmin IMG routing (NOD) | Public reverse-engineering notes describe routing nodes in blocks with references between blocks | Not verified in this study |

## Recommendation

1. Build A as its own deliverable: version 4 encoder in the page, the core change, host tests (equality with version 3 on
   the same layout, a long synthetic file, out-of-range next, a piece at 1,700 units). Take the middle latitude for
   `lon_u`. Keep the 3, 2, 1 km fallback and the file limit.
2. Measure the 186 km and 255 km routes with the version 4 page build. Then decide B. B is worth it only if the owner
   wants 2 or 3 km on routes above about 150 km.
3. Keep D (one window, page only) as an option if the firmware release must wait.
4. Do not change edge costs until the ground-truth test exists.

## Gaps

- No real route above 65 km on this machine. The Duesseldorf cells cover about 28 km x 34 km. Long files are synthetic
  copies of real models.
- No rural route of the target length. The rural density comes from one 12 km lab file made on 25 Nov.
- File-size estimates for 100 and 200 km and the reach limits are derived, not measured.
- The version 4 core ran on the host only. Linked code size, device read time and stack use are not measured.
- B is a byte measurement only. No B reader exists. Its reads, decode time and code size are not measured.
- Phone build time and memory for 200 km are not measured. In Node, one tree for a 224 km zigzag in the same cells took
  16.6 s; the graph had 469,214 nodes.
- The cos(latitude) error of one frame is computed, not measured on the device.
- Tag-based costs: no rider ground truth, no tag-completeness audit.
- The host harness with AddressSanitizer fails under `LD_PRELOAD=libgtk3-nocsd.so.0` on this machine. The way-back tests
  pass (48 of 48) with that variable unset.

## Commands (scratch, not in the repository)

- `s1_cells.mjs`: converts the cells of the region file with `tools/region_node.mjs`.
- `s2_build.mjs`: street graph from the cells (`cellAnswer`, `captureRoutingSnapshot`, `buildTransitionGraph` with the page
  way policy), street-following test routes (shortest path between waypoints given as box fractions), models at 1, 2, 3 km.
- `s3_stats.mjs`: version 3 bytes, gaps, rows, thinning tolerances, B sizes.
- `v4enc.mjs`, `cmp.mjs`, `long.mjs`: version 4 prototype encoder and core comparisons (scratch copy of `wayback.c`).
- `s4_weight.mjs`: weighted tree (scratch copy of `js/wayback_tree.js`).
- `s5_share.mjs`, `nb.mjs`: fixed-node share, cell counts, lab file rows.
- `env -u LD_PRELOAD node --test tools/test_wayback_format.mjs tools/test_wayback_core.mjs tools/test_wayback_thin.mjs tools/test_wayback_tree.mjs`: 48 pass.
