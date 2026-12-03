# Join behaviour: host simulation and decision (3 Dec 2026)

Status: decision for deliverable 2 of `docs/current/way-back-format4-design-2026-12-03.md` (section 7).
Marks: MEASURED = host run below. ESTIMATE = calculation, not measured. The owner gave a full go without ride
tests, so this decision uses simulated episodes only. No ride confirmed any result.

## 1. Decision

Keep the current join (tree A, `WB_TIE` + `WB_BONUS`). Do not add a join field, window trees or a heading rule to
format 4. The reserved head bits stay 0. Deliverable 1 continues without change.

Reasons, all MEASURED on 819 episodes:

- The current line ends behind the exit progress in 13 to 19 % of line fixes. But the extra ride against the best
  rejoin is small: p90 12 to 14 m. A behind line that costs more than 100 m occurs in only 2.6 to 5.8 % of line fixes.
- No candidate gives a forward line where the tree gives a backward line at no cost. The only candidate with a clear
  effect, (a), hides lines: it removes 5 to 7 % of all line fixes (the unit then shows the stock red line).
- Window trees change little (behind -0.5 to -4.5 points), make the extra ride p90 worse (37 to 156 m against 12 to
  14 m), and (b) needs 1.55 to 2.31 times the records.
- The heading rule changes nothing that is measurable.

## 2. Episode set (MEASURED)

| Route | Seed | Episodes | Off-route fixes | Gaps over 5 s | Exit progress failures (unit) |
|---|---|---|---|---|---|
| 50 km (l50) | 1 | 264 | 60,171 | 95 | 30 shared street, 5 gap |
| 114 km loop, shared start and finish | 2 | 291 | 78,260 | 90 | 32 shared street, 7 start/finish, 2 gap |
| 50 km (l50) | 3 | 264 | 62,621 | 90 | 30 shared street, 9 gap |

Episode types on the real street graph of the file (split graph of `js/wayback_tree.js`, bicycle policy):

- parallel: leave at a junction, follow the street that is most parallel to the route for 300 to 1,500 m, rejoin ahead.
- wrong: leave at a random off-route edge, ride mostly straight for 400 to 2,500 m, rejoin ahead.
- missed: the route turns at the junction, the rider goes straight for 150 to 600 m, turns back to the junction.
- closure: the shortest way from the junction to the route 300 to 1,700 m ahead without route nodes.
- offgraph: a straight crossing of 80 to 250 m where the street way is more than 2.5 times longer (square, field).
- shared: the same types from junctions with route visits more than 200 m apart (street used two times, out and back).
- startfinish: the same types from junctions within 1,500 m of the shared start and finish (loop only).

Track: 1 Hz, speed 15 to 30 km/h, slower at sharp turns. GPS noise 3 to 8 m (AR(1), 8 s). Heading noise 10 degrees.
One gap of 6 to 15 s in 35 % of episodes. The stock off-route decision: 5 fixes more than 30 m from the route; on
again after 3 fixes within 20 m. Only off-route fixes are scored.

Unit exit progress (for candidate a): the route point nearest the last on-route fix, on the visit that ordered
matching gives. Failures: a shared street takes another visit with probability 0.5; near the shared start and finish
the matcher takes the last visit with probability 0.5 (the point 720 of 721 case); a gap over 5 s at the exit clears
the trust.

## 3. Scores (MEASURED)

Columns: line = fixes with a line. Behind = line ends behind exit progress - 30 m (all visits of the join point).
Far = behind by more than 300 m. Costly = behind and more than 100 m extra ride. Skip = join more than 2 km ahead.
Jumps = join point moves more than 100 m between two fixes, per 1,000 line fixes. Extra = ride shown + re-ride of
the route behind the exit (capped at 3 km), minus the best rejoin from the true position (re-ride counted the same way,
joins up to 2 km ahead). Over 200 = share of line fixes with extra over 200 m. Episodes 5 s = episodes with 5 or more
behind fixes in a row.

Loop, 114 km, seed 2 (291 episodes):

| Candidate | Line % | Behind % | Far % | Costly % | Skip % | Jumps | Extra p90 m | Over 200 % | Episodes 5 s % |
|---|---|---|---|---|---|---|---|---|---|
| current (C core) | 97.0 | 18.9 | 7.8 | 5.9 | 1.6 | 5.4 | 18 | 5.1 | 28.9 |
| current (JS model) | 97.7 | 18.9 | 7.8 | 5.8 | 1.6 | 4.7 | 14 | 4.9 | 29.2 |
| (a) drop behind exit - 200 m, exit realistic | 90.8 | 12.3 | 2.4 | 0.8 | 1.8 | 3.6 | 8 | 0.6 | 16.2 |
| (a*) same, exit always right | 88.3 | 9.3 | 0 | 0.4 | 1.8 | 3.7 | 7 | 0.4 | 12.7 |
| (a2) prefer ahead, else tree line | 97.7 | 18.2 | 7.3 | 5.2 | 1.6 | 4.5 | 13 | 4.3 | 28.9 |
| (c) heading, 8 m, speed >= 3 m/s | 97.8 | 18.8 | 7.7 | 5.8 | 1.6 | 4.9 | 14 | 4.8 | 29.6 |
| (e) mixed window, bin 250 m (C core) | 97.0 | 17.4 | 7.1 | 4.9 | 1.2 | 5.4 | 29 | 5.8 | 26.8 |
| (b) window trees, bin 250 m | 97.7 | 16.1 | 6.7 | 4.7 | 1.3 | 5.8 | 91 | 6.8 | 26.8 |
| (e) mixed window, bin 100 m | 97.8 | 17.1 | 7.0 | 4.6 | 1.3 | 4.7 | 37 | 5.6 | 26.5 |
| (b) window trees, bin 100 m | 97.8 | 14.4 | 6.2 | 4.5 | 1.3 | 6.7 | 156 | 8.2 | 26.1 |
| (e) + (c) | 97.8 | 17.4 | 7.1 | 5.0 | 1.3 | 4.9 | 22 | 5.7 | 27.5 |

50 km, seeds 1 and 3 (264 episodes each):

| Candidate | Line % | Behind % | Costly % | Extra p90 m | Over 200 % | Episodes 5 s % |
|---|---|---|---|---|---|---|
| current (C core) | 98.1 / 97.9 | 13.2 / 14.3 | 4.1 / 2.8 | 16 / 14 | 3.5 / 2.9 | 24.6 / 19.3 |
| (a) exit realistic | 93.6 / 91.9 | 8.2 / 8.4 | 0.7 / 0.8 | 9 / 8 | 0.7 / 1.1 | 14.0 / 12.5 |
| (a2) | 98.8 / 98.5 | 12.4 / 13.8 | 3.3 / 2.2 | 12 / 11 | 2.6 / 2.2 | 23.5 / 18.6 |
| (c) | 98.8 / 98.5 | 13.0 / 14.2 | 4.0 / 2.8 | 13 / 13 | 3.2 / 3.1 | 24.2 / 19.3 |
| (e) bin 250 m (C core) | 98.1 / 97.9 | 12.3 / 13.7 | 3.3 / 2.3 | 16 / 16 | 3.3 / 3.0 | 21.2 / 18.6 |
| (b) bin 250 m | 98.8 / 98.5 | 11.6 / 12.0 | 3.0 / 2.1 | 63 / 47 | 6.2 / 5.2 | 21.2 / 18.2 |

By episode type (loop, current, JS model): behind % parallel 0, wrong 29.5, missed 6.7, closure 11.8, offgraph 23.3,
shared 24.4, startfinish 19.6. Costly % wrong 12.8, startfinish 8.0, shared 6.4, all others 4 or less. The problem is
the long wrong turn and the shared streets, not the parallel street at the exit.

Blinks (line off for 1 to 3 fixes, then on): 4.6 to 5.1 per 1,000 off-route fixes with the C core, 1.4 to 1.9 with
the JS model. No candidate changes them. Ride jumps over 100 m: 6.6 to 12.4 per 1,000 line fixes (C core).

"Behind the rider" (join behind the rider's along-route progress - 50 m) is 40 to 42 % for the current line and 32
to 39 % for all candidates. This matches the 25 Nov finding (16 to 48 %). It is not a cost by itself: the extra ride
column above shows that the backward join is usually as short as the best forward join.

Window length: 5, 10 and 20 km give the same result to 0.1 point. The ride limit (4 km at `line2k`) ends each tree
before the window ends. The window length does not matter; the bin length does.

## 4. Bytes, build time, code (MEASURED unless marked)

| Item | 50 km | 114 km loop |
|---|---|---|
| Version 3 section, current (re-encoded, 2 m thinning) | 584,652 B | 1,052,172 B |
| (e) mixed window, same encoder | 584,644 to 584,720 B (0.0 %) | 1,052,612 to 1,052,672 B (0.0 %) |
| (e) nodes changed by the chain repair (cycles, ride over 4 km) | 4 to 5 | 22 to 28 |
| (b) records against stored nodes, bin 250 m / 100 m | 1.55 / 2.19 | 1.61 to 1.62 / 2.31 |
| (a) chain ends (nodes whose join differs from the join of the next node) | 3,309 | 7,074 |
| (a) join field, 1 to 2 B per node (ESTIMATE) | +102 to 204 KB | +174 to 347 KB |
| Window trees, host build | 9 to 14 s | 21 to 38 s |

Code room (ESTIMATE): (a) needs a saved exit progress with its trust and gap rule, a join read per candidate and the
drop rule: 200 to 350 B of 1,496 B, and the device test T1 (`FW_ROUTE_LEFT` while off route) first. (b) needs a head
bit and a skip in the scan: 40 to 80 B. (c) needs heading and speed input and an angle test: 100 to 150 B. (e) needs
0 B: the unit and format are unchanged.

## 5. Why each candidate is rejected

- (a) join index + drop: the strongest effect, but it does not give a forward line. It turns behind lines into no
  line (stock red line): line fixes -5 to -7 points. It needs a trusted exit progress that no device test has
  confirmed, 200 to 350 B of code and 17 to 35 % more section bytes (ESTIMATE). The realistic exit failures cost
  little (a against a*), because a wrong exit mostly removes a line, it rarely adds a wrong one.
- (a2) prefer ahead, else tree line: keeps the line, but gains less than 1 point. Same field and code costs as (a).
- (b) window trees: behind -1 to -4.5 points, but extra ride p90 47 to 156 m (current 12 to 18 m) and 1.55 to 2.31
  times the records. At a bin edge the node's own tree goes to a join that is not the nearest.
- (c) heading: no measurable change. On a street the piece toward the route is the only piece; heading cannot change
  the join that the tree fixes.
- (e) mixed window tree (new idea: generation-time forward bias, one record per node, no unit change): 0 bytes, 0
  code, behind -0.5 to -1.8 points, but skip and extra ride p90 increase on the loop (29 to 37 m against 14 to 18 m).
  Not a clear gain.

## 6. What stays as it is (spec for implementation on format 4)

- Fields: none added. Head bits 3 to 7 stay reserved and 0. No header flag for join behaviour.
- Unit rule: as section 5 of the design (nearest piece within 15 m, `WB_TIE` 2 m, `WB_BONUS` 5 m, keep 20 m, last
  piece valid 5 s). The unit reads no exit progress for the way back.
- Fallback: no piece within 15 m, a read error or a refused file gives `WB_NONE` and the stock red line.
- Restoration: removing the file or `wb_unmount` restores stock behaviour.
- No invented turn or distance: every point is a stored node; the distance is the stored tree distance.

If the owner wants to trade line availability for fewer backward joins, (a) is the only candidate with an effect.
Its exact form, kept for that case: head bit 3 = "join as next node"; else a join varint (route progress / 16 m)
after the distance; unit drops an end whose join is below exit progress - 200 m when the exit is trusted (last
on-route fix, no gap over 5 s); no candidate left gives `WB_NONE`. It first needs device test T1.

## 7. Gaps

- Tunnel and bridge crossings: the street graph has no layer, so no episode type tests them on purpose. Crossings
  occur only by chance. Not measured.
- Shared streets are rare on both routes (17 and 77 route nodes with visits more than 200 m apart). An out-and-back
  route with long shared parts is not in the set.
- The exit failure rates (0.5) are assumptions from the 512-moment study, not device measurements.
- The stock off-route rule (30 m, 5 fixes) is a model. The device lag is not measured.
- The JS model agrees with the C core on line state in 99.2 to 99.4 % of fixes, on the join point in 98.3 to 98.9 %,
  on the ride within 10 m in 95.6 to 96.2 %. Its blinks are lower (no 2 m thinning in the model).
- Reach `line2k` only. `line3k` is not run. Simulated riders follow their own way, not the line.

## 8. Commands

The cache files hold coordinates: scratch only, never in the repo. Run on a clean `git archive 269dc6f` copy:
`tools/join_sim_host.c` includes `tools/wayback_host.c` and the version 3 core of that commit; format 4 work changes both. Unset `LD_PRELOAD` for the C harness.

```
REGION=Duesseldorf.osm.pbf node --max-old-space-size=4096 tools/join_sim_build.mjs l50.route.json l50.cache.json line2k
REGION=Duesseldorf.osm.pbf node --max-old-space-size=4096 tools/join_sim_build.mjs loop.route.json loop.cache.json line2k
node --max-old-space-size=6000 tools/join_sim.mjs l50.cache.json --episodes 300 --seed 1 --c-core
node --max-old-space-size=6000 tools/join_sim.mjs loop.cache.json --episodes 300 --seed 2 --c-core
node --max-old-space-size=6000 tools/join_sim.mjs l50.cache.json --episodes 300 --seed 3 --windows 5000 --c-core
node --max-old-space-size=6000 tools/join_sim.mjs l50.cache.json --episodes 300 --seed 1 --windows 5000 --bin 100 --slack 30
node --max-old-space-size=6000 tools/join_sim.mjs loop.cache.json --episodes 300 --seed 2 --windows 5000 --bin 100 --slack 30
```

Tools: `tools/join_sim_build.mjs` (route file, version 3 section, graph), `tools/join_sim.mjs` (episodes, JS model,
candidates, scores), `tools/join_sim_host.c` (the version 3 core with the device last-piece rule, built by
`join_sim.mjs`). Output: totals only. Run time 72 to 144 s per run.
