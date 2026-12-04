# Route build and BLE send times, 4 Dec 2026

Route: Wuppertal–Düsseldorf (`google-maps-route.gpx`), 23.1 km, way back 1 km. Phone: Galaxy S22 (SM-S901B), Chrome.

## Map build on the phone

| Run | Source | Cells | Time | File |
|---|---|---|---:|---:|
| 2 Dec | downloaded map cells | from cache | 12 s | 512 KB |
| 4 Dec | Bezirk Düsseldorf PBF, 234 MB | first build (11 cells, 1 part) | 99.7 s | 436 KB |
| 4 Dec | Düsseldorf PBF, 94 MB | from cache | 11.1 s | 436 KB |
| 4 Dec | 234 MB | from cache | 17.5–18.2 s | 436 KB |

- A first build reads the source file 3 times (`js/osm_pbf.js` passes 1–3). Its time follows the file size.
- A cached build does not read the source (`js/osm.js` cellDue).
- Gap: the time of each pass is not measured. The page now logs it with `?debug` (line `pbf part i/N`).
- Idea, not made: read the relation blocks first, then nodes and ways in one read (3 reads become 2, about −30 %).

## BLE send (436 KB)

| Packet | Window | Time | Speed | Note |
|---|---:|---:|---:|---|
| 200 B | 2 | 62 s | 7.0 KB/s | |
| 400 B → retry 200 B | 1 | 64 s total | ~7.6 KB/s on the retry | unit gave no ack for 400 B |

- The phone gives the same speed with window 1 and 2: the limit is not the ack wait.
- Stock unit (mined, `0x420d3e84`, buffer 0x101): the GATT write length is one byte, so a frame is at most 255 B (247 B data). The page now sends 247 B and retries with 200 B. Not yet tested on the unit.
- Stock connect handler asks for a 30–75 ms interval (`0x420d40e4`–`0x420d411d`). 7 KB/s = one 200 B packet per ~29 ms. Owner decision 4 Dec: no firmware change for BLE (battery in connected rides, Wi-Fi/BLE coexistence, gain unproven).

## Storage after Clear Memory

- Clear Memory (`0x4200b838`) empties FITS, NAVIGATION, TMP and CONFIG; it keeps LOG, ABNORMAL, APP, NOTIFY.
- After the clear: 169 of 1,950 blocks used; unit shows 89 % free (formula 90 %). The 75 % seen before a restart was an old screen value.
- Use: `/LOG/20261203.log` 506 KB (stock navigation trace of test rides), crash evidence 42 KB. Our patches write no files.
