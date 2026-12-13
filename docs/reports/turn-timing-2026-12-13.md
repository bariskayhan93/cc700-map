# Turn timing and nearby exits, 13 December 2026

The deployed ride is a baseline. No firmware or device changes. The stock distance field on screen was not recorded.

## Evidence

Compared the deployed route section endpoints with FIT positions at matching log seconds. Near the end of one approach, StrghtDst counted down through 30, 25, 20, 15, 9 m while the corresponding fixes were approximately 24, 20, 14, 9, 6 m away. That is consistent with about one fix of delay at riding speed. Log timestamps, GPS sampling and screen refresh are separate. At another transition the section index already advanced on a line still reporting 7 m. Neither finding establishes a display or matching fault.

Seven isolated turns passed a rough motion screen (fix within 10 m, continuous 1 Hz window, sustained approach and departure, 40–140° change with the expected sign). In three, the first sustained quarter of the heading change occurred 1–2 seconds before the closest fix, 9–15 m from the encoded endpoint. These are estimates from GPS, not measured steering onset.

Rebuilding the extracted 22.56 km polyline with local Düsseldorf navigation lines yielded the same 52 arrows and metre-rounded positions before and after the patch. This uses already encoded geometry, not the original GPX. It does not show a correction to the reported ride.

## Generator change

The default generator reuses ordered road transitions and junctions. At an isolated aligned fork with a through alternative it checks the actual outgoing way before nearby exit headings get merged. A selected 15° branch previously vanished and a 30° branch could inherit a neighbouring 45° arrow. Both road orders and both sides are covered. This is geometric cue evidence only, not connectivity or access validation.

For an isolated rounded turn, use a measured approach vertex 5–12 m before the decision when the bend continues in the same direction. Keep the curve in the file. The 15 m radius fixture moves from 94 m to 85 m along the route. An earlier junction, chained instruction, checkpoint at the turn or insufficient evidence retains existing timing. No global countdown offset. Existing files are unchanged. Restore previous generation by reverting the turn changes in navigation_legacy.js and route.js, refreshing the offline cache and regenerating from the same GPX.

## Remaining checks

Noisy recordings and sparse exports still have known extra or missing turns. The [follow-up](remaining-navigation-2026-12-13.md) now covers the 30 m radius fixture. Map data may omit a branch. No claim about on-device latency or new computation on the device.

For a future ride compare a sharp corner, a rounded one and a fork with adjacent exits on the same short loop. Use a fixed camera or passenger to record the card, with timestamps aligned to FIT. Compare first heading change, card switch and passage of the selected exit. Early dismissal before the correct exit is a failure. No firmware experiment is needed.
