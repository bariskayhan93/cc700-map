# Navigation cues: best practice and what fits the stock card (4 Dec 2026)

Status: built on the page on 4 Dec (section 3). No change of the unit. No device contact. No ride with the new cues
yet: the tests and the two public tours on the host are the evidence.
Marks: R = read in this repository or in the source named. E = estimate. G = gap (no evidence yet).
Lines are those of 4 Dec.

## 1. Answer

The stock card shows six arrows and one line of text, from 300 m before each section end. That is enough for the cues
that matter: turn, slight turn (also at a fork), U-turn, and `then` for a close second turn. No system in section 4
gives a cue for a bending road. So: no "curve" cues.

What is now on the page, with no unit change:

1. **Slight means 20 to under 40 degrees** (before: 20 to under 55). One constant, as OSRM and GraphHopper have it.
2. **The arrow of a junction cue comes from the headings of the mapped ways** when they are clear, not from the chords
   of the track. The chords are noisy: a 25-degree fork read 43 degrees on a track with 3 m noise (synthetic test),
   and real turns of 60, 76 and 92 degrees on the public tours read under 55.
3. **A rate rule for cues at a name change.** One that comes less than 50 m after a cue is dropped too (before: only
   before a turn).
4. **Route notes when the route is made**, as Komoot does: steps, rough surface. The page already loads the step ways
   (G4 is closed).

Tried and removed: a third rule, "the arrow is never smaller than the rider's own turn through the junction". It made
two arrows right on the public tours, but it read GPS noise as a turn. On 40 noisy approaches to a 25-degree fork it
gave 15 wrong arrows; without it the page gives 7. It is not in the page (section 3).

Corrected. The first version of this note said: a fork whose taken branch is less than 20 degrees from straight gets
no cue. That is true for `decisionPoints` (policy `junction-evidence-v1`, tests only). It was wrong for the live
policy `legacy`: that judge gives "at least slight" at such a fork.

A roundabout exit count needs the routing graph. The display ways cannot prove it (G3).

No item in section 5 needs a change of the unit. A unit change gives only: a seventh arrow, a cue distance other than
300 m, or a second text line (section 6).

## 2. What the unit can show (R)

- Six arrows, and no more. The stock `GetDirIcon` (0x4204dcd3) switches on the direction value of the next record:
  0 straight, 1 left, 2 slight left, 3 right, 4 slight right, 5 U-turn. A value of 6 or more takes a default path: the
  function logs and returns 0. R: read in the stock code on 4 Dec with `xtensa-esp32s3-elf-objdump` on
  `.local/mining/irom.bin`, each branch from its own start. The page writes these six (`TURN`, `js/route.js:12`).
- Cue distance: the stock `GetDirIcon` shows the arrow of the next section end when it is 300 m or less away. Farther
  away the card shows "Go straight" (`js/preview_guidance.js:17-19`). The 300 is one immediate in that routine
  (`movi a8, 0x12c` at 0x4204dceb). Other uses of 300 in stock code: not checked.
- Text: one caption from the record after the manoeuvre, 63 bytes in a 64-byte buffer, 224 px wide
  (`js/route.js:206-207`). It holds the road name, or `then <direction> · <road>`.
- The card is stock code. A new arrow or a second line is firmware work. Area 2 has 412 B free under the 18,404 B
  limit.

## 3. What changed on 4 Dec (page only, live policy `legacy`)

1. **Angle band.** `turnCode` (`js/route.js:43-49`): straight under 20, slight from 20 to under 40, left or right
   from 40, U-turn from 160. It returns the arrow only. A section carries its angle in `deg`; the words in `q` are
   gone.
2. **Arrow from the mapped ways.** `choice` (`js/navigation_legacy.js:122-140`) gives `road`: the arm nearest to the
   heading of the track, against the arm nearest to the back direction. It counts when the first arm is within 20
   degrees of that heading and the second within 40 degrees of the back direction. `angleOf` uses `road` before the
   chord `tk`. `roadAngle` gives that angle for a shape turn that stays, when it agrees in direction. A decision
   point with `road` is not made larger by a shape angle at the merge.
3. **Name cues.** A section end without a turn within 50 m after any cue is dropped too. The cue before then names
   the road of the longer section.
4. **Route notes.** `routeNotes` (`js/route.js:50-76`): a steps way counts when all its vertices are within 3 m of
   the track and it runs along the route there (either mapping direction). Steps within 50 m of each other are one
   note. A staircase that only ends at the track, or stands 4 m or more beside it, is no note. `buildRoute` returns
   `notes: { steps, rough }`. The page shows "Steps at km ...: carry your bike." and "Rough surface: X km of Y km."
   from 100 m (`js/app.js:154, 192-193`). Nothing goes into the route file.
5. **Tests.** `tools/test_route_cues.mjs` (8 tests) is in the node list of `tools/validate_local.py`.

Measured on the host with the two public tours (41 km), old code against the code of 4 Dec:

| | Tour D2 | Tour D3 |
|---|---|---|
| Sections | 65 to 64 | 89 to 85 |
| Turn cues | 34 to 34 | 49 to 49 |
| Full arrow (left, right) | 21 to 24 | 25 to 34 |
| Slight arrow | 13 to 10 | 22 to 13 |
| Cues at a name change | 30 to 29 | 39 to 35 |
| `then` | 6 to 6 | 14 to 14 |
| Cues per km (turns and names) | 3.1 to 3.1 | 4.2 to 4.0 |
| Median gap between cues | 330 to 339 m | 214 to 227 m |
| Gaps under 100 m | 11 to 10 | 28 to 23 |
| Route notes | no steps; rough 1.76 km | no steps; rough 1.39 km |

The arrows of the turn cues (slight / full), step by step from the old code:

| Step | Tour D2 | Tour D3 |
|---|---|---|
| Old code | 13 / 21 | 22 / 25 |
| Slight under 40 degrees | 9 / 25 | 12 / 37 |
| More: arrow from the mapped ways (final) | 10 / 24 | 13 / 34 |

- 13 arrows went from slight to the full arrow: turns of 42 to 92 degrees that had the slight arrow. One went the
  other way: an exit in two bends, where the arm of the exit reads 9 degrees (G10).
- One fork arrow changed its side (slight left to slight right). A junction 12 m before turned the chord of the
  track. By the mapped arms the taken way is 5 degrees right of the way on, and the straightest other way is 15
  degrees to the left.
- Arrow class against the class of the track's own heading change through the cue (10 to 25 m before and after it,
  only cues with 30 m clear on both sides): Tour D2 17 of 24 before, 19 after. Tour D3 20 of 29 before, 23 after.
- Noisy approaches (synthetic: 3 m GPS noise, a point every 5 m, 40 seeds each), old code against 4 Dec. A full
  arrow on a fork of 25 degrees: 11, then 7. On a fork of 35 degrees: 8, then 6. The right arrow on a fork of 45
  degrees: 12, then 28 (the band).
- The historical route check does not change: 0 failed, 2 known gaps.
- The arrows were not compared with the files of the server (G1).

## 4. Best practice

| Rule | Source |
|---|---|
| Cue at a decision, never at a bend. GraphHopper: "Don't show an instruction if the user is following a street, even though the street is bending." BRouter keeps a cue from 22.5 degrees. | GraphHopper `InstructionsFromEdges`, BRouter `VoiceHintProcessor` |
| Angle classes. OSRM: straight within 20 degrees, slight 20 to 40, turn 40 to 120, sharp 120 to 180. GraphHopper: continue under 11 degrees, slight under 40, turn under 103, sharp above. | OSRM `turn_instruction.hpp`, GraphHopper `InstructionsHelper` |
| A fork is its own cue: keep left or right, with the slight class. GraphHopper gives it when the road changes or the other branch is not slower. BRouter gives it when the other branch is within 45 degrees of straight. | GraphHopper, BRouter, Valhalla (`kStayRight`, `kStayLeft`, `kSlightRight`) |
| A straight cue only when the road changes or the way is not the obvious one. A straight cue alone is dropped first. | GraphHopper (`CONTINUE_ON_STREET`, `IGNORE`), BRouter (`needsRealTurn`), Mapbox types `continue` and `new_name` (G5) |
| Close manoeuvres become one cue with `then`. BRouter merges turns within 2 m and 10 m. | Valhalla `verbal_multi_cue`, BRouter |
| Timing follows speed: lead time times speed. OsmAnd cycling: "turn in" at 22 s, "turn now" about 12 m, and a "turn in" less than 15 s before the turn is skipped. NaviBike (child cyclists): prepare at 50 m, "turn now" at 10 m (G5). | OsmAnd, NaviBike |
| Passed or outdated cues are muted. | OsmAnd |
| Context is a warning when the route is planned, not a cue on the ride: steps, unsuitable surface, dismount, steep hill. The Karoo banner can show surface changes. | Komoot, Hammerhead |
| A roundabout is enter plus exit, with the exit number. | GraphHopper `RoundaboutInstruction`, Valhalla `kRoundaboutEnter`, `kRoundaboutExit` |
| The cue distance is not a user setting on cycling units. Garmin Edge has "Turn Guidance" and "Off Course Warnings" only. | Garmin |

Karoo users report "too many beeps" where many paths meet (Hammerhead community thread, read in a search summary).

## 5. Fit to our setup

| # | Practice | Ours before 4 Dec | Decision | Evidence |
|---|---|---|---|---|
| A | Fork: keep left or right | At least "slight" in the live policy `legacy` | Keep. No fork is without a cue | R |
| B | Slight means 20 to 40 degrees | 20 to 55 | Changed 4 Dec | G1 |
| C | No cue at a bend | Same rule | Keep. A bend with a straighter other way is a junction and has its cue | R |
| D | One arrow for "fork" and "slight" | Yes | Keep. A word such as `Keep left · Road` can go into the caption, as `then left · Road` does. No unit change. Not recommended: it costs about 40 to 60 px of the road name (E) for no new information | R, E |
| E | Sharp class above 120 degrees | No arrow | No change. The arrow and the map show a 120-degree turn | R |
| F | Drop straight cues first | Dropped within 50 m before a turn | Since 4 Dec also within 50 m after any cue | R |
| G | Cue timing by speed | Fixed 300 m by stock | No change. 300 m is 43 to 72 s at 15 to 25 km/h (E). One card with a countdown does not bombard | R, E |
| H | Roundabout exit number | Exit road name only | Needs ordered exits from OSM node identity in the way-back graph. Medium work. Start only if a ride shows that riders miss the exit | G3 |
| I | Route warnings at planning | None | Built 4 Dec: steps and rough surface on the page before the send | R |
| J | Correct cues on sparse tracks | Known gap | Snapping the track to the streets removes more wrong cues than any wording (`docs/reports/local-validation-audit.md:69`) | R |

## 6. Only with a change of the unit

- **A seventh arrow** (sharp, fork, roundabout): the stock switch has the values 0 to 5 only. Our own arrow needs a
  draw hook in the stock card. The guidance validity study of 15 Nov found stale pixels and the cue hide off route
  on that path (`docs/research/guidance-validity-2026-11-15.md`). Area 2 has 412 B free under the 18,404 B limit.
- **A cue distance other than 300 m**: one immediate in stock code. It also changes the cue for routes from the stock
  app. No change without a ride that shows the need.
- **A second text line**: the page can put every word into the one caption.

## 7. Open for the owner

1. A ride with the new arrows (G8). Make the route again before the send: the unit draws what the file holds.
2. A comparison of the band with the arrows of the server files (G1): wanted or not.
3. Roundabout exit count (row H): start, or park until a ride shows the need?

## 8. Gaps

- G1. Which arrows the server files use for turns from 40 to 55 degrees: not compared. The band follows OSRM and
  GraphHopper.
- G2. Cue rate by class on the routes of the owner: not measured. Section 3 has the two public tours.
- G3. A roundabout ring from display ways: not provable (`js/junction_candidates.js:1-2`, AGENTS.md).
- G4. Closed: the step ways come with the node cells of version 4, also when the way back is off (`js/osm.js:303`,
  `321`, `347`).
- G5. NaviBike distances, the Karoo community thread, the Garmin forum distance and the Mapbox type names: read in
  search summaries, not in the sources.
- G6. The cue rules of Komoot and Wahoo during a ride: not found in official pages.
- G7. Closed by the correction in section 1: the live policy had no such fork.
- G8. No ride with the new arrows. The changes were examined on the host only.
- G9. At a fork whose taken way is almost straight and whose other way leans to the same side, the side of the
  minimum arrow is the sign of a road angle near 0 degrees. Not seen on the two public tours. Not changed.
- G10. A real turn can read small by the mapped ways: an exit in two bends (41 degrees up to the next straight piece,
  85 in all) on a public tour has the slight arrow. A rule from the turn of the track itself fixed it, and was
  removed (section 1). To fix it, that rule must read the raw points of the track, not the simplified line.
- G11. On a noisy track the arrow is wrong on 7 of 40 approaches to a fork of 25 degrees and on 6 of 40 to a fork of
  35 degrees (before 4 Dec: 11 and 8). Snapping the track to the streets is the known larger fix (row J).

## 9. Sources

- GraphHopper: [InstructionsFromEdges](https://github.com/graphhopper/graphhopper/blob/master/core/src/main/java/com/graphhopper/routing/InstructionsFromEdges.java),
  [InstructionsHelper](https://github.com/graphhopper/graphhopper/blob/master/core/src/main/java/com/graphhopper/routing/InstructionsHelper.java)
- OSRM: [turn_instruction.hpp](https://github.com/Project-OSRM/osrm-backend/blob/master/include/guidance/turn_instruction.hpp),
  [Directions API modifiers (Mapbox)](https://docs.mapbox.com/api/navigation/directions/)
- BRouter: [VoiceHintProcessor](https://github.com/abrensch/brouter/blob/master/brouter-core/src/main/java/btools/router/VoiceHintProcessor.java)
- Valhalla: [Route API reference](https://valhalla.github.io/valhalla/api/route/api-reference)
- OsmAnd: [Navigation voice prompt triggering](https://osmand.net/docs/technical/algorithms/voice-prompt-triggering)
- NaviBike: [Comparing Unimodal Navigation Cues for Child Cyclists, CHI 2019](https://dl.acm.org/doi/10.1145/3290605.3300850)
- Komoot: [Route warnings](https://www.komoot.com/help/warnings)
- Hammerhead: [Karoo OS, turn-by-turn directions](https://support.hammerhead.io/hc/en-us/articles/25642819120795-Karoo-OS-Turn-by-Turn-Directions)
- Garmin: [Edge 1050 course settings](https://www8.garmin.com/manuals/webhelp/GUID-08ACA9FC-DEE6-4C8D-8A95-F62181C512E9/EN-US/GUID-5FB6AF7B-6157-4AFC-B82B-C3AEED568646.html)
- Earlier work here: `docs/research/cycling-turn-practices-2026-11-14.md`, `docs/research/wayback-turns-2026-12-04.md`
