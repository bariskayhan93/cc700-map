# CC700 Map

A street map for the GEOID / Magene **CC700** bike computer. The CC700 shows only a route line. This project adds a
map around the route, names, a way back after a missed turn and a climb chart. It has two parts:

1. **The page** (this repository, `index.html` and `js/`): it turns a GPX track into a route file with the map in it
   and sends the file from an Android phone over Bluetooth.
2. **The patch** (`firmware/`): code in a free flash area of the stock firmware V1.415 that draws the map. Without the
   patch the unit cannot show the map.

| | |
|---|---|
| **Use the page** | https://bariskayhan93.github.io/cc700-map/ (Chrome on Android) |
| **Try the way back** | [Interactive detour](https://bariskayhan93.github.io/cc700-map/docs/way-back-demo.html) |
| **Read as one page** | [readme.html](https://bariskayhan93.github.io/cc700-map/readme.html), with all pictures |
| **Full record** | [docs/STATUS.md](docs/STATUS.md): what is on the test unit, what is verified, what is open |

![Three frames of the unit on the public Düsseldorf Tour D3: a turn in the city centre, the bridge over the Rhine, and forest tracks with the climb chart](docs/comparison/readme/frames-hero.png)

*The public Tour D3, drawn by the unit's own drawing code: a turn in the city centre, the bridge over the Rhine, and
forest tracks with the climb chart.*

## Stock unit and patched unit

| | Stock firmware V1.415 | With the patch and a route from this page |
|---|---|---|
| Map | none: the route line on a blank screen | roads by class, areas, water, rail, tram, cycleways, paths |
| Context off the route | none | the far map, out to the way-back reach (1, 2 or 3 km) |
| Names | turn card only | street, water, park and POI names on the map, in four colours |
| Points of interest | none | **S** shop, **+** church, **W** drinking water |
| Missed a turn | a straight red line to the route | a purple line along the streets back to the route |
| Elevation | none | a climb chart: whole route, next 3 km enlarged, climb ahead |
| Route file, 50 km | route only | about 590 KB (way back off) to 1.55 MB (3 km reach); the page keeps every file under 4 MB |

![Stock firmware on the CC700: turn card, blue route with chevrons, compass, scale and the remaining distance](docs/comparison/onelapfit-user-reference.png)

*The stock unit (owner's photo). The patch keeps the stock route line, turn card, compass and bottom panel.*

## Map navigation without a map download

With the patch, the CC700 gets the navigation features of map-based bike computers:

- **A street map with names**: road classes, cycleways, paths, water, green areas and POI symbols.
- **Offline rerouting back to the route**: a line along the streets, with no phone and no data connection on the ride.
- **Turn prompts with street names** and a **climb chart** for the climb ahead.

The unit keeps no region map. The page puts the map and the way back into each route file:

- **No map storage to manage.** A route in a new area is one file, about 820 KB for 50 km.
- **The hard work is done before the ride.** The page searches the streets when it makes the route. On the ride, the
  unit only follows stored links. It does no route search.
- **The map is as new as your map data file.** A new cycleway is in the next route that you make.
- **A new destination is a new route.** The new file brings its own map and way back.

What only full-map units add: destination entry and POI search on the unit, and a map outside the way-back reach.

## What you need

| Item | State |
|---|---|
| A CC700 with firmware **V1.415** | Other versions: not tested. The patch addresses fixed code positions of V1.415. |
| An Android phone with Chrome | Web Bluetooth. iOS Safari has no Web Bluetooth. On an iPhone, the Bluefy browser has Web Bluetooth: not tested yet. |
| The patch on the unit | Install it from your own stock app with one command, see [The patch](#the-patch). A route file from this page shows no usable map on the stock firmware. |
| Map data | An OpenStreetMap extract (`.osm.pbf`): a city file from the [BBBike city list](https://download.bbbike.org/osm/bbbike/) (no sign-up), an own area from [extract.bbbike.org](https://extract.bbbike.org/), or a region from [download.geofabrik.de](https://download.geofabrik.de/). The page keeps it and asks no map server. |

## Start in four steps

Open https://bariskayhan93.github.io/cc700-map/ in Chrome on Android. The page has four numbered steps:

1. **Map data:** push **Load** and choose the `.osm.pbf` file. Once; it stays on the phone. A newer file with the same
   name replaces it. A route through two cities: load both city files (for example Duesseldorf and Koeln). **✕**
   removes a file.
2. **Map:** text size (12, 14 or 16 px), way back (1, 2 or 3 km), names, climb chart. **More layers** has the rest.
   The page keeps these choices.
3. **Route:** push **Choose GPX**, or share a GPX file to the page. The page makes the route and shows it as the unit
   will: **Play** at 1×, 4× or 8×, or move the slider. It also names the **length on rough ways**. The first route in a new area makes its map cells from the map data file (Mac, 9 cells: 17 s; a phone
   takes longer).
4. **Send:** close OnelapFit (it holds the Bluetooth connection), stop the navigation on the CC700, push
   **Send to CC700**. The route menu shows the GPX name. The unit lists 5 routes.

The unit draws what the file holds. After a page update, make the route again to get the new map parts.

## What the unit shows

![Eight frames on the public Tour D3: names in four colours, POI symbols, the far map, traffic signals and tram stops, paths and cycleways, the river bank, green areas and the climb chart](docs/comparison/readme/frames-features.png)

*Top row: names in four colours and two POI symbols; the far map around a junction; traffic signals, tram stops and a
turn; paths, tracks, a cycleway and rail. Bottom row: the river bank with six names; river and green; the bridge; forest
with the climb chart.*

| Feature | What you get |
|---|---|
| **Coloured map** | Roads by class with edge and core, built-up areas, green, water, rail, tram, cycleways, paths, bridges and tunnels. |
| **Far map** | Areas and streets beyond the detailed map, out to the way-back reach. |
| **Names** | Upright, in a stock font of 12, 14 or 16 px, at most 24 for each frame, never on top of each other or of the overlays. Streets black, water blue, parks and forest green, POI dark red. |
| **GPX waypoints** | A waypoint with a name, within 300 m of the route, shows its name as a POI (dark red, no symbol). Planners export stops such as water or food as waypoints. |
| **POI symbols** | **S**, **+**, **W** in a 17 px disc. A symbol stays when its name has no room or is near the route. |
| **Signals and tram stops** | Amber dots for traffic signals, violet dots for tram stops. |
| **Rough tracks** | Unpaved ways, only where OpenStreetMap has surface or track data. |
| **Way-back line** | Off the route, a purple line along the streets back to the route. |
| **Climb chart** | Whole route, the next 3 km enlarged, the climb ahead and the distance left. |
| **Turn prompts** | From the track and from OpenStreetMap junctions. The arrow follows the turn at the junction: slight under 40 degrees, a full turn from 40 degrees. A `then left · Street` hint names a second turn within 50 m. A road-name cue needs 50 m from the cue before it. |

## Map legend

![Legend of the map elements, each swatch drawn by the unit's code](docs/comparison/readme/legend.png)

| Element | Meaning |
|---|---|
| Amber core, near-black edge | Main road (motorway to primary). |
| White core, dark grey edge | Minor road (secondary to residential). Thin white core: service road. |
| Dashed edge, faded core | Tunnel. |
| Grey dashes / brown dashes | Path or footway / rough, unpaved track. |
| Violet line | Cycleway. Dark violet with white core: tram. |
| Black long dashes | Rail. |
| Grey, dark green, blue fill | Built-up area, green area (forest, park, meadow), water. |
| Red core, dark edge | The route, with white chevrons ahead. Brown dots on it: a rough part of the route. |
| Amber dot / violet dot | Traffic signal / tram stop. |
| Dark violet, white edge | The way-back line, off the route. |
| Paler streets and fills | The far map beyond 300 m. Its main road is plain yellow, its other green is light green. |

## Missed a turn: the way back

![Three frames off the route on the public Tour D2, 405 m, 912 m and 2.2 km away: the stock red line to the route and the purple way-back line along streets](docs/comparison/readme/frames-detour.png)

*Off the route on the public Tour D2. Red: the stock's straight line. Purple: the way back along the streets.*

| Off the route | Straight line | Back by street |
|---|---:|---:|
| Left frame | 405 m | 496 m |
| Middle frame | 912 m | 992 m `+` |
| Right frame | 2.2 km | 2.5 km `+` |

1. The unit finds a stored street piece within **15 m** of the rider.
2. By default it follows the stored links to the nearest route point. That point can be behind the rider.
3. It draws the first **32 points** again in each frame. A `+` after the distance means that the way continues.
4. No street within 15 m, or no permitted way: no purple line. The stock red line stays.
5. Bollards, cycle barriers and entrances are open unless a tag closes them (OSM default). Gates need `bicycle=yes`.
6. A street, gate or node with `destination` access ("Anlieger frei") is not used: the way back rides through, and
   `destination` allows only traffic to a place on that street. The far map still shows the street.

The page stores the links when it makes the route. When the street data for an area is incomplete, the page stores no
way back for it.

**Prefer later rejoins** can skip part of the planned route on an isolated connecting road.
The direction is fixed when you build the file. Shared junctions keep ordinary recovery.
**Count down to 7 m before isolated sharp turns** moves eligible countdown targets onto the approach.
Both options start off and are disabled for routes with waypoints. Rebuild and transfer the route to apply changes.
See the [field checks](docs/reports/navigation-field-2026-12-13.md).

## The climb chart

![Three frames of the last 3 km of the Tour D3: the enlarged window keeps its width and the blue rider mark moves through it](docs/comparison/readme/frames-climb.png)

- The strip shows the whole route. **96 of its 240 pixels** enlarge the next **3 km**.
- Colours show the gradient: red for steep climbs, orange and yellow for easier climbs, two blues for descents.
- Right of the strip: the climb ahead (`+27 m`) and the distance left.

## Map reach and file size

| Part | Reach | Rule (page code) |
|---|---|---|
| **Detailed map** | 300 m | Main roads, rail and tram to 450 m. No area fills (the far map has them). |
| **Far map** | to the way-back reach, 700 m with the way back off | Areas and main and minor roads, cycleways, tracks, paths and rivers. It is the border of the way back: with 2 km selected, both end at 2 km. |
| **Way-back data** | 1, 2 or 3 km | Version 4. Only streets inside the far map; beyond 300 m only streets that the far map draws. A full 256 m cell drops its farthest data, not the reach of the route. The builder reduces recovery and far map reach together. |
| **File limit** | 4,000,000 B | Starting at the selected reach, try 3 → 2 → 1 km, then the 700 m far map alone, then the native route. Keep the chart when present. |

**File size of a 50 km route** (all layers on). Step 2 of the page shows the same estimate for your choice.

| Way back | File | Send time (Bluetooth) |
|---|---:|---:|
| off (far map 700 m) | about 590 KB | about 2 min |
| 1 km (default) | about 820 KB | about 2.5 min |
| 2 km | about 1.2 MB | about 3.5 min |
| 3 km | about 1.55 MB | about 4.5 min |

The figures are the rates of a 70 km test route through towns and fields, scaled to 50 km (host build, 13 Dec). At 3 km
a dense city route is about 1.1 times and a rural route about 0.55 times this rate. Bluetooth from the
page sends 5.7 KB/s (measured from a Mac, not yet from a phone); the unit checks the CRC before it keeps a file.

## Limits and known gaps

- **Patch install: tested on one unit only** (1 Dec 2026). See [The patch](#the-patch).
- **No ride test of the current image** (4b0835bb, way-back format 4). A stationary check of the format 4 reader (3 Dec, test image b255c4ad) is not a ride.
- **Turns on noisy or sparse tracks** can give a missed or a false prompt (noisy GPS recordings, planner exports with
  few points).
- **The way-back line** needs a street within 15 m and complete street data for the area. Forest tracks without a
  bicycle tag are not in the way-back data. On 11 test routes at 3 km, 91.7 % of the rideable streets within the reach
  have a line (host study, [report](docs/reports/wayback-coverage-loss-2026-12-13.md)); the rest are mostly streets
  behind gates, in private areas or with no connection to the route.
- **The phone preview** is near the unit, not the same: it uses the phone's fonts and smooth lines.

## The patch

**What it changes.** The stock image V1.415 keeps all its code. The patch writes the map code into free flash
at the end of two segments (area 2 and the IROM tail) and changes 23 small ranges: the hook words below, other
hook words and the version text. The stock partition `ota_0` is never written.

| Hook | Hook literal | Patch function | Job |
|---|---|---|---|
| map block | `0x42049678` | `cc_iter` (`firmware/mapdraw/map.c`) | draws one map block: lines, areas, names, symbols |
| map line | `0x4205bd98` | `cc_line` (`firmware/mapdraw/map.c`) | own line drawer for the map entries |
| route | `0x420496b8` | `wb_rt` (`firmware/wayback/wb_device.c`) | way-back line, then the stock route line |

| Item | Value (4 Dec 2026) |
|---|---|
| Release image | `4b0835bb`, from source `497415b` (way-back format 4, area 2 code 17,992 of 18,404 B). On the test unit in `ota_1` (flash `0x440000`) since 4 Dec. Before: `956e2010` (version 3 way back) |
| Code room (real limit) | area 2: 17,448 B code of 20,172 B; IROM tail: 13,004 of 14,908 B. Each is the rest of the last 64 KB page that stock maps. |
| Version text in the image | `CC700_V1.414-cc27-…` (the unit menu shows V1.415) |
| Builder | `tools/patch_build.py` with the patch in `tools/patch/release/`. It writes files only and never writes to a unit. |

**Build from your own stock image.** `tools/patch/release/` holds only our bytes: 23 small edits (325 B, each with a
hash of the stock bytes it replaces), area 2 and the IROM tail (our compiled code), and the segment order. No stock
bytes are in it; the builder refuses a block with a run of 64 B or more that also occurs in stock.

```sh
python3 -I -B tools/patch_build.py build STOCK_APP.bin tools/patch/release patched.bin
```

The builder checks the SHA-256 of the stock V1.415 app image, each replaced range, the page room and the SHA-256 of
the result. The result is the release image `956e2010`. `patch_build.py source` makes
the same folder from `firmware/` (needs the Xtensa toolchain).

**Install and recover: tested on the unit on 1 Dec 2026.** `tools/patch_device.py` (design and failure cases:
`docs/current/patch-install-recover.md`). It prints the esptool calls; `--apply` runs them.

```sh
python3 -I -B tools/patch_device.py install tools/patch/release   # read ota_0, build, write and verify ota_1, then select it
python3 -I -B tools/patch_device.py recover                      # select ota_0 (stock) again
```

`install` writes the boot selection (otadata) last, so a failure before it leaves the unit on stock. `ota_0`, nvs
and storage are never written. The menu factory reset is not a recovery: it keeps the boot selection. The install
takes about 8 minutes: the read of the 3.7 MB stock image over USB is about 7 of them (estimate from the
measured 485 s for the full 4.3 MB partition).

## For developers

| Step | Code | What happens |
|---|---|---|
| 1 | `js/route.js` | GPX to route file: sections, turns, name images, geohash index |
| 2 | `js/osm.js`, `js/osm_pbf.js`, `js/region.js` | OpenStreetMap data from the region files on the phone, for each grid cell of about 5.5 km (each cell from one file) |
| 3 | `js/mapsec.js`, `js/map_codec.js` | Detailed map in the compact block coding |
| 4 | `js/map_labels.js` | Names and POI symbols: which, where, in which order |
| 5 | `js/far_map.js`, `js/wayback.js`, `js/elevation_section.js` | Far map, way-back data and climb chart as extra sections at the end of the file |
| 6 | `js/preview.js` | The phone preview, read back from the finished file |
| 7 | `js/ble.js` | Bluetooth file transfer, CRC-16/XMODEM |
| 8 | `firmware/` | The patch code that draws it all on the unit |

- **Privacy.** The GPX and the map data stay on the phone. The page sends no map request.
- **File format.** nanopb 0.3 protobuf (as the stock app writes it) with extra sections at the end.
- **Checks.** `python3 -I -B tools/validate_local.py` runs the Python and Node tests, the offline page and a ride
  replay, and writes a report to `.local/validation/`. It needs no ride file and no unit. The result stays
  `incomplete` while the two known turn gaps remain (see `docs/reports/local-validation-audit.md`).
- **Unit pictures.** `node tools/render_frames.mjs OUT --gpx FILE --at '400:;1200:'` runs the unit's drawing code
  (`tools/frame_host.c`) on the PC for a route file that the real page made. Real: map, far map, names, symbols,
  climb chart, way-back line, fonts. Modelled: the stock projection, route line, rider mark, compass and scale bar.
  From the page: the turn card and the bottom panel. Needs Chromium, the stock image for the fonts and map cells on the phone (a region map file).
- **Debug.** Add `?debug` to the page address to see the Bluetooth log.
- **This page.** `node tools/build_readme_html.mjs` makes `readme.html` from `README.md`.
- **Rules and records.** [AGENTS.md](AGENTS.md) (implementation rules), [docs/README.md](docs/README.md) (every
  document in one line), [cc27 system reference](docs/current/cc27-system-reference-2026-11-19.md),
  [way-back core](firmware/wayback/README.md).

## Legal and license

- This is an unofficial and independent project, for interoperability with a device that you own. Magene, GEOID and
  Onelap do not support or approve it. Product names only identify the device.
- The repository contains no firmware, app code, icons, fonts or map data from the manufacturer. The file format and
  the Bluetooth protocol come from the owner's own device and its traffic. The only copied bytes are format constants
  in the route header template (`js/route.js`).
- Use it at your own risk. A bad route file can stop the navigation. Then delete the route or send a new one.
- **Code:** MIT, see `LICENSE`.
- **Map data:** © OpenStreetMap contributors, Open Database License 1.0
  (https://www.openstreetmap.org/copyright). Route files and the pictures in `docs/` contain OpenStreetMap data. Keep
  the attribution "© OpenStreetMap contributors" when you share them.
