# Rejoin algorithms for the way back: devices, compact routing, join points, 3 Dec 2026

Status: web and literature research only. No source file changed. No device contact. No commit.
Evidence marks: S = sourced (URL in the line or in "Sources"). R = read in this repository (file named).
I = inferred by the author; not measured. "Gap" = no evidence found.
All byte numbers marked I are estimates. They are not measurements and not hardware maxima.

## Answer

1. No product documents an exact join-point rule. Garmin is the only one with explicit choices:
   rejoin where you left, skip to the next logical rejoin point, or cut across to a later point (S, forum).
   The others say "shortest path back" or "closest point" and get user complaints about U-turns and
   loops back to the point of departure (S). The common failure is the same as ours: the target ignores progress.
2. Compressed path databases, contraction hierarchies, transit nodes and distance oracles solve many-to-many
   queries. Our query is many-to-one (to the route). For one target set, the best possible "first-move table"
   is exactly one reverse shortest-path tree. So the gain is not a new algorithm. The gain is a denser tree encoding.
3. Owner constraint (no file growth, no map-detail loss): the strongest option is to stop storing node positions
   in the way back. The far map already draws the same bike ways (same `bikeWay` rule, R `js/far_map.js`) out to the
   way-back reach. A tree stored as "direction per map edge" plus a few distances per junction can reuse that geometry.
   Estimate: 10 to 60 KB for 50 km at 1 km reach, against about 900 KB today (I). The freed bytes stay free
   or pay for progress-aware windows (item 4).
4. Join points: progress must enter the data. Two cheap ways: (a) per-node join index (route position where the tree
   path meets the route), checked on the device against current progress; (b) several small trees, each seeded only
   by one window of the route ahead. With edge-direction encoding, (b) costs a few KB per window (I).
5. Off-graph and the 15 m snap: use heading-aware matching with hysteresis, and a straight-line fallback to the
   nearest tree node that is "ahead". Never invent a distance or turn: show the line as a line, not as a route.

## 1. How devices and apps rejoin

| Product | Documented join behaviour | Mark |
|---|---|---|
| Garmin Edge (530/830/1030+/540) | On off-course, a prompt. Options: rejoin where you left, skip to next logical rejoin point, cut across further downstream. Edge 540 manual: first option "shortest route back to the course", auto-start after 10 s. Option "Pause Navigation" until back on course. | S [G1][G2][G3] |
| Garmin, older (Edge 800) | Routes back to the point where the rider left; users dislike it. Some firmware recalculated to the course end instead. | S [G3] |
| Garmin GPSMAP H1i (not Edge) | Firmware change: "Automatic" routes to the departure point even near the destination; "Prompted" is the workaround. | S [G4] |
| Hammerhead Karoo 2 | Staff: reroutes to "the closest point of the Route". Users: often back toward the departure point; an older (spring 2021) version "joined the route ahead in a logical way". Rerouting can be switched off; then only "Off route". | S [H1][H2][H3] |
| Wahoo ELEMNT/BOLT/ROAM | "Shortest path back on track". Detects rejoin later along the route. Known bug: endless reroute to the departure point after rejoin. "Route to start" and "Retrace to start" are separate. | S [W1][W2][W3] |
| OsmAnd | Follow-track: start at track start or "nearest point". Recalculates after deviation. "Pass along entire track" forces return to the last track point (backtrack). Users report wrong-direction guidance then U-turn. Strict mode follows the line without recalculation. | S [O1][O2] |
| Komoot | "Automatic re-routing if you go off track". Join rule not documented. | S [K1], rule is a gap |
| RideWithGPS, Bryton, Magene, iGPSPORT | No public description of the join rule found. | Gap |
| HERE routing API | Has a "returnToRoute" mode after deviation (page found by search; returned 404 when read). | S (title only) [HE1] |

Patterns (I, from the reports above):
- "Nearest point" without progress gives U-turns and rejoins at already-ridden parts. All vendors get this complaint.
- "Point of departure" is stable but long. Users reject it after long detours.
- Garmin's "next logical rejoin point" is the accepted middle. It is progress-aware: a point ahead of the departure.
- Every vendor recognises a rejoin anywhere ahead, independent of the planned target. This removes the cost of a
  wrong target: the rider is free to rejoin earlier or later.
- An "off" switch is a common request. A plain "Off route" plus a bearing is acceptable to many riders.

## 2. Compact precomputed routing

| Technique | Size (literature or estimate) | Device cost per lookup | Fit to one target set |
|---|---|---|---|
| CPD / first-move table (Botea; Copa) | All-pairs first moves, compressed "below 1 %" of the raw table [B1]. | One table read per step. | Poor. All-pairs is not needed. One row toward the route = our tree. (I) |
| SRC (Strasser, Harabor, Botea) | Run-length encoding of each first-move row; node order sets the run count [B2]. | Binary search in one row per step. | Idea transfers: RLE of "next direction" in a good node order. (I) |
| Contraction hierarchies (Geisberger et al. 2008) | Graph plus shortcuts, about the size of the graph again (I, common report). | Bidirectional search, heap and labels in RAM. | Poor. Needs graph and search on device. Solves a problem we do not have. (I) |
| Transit node routing | Large distance tables per access node. | Table lookups. | Poor. Built for long-range queries. (I) |
| Distance oracles (Thorup-Zwick) | Super-linear in nodes. | Fast. | Poor for size. (I) |
| Reach-based pruning | Per-node reach value, 1-2 B. | Prunes an on-device search. | Not needed: we do no search on device. (I) |
| OsmAnd OBF routing sections | Tiled, delta-coded road data; the phone runs A* on it. | Phone RAM and CPU. | Poor for an MCU. Idea transfers: route data shares tiles with map data. (I) |
| Valhalla tiles | Hierarchical graph tiles, three levels. | Server or phone search. | Poor for an MCU. (I) |
| Our tree, v3 | 8 B per node, about 900 KB for 50 km at 1 km (R `docs/research/way-back-long-routes-2026-12-03.md`). | Cell read, follow next. | Good fit. Too large; overflows above about 60 km per axis (R). |
| Tree, per-cell varint (v4 step 2) | 39 to 47 % smaller than v3 (R). | Decode one cell. | Good. Still duplicates map geometry. |
| Junction-only tree on map edges (this report) | See section 4. 10 to 60 KB for 50 km at 1 km (I). | Snap to a map polyline, read 1 direction code, walk polylines. | Best fit. Depends on map topology (risk). |

Encoding notes (I):
- Hilbert or Morton order of junctions makes neighbours close in the file. Next links become small deltas; varint
  then gives 1 B for most links.
- A tree is fully defined by its edge directions. Per graph edge between two junctions, three cases exist:
  flow to end A, flow to end B, or a split point inside the edge (both ends flow outward). Two bits per edge,
  plus an offset for split edges.
- Ride distance does not need storage per node. Store it per junction (varint, 8 m steps: 1-2 B). Interpolate along
  the polyline on the device.
- Geometry inside an edge does not need storage. The map already holds it.

## 3. Join-point selection

Problem cases (from the task and from the device reports): target behind the rider, U-turns, target jumps,
rejoin at an already-ridden part, loops, out-and-back, shared start/finish.

Candidate rules:
- Progress-aware cost (I). Join cost = ride distance to route point j + mu * max(0, j - p) for skipped route
  + nu * max(0, p - j) for repeated route, with p = current progress. Garmin's "next logical rejoin point" behaves
  like a small mu and a large nu (S [G3], behaviour only; formula is inferred).
- p is not known at generation time. Two ways to bring it in:
  (a) Store the join index j (route position, 16 bits or varint delta) per junction. The device rejects a tree
  path with j < p - slack. Fallback: next candidate in a small list, or straight line to the route ahead. Cost:
  about 2 B per junction (I).
  (b) Window trees. Seed tree k only with route points in window [k*L, k*L + W]. The device uses the window that
  holds p + d_ahead. Each tree covers only the reach box of its window, so the total is about (W / L) times one tree.
  With L = 5 km and W = 10 km: about 2x one tree (I). With edge-direction encoding this stays small.
- Multi-source Dijkstra with per-route-index labels: one pass, label = (cost, j). This is how (a) is built. It
  costs nothing extra on the phone (I).
- Loops and out-and-back (I): the same street can carry two route indices. Seed with both. The device chooses the
  index nearest above p. Never infer arrival from proximity to the shared start/finish (AGENTS.md rule).
- Hysteresis against jumps (I): keep the current target until a new target is better by a margin (for example
  10 % of ride distance and at least 50 m), or until 3 consecutive fixes agree. Wahoo's endless reroute bug
  (S [W2]) shows the opposite failure: state that does not release. Release the target as soon as the rider is
  on the route at any j >= p - slack.
- Heading-aware snap (I): among polylines within 15 m, score = distance + k * heading difference. Ignore heading
  below about 2-3 m/s (GPS heading noise). This stops snaps to a parallel path or to a crossing street.
- Funnel or corridor (I): inside a band of, say, 50 m around the route, do not route. Show "back on route" or
  the route line only. This removes most small-detour U-turn prompts.
- Off-graph (I): straight line to the nearest tree junction whose j >= p - slack, drawn as a line with an air
  distance label. Do not add the line length to the ride distance as if it were a street.

## 4. Lightweight alternatives without a full graph on the device

A. Edge-direction overlay on map polylines (recommended, I).
   Normal behaviour: the device snaps to a far-map or detail-map polyline within 15 m, reads the direction code of
   that edge, and draws the path by walking polylines to the next junction, then reads that junction's code.
   Data per junction: next-edge index (2-3 bits, local degree), distance (1-2 B), optional join index (1-2 B).
   Estimate for 50 km at 1 km reach, 100 km2, 50 to 300 bike junctions per km2: 5,000 to 30,000 junctions,
   2 to 5 B each = 10 to 150 KB; typical 30 to 60 KB (I). Today: about 900 KB (R).
   Admission: only where the map edge holds a junction that both layers agree on (exact quantised vertex).
   Unavailable state: no code for this edge, then straight line to the nearest coded junction ahead.
   Risk: the far map is simplified (LINE_TOL 2.5 m), cut at 256 m cells, and starts 280 m from the route; the
   detail map uses a different codec (R `js/far_map.js`, `js/map_codec.js`). Neither layer stores junction
   identity today. The generator must keep junction vertices in both layers and emit a junction id per vertex.
   Shared OSM node identity must establish the junction (AGENTS.md); exact coordinates are a proxy only.
B. Junction decision table keyed by junction id (I).
   Like A, but the device does not walk polylines. It only says "at the next junction: left, 1.2 km".
   Needs a junction position list (3-4 B delta per junction) if map vertices cannot be reused. 20 to 120 KB (I).
   Risk: the rider sees no line between junctions; a missed junction needs a new snap.
C. Coarse grid of direction hints (I).
   For each 64 m or 128 m cell: one bearing to the next tree node and one distance. 100 km2 / (128 m)^2 = about
   6,100 cells x 2 B = 12 KB. Cheap and robust, but not street-exact. It may point through a river or a block.
   Use only as the off-graph fallback, labelled as a direction, not a route.
D. Hybrid (I): A on the street graph, C off-graph, straight line as the last fallback.

## 5. Owner constraint: no file growth, no map-detail loss

| Candidate | Reuses map data | Net byte change for the whole file (50 km, 1 km reach) | Mark |
|---|---|---|---|
| v4 modular node (current plan) | No | 0 (same 8 B per node); removes the 60 km limit only | R |
| v4 + per-cell varint tree | No | -39 to -47 % of the way-back section, about -350 to -420 KB | R, D |
| A. Edge-direction overlay | Yes: geometry and topology of far and detail maps | About -840 to -890 KB, plus +1 to +3 % in map bytes for kept junction vertices and ids | I |
| A + window trees (2x) | Yes | About -780 to -860 KB | I |
| A + join index per junction | Yes | About -800 to -870 KB | I |
| B. Junction table with own positions | Partly (no geometry) | About -780 to -880 KB | I |
| C. Direction grid alone | No | About -890 KB, but not street-exact; fails the "never invent a turn" rule as primary guidance | I |
| CH / CPD / TNR on device | No | Growth; a graph or tables plus search code | I |

Note: the far map today ends at the way-back reach and draws the same bike ways (R `js/far_map.js`, `bikeWay`).
So the street geometry for the way back is already in the file. Today the way back stores it a second time.

## Remaining gaps

- No vendor documents a join formula. RideWithGPS, Bryton, Magene and iGPSPORT: no source found.
- Junction density of the bike graph per km2 in our test regions: not measured. All A/B sizes depend on it.
- Whether far-map simplification and cell cuts keep every junction vertex: not measured.
- Device CPU to walk polylines per fix: not measured. Edge walks are bounded by cell size; estimate only.
- Window length L and penalties mu, nu, hysteresis margins: no evidence; need replay on recorded detours.

## Sources

- [G1] Garmin Edge manual, Rerouting a Course: https://www8.garmin.com/manuals/webhelp/GUID-5951C9F9-0E2E-4ECC-A508-6F93D026685D/EN-US/GUID-62C3249E-F56E-467B-A9DA-83D907CDF4E6.html
- [G2] Garmin Edge 540 manual, Rerouting a Course: https://www8.garmin.com/manuals-apac/webhelp/edge540/EN-SG/GUID-CB199089-242C-4E6E-9A2F-987DC789F086-2138.html
- [G3] Garmin forum, Edge 830 rerouting: https://forums.garmin.com/sports-fitness/cycling/f/edge-830/229868/navigation-rerouting---bit-rubbish-or-am-i-missing-something ; Edge 1030 Plus rejoin: https://forums.garmin.com/sports-fitness/cycling/f/edge-1030-plus/309269/how-to-rejoin-a-course
- [G4] Garmin forum, GPSMAP H1i recalculating: https://forums.garmin.com/outdoor-recreation/inreach/f/gpsmap-h1i-plus/442466/recalculating/2055749
- [H1] Hammerhead, Navigation off-course rerouting options: https://support.hammerhead.io/hc/en-us/community/posts/360049596313/comments/360012694834
- [H2] Hammerhead, Improve (and disable) rerouting: https://support.hammerhead.io/hc/en-us/community/posts/18663299562523/comments/27033756137883
- [H3] Hammerhead, Karoo 2 re-routing: https://support.hammerhead.io/hc/en-us/community/posts/19973336740635-Karoo-2-Re-routing
- [W1] Wahoo, Routes with ELEMNT ACE, BOLT 3, ROAM 3: https://support.wahoofitness.com/hc/en-us/articles/22710659712658
- [W2] Wahoo forum, BOLT v2 rerouting issue: https://wahoox.forum.wahoofitness.com/t/wahoo-elemnt-bolt-v2-rerouting-issue/25848
- [W3] Wahoo ELEMNT ROAM instructions: https://blog.wahoofitness.com/instructions/elemnt-roam
- [O1] OsmAnd docs, Navigate by Track: https://docs.osmand.net/docs/user/navigation/setup/gpx-navigation
- [O2] OsmAnd group, return to missed waypoints / backtrack: https://groups.google.com/g/osmand/c/J2PHEkm6A14 ; https://groups.google.com/g/osmand/c/QEiKMp95WSQ/m/tf2RPwYbCQAJ
- [K1] Komoot features: https://www.komoot.com/features
- [HE1] HERE, adjust route after deviation (404 when read): https://docs.here.com/routing/docs/adjust-route-after-deviation
- [B1] Botea, Ultra-fast optimal pathfinding without runtime search (AIIDE 2011): https://ai.dmi.unibas.ch/research/reading_group/botea-aiide2011.pdf
- [B2] Strasser, Botea, Harabor, Compressing Optimal Paths with Run Length Encoding (JAIR 2015): https://doi.org/10.1613/jair.4931
