# Way back format 4: design (3 Dec)

Status: deliverable 1 built and host-tested on 3 Dec (`docs/research/way-back-format4-results-2026-12-03.md`); the page
still sends version 3; no image built, no unit test yet. Section 3 changes in the build: results section 3.
Sources: `docs/research/way-back-long-routes-2026-12-03.md` (A, B), `way-back-facts-2026-12-03.md`,
`rejoin-algorithms-2026-12-03.md`, `way-back-section-bytes-2026-12-03.md`, `way-back-shared-streets-2026-12-03.md`.

## 1. Decision summary

- The method stays: a reverse shortest-path tree to the route, made on the page, with a bounded lookup on the unit. No
  published algorithm is better for one target set (the route).
- The far map stays as it is. Streets drawn from way-back data failed on reads (34 to 45 cache pages per screen against
  11 to 13, also on route) and on detail (9 to 13 % of far street length lost).
- Deliverable 1: format 4. Positions without the 65 km limit and per-cell varint bodies. It changes only the way-back
  section and its reader. The rider sees the same line and the same distance.
- Deliverable 2: join behaviour. It starts only after ride evidence (section 7).

## 2. Owner limits applied

| Limit | How format 4 meets it |
|---|---|
| File must not grow | Way-back section about 35 to 40 % smaller (ESTIMATE from B, re-measure with section 3 layout) |
| No loss of map detail | Detail map and far map do not change |
| Device limits first | One reader replaces the old one. Reads only off route, as today. Code must fit in 1,496 B free |
| Phone work | One encoder replaces the old one. Build time about the same (ESTIMATE) |

## 3. Format 4 layout

Little-endian. One frame and one origin as in version 3.

Header, 64 B: magic, version 4, route identity (16 B), frame (`lat0E7`, `lon0E7`, `latU`, `lonU`), cell count, node
count, extra count, body bytes. Change against version 3: the page computes `lonU` from the middle latitude of the
nodes, not from the origin. This halves the scale error on long north-south routes (about 5.5 % over 263 km).

Cell directory: 256 m cells (4,096 units of 1/16 m), the grid of the far map. One record per occupied cell: key u32
(row << 16 | column), body offset u32. Then a sentinel record. 8 B per cell (version 3: 12 B per 128 m cell).

Cell body, varints (LEB128) and zigzag:

1. Node count. First global node index of the cell (varint).
2. For each node, in chain order (a node is followed by its next node where possible):
   - dx, dy: zigzag delta in 1/8 m from the previous node; the first node from the cell corner.
   - head: bits 0-1 next kind (0 = route node, no next; 1 = next is the following node; 2 = next index follows), bit 2
     grey flag of the piece to next, rest reserved (0).
   - next index: global index, only when next kind is 2.
   - distance: ride distance to the route in 2 m steps (absolute, at most 6,000 m at 3 km reach).
3. Extra count, then each extra: local index of end a, global index of end b, length in 0.1 m, flags (grey, toA, toB).

Limits: global index up to 2^24 - 1 nodes. Coordinates up to 2^24 units per axis (1,048 km). Body at most 2,048 B (the
far map reader limit; largest measured 256 m body 1,138 B at 3 km). The encoder fails with the field name when a value
does not fit; the page then steps down the reach (`REACH_CHAIN`), as today.

Why absolute distance: the unit shows the ride distance at once. A delta to the next node needs the walk to the route,
which can cross many cells. Cost: about 1 B per node more than the measured B layout. Re-measure.

Precision: 1/8 m, as version 3. The 2 m thinning (`js/wayback_thin.js`) stays.

## 4. Unit reader

- Mount: check magic, version 4, route identity, header sizes and the sentinel. Version 3 is refused (section 6).
- Lookup: the cells within the scan limit of the rider (1,940 units, about 121 m, as version 3) are 1 to 4 cells of
  256 m (version 3: 3 x 3 cells of 128 m). Find each
  key by binary search in the directory. Decode each body into a node array in PSRAM.
- Match: the same rules as today. Nearest piece within 15 m, `WB_TIE` (2 m), `WB_BONUS` (20 m).
- Walk: follow next links for the line (at most 32 points). A next node in another cell decodes that cell.
- Cache: the 48-page page cache (`WC_PAGES`) holds the file pages. Add a small cache of decoded cells (4 to 8 cells,
  about 6 KB each, PSRAM). ESTIMATE.
- Reuse: far map varint code (`gl_bodies` 565 B, `gl_var` 56 B, `gl_unzig` 22 B). `wb_scan` and `wb_read_point` are
  written again. The version 3 node parser is removed.

## 5. Behaviour contract

- Normal behaviour: a line only along stored pieces, from the piece within 15 m, with the ride distance of the tree.
  The same as version 3.
- Admission: the mount checks above. An index out of range or a cut body fails the read (`WB_READ`).
- Unavailable state: no piece within 15 m, a read or decode error, or a refused file gives `WB_NONE` and the stock red
  line. The far map is a separate section and stays.
- Restoration: removing the file or `wb_unmount` restores the stock behaviour. The reader writes nothing.
- No invented line: every drawn point is a stored node.

## 6. Migration

- The unit reads only version 4 after the new image. Keeping the version 3 reader as well does not fit the code room
  (ESTIMATE; measure).
- Old route files with version 3 then show the stock red line. Owner decision: accept this, or resend the routes.
- The page sends version 4 only when the firmware image is version 4 capable. Until then it sends version 3.

## 7. Deliverable 2: join behaviour (gated)

Evidence today: host replay only. Line ends behind a forward rider in 16 to 48 % of parallel-street frames. No real
ride has confirmed it. AGENTS.md requires ride evidence before a matching change.

Step 1, evidence: record off-route episodes on rides with the existing test text, and replay them on the host.

Candidates, after evidence:

| Candidate | Unit state | Bytes | Risk |
|---|---|---|---|
| Join index per node; unit drops targets behind the exit progress minus a slack | Needs a trusted exit progress | +1 to 2 B per node | The trusted position failed in 512 moments before (loops, gaps) |
| Window trees: each tree is seeded only by the route ahead (for example 10 km); a node uses the tree of its local progress | None | about 1.5 to 2 x the section | Nodes at window edges; window length needs evidence |
| Heading-aware 15 m match | Heading, speed gate | 0 | Code room; parallel streets |

Format 4 is ready for these. The reserved head bits and a header flag carry the new fields, so deliverable 1 does not
wait for deliverable 2.

## 8. Tests and acceptance of deliverable 1

Host, before any firmware image:

1. Format 4 core against version 3 core: the same state, reason, distance and line points on 4,000 rider points per
   file (the harness of the long-routes study).
2. Bytes: section and file with `tools/section_bytes.mjs` for 50 km and 114 km at 1, 2 and 3 km. Accept: section
   smaller than version 3.
3. Long routes: the 244 km and 263 km synthetic files build and read.
4. Reads per off-route frame with the page cache, cold and warm. Accept: not worse than version 3.
5. Decode time per body on the host, and the number of cells per frame.
6. Code size, linked, `-DCC26_AREA2`. Accept: fits the free room with the old reader removed.
7. Stack of the new path. Accept: under the 512 B frame rule.

Unit, after the image: one stationary off-route check per reach (line, distance, test text `w` and reads). Normal
boot is not acceptance.

## 9. Open items

- Rural routes are not measured.
- Phone build time and memory are not measured.
- The decoded cell size and the cache size are estimates.
- Owner decisions: version 3 files after the image (section 6); start of deliverable 2 evidence (section 7).
