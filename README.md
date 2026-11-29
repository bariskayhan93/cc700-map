# CC700 Map

Turn a GPX into a street map for your GEOID / Magene CC700 and send it from your phone over Bluetooth. With the cc27 firmware, the route carries the surrounding streets, a way back after a missed turn, and an elevation profile you can read as you ride.

[Open the route builder](https://bariskayhan93.github.io/cc700-map/) · [Read the illustrated guide](https://bariskayhan93.github.io/cc700-map/readme.html)

## Send your first route

1. Open the builder in Chrome on Android. Under **Einstellungen**, choose the firmware already on your unit. Choose **Original (Kreuzungskarte)** for stock junction maps or **Patch cc27** for the features shown below. Earlier patches have their own settings.
2. Select or share a GPX. The page fetches OpenStreetMap data for new areas and builds the file. Choose map layers and way-back reach before generating it.
3. Use **Abspielen** to preview the finished route. Drag the slider to a turn or play at 1×, 4× or 8×.
4. Close OnelapFit to free the Bluetooth connection, stop active navigation, then tap **An CC700 senden**. Open the GPX by name in the device route menu.

## Read a junction

![City turn on Düsseldorf Tour D3 with the route, turn card, signals, street map and elevation strip](docs/comparison/readme/city-turn.png)

Follow the red route and its chevrons. The turn card gives the next manoeuvre. When a second turn follows within **50 m**, a short “then” hint can help you set up for both. Sparse or noisy GPX tracks can produce missed or extra prompts.

![Map details from Tour D3 showing a church beside the Rhine, signals and tram stops at a crossing, and the route along a bridge](docs/comparison/readme/map-details.png)

From left to right, look for **St. Maximilian** beside the river, **amber signals and violet tram stops** around the junction, and the **bridge over the Rhine**.

| Look for | What it tells you |
|---|---|
| Road outlines, dashes and crossings | Road classes have different widths. Violet cycleways, dashed paths, rough-surface markings, rail, bridges and tunnels help you distinguish parallel ways. Roughness depends on mapped surface evidence. |
| Amber and violet dots | Amber marks traffic signals. Violet marks tram stops. Tram lines also appear in violet. |
| Black, blue, green and dark red names | Streets, water, green areas and places each have a colour. Lakes draw above green fills. |
| **S**, **+**, **W** | Supermarket, church and drinking water. An encoded symbol gets its own drawing pass. A shop can keep its **S** even when its name has no room. |

A block can carry up to **40 names**. Up to **24** can appear in one view, subject to overlap and available space. Adjacent shops can each have a symbol. Older route files need regeneration to gain the symbol records.

## How far can I see?

Distances here are measured **out from the route**. The climb chart below measures distance **along the route**.

| Distance from the route | What the file can show |
|---|---|
| Within **300 m** | The detailed map prioritises nearby streets and areas. Names, traffic signals and stops are selected in this corridor. |
| Out to **1 km** | In sparse areas a detail block can include additional context. Dense city blocks have less room. |
| Out to **2 or 3 km** | Depending on file space, the optional far map supplies broader street and area context beneath the detail layer. |
| **1, 2 or 3 km** selected reach | Way-back data covers stored streets around the route. A visible background road alone does not establish a way back. |

On long routes the builder can drop the far map and reduce way-back reach to fit the **4 MB** file budget. The selected reach is a target. Check the build summary before sending.

## Missed a turn?

These three map views place the rider on different stored streets near Düsseldorf Tour D2. Each view uses the same 100 m scale bar and points along the purple return path. The blue arrow is the rider. The red route is visible in the first view and beyond the screen in the other two.

![400 m from D2 with a 446 m street return](docs/comparison/readme/d2-400.png) ![900 m from D2 with a 1298 m street return](docs/comparison/readme/d2-900.png) ![2200 m from D2 with a 3902 m street return](docs/comparison/readme/d2-2200.png)

At **400 m** from the nearest part of D2, you can see the entire **446 m** return meet the route near Schwarzbach. At **900 m** and **2,200 m**, the street returns are **1,298 m** and **3,902 m**. The **+** beside the distance means the purple line continues beyond the first 32 stored points. The unit redraws it as you ride.

1. Off route, the map can step out one zoom level. The unit looks for a stored street within **15 m** of your position.
2. If that street connects back, the unit follows links already prepared by the builder. It draws the first **32 points** and updates the line as you move. The rejoin can be behind you.
3. If GPS puts you too far from a stored street, or the street has no usable connection, the stock off-route arrow remains. Once back on route, follow ordinary turn guidance again.

Move the rider between a street and an empty area to see where the line appears and disappears. [Try the interactive detour](https://bariskayhan93.github.io/cc700-map/docs/way-back-demo.html)

## Read the climb before the finish

The bottom strip shows the whole ride. On routes longer than **3 km**, **96 of its 240 pixels** enlarge the next 3 km. The blue rider mark sits at the start of that window. The distance figure tells you how far remains, and the climb figure sums ascent ahead.

![Three enlarged elevation strips from the same finish, with 1.4, 1.0 and 0.4 km left](docs/comparison/readme/climb-finish.png)

**Follow the blue mark across the three strips.** With 3 km left, the enlarged window settles on the finish. The hills stay in place while the rider moves through them. Halfway across means 1.5 km left. On a route of 3 km or less, the whole profile uses a single distance scale.

## What has been checked?

The city and climb pictures use the firmware drawing code and stock glyphs on a host computer. The stock route overlay, projection and rider marker are modelled, and the turn card comes from the page. The D2 views use three independent simulated GPS fixes, the encoded route and the firmware way-back lookup. The host projection uses the nominal 600 m-wide far-map view. The regional OpenStreetMap extract used for these pictures omits multipolygon relations, so some land and water fills can differ from a freshly built route. The updated climb firmware passed device readback and a 30-second boot check. POI legibility, the final 3 km on the device, and ride acceptance are still open.

For firmware versions, installation evidence, file limits and development notes, see the [device status](docs/STATUS.md), [map limits](docs/current/map-limits.md) and [documentation index](docs/README.md).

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
