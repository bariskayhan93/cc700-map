# CC700 Map

This web page turns a GPX track into a street map for the GEOID / Magene **CC700** bike computer and sends it from the
phone over Bluetooth. The CC700 has no map of its own. With the cc27 firmware from this repository, a route file
carries the streets around the track, the names on them, a way back after a missed turn and a climb chart.

| | |
|---|---|
| **Use the page** | https://bariskayhan93.github.io/cc700-map/ (Chrome on Android) |
| **Read as one page** | [readme.html](https://bariskayhan93.github.io/cc700-map/readme.html): this README with all pictures |
| **Full record** | [docs/STATUS.md](docs/STATUS.md): what is installed, what is verified, what is open |

![Three frames of the unit on the public Düsseldorf Tour D3: a turn in the city centre, the bridge over the Rhine, and forest tracks with the climb chart](docs/comparison/readme/frames-hero.png)

*On the public Tour D3, drawn by the unit's own drawing code: a turn in the city centre, the bridge over the Rhine, and
forest tracks with the climb chart.*

## Start in five steps

1. Open https://bariskayhan93.github.io/cc700-map/ in Chrome on Android.
2. Under **Einstellungen**, select the firmware on your unit. With the image from this repository choose **Patch cc27**,
   and pick the map layers and the way-back reach.
3. Select a GPX file, or share it to the page from another app. The page makes the route at once; for a new region it
   needs internet for the map data.
4. **Abspielen** shows the ride on the phone at 1×, 4× or 8×; the slider jumps to any point.
5. Close OnelapFit (it holds the Bluetooth connection), stop the navigation on the CC700 and push **An CC700 senden**.
   The route menu of the CC700 shows the GPX name.

## What the unit shows

![Eight frames on the public Tour D3: names in four colours, POI symbols, the far map, traffic signals and tram stops, paths and cycleways, the river bank, green areas and the climb chart](docs/comparison/readme/frames-features.png)

The frames are made with the drawing code the unit runs, on the public Tour D3. Top row, left to right: names in four
colours and two POI symbols; the far map around a junction; traffic signals, tram stops and a turn; paths, tracks, a
cycleway and rail. Bottom row: the river bank with six names; river and green; the bridge; forest with the climb chart.

| Feature | What you get | Since |
|---|---|---|
| **Coloured map** | Roads by class with edge and core, built-up areas, green, water, rail, tram, cycleways, paths, bridges and tunnels. | 14 Nov; own line drawer 19 Nov |
| **Far map** | Areas and streets under the detailed map, out to the way-back reach. | 23–24 Nov |
| **Street names** | Upright, in the small stock font, 40 per map block and 24 per frame, never on top of each other. | 27–28 Nov |
| **Names by kind** | Streets black, water blue, parks and forest green, points of interest dark red. | 28 Nov |
| **POI symbols** | **S** for a shop, **+** for a church, **W** for drinking water; a symbol stays even when its name has no room. | 29 Nov |
| **Signals and tram stops** | Amber dots for traffic signals, violet dots for tram stops, tram lines in violet. | 14 Nov |
| **Rough tracks** | Unpaved ways, marked only where OpenStreetMap has surface or track evidence. | 14 Nov |
| **Way-back line** | Off the route, a purple line along the streets back to the route, within 1, 2 or 3 km. | 18 Nov; 3 km reach 19 Nov |
| **Climb chart** | The elevation of the whole route, the next 3 km enlarged, the climb ahead and the distance left. | 19 Nov; lens 23 Nov; fixed width 29 Nov |
| **Zoom out off route** | Off the route the map returns from the turn zoom, so the way-back line stays in view. | 26 Nov |
| **Turn prompts** | Turns from the track and from OpenStreetMap junctions, with a `then left · Street` hint for a second turn within 50 m. | 14 Nov |
| **Small files** | The map is stored three times more compactly (a 70 km route went from 4.1 MB to 1.5 MB). | 18 Nov |

## Map legend

![Legend of the map elements, each swatch drawn by the unit's code: roads; ways and areas; route, names, symbols and the far map](docs/comparison/readme/legend.png)

*Every swatch is drawn by the unit's drawing code with its own fonts, at twice the screen size. The columns are three
pages of the same canvas: roads; ways and areas; route, names and the far map.*

| Element | What it means |
|---|---|
| Amber core, near-black edge | Main road (motorway to primary). |
| White core, dark grey edge | Minor road (secondary to residential). |
| Thin white core | Service road. |
| Dashed edge, faded core | Tunnel: the road runs under something. |
| Pale core, grey edge, thinner | Minor and service roads far from the route. Only in files without the far map. |
| Grey dashes | Path or footway. |
| Brown dashes | Rough track: unpaved, mapped as such in OpenStreetMap. |
| Violet line | Cycleway. |
| Black long dashes | Rail. |
| Dark violet with white core | Tram. |
| Black with white core | Bridge base under paths, cycleways and rail. |
| Grey fill | Built-up area. |
| Dark green fill, darker outline | Green areas on the detailed map: forest, wood, park, meadow — one green for all of them. |
| Light green fill | The far map's other green areas: parks, meadows, grass, gardens, cemeteries. Its forest is the dark green, without an outline. |
| Blue fill, darker outline | Water body; the thin blue line is a stream or river. |
| Red core, dark edge | The route, with white chevrons ahead. |
| White on black, thick | The turn arrow 150 m before a turn (optional layer). |
| Amber dot | Traffic signal. Violet dot: tram stop. |
| Brown dots | A rough, unpaved part of the route itself. |
| Dark violet, white edge | The way-back line, off the route. |
| Paler streets and fills | The far map beyond 300 m; its main road is plain yellow. |
| Bahnstr., Rhein, Hofgarten, Dom | Names: streets black, water blue, green areas green, points of interest dark red. |
| S, +, W | Shop, church, drinking water. |

## Missed a turn: the way back

![Three frames off the route on the public Tour D2, 405 m, 912 m and 2.2 km away: the stock red line to the route, the purple way-back line along streets, the test rows and the (m) overlay](docs/comparison/readme/frames-detour.png)

*Off the route on the public Tour D2: 405 m, 912 m and 2.2 km away. Red: the stock's straight line to the route. Purple:
the way-back line along the streets. Top left: the test rows. The turn card is hidden; the stock shows `(m)` instead.*

| Frame | Straight from the route | Back by street | On the screen |
|---|---:|---:|---|
| Left | 405 m | 496 m | The route is in view. The purple line takes two streets; the red line goes straight. The route is gray up to the rejoin point and red beyond it: the device counts the rider as being at the rejoin point. |
| Middle | 912 m | 992 m, `+` | The route is beyond the screen; the line follows one street north. |
| Right | 2.2 km | 2.5 km, `+` | Both lines cross the whole screen: the purple line from the top left corner, the red line from the top edge. The purple line shows its first 32 points; the `+` says the way continues. |

How the unit finds the line:

1. Off the route, it looks for a stored street piece within **15 m** of the position.
2. From there it follows the stored links street by street to the nearest route point. This can be behind the rider.
3. It draws the first **32 points** and makes the line again on every frame. A `+` after the distance means the way
   continues beyond them.
4. No street within 15 m, or no permitted way back: no line, and the stock's red line stays alone.

The page stores these links when it makes the route, for the streets in boxes around the route out to the chosen
reach. It refuses the data when the street data is incomplete. Try it yourself in the
[interactive detour](https://bariskayhan93.github.io/cc700-map/docs/way-back-demo.html).

## The climb chart

![Three frames of the last 3 km of the Tour D3 with 1.4 km, 1.0 km and 0.4 km left: the enlarged window keeps its width and the blue rider mark moves through it](docs/comparison/readme/frames-climb.png)

*The last 3 km of the Tour D3 with 1.4 km, 1.0 km and 0.4 km left. The enlarged window keeps its width; the blue mark
moves through it.*

- The strip shows the whole route. **96 of its 240 pixels** enlarge the next **3 km** (31 m per pixel).
- The window follows the rider. In the last 3 km it stops on the final 3 km and the **blue mark** travels through it.
- Colours mark the gradient: red for steep climbs, orange and yellow for easier ones, two blues for descents.
- Right of the strip: the climb ahead (`+27 m`) and the distance left.
- A route of 3 km or less is one chart without a magnifier.

## How far the map reaches

These are the rules in the page code, not estimates.

| Part | Reach | Rule |
|---|---|---|
| **Detailed map** | 300 m | Every line class ends 300 m from the route; main roads, rails and trams at 450 m. Everything within 300 m is protected: when a block is too full, only distant context is reduced. |
| **Far map** | To the way-back reach | Built-up, forest, green and water areas, and main and minor roads, cycleways, tracks, paths and rivers, from where the detailed map ends. |
| **Names** | Along the route | 40 per map block, 24 per frame, placed on straight stretches and away from junctions. |
| **Way-back data** | The chosen reach | Streets in boxes around the route. Over 700 km² the reach steps down; incomplete street data gives no way-back. |
| **File budget** | 4,000,000 B | Then: far map at 2 km, no far map, reach 3 → 2 → 1 km. The climb chart stays in every case. |

Without a far map the detailed map uses the older, wider ranges: main roads 1,000 m, minor roads 550 m, service roads
and cycleways 350 m, paths 300 m, rail and tram 450 m, rivers and area fills 600 m.

**Map scale.** The stock level 15 is 2.99 m per pixel at the latitude of Düsseldorf; the scale bar reads `100 m`. Within
100 m of the next turn the unit zooms to level 16 (50 m) and returns at 110 m. Off the route it never zooms in.

## Versions and route files

The unit draws what the file holds. A file made before a change does not get it later: make the route again.

| Change | Date | A route file made before |
|---|---|---|
| Compact map data | 18 Nov | Three times larger, same map |
| Way-back data | 18 Nov | No way-back line |
| Block switches, first climb strip | 19 Nov | Drawn with the older line drawer, no chart |
| Far map; detailed map to 300 m | 23–24 Nov | No far map; detailed map out to 1 km with its own area fills |
| Zoom out off route, route-exit guard | 24–26 Nov | Firmware only; no new file needed |
| 24 names per frame, 40 per block, 12 px font | 27–28 Nov | Fewer names in a larger font |
| Names of water, green and POI in colour; more POI types | 28 Nov | Street and landmark names, all in black |
| POI symbols; lakes above green | 29 Nov | Names only, no symbols |
| Magnifier keeps its width | 29 Nov, evening | Runs; no new file needed |
| Far map fills the whole screen | 29 Nov, late | Needs the new image, and the route made again so the far map is fitted to the larger screen |

The dates are first commits; the firmware has to be on the unit for each line.

## Settings

**Firmware.** The page starts with **Original (Kreuzungskarte)**. Select what your unit runs:

| Page choice | Gives |
|---|---|
| Original (Kreuzungskarte) | The stock junction map: grey lines with a white core; optional grey built-up, striped water, dashed rail |
| Patch v18 / v19 / v20 / v21 | The coloured map of the earlier patch line |
| Patch cc26 | Compact map data, no way-back |
| Patch cc27 | Everything on this page; needs the cc27 image |

Route files for a patch do not show a usable map on the original firmware.

**Map layers**: names (streets, water, parks, POI), traffic signals, tram stops, tram lines, rough tracks, footways and
paths, park paths and cycleways next to streets, separate carriageways.

**Rückweg**: the way-back line with a reach of 1, 2 or 3 km.

**More switches**: own lines, test text top left, the climb chart.

## Status

Everything above is in one firmware image, built from `firmware/` with `tools/cc27_build.py`. The map code is
17,320 of 18,404 bytes; the largest function frame is 496 B.

| Item | State (30 Nov 2026) |
|---|---|
| Page with all layers | Deployed |
| Image on the test unit | `68a34f22` (source `fb81e92`), since 30 Nov: POI symbols on discs; readback verified, boot clean |
| Far map, way-back line | Stationary checks on 24–25 Nov |
| Street names, names by kind, POI symbols | In the image; stationary check open |
| Bluetooth send, two ack windows | On the page since 30 Nov; measured from a Mac, not yet from a phone |
| Ride test of this image | Not done |
| Turns on noisy or sparse tracks | Some cases still fail |

The record with dates and receipts is [docs/STATUS.md](docs/STATUS.md).

## Measurements (30 Nov 2026)

Measured on the test unit and on the PC. The tools are in `tools/`; each line names its source.

**One 70 km route at 2 km reach** (R70-2m, `route_11301837.bin`, 2,719,744 B):

| Part of the file | Size | Share |
|---|---|---|
| Route and detailed map | 537 KB | 20 % |
| Far map | 1,079 KB | 40 % |
| Way-back data | 1,068 KB | 39 % |

The far map and the detailed map overlap by about 8 % of the far-map area, only near the route. A merge of the two
maps would save little; the far map stays a separate section.

**Bluetooth send** (`tools/ble_send_timing.py`, Mac to unit, 200 B packets, the unit acks every 10 packets):

| Ack windows in flight | Speed | 2.72 MB route |
|---|---|---|
| 1 (page before 30 Nov) | 3.6 KB/s | 738 s, of which 735 s waiting for acks |
| **2 (page now)** | **5.7 KB/s** | about 470 s |
| 4 | 5.7 KB/s | no gain: the unit takes about 28 packets per second |

- The unit kept each file: it checks the CRC before it moves the file into its route folder.
- A retry after a failed send waits for each ack (window 1).
- The unit refuses a file with the name of a route it already has.
- Web Bluetooth in the browser gives no control of the packet size (MTU) or the connection interval. Packets over
  200 B are not tested on the unit.
- A USB write (`esptool`) of the same 3.57 MB route takes about 80 s. That is for development only.

**OpenStreetMap download** (`js/osm.js`, one grid cell of about 5.5 km): 7.0 MB of JSON arrives as 1.49 MB gzip in
12.8 s. Most of the time is the server work, so a smaller query saves little.

**Cleanup of 30 Nov** (commits `12753c5`, `a151264`, `9ac7821`): 47 files, 1,918 lines removed, 360 added.

| Removed | Replaced by |
|---|---|
| The grey layer (page code, unit draw code, 6 tools and tests) | The far map |
| The separate Overpass street and far-source requests | The way-back data and the far map come from the map cells |
| Way-back format versions 1 and 2, exception lists | Version 3 only; the unit reads only version 3 |

Checks: the unit image stays byte-identical (map code 17,320 B), and the way-back section of route N2 at 3 km stays
161,544 B with the same SHA-256. All host tests pass except three that failed before the cleanup.

## Pictures: what is real, what is modelled

`tools/render_frames.mjs` runs the drawing code of the unit on a PC and puts the canvas into the page's device frame.
The route files come from the real page, for the public tours D2 and D3.

- **Real:** the detailed map, the far map, names and symbols, the climb chart, the way-back line (the real lookup and
  the real raster operations), line widths, colours, the fonts and the test rows.
- **Modelled:** the stock projection, the route line (the driven part in the stock gray, the dark-edged red with its
  chevrons ahead; the unit photos of 21 Nov show both), the rider mark, the compass and the scale bar. Off route the
  colours change at the rejoin point, not at the nearest route point: the device treats the rider as being there, and
  the remaining distance and the progress bar count from there too. The stock's straight red line is drawn to the
  route point where the way-back line ends; the heading faces the route.
- **From the page:** the turn card, the bottom panel and the `(m)` overlay.
- The photos of the unit of 21 Nov in the project records show the same off-route elements: the straight red line, the
  line along the streets, two test rows, no turn card and the `(m)` overlay. That was an earlier image.

## How it works

| Step | Where | What happens |
|---|---|---|
| 1 | `js/route.js` | GPX to route file: sections, turns, name images, geohash index |
| 2 | `js/osm.js` | OpenStreetMap data from Overpass, one query per grid cell of about 5.5 km; the phone keeps the cells for 30 days |
| 3 | `js/mapsec.js`, `js/map_codec.js` | The detailed map in the compact form |
| 4 | `js/map_labels.js` | Names and POI symbols: which, where, in what order |
| 5 | `js/far_map.js`, `js/wayback.js`, `js/elevation_section.js` | Far map, way-back data and climb chart as extra sections of the file |
| 6 | `js/preview.js` | The preview on the phone, read back from the finished file |
| 7 | `js/ble.js` | Bluetooth file transfer, CRC-16/XMODEM |
| 8 | `firmware/` | The image that draws it all on the unit |

- **Privacy.** The GPX stays on the phone. The Overpass server sees grid cells and boxes around the route, never the
  track itself.
- **Format.** nanopb 0.3 protobuf (firmware V1.414) with extra sections at the end of the file.
- **Firmware.** The stock firmware V1.414 plus code in a free flash area. `tools/cc27_build.py` builds the image from
  the stock image; the stock partition is never written.

## Limits and known gaps

- **No ride result** of the current image is documented. Boot and stationary checks are not a ride.
- **Turns on noisy or sparse tracks** can give a missed or a false prompt.
- **Large routes:** a 70 km route at 3 km reach can pass the 4 MB limit. The page then drops the far map first and
  steps the reach down.
- **The way-back line** needs a street within 15 m of the position and complete street data for the area.
- **The preview on the phone** approximates the unit: it uses the phone's fonts and smooth lines.

## Documents

Start with [docs/README.md](docs/README.md), which lists every document with one line.

| Topic | Read this |
|---|---|
| **Rules** | [Implementation rules](AGENTS.md) · [research focus](docs/current/research-focus-2026-11-15.md) · [map reliability contract](docs/current/map-reliability-contract.md) |
| **What is on the unit** | [Status](docs/STATUS.md) · [handoff of 28 Nov](docs/handoff/2026-11-28-next-steps.md) |
| **The image** | [cc27 system reference](docs/current/cc27-system-reference-2026-11-19.md) · [cc27 release](docs/releases/cc27-2026-11-19.md) · [far map](docs/releases/far-map-merged-2026-11-24.md) |
| **Map and scale** | [Adaptive map budget](docs/research/adaptive-map-budget-2026-11-14.md) · [map limits](docs/current/map-limits.md) · [label font layout](docs/research/label-font-layout-2026-11-28.md) · [stock zoom](docs/research/stock-zoom-2026-11-26.md) |
| **Way-back and recovery** | [Way-back core](firmware/wayback/README.md) · [design study](docs/research/way-back-tree-2026-11-16.md) · [recovery study](docs/research/recovery-study-2026-11-15.md) |
| **Earlier releases** | [cc22](docs/releases/cc22-release-2026-11-15.md) · [cc23 loop and turn fixes](docs/releases/loop-and-turn-fixes-2026-11-15.md) · [v18–v21](docs/releases/rendering-release-2026-11-14.md) |

## Development checks

The full check set (Python and Node tests, the offline page, a ride replay) writes a report to `.local/validation/`:

```sh
python3 -I -B tools/validate_local.py
```

- The checks read the page code, the firmware modules on the PC and synthetic routes. No private ride file and no
  device connection are needed. Two historical checks fail for known reasons.
- Add `?debug` to the page address to see the Bluetooth log.
- **Pictures:** `node tools/render_frames.mjs OUT --at '400:caption;1200:caption' --scale 2 --per-row 3`. With
  `--detour` the positions are metres from the route; `--candidates 18` shows 18 fixes around each distance. The tool
  needs the public tour under `.local/`, the stock base image for the fonts, Chromium and network access to Overpass.
- **This page:** `node tools/build_readme_html.mjs` makes `readme.html` from `README.md`.
- **Image:** `python3 -I -B tools/cc27_build.py --base <stock image> --output DIR`, from a clean tree. The manifest
  reports the size of the map code against its limit.

## Appendix: earlier artwork

The [historical tour comparison](docs/comparison/historical-tour-d3.md) has the browser previews of 14 Nov and the
layer studies. The supplied device photo of the original software is kept as a reference:

![Original firmware on the CC700: turn card, blue route with chevrons, compass, scale and the remaining distance](docs/comparison/onelapfit-user-reference.png)

## Legal and license

- This is an unofficial and independent project, for interoperability with a device that you own. Magene, GEOID and
  Onelap do not support or approve it. Product names only identify the device.
- The page contains no firmware, app code, icons, fonts or map data from the manufacturer. The file format and the
  Bluetooth protocol come from the owner's own device and its traffic. The only copied bytes are format constants in
  the route header template (`js/route.js`).
- Use it at your own risk. A bad route file can stop the navigation. Then delete the route or send a new one.
- **Code:** MIT, see `LICENSE`.
- **Map data:** © OpenStreetMap contributors, Open Database License 1.0
  (https://www.openstreetmap.org/copyright). A route file from this page contains OpenStreetMap data. Keep the
  attribution "© OpenStreetMap contributors" when you share it. The pictures in `docs/` also contain OpenStreetMap data.
