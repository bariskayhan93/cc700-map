# Way back: far map streets from the way-back cells (3 Dec)

Step 2 of the way-back plan. Host research only. No firmware change. No device test.
Idea under test: the far map draws its streets from the way-back links. The far map section keeps only water lines and areas.
Prior study: `map-layers-2026-11-24.md` sections 9, 10 and 12.2 ("WP 7 option C"). This note updates it to the current code.

Region: BBBike Duesseldorf (28 Nov). Routes: the 50.0 km piece of step 1 and the 114.1 km loop. Layers: names, signals, paths.
The route files and the screen files stay out of the repository. The tools print totals only.

Commands:

```
REGION=Duesseldorf.osm.pbf node tools/shared_streets.mjs l50.route.json 1,2,3 5 OUT
REGION=Duesseldorf.osm.pbf node tools/shared_streets.mjs loop.route.json 1,3 1 OUT
env -u LD_PRELOAD cc -O2 -DHOST -I firmware/common -I firmware/raster -I firmware/view -I firmware/wayback \
  tools/shared_streets_host.c firmware/wayback/{wb_far,wb_grey,wayback}.c firmware/raster/raster.c firmware/view/view.c -lm -o shared_host
./shared_host OUT/l50.route_R_far.bin OUT/l50.route_R_farns.bin OUT/l50.route_R_screens.bin 3.0 50
```

## What is new against 24 Nov

- A geometric match per street, per class, in both directions. 24 Nov had byte scaling only.
- Build times of the page steps on the current code.
- Read counts in 1 KB cache pages (`WC_PAGE`, `firmware/wayback/wb_cache.h`). 24 Nov counted raw read calls before the page cache existed.
- A host draw time with the real `fm_draw` and `rs_line`.
- The class field: version 3 has no free bit for it (see "Format").

## 1. Street match (MEASURED, 50 km)

Method: far street lines (`cls <= FAR.PATH` after `readFar`) sampled every 5 m. A sample matches when a way-back link (tree link `node -> next` or extra link) is within 3 m. Both layers are in the far frame (the frames are not the same: the way-back frame comes from the nodes, the far frame from the box; the tool converts through E7).

| Reach | Far street km | Length without link | Points without link | MAIN | MINOR | CYCLE | TRACK | PATH |
|---|---|---|---|---|---|---|---|---|
| 1 km | 741 | 12.9 % | 13.9 % | 2.5 % | 7.1 % | 6.2 % | 29.7 % | 22.5 % |
| 2 km | 1,751 | 10.1 % | 11.5 % | 1.1 % | 6.2 % | 5.8 % | 17.5 % | 20.2 % |
| 3 km | 2,698 | 8.7 % | 10.5 % | 1.3 % | 6.0 % | 5.3 % | 12.0 % | 18.1 % |

The class columns give the length without link. The 114 km loop gives the same shares: 12.8 % (1 km) and 7.7 % (3 km). MEASURED.

Causes of the missing length, in km (1 / 2 / 3 km reach). MEASURED by the rules below:

| Cause | Rule | km |
|---|---|---|
| No way-back cell | the 128 m cell of the sample has no stored node | 48 / 74 / 77 |
| Admitted street, not stored, ride class | nearest snapshot way is `ride` under `bikeWay` | 25 / 52 / 82 |
| Admitted street, not stored, exit class | nearest snapshot way is `exit` (tracks, paths) | 14 / 32 / 49 |
| Geometry | a link at 3 to 10 m | 8 / 18 / 27 |
| Access policy | `wayPolicy` rejects the way (motorroad, unknown direction) | 0.2 / 0.3 / 0.5 |

- The tree stores a node only when its ride distance is at most two times the air reach (`js/wayback_tree.js`, seeds). The far map keeps every way within the air reach. So streets behind a river, a railway or a long detour are not in the way back. The model has 24,142 / 27,701 / 30,325 graph nodes with no way to the route. MEASURED.
- Exit ways (tracks, paths) are often leaves or have no admitted direction. This explains most of the TRACK and PATH misses. ESTIMATE from the class split.
- Access policy is almost the same in both layers. Both use `bikeWay` (`js/far_map.js` `farClassOf`). MEASURED (under 0.1 %).
- Thinning (2 m) and the far simplification (2.5 m) cause only about 1 % of the length. Cell clipping causes no loss: both builders split at cell borders and keep the border points. READ.
- So the shared far map shows only streets that lead back to the route. It loses 9 to 13 % of the far street length. Most of it is tracks and paths. This is a visible change of the context map. The owner must accept it.

Reverse match: way-back links in the far band (air distance to the route 280 m to the reach), with no far street within 3 m. MEASURED:

| Reach | Link km, all | Link km in the band | Band links without far street | Main part |
|---|---|---|---|---|
| 1 km | 1,002 | 651 | 1.1 % | MAIN 280 to 430 m (the detail map draws it) |
| 2 km | 2,015 | 1,643 | 4.4 % | MINOR 29 km, MAIN 14 km |
| 3 km | 2,928 | 2,565 | 4.2 % | MINOR 51 km, MAIN 19 km |

The far fit removed no line in these builds (`removedLines` 0). The new lines are few. About 33 % (1 km) of all link length is inside 280 m of the route. The detail map covers it there.

## 2. Page build time (MEASURED, desktop CPU, median of 5)

| Reach | `waybackSource` | `addWayback` | `farSection` | far without streets | Current total | Shared total |
|---|---|---|---|---|---|---|
| 1 km | 2.3 s | 7.7 s | 3.0 s | 0.8 s | 13.0 s | 10.8 s |
| 2 km | 2.6 s | 9.4 s | 3.2 s | 1.0 s | 15.2 s | 13.0 s |
| 3 km | 2.4 s | 9.9 s | 5.9 s | 3.8 s | 18.2 s | 16.1 s |

"Shared total" uses the far map without streets. It does not include the class per link. A nearest-way lookup per link took well under 1 s in the tool. ESTIMATE. The shared build is about 2 s faster. Phone time is NOT MEASURED. An earlier note gives 54.5 s for the region conversion in a desktop browser.

## 3. Unit draw cost, current against shared

Screens: one rider position every 1 km on the route (route heading), and one at half the reach to the side (heading 90 degrees). 98 screens per reach. Far cells come from `greyCells` (24 cells, level 15 screen 740 x 786 m). Way-back cells are the 128 m cells that touch the same screen rectangle. Links drawn: the links of these cells with one end in the screen. "Band" links: at least one end with ride distance of 280 m or more (`distM`, a value the unit has). Pages: distinct 1 KB pages of the section (cell records, row search, bodies or node blocks, extras, `load_node` targets).

Line work (`lineWorkBound`, 2.5 m per px) and points per screen, p50 / p90 / max. MEASURED on the host:

| Reach | Current far work | Shared work (areas + band links) | Current points | Shared points |
|---|---|---|---|---|
| 1 km | 16.8k / 35.0k / 45.6k | 13.3k / 24.8k / 38.2k | 652 / 968 / 1,205 | 632 / 897 / 1,137 |
| 2 km | 23.7k / 56.6k / 72.9k | 16.4k / 35.2k / 48.1k | 717 / 1,142 / 1,760 | 689 / 997 / 1,337 |
| 3 km | 26.7k / 68.2k / 86.5k | 17.0k / 38.6k / 48.7k | 775 / 1,396 / 2,111 | 678 / 1,063 / 1,710 |

No screen is over `pixCap` 150,000 or `ptCap` 4,096 in either case. Without the band filter the links give 24k work at p50 (all links of the cells).

Host draw time, real `fm_draw` and `rs_line` (`tools/shared_streets_host.c`, 3.0 m per px, mean of 98 screens, 50 repeats). MEASURED on a desktop CPU:

| Reach | Current `fm_draw` | Shared: `fm_draw` without streets | Shared: band links | Shared total |
|---|---|---|---|---|
| 1 km | 206 us | 159 us | 26 us | 185 us |
| 2 km | 235 us | 165 us | 38 us | 203 us |
| 3 km | 244 us | 166 us | 41 us | 207 us |

The harness reads the far file through `fseek`. The way-back links come pre-decoded: the node parse and the page reads of the way back are NOT timed. On the unit the far map took 24 ms: open 6, draw 17, of which lines 4 ms (`wayback-cache-2026-11-25.md`, MEASURED 24 Nov). So drawing changes by about 1 to 2 ms on the unit. ESTIMATE. Draw time is not the constraint.

Reads per screen in 1 KB pages, p50 / p90 / max. MEASURED on the host (page model, alignment to the section start):

| Reach | Current far | Shared: far without streets | Shared: way back | Shared total | Screens over 48 pages |
|---|---|---|---|---|---|
| 1 km | 11 / 14 / 16 | 10 / 13 / 14 | 24 / 32 / 39 | 34 / 44 / 52 | 3 of 98 |
| 2 km | 12 / 15 / 17 | 11 / 13 / 16 | 29 / 38 / 44 | 40 / 50 / 56 | 17 of 98 |
| 3 km | 13 / 16 / 17 | 12 / 14 / 15 | 33 / 42 / 45 | 45 / 55 / 60 | 25 of 98 |

Loop: 36 / 46 / 54 pages at 1 km (9 of 226 screens over 48), 46 / 55 / 61 at 3 km (75 of 226). MEASURED.

- Cold frame at 1.2 ms per read: current 13 to 20 ms. Shared 41 to 54 ms at p50, up to 73 ms. ESTIMATE from the page counts.
- 24 Nov gave 370 to 830 raw reads for a cold frame. That was before the page cache. With the current cache every read is a page: 34 to 61 pages. The cold frame is now about 6 to 14 times cheaper than the 24 Nov model.
- The cache has 48 pages (`WC_PAGES`) for the far map and the way-back line together. A screen with more pages than the cache evicts its own pages in LRU order. Then every frame is a cold frame. This happens on 3 % (1 km) to 33 % (3 km loop) of the screens. MEASURED as page counts; the thrash itself is NOT MEASURED.
- A cache of 64 to 80 pages covers the max with room for the way-back line: +16 to 32 KB PSRAM, not +110 KB as on 24 Nov. ESTIMATE.
- The far map draws in every map frame, also on the route. Today the way back reads its cells off route only. The shared far map would read way-back cells in every frame. Warm frames while riding are NOT MEASURED.

## Format

- A version 3 node uses all 64 bits (x 19, y 19, next 13, distance 12, grey 1). The extra piece uses all 16 bits of its length field. READ (`js/wayback_format.js`).
- So a class per link needs a new array: 3 bits per node and per extra piece. That is about 19 / 38 / 56 KB at 1 / 2 / 3 km, or 51 / 102 / 148 KB at 1 byte. ESTIMATE from the stored counts (50,662 / 102,063 / 148,283 nodes). It adds about 2 to 5 pages per screen. ESTIMATE.
- Net bytes saved: far street lines 109 / 258 / 394 KB minus the 3-bit class array, about 90 / 220 / 340 KB. ESTIMATE.

## Code size (ESTIMATE)

Existing sizes: `wb_far` 780 B (whole far renderer), `wb_scan` 980 B (`code-review-2026-11-25.md`). Needed in the far renderer:
- a scan of the 2 x 2 way-back cells of each far cell, with `wb_scan`. The device build has `WB_TICK_ONLY` and skips pieces with `u.dist < v.dist` and extras without end bits. Drawing needs every link, so a flag: about 40 to 80 B;
- a visit callback with `vw_map`, the class style and `rs_line`, and the work and point count: about 150 to 250 B;
- the class read from the new array: about 60 to 100 B;
- a mount of the way-back engine in the far map pass: about 50 to 100 B.
Total about 300 to 530 B of the 1,496 B free. The far street parse in `fm_items` stays for water lines.

## Verdict

- Match: 87 to 91 % of the far street length is in the way back. The rest is mostly tracks and paths with no way back to the route.
- Build: about 2 s faster per reach on the host.
- Draw: less line work and about 10 % less host draw time. Not the constraint.
- Reads: about 3 times the cold pages of today, and more pages than the 48-page cache on up to a third of the screens.
- No-go for a firmware image now. Go for a design step only when three conditions hold: a cache of 64 to 80 pages or a way-back cell selection limited to the band; a class array in the format; owner acceptance of the lost unreachable streets.
- Main risk: cache thrash. Then every frame is a cold frame of 50 to 70 ms, on route too.

## Gaps

- One region. No rural route. The tolerance is 3 m only.
- Page counts use the section start as page origin. The real file offset can shift each range by one page.
- Way-back parse time, class read, warm frames while riding and LRU behaviour: NOT MEASURED.
- Device draw time is scaled from the 24 Nov measurement. No unit test.
