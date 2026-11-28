# Page Build Time Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A route builds faster on the phone: first the OSM server calls, then the map build.

**Architecture:** Measure each phase in the page log, then remove waits that do not depend on each other (two requests per cell together, way-back queries during the route build), then remove one repeated computation. Output bytes stay the same.

**Tech Stack:** Browser JS modules in `js/`, node scripts in `tools/`.

**Spec:** `docs/superpowers/specs/2026-11-28-turned-names-and-build-time-design.md` (Part 2)

## Global Constraints

- Route files byte-identical on the 7 north routes after each task (SHA-256, bytes 0-3 skipped).
- At most 2 Overpass requests at the same time.
- No worker threads, no cache or cell format change, no block-limit change.
- Commit messages in ASD-STE100. Do not push.

## Review Focus

- One of the two cell requests fails (nodes): ways data must still load; nodes stay optional as today. Test in Task 2.
- Phone offline with cached cells: no request starts; the build works as today. Test in Task 2.
- Way-back query fails while the route build runs: the plain route file is kept, as today. Test in Task 3.
- The user starts a new build while queries run (`needsBuild`): no result of the old build is used. Check in Task 3.
- Handover build with a different frame `F`: no reuse of display lines. Test in Task 4.

---

### Task 1: Byte-compare script and phase timing (T0)

**Files:**
- Create: `tools/build_hash.mjs` (build the 7 north routes with the shipped page options, print SHA-256 per file with bytes 0-3 skipped). Base it on the timing study's `run_variant.mjs` in `/private/tmp/claude-501/-Users-baris-cc700-map/798ff3e8-d447-4c45-ad67-3aaaffe0e7f5/scratchpad/timing/`.
- Modify: `js/osm.js:213-263` (sum of server ms and cache ms; return them in the result as `timing: {serverMs, cacheMs, cells, fetched}`)
- Modify: `js/app.js:121-160` (log `plain`, `handover`, `wayback`, `serverMs`, `cacheMs`)

- [ ] **Step 1:** Run `node tools/build_hash.mjs > .local/build_hash_base.txt` on the unchanged code. Expected: 7 lines.
- [ ] **Step 2:** Add the timing fields.
- [ ] **Step 3:** Run `node tools/build_hash.mjs | diff - .local/build_hash_base.txt`. Expected: no output.
- [ ] **Step 4:** Commit: `Page build: log server, cache and build times per phase`.

### Task 2: Ways and nodes requests of one cell together (T1)

**Files:** Modify `js/osm.js:231-263`. Test: a node test with a stub `fetch` and stub store (create `tools/test_osm_parallel.mjs`).

- [ ] **Step 1: Failing test:** stub fetch delays 100 ms per request; one cell missing in the store. Expect total < 150 ms and both requests sent. Nodes request rejects -> ways data present, no throw. `navigator.onLine === false` with cached cells -> 0 fetch calls.
- [ ] **Step 2:** Run `node tools/test_osm_parallel.mjs`. Expected: FAIL (about 200 ms).
- [ ] **Step 3:** In the cell loop, start `overpass(r, c)` and (when needed) `overpassNodes(r, c)` together; await both with the same error rules as today (ways error: throw or skip as today; nodes error: ignore).
- [ ] **Step 4:** Run the test and `node tools/build_hash.mjs | diff - .local/build_hash_base.txt`. Expected: PASS, no diff.
- [ ] **Step 5:** Commit: `OSM load: ways and nodes requests of a cell run together`.

### Task 3: Way-back and far queries during the route build (T2)

**Files:** Modify `js/app.js:121-156`, the query start in `js/wayback.js` (`loadWaybackSnapshot`, `:130`) and `js/far_source.js:50`.

**Interfaces:** Produces: `cc27Sections(file, opts)` accepts `opts.snapshot` and `opts.farSource` (promises). Without them it fetches as today.

- [ ] **Step 1:** Read `cc27Sections`; confirm the two queries need only the GPX points and options, not the built file. If they need the file: stop this task and report.
- [ ] **Step 2: Failing test** (`tools/test_wayback_prefetch.mjs`): with a stub snapshot promise passed in, `cc27Sections` makes 0 fetch calls; a rejected promise gives the same `waybackError` result as a failed fetch today.
- [ ] **Step 3:** Start both promises right after `loadOSM` (`app.js:104`); pass them in; add `.catch(() => {})` guards so an early reject is not unhandled. Check `needsBuild` after each await as today.
- [ ] **Step 4:** Run the test and the byte compare. Expected: PASS, no diff.
- [ ] **Step 5:** Commit: `Page build: way-back and far queries run during the route build`.

### Task 4: Reuse display lines in the handover build (T3)

**Files:** Modify `js/mapsec.js:417-422` and the caller in `js/route.js:~421`.

- [ ] **Step 1: Failing test:** count `prepareDisplayLines` calls for one plain + one handover build of the 400 m route: expect 4 (lines, rails, trams, wlines), not 8. A different `F` -> 8.
- [ ] **Step 2:** Memo keyed by the source array and `F` (a `WeakMap` on `data.lines`, value `{F, D-parts}`).
- [ ] **Step 3:** Run the test and the byte compare. Expected: PASS, no diff.
- [ ] **Step 4:** Commit: `Map build: the handover build uses the prepared display lines`.

### Task 5: Report, then T4 only if needed

- [ ] **Step 1:** Run `node tools/build_hash.mjs` timing on the 7 routes before (commit before Task 1) and after; write the table into `docs/research/build-time-2026-11-28.md` (ASD-STE100).
- [ ] **Step 2:** If the map build is still the largest phase: stop and report. T4 (growth loop, `js/mapsec.js:463`) needs a separate go.
