# CC700 Map

This web page makes navigation routes for the GEOID / Magene **CC700** bike computer and sends them over Bluetooth.
The CC700 has no map of its own. The page puts OpenStreetMap data into the route file, and a firmware patch drawn from
this repository turns it into a coloured map with street names, points of interest and a way back to the route.

| | |
|---|---|
| **Use the page** | https://bariskayhan93.github.io/cc700-map/ (Chrome on Android) |
| **Read as one page** | [readme.html](https://bariskayhan93.github.io/cc700-map/readme.html): this README with all pictures |
| **Full record** | [docs/STATUS.md](docs/STATUS.md): what is installed, what is verified, what is open |

![Three frames of the unit's map on the public Düsseldorf Tour D3: a turn in the city centre with traffic signals and street names, the bridge over the Rhine, and forest tracks with the climb chart.](docs/comparison/readme/frames-hero.png)

*Three positions on the public Tour D3, drawn by the unit's own drawing code. From left: a turn in the city centre,
the bridge over the Rhine, forest tracks with the climb chart.*

## Quick start

1. Open https://bariskayhan93.github.io/cc700-map/ in Chrome on Android.
2. Under **Einstellungen**, select the firmware that is on your CC700. With the current image from this repository,
   choose **Patch cc27**.
3. Select a GPX file, or share it to the page from another app. The page makes the route at once. For a new region it
   needs internet for the map data.
4. Close OnelapFit, because it holds the Bluetooth connection. Stop the navigation on the CC700.
5. Push **An CC700 senden**. The route menu of the CC700 shows the GPX name.

**Abspielen** replays the route on the phone at 1×, 4× or 8× the speed set in **Einstellungen**; the slider jumps to
any point.

## What the map shows

![Eight frames of the unit's map on the public Tour D3: names in four colours, POI symbols, the far map, traffic signals and tram stops, paths and cycleways, the river bank, green areas and the climb chart.](docs/comparison/readme/frames-features.png)

The frames come from the drawing code the unit runs, on the public Tour D3. They are not photos of the unit; see
[Pictures](#pictures) for what is real and what is modelled.

| Feature | What you get | Since |
|---|---|---|
| **Coloured map around the route** | Roads by class with edge and core, built-up areas, green, water, rail and tram lines, cycleways and paths, bridges and tunnels. | 14 Nov (v18–v21), own line drawer 19 Nov |
| **Far map to 2 km** | Areas and streets beyond the detailed map, which keeps 300 m around the route. The far map lies under the detail map in every frame. | 23–24 Nov |
| **Street names** | Upright names in the small stock font, at most 24 per frame and 40 per map block, placed along straight stretches and never on top of each other. | 27–28 Nov |
| **Names by kind** | Streets in black, water in blue, parks and forest in green, points of interest in dark red. | 28 Nov |
| **POI symbols** | A small **S** for a shop, **+** for a church and **W** for drinking water, each with its name when it fits. | 29 Nov |
| **Traffic signals and tram stops** | Amber dots for signals, violet dots for tram stops; tram lines in violet. | 14 Nov |
| **Rough tracks** | Unpaved parts of the route and of nearby ways are marked; a path counts as rough only with evidence in the OpenStreetMap data. | 14 Nov |
| **Climb chart** | A strip at the bottom of the map: the elevation of the whole route, with the next 3 km enlarged. In the last 3 km the magnifier stays on the last 3 km and the rider mark passes through it. It also shows the climb ahead and the distance left. | 19 Nov; lens to the end 29 Nov |
| **Way-back line** | Off the route, a line along the streets back to the route, within 1, 2 or 3 km. | 18–25 Nov |
| **Zoom out off route** | Off the route the map steps out one zoom level, so the way-back line stays in view. | 26 Nov |
| **Turn prompts** | Turns from the track shape and from OpenStreetMap junctions, with a `then left · Street` hint for a second turn within 50 m. | 14 Nov |
| **Small route files** | The map is stored in a compact form: about one third of the earlier size (a 70 km route went from 4.1 MB to 1.5 MB). | 18 Nov |

All of this is in one firmware image, built from the sources in `firmware/` with `tools/cc27_build.py`. The code of
the map fits in 17,432 bytes.

### What the rider sees in the frames

- **Names in four colours** (top left): a street in black, water in blue, a church in dark red with its name.
- **POI symbols**: the same frame shows an **S** for a shop and a **W** for drinking water; the frame with the turn
  shows a **+** for a church.
- **Far map** (second frame): light grey built-up areas and white streets reach 2 km out; the detail map adds the
  outlines and the names within 300 m.
- **Paths, tracks, cycleway and rail**: brown dashes for rough tracks, grey dashes for paths, violet for cycleways,
  black and white for rail.
- **Climb chart** (bottom row): the ridden part in grey, the next 3 km enlarged, the climb ahead as `+27 m`. In the
  frames with 1.4 km and 1.0 km left the magnifier still has its full width; the blue mark stands inside it.

## Settings

**Firmware.** The page starts with **Original (Kreuzungskarte)**. Select the entry that matches your unit:

| Page choice | Needs on the unit | Gives |
|---|---|---|
| Original (Kreuzungskarte) | stock firmware | junction map: grey lines with a white core; optional grey built-up, striped water, dashed rail |
| Patch v18 / v19 / v20 / v21 | that patch | the coloured map of the earlier patch line |
| Patch cc26 | cc26 image | compact map data, no way-back |
| Patch cc27 | cc27 image (the current image) | everything in the table above |

Route files for a patch do not show a usable map on the original firmware.

**Map layers** (patch): names (streets, water, parks, POI), traffic signals, tram stops, tram lines, rough tracks,
footways and paths, park paths and cycleways next to streets, separate carriageways.

**Way-back**: the line and the streets around the route (patch cc27), with a reach of 1, 2 or 3 km.

**More switches** (cc27): own lines, test text top left, the climb chart.

**Original map layers**: grey built-up areas, striped water, long-dashed rail.

**Map coverage.** The map near the route keeps its full resolution. A sparse block reaches up to 1 km, a dense block
keeps at least 300 m of context, and the far map fills the rest to 2 km. Files on the device do not change: make the
route again to use this. Details: [adaptive map budget](docs/research/adaptive-map-budget-2026-11-14.md).

## Status

Everything in the feature table is in the current image. On the test unit the image boots and runs; the names and the
POI symbols are new and wait for a stationary check. No ride result of this image is documented yet. The full record,
with dates and receipts, is in [docs/STATUS.md](docs/STATUS.md).

| Item | State (29 Nov 2026) |
|---|---|
| Page with all layers | Deployed |
| Current image (cc27 line) | On the test unit since 29 Nov; boot verified; built from this repository |
| Far map, way-back line | In the image; stationary checks on 24–25 Nov |
| Climb chart | In the image; the magnifier that keeps its width to the end (29 Nov) is built and waits for the next flash |
| Street names, names by kind, POI symbols | In the image; stationary check open |
| Ride test of this image | Not done |
| Turns on noisy or sparse tracks | Some cases still fail |

## Pictures

The frames in this README are made by `tools/render_frames.mjs`. It runs the drawing code of the unit
(`firmware/mapdraw`, `firmware/raster`, `firmware/wayback`, `firmware/elev`) on a PC, on a route file that
the real page made for the public Tour D3. The fonts are the unit's own glyphs.

- **Real:** the map, the far map, the names and symbols, the climb chart, the line widths and colours, the fonts.
- **Modelled:** the stock projection (the rider at its usual place, heading up), the red route line with its chevrons,
  the rider mark, the compass and the scale bar.
- **From the page, not from the unit:** the turn card and the bottom panel.

The frames are at zoom level 15 only. Off-route frames with the way-back line are not made this way; see
[docs/way-back-demo.html](https://bariskayhan93.github.io/cc700-map/docs/way-back-demo.html) for the line.

## How it works

| Step | Where | What happens |
|---|---|---|
| 1 | `js/route.js` | GPX to route file: sections, turns, name images, geohash index, header |
| 2 | `js/osm.js` | OpenStreetMap data from Overpass, one query per grid cell of about 5.5 km; the phone keeps the cells for 30 days |
| 3 | `js/mapsec.js`, `js/map_codec.js` | The map layer: styled entries, compact format D |
| 4 | `js/far_map.js`, `js/wayback.js`, `js/elevation_section.js` | Far map, way-back data and climb chart as extra sections of the file |
| 5 | `js/map_labels.js` | Names and POI symbols: which ones, where, in what order |
| 6 | `js/preview.js` | The preview on the phone, read back from the finished file |
| 7 | `js/ble.js` | Bluetooth file transfer, CRC-16/XMODEM |
| 8 | `firmware/` | The image that draws the map: detail map, far map, names, chart, way-back line |

- **Privacy.** The GPX stays on the phone. The Overpass server sees grid cells and, with the way-back option on, boxes
  around the route. It never sees the track.
- **Format.** The route file is nanopb 0.3 protobuf (firmware V1.414) with extra sections at the end. Name images are
  LVGL `INDEXED_2BIT`.
- **Firmware.** The image is the stock firmware V1.414 plus code in a free flash area; `tools/cc27_build.py` builds it
  from the stock image. The stock partition is never written.

## Limits and known gaps

- **No ride result** of the current image is documented. Boot and stationary checks are not a ride.
- **Turns on noisy or sparse tracks** can give a missed or false prompt.
- **The map can disappear** on the original firmware when you leave the route. With cc27 the far map stays.
- **Large routes:** a 70 km route at 3 km reach can pass the 4 MB limit of the device. The page then drops the far map
  first and steps the reach down.
- **The preview on the phone** approximates the unit. It uses the phone's fonts and smooth lines.

## Documents

Start with [docs/README.md](docs/README.md), which lists every document with one line.

| Topic | Read this |
|---|---|
| **Rules** | [Implementation rules](AGENTS.md) · [research focus](docs/current/research-focus-2026-11-15.md) · [map reliability contract](docs/current/map-reliability-contract.md) |
| **What is on the unit** | [Status](docs/STATUS.md) · [handoff of 28 Nov](docs/handoff/2026-11-28-next-steps.md) |
| **The image** | [cc27 system reference](docs/current/cc27-system-reference-2026-11-19.md) · [cc27 release](docs/releases/cc27-2026-11-19.md) · [far map](docs/releases/far-map-merged-2026-11-24.md) |
| **Map research** | [Adaptive map budget](docs/research/adaptive-map-budget-2026-11-14.md) · [map limits](docs/current/map-limits.md) · [label font layout](docs/research/label-font-layout-2026-11-28.md) |
| **Way-back and recovery** | [Way-back core](firmware/wayback/README.md) · [design study](docs/research/way-back-tree-2026-11-16.md) · [recovery study](docs/research/recovery-study-2026-11-15.md) |
| **Earlier releases** | [cc22](docs/releases/cc22-release-2026-11-15.md) · [cc23 loop and turn fixes](docs/releases/loop-and-turn-fixes-2026-11-15.md) · [v18–v21](docs/releases/rendering-release-2026-11-14.md) |

## Development checks

The full check set (Python and Node tests, the offline page, a ride replay) writes a report to `.local/validation/`:

```sh
python3 -I -B tools/validate_local.py
```

- The checks read the page code, the firmware modules on the PC and synthetic routes. No private ride file and no
  device connection are needed.
- Two historical checks fail for known reasons.
- Add `?debug` to the page address to see the Bluetooth log.

**Artwork.** The frames of this README: `node tools/render_frames.mjs OUT --at '1150:caption;1820:caption' --scale 2
--per-row 3`. It needs the public tour under `.local/tour-d3-data/`, the stock base image for the fonts, Chromium and
network access to Overpass.

**Image.** `python3 -I -B tools/cc27_build.py --base <stock image> --output DIR`. Build from a clean tree; the
manifest reports the size of the map code against its limit.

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
