# Street visibility on the three north test routes

Offline comparison on 29 November, using the saved pre-color and installed route files and a fresh Pages build with the label allowance changed from 384 to 512 bytes. The build replayed cached map inputs with no missing requests. Native records and padded file sizes matched across versions. Production stays at 384 bytes.

For each native route record, project its section's labels at zooms 15 and 16 and four cardinal headings. Use the same rider anchor (120, 216) and the respective release's preview placement function. Count road and path labels together. The old format identifies line labels by their nonzero direction, the new format by the street kind. Each route record has equal weight. These are projected views, without ride-time heading or frame-time measurements.

| Route | Views | Old streets/view | Installed streets/view | 512 B streets/view | Other labels/view, installed and 512 B | Estimated transition peak increase |
|---|---:|---:|---:|---:|---:|---:|
| N2c | 720 | 1.34 | 1.25 | 1.66 | 0.77 | 743 B |
| N3 | 1,072 | 1.70 | 1.40 | 1.95 | 0.51 | 607 B |
| N4 | 1,976 | 1.44 | 1.22 | 1.76 | 0.64 | 659 B |

Across 3,768 views the old files showed 5,636 street appearances, the installed files 4,804, and the experimental files 6,763. The extra allowance raised visible street appearances by 40.8% over the installed files and 20.0% over the old files. Other label appearances totaled 2,366 in each new-format run. The largest modeled transition peak was 185,569 B. Physical heap headroom, drawing time, and on-device appearance remain unmeasured.
