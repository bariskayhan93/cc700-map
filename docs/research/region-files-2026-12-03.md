# Several region files on the page, 2026-12-03

Scope: the page keeps more than one `.osm.pbf` file (`js/region.js`) and makes each map cell from one of them.
Test pair: the BBBike city files Duesseldorf and Koeln, for a ride from Duesseldorf to Koeln.
No device access. No firmware change.

## Answer first

1. The two BBBike city files are enough for a ride from Duesseldorf to Koeln. Each cell of the route lies whole in one file. OBSERVED.
2. No cell of the overlap is in both files. The rule that chooses between two files did not run for this pair. OBSERVED.
3. Inside the overlap, both files hold the same ways with the same points. OBSERVED.
4. The page built the route from the two files in a desktop browser: 15 cells, 54.5 s conversion. OBSERVED. Phone time and memory are UNKNOWN.

## Evidence levels

- OBSERVED: measured on this machine. The command or script is named.
- DERIVED: arithmetic on OBSERVED values or on constants in the code. The arithmetic is shown.
- UNKNOWN: not measured. The item names what settles it.

## Source files

| File | Size (B) | Header time | Header box [s, w, n, e] |
|---|---|---|---|
| `Duesseldorf.osm.pbf` | 98,421,377 | 2026-11-28T00:00Z | [51.06, 6.51, 51.39, 7.11] |
| `Koeln.osm.pbf` | 128,612,661 | 2026-11-28T00:00Z | [50.72, 6.55, 51.14, 7.33] |

- Source: `https://download.bbbike.org/osm/bbbike/<City>/<City>.osm.pbf`. OBSERVED.
- The `.poly` file of each city is the same rectangle as the header box. So the box holds all data of the file area. OBSERVED.

## Cell coverage

- A cell is 0.05° × 0.08° (`DLAT`, `DLON` in `js/osm_filter.js`). A file makes a cell only when the cell and its margin of 0.004° lie inside the box (`regionCovers`).
- The cell with its margin is 0.058° high and 0.088° wide. DERIVED.
- Two boxes leave no gap on their seam when they overlap by at least that size. With a smaller overlap, a cell on the seam can be in neither box. DERIVED.
- The two boxes overlap from 51.06 to 51.14, that is 0.08° of latitude. DERIVED.
- Row 1021 (51.05..51.10, with margin 51.046..51.104) is only in Koeln. Row 1022 (51.10..51.15, with margin 51.096..51.154) is only in Duesseldorf. DERIVED.
- Script count over the 16 cells of the overlap rows: 0 cells are in both files. OBSERVED.

## Overlap content

- Test box [51.10, 6.90, 51.13, 7.00], inside both header boxes. The script converted cells `1022,86` and `1022,87` from each file and kept the way points inside the test box.
- Duesseldorf: 6,783 ways. Koeln: 6,783 ways. 0 ways only in one file. 0 ways with other points. 0 incomplete ways in each file. OBSERVED.

## Build measurements

Track: straight legs Duesseldorf Hbf, Benrath, Langenfeld, Opladen, Koeln-Muelheim, Koeln Dom, a point every ~50 m (38.2 km).

| Run | Cells | Conversion | Other values |
|---|---|---|---|
| Node 24, `loadOSM` with `tools/region_node.mjs` | 14 (7 per file) | 55.7 s for all of `loadOSM` | heap 884 MB and RSS 2,323 MB after the run |
| Headless Brave, the page with both files loaded | 15 | `convertMs` 54,512 | whole build 92.1 s, file 900 KB, way back 1 km |

- Street gap: 139 m, from 5.4 km (`js/street_gap.js`). The warning limit is 500 m. OBSERVED in both runs.
- The page reports "few points, does not follow the streets" for this track. The cause is the straight test legs, not the map data. OBSERVED.
- The page converts each file in its own worker and stops the worker after the file. So the peak memory is one file converter, not two. DERIVED from `js/region.js` `convertInWorker`.

## Behaviour contract

- Normal behaviour: the page keeps a list of files. A cell comes from the file whose box holds it with the most room (km). Equal room: the first name. The cell keeps the data time of that file.
- Admission: every chosen `.osm.pbf` is checked for a header box before anything is stored. A file with the name of a stored file replaces it.
- Unavailable state: a route cell in no box stops the build with "the route leaves the loaded area near km X". X is the first route point that needs such a cell.
- Restoration: a newer copy of one file makes only its own cells again. A failed add (for example `QuotaExceededError`) leaves the list and the stored files as they were. **✕** deletes a file and its stored copy.
- The one file of the page before 3 Dec stays loaded under `region/file.osm.pbf` and shows in the list.

## Gaps

- Phone conversion time and memory for two files: UNKNOWN. A build on the phone with both city files settles it.
- Phone storage for 217 MB in the Cache API: UNKNOWN. The quota error message is the fallback.
- Geofabrik regions are polygons inside their boxes. Where two Geofabrik boxes overlap, the most-room rule can choose a file with no data at the cell. No real Geofabrik pair was measured. `js/street_gap.js` reports the gap on the route.
- Two drawn BBBike extracts that only touch leave seam cells in no file. The user must draw an overlap of 0.058° × 0.088° (about 6.5 km × 6 km) or one box.
- A cell made from a file stays cached after the user removes that file. This was the same before 3 Dec.
