# Decisions: block limits, labels, past route colour, elevation bar

Date: 28 Nov 2026. Status: decision for owner review. No firmware or generator code changed.
Measurements: 7 north routes, cached cells, shipped page options (scheme D, cc27 flags). Scratch results and script in `/private/tmp/claude-501/-Users-baris-cc700-map/798ff3e8-d447-4c45-ad67-3aaaffe0e7f5/scratchpad/` (`measure.mjs`, `table.mjs`, `m_*.json`, `L_*.json`, `A_*.json`).

## Summary

1. The 65,536 B value is a working target from 14 Nov (`js/map_budget.js:6`). It counts the protobuf form. The shipped scheme D block stores at most 21.7 KB on these routes, one third of that count.
2. Three limits give the same 14-block split on the dense city route: serialized bytes (protobuf form), decoded bytes (device RAM proxy) and projected points. Projection calls do not bind.
3. Labels are under 1 % of block bytes. Roads are 44 to 60 %, areas (green, water, built) 33 to 51 %. Byte savings belong in road and area geometry, not in label encoding.
4. Names do not reach 25 to 30 per block because of candidate selection, not the 12 cap. The 7 routes give at most 17 candidates per block.
5. Past route colour: the device has no dark grey code. A separate candidate is needed.
6. Elevation bar: optimise only, byte-identical output.

## 1. Block limits: what was measured

Shipped build (one route file per route, 1,500 m route span per block, `BLOCK_LEN` in `js/mapsec.js:312`):

| Route | km | Blocks | Max stored (scheme D) | Max protobuf form | Max decoded | Max points | Max labels |
|---|---:|---:|---:|---:|---:|---:|---:|
| Test_Route_Home_DenseCity | 14.94 | 14 | 21,688 B | 65,137 B | 51,780 B | 6,854 | 12 |
| Route_2200m_N | 3.07 | 4 | 21,608 B | 64,681 B | 50,792 B | 6,804 | 12 |
| Route_142m_N | 16.0 | 14 | 21,512 B | 64,103 B | 49,636 B | 6,693 | 12 |
| Test_Opladener_200m_N | 3.04 | 3 | 21,063 B | 63,120 B | 49,028 B | 6,805 | 12 |
| Test_900m_N | 2.06 | 2 | 21,134 B | 64,167 B | 49,164 B | 6,555 | 10 |
| Test_Route_N5 | 2.47 | 2 | 20,759 B | 62,734 B | 49,648 B | 5,987 | 12 |
| Route 400m North | 1.48 | 1 | 18,728 B | 56,063 B | 43,448 B | 6,000 | 12 |

Uncapped (every limit lifted, 1,000 candidate labels): dense city gives 12 blocks, max stored 68,479 B, max decoded 164,856 B, max points 19,741, max labels 16. The other routes give the same block count, or one block fewer (2,200 m route: 3 instead of 4). Their max stored is 46 to 58 KB, max decoded 110 to 140 KB, max labels 10 to 17.

Which limit splits the dense city route (one limit kept, all others lifted):

| Kept limit | Blocks | Reading |
|---|---:|---|
| Serialized (65,536 B) | 14 | Binds |
| Decoded (57,344 B) | 14 | Binds |
| Projected points (7,000) | 14 | Binds |
| Fill vertices (2,304) | 13 | Partly binds |
| Projection calls (1,400) | 12 | Does not bind |

Reading: the split depends on three near-equal limits. Changing the byte basis alone (protobuf to stored) would not change the dense city block count, because decoded bytes and points still bind. Decoded bytes are the RAM proxy and points are the work proxy. Neither is measured on the unit.

Outer context: the shipped build cuts distant context (800, 600, 450, 350, 300 m steps) to stay inside these limits. The uncapped build keeps 1,000 m. This is the real trade-off, and it is the reason the 65,536 value matters less than the points and decoded limits.

Gap: no 70 km route is in the local north set. The 70 km case is not measured with this script.

## 2. Bytes: where they go

Protobuf-form share of block bytes, shipped build, all blocks:

| Class | Share |
|---|---:|
| Roads (classes 5 to 11) | 44 to 60 % |
| Areas, green, water, built (classes 1 to 4) | 33 to 51 % |
| Labels (class 12, streets and POIs) | 0.6 to 1.1 % |
| Signals, stops, flags | the rest |

Decisions:

- **B1** Do not change the label encoding. Labels cost under 1 % of bytes. The bytes-field change in the earlier draft is dropped.
- **B2** Byte savings target roads and areas in the outer context only. The near map (300 m) does not change. Candidates to measure: coordinate precision and simplification of outer context, shared-edge removal between areas, and fewer far-context road classes. Each candidate needs a before and after measurement of stored bytes, points and decoded bytes.
- **B3** POIs: drop the POI name text and draw an icon from one point (see section 3). This saves a few bytes per POI but is small in total.
- **B4** Budget basis: keep the protobuf form for now. Change only after the device measures points and decoded bytes (`m<ms>`). Changing the basis alone does not move the dense city split.

## 3. Labels, POIs, water and green names

- **L1** Candidate supply limits the count. Today `prepareLabelCandidates` takes classes 5 to 7 only (major, minor, service roads) and drops names of water and green areas (`js/osm.js`). The 7 routes give at most 17 candidates in 300 m. To reach 25 to 30, add candidates: path, track and cycleway names (classes 8 and 10), water and green names, and POIs. This is an owner decision because it adds clutter.
- **L2** Keep the 12 cap until L1 is measured. With the cap at 30, the max count rose from 12 to 16 on the dense city route. Raise the cap only with L1.
- **L3** Shorter text, 18 characters, with abbreviations (`Str.`, `W.`, `Pl.`, `All.`, `G.`). Generator only. Saves a few bytes and screen space.
- **L4** Smaller writing: use the stock unit font `FW_FONT_UNIT` if its line height is 12 px or less. Height not measured. Mining needed.
- **L5** POIs: white disc (16 px), coloured disc (12 px), one white glyph. Church `+` `#b0006d`. Supermarket `S` `#1b5e20`. Drinking water `W` `#006064`. No text. Code estimate 60 to 100 B, not measured.
- **L6** Water and green names: keep the names from `js/osm.js`. Place inside the area, 20 m or more from the edge. Same draw path as streets.
- **L7** Placement stays in two places (`placeLabels` in JS, `text` in C), checked by `tools/test_device_parity.mjs`. Change both in one commit.

Gates: G-L1 host candidate counts after L1 on the 7 routes plus the 70 km case. G-L2 `tools/test_map_labels.mjs`, `tools/test_device_parity.mjs`, `tools/test_renderer_host.py`. G-L3 font height (mining). G-L4 device block time with the new counts.

## 4. Past route colour

- The device draws the whole route in opaque red `#d62828` (`route_rgb` in `cc700-patch/src/tramp.S`; `cc700-patch/src/arrow.c:123`).
- The native pale grey `#c8d0de` (selector 2) appears when widget word offset 108 is at least the drawing counter (`docs/reports/grey-route-state-notes-2026-11-15.md`). The threshold is not tied to riding progress. An owner report on v21 showed grey lines at navigation start.
- The preview draws the past part `#c8d0de`, 8 px (`js/preview.js:318`). Light grey, not dark.

Decision: a separate candidate. Hook `wb_rt` (runs after the stock route line each frame, `firmware/wayback/wb_device.c:2`) draws the part behind the rider in `#4a4f57`, 8 px.

- Admission: the stock progress check of the elevation bar (`firmware/wayback/wb_device.c:341`).
- Normal: behind the rider dark grey, ahead red.
- Fallback: progress not trusted, or no route points behind the rider. Stock red stays.
- Restoration: admission is checked every frame. No state kept between frames.
- Open: the source of route points behind the rider (about 100 to 150 m) is not traced. Code estimate 150 to 250 B, not measured.

## 5. Elevation bar: optimisation only

- Module: `firmware/elev/elev.c`, tail area with `firmware/view/view.c`: 3,224 B used, 212 B free before the 1,768 B reserve (25 Nov).
- `el_col_range` (`elev.c:44`) recalculates the lens edges for each of 240 columns (`elev.c:46`), about 700 divisions per frame. Not measured on the unit.
- `el_fine_span` repeats the min and max merge that `el_cells` does per block.

- **E1** Output stays byte-identical. Before and after: `elev_host draw` and `plain` output (`tools/elev_host.c`) for a fixed set of inputs. `tools/test_elev.mjs` passes now.
- **E2** Order: pass lens edges into `el_col_range`; merge the min and max loops; review grade calls only if measured.
- **E3** Record tail bytes before and after with `tools/cc27_build.py`. Host timing is not unit timing.
- **E4** Expected gain: tens of bytes. Estimate only.

## Open items for owner

1. Approve L1 (more candidate classes: paths, tracks, cycleways, water and green names, POIs), or accept about 17 names per block.
2. Approve B2 as the byte work for roads and areas in the outer context.
3. Confirm L6 priority order: route streets, water, green, POIs, other streets.
4. Approve the past-route candidate as separate work.
5. Confirm the 70 km route source for the next measurement, or name a route file.
6. Your message had an empty item 4 earlier. Resend it if it was a request.
