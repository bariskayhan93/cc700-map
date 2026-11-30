# Patch inventory: installed cc27 image against stock (1 Dec 2026)

Status: host analysis only. No device command ran. Nothing is committed.

Images: stock `7545ae4d` (`.local/re-20261120/flash/ota_0_stock.bin`). Installed `68a34f22` (`.local/cc59-icons/ota_1_cc27.bin`).

## 1. Answer

The installed image changes 33,509 bytes of the stock image. The chain starts at v16, not at v18. A minimal in-place patch from stock writes 33,372 bytes in 14 edits and grows the IROM by 13,004 bytes.

## 2. Method

1. Parse the five stage images with `cc700-backup/tools/espimg.py`. Compare segments by load address.
2. Check each stage ELF section (`objcopy -j`) against its stage image. Every section matches.
3. Assign each changed byte to the last stage that wrote it. Value check: 0 mismatches.
4. Tier A: decode each function with `tools/incoming_refs.py` (`per_function`). Entry test accepts any frame size. Count calls, jumps and branches to each function. Scan 4-byte words for each function start and the `l32r` sites that read them.
5. Tier B: flow decode from every function head. Roots are stock code outside the dead spans, area 2 and the tail. Follow calls, jumps and branches. A tier B "reached" result is an upper bound, because data read as code can add a path.

## 3. Findings (ranked)

F1. The chain starts at v16. v17 and v18 are also steps.  
   Evidence: `.local/patch-v18/manifest.json` (`segment_diff_vs_v17`, old IROM 1,957,048 B); `.local/patch-v18/install.py:15`.  
   Fix: List v16 and v17 in `README.md:180` and in `docs/STATUS.md`.
F2. The task formula for vaddr is 8 bytes off.  
   Evidence: File 0x1de3ec is vaddr 0x4203e3ec only with `vaddr = 0x42000020 + (file - 0x1a0020)`.  
   Fix: Use this formula in the builder.
F3. No 122 KB segment shift exists.  
   Evidence: cc27 segment table: IROM +13,004 B, DROM +20,172 B, pad 16 B, DRAM 0x3fc98200 moved to file 0x3953c0.  
   Fix: Use these values in the record.
F4. `is_entry` misses functions with frames of 128 B and more.  
   Evidence: `tools/incoming_refs.py:76-78` requires byte 2 = 0. Bytes `36 a1 02` at 0x421dd920 (`cc_rt`) fail the test.  
   Fix: Accept any byte 2. Effect on cc27: none found (tier A: no outside hook-word reference).
F5. `target_of` returns no target for `l32r` in a raw sweep.  
   Evidence: `tools/incoming_refs.py:67-69` takes `vals[1]`; a raw sweep prints one address.  
   Fix: Take `vals[0]` for `l32r`.
F6. `tools/loop_start_build.py` builds cc24 at HEAD, not cc23.  
   Evidence: `tools/loop_start_build.py:15` (`cc24`); cc23 needs commit `1c1fa45`.  
   Fix: Keep the commit in the cc23 record (`docs/STATUS.md:88`).
F7. The stage builders for v16, v17, v18 and the trampoline fix are outside `tools/`.  
   Evidence: `.local/mining/build_trampfix.py`; `.local/patch-v18/install.py` writes ota_1 with esptool.  
   Fix: Move the stage builders into `tools/`, or record them in a release file.
F8. The cc27 reference calls `cc_rt` stock. It is v21 code.  
   Evidence: `docs/current/cc27-system-reference-2026-11-19.md:17`; `cc_rt` is `.local/patch-v21/src/arrow.c:82`.  
   Fix: Change "stock `cc_rt`" to "v21 `cc_rt`".
F9. 4,058 B of v21 code has no reference from live code.  
   Evidence: Table 3, DROP rows. Tier A finds no literal word and no call from kept code.  
   Fix: Decide in Section 8, question 3.

## 4. Table 1: chain stages

| Stage | File | SHA-256 (8) | Bytes | IROM length | Version text | Builder and record |
|---|---|---|---|---|---|---|
| stock | `.local/re-20261120/flash/ota_0_stock.bin` | 7545ae4d | 4,325,376 (app ends 0x3920ec) | 1,951,140 | `CC700_V1.414-dirty` | Start point. |
| v16 | `.local/cc700-evidence-20261113/saved/ota_1_v16.bin` | 2af9c21a | 3,749,872 | 1,956,984 | `CC700_V1.414-cc16` | No builder in `tools/`. ELF: `saved/patch16.elf`. |
| v17 | `.local/v17-review-20261114/rebuilt-v17.bin` | 53736466 | 3,749,936 | 1,957,048 | `CC700_V1.414-cc17` | No builder in `tools/`. ELF: `rebuilt-v17.elf`. Base of v18 (`.local/patch-v18/manifest.json`). |
| v18 | `.local/patch-v18/ota_1_v18.bin` | ae3539c4 | 3,750,336 | 1,957,448 | `CC700_V1.414-cc18` | Writer `.local/patch-v18/install.py` (device script, not run). Base v17. |
| v21 | `.local/patch-v21/ota_1_v21.bin` | 7deb201d | 3,750,816 | 1,957,928 | `CC700_V1.414-cc21` | `tools/build_render_candidate.py:13` (base v18 `ae3539c4`), `:68` (version). Task label "v18" is wrong. |
| cc22 | `.local/navigation-phase/guidance/release-cc22/ota_1_v22.bin` | cc661321 | 3,751,024 | 1,958,136 | `CC700_V1.414-cc22` | `tools/guidance_build.py:13` (`V21_SHA`), `:41` (version). |
| cc23 | `.local/navigation-phase/loop-start/build/ota_1_v23.bin` | 6146fb25 | 3,752,784 | 1,959,904 | `CC700_V1.414-cc23` | `tools/loop_start_build.py` at commit `1c1fa45`: base line 12, version line 13. HEAD builds cc24 (line 15). |
| cc23 + trampoline fix | `.local/mining/ota_1_cc23trampfix.bin` | d225e179 | 3,752,784 | 1,959,904 | `CC700_V1.414-cc23` | `.local/mining/build_trampfix.py:20-21`: 2 changed bytes. Not in git. |
| cc25 (C4) | `.local/cc25/ota_1_cc25.bin` | ac48ba3d | 3,753,728 | 1,960,844 | `CC700_V1.414-cc25` | `tools/cc25_build.py:15` (base), `:16` (version), `:18` (tail start). |
| cc26 | not a stage image | - | - | - | - | `tools/cc26_build.py` constants are imported by cc27 (`cc27_build.py:18`): `HOOK` `:25`, `MAP_HOOKS` `:35`. |
| cc27 | `.local/cc59-icons/ota_1_cc27.bin` | 68a34f22 | 3,777,216 | 1,964,144 | `CC700_V1.414-cc27-7c8e9e8` | `tools/cc27_build.py` (default base `:223`, writes `:189-203`). Manifest `device_written: false`. |

## 5. Table 2: changed runs (last writer)

50 rows. Decisions: 29 KEEP (4 are structural), 20 UNSURE, 1 SPLIT. Bytes are changed bytes. The v21 `.text` row is split in Table 3. Files named `v21 ...` are in `.local/patch-v21/src/`.

| # | vaddr | Bytes | Last writer | Builder (file:line) | Job | Evidence | Decision |
|---|---|---|---|---|---|---|---|
| 1 | `0x3c1e003d`–`0x3c1e0049` | 12 | cc27 | cc27_build.py:189 | Version text of the image (`esp_app_desc`). | Identity text only. No code path. | UNSURE |
| 2 | `0x4203e3ec`–`0x4203e3ef` | 3 | c4 | cc25_build.py:22-23 | Entries callback literal: stock `0x42049368` to `cc_entries` `0x421de840`. | l32r at 0x4204963e (block loader). `js/mapsec.js:359` encodes scheme D for every styled block. | KEEP |
| 3 | `0x42049671`–`0x42049672` | 1 | v21 | v21 tramp.S:33 | Map iterator trampoline `tramp_iter` (28 B). Entry, `j`, literal, `callx8`, `retw`. | Read by `cc_gate` literal (tier A word 0x421dd4d8). Target literal 0x42049678 is cc27. | KEEP |
| 4 | `0x42049673`–`0x42049678` | 5 | v21 | v21 tramp.S:33 | Map iterator trampoline `tramp_iter` (28 B). Entry, `j`, literal, `callx8`, `retw`. | Read by `cc_gate` literal (tier A word 0x421dd4d8). Target literal 0x42049678 is cc27. | KEEP |
| 5 | `0x42049678`–`0x4204967c` | 4 | cc27 | cc27_build.py:192; cc26_build.py:35 | Literal of `tramp_iter`: area-2 `cc_iter` 0x4237edd0 (was v21 `cc_iter` 0x421dcb2c). | Read at 0x4204967c only (tier A). | KEEP |
| 6 | `0x4204967c`–`0x4204968c` | 16 | v21 | v21 tramp.S:33 | Map iterator trampoline `tramp_iter` (28 B). Entry, `j`, literal, `callx8`, `retw`. | Read by `cc_gate` literal (tier A word 0x421dd4d8). Target literal 0x42049678 is cc27. | KEEP |
| 7 | `0x42049690`–`0x420496aa` | 26 | cc22 | guidance_build.py:55-58; firmware/guidance/tramp.S | Popup cue trampoline (cc22), 26 B. Calls `cc_guidance_popup`. | Reached (tier B). Presentation only. No cc27 feature names it. | UNSURE |
| 8 | `0x420496b0`–`0x420496b8` | 8 | v21 | v21 tramp.S:36 | Route trampoline `tramp_rt` (28 B). Entry, literal, call target `wb_rt`. | Called by call_rt1 0x4204da5a and call_rt2 0x4204da6b (tier A, direct). | KEEP |
| 9 | `0x420496b8`–`0x420496bc` | 4 | cc27 | cc27_build.py:191; cc26_build.py:25 | Literal of `tramp_rt`: area-2 `wb_rt` 0x4237ea78 (was v21 `cc_rt` 0x421dd920). | Read at 0x420496bc (tier A). `wb_rt` calls `cc_rt` first (docs/current/cc27-system-reference-2026-11-19.md:17). | KEEP |
| 10 | `0x420496bc`–`0x420496cc` | 16 | v21 | tramp.S:36 | Tail bytes of `tramp_rt` (v21). | Part of the same trampoline. | KEEP |
| 11 | `0x420496d0`–`0x420496d3` | 3 | v21 | v21 tramp.S (v9 comment) | Literal `route_rgb` 0xd62828 (route line colour). | Read by `col_route` 0x4205becc. Not in the cc27 feature list. | UNSURE |
| 12 | `0x420496d4`–`0x420496d8` | 4 | v21 | v21 tramp.S (v11 comment) | Literal `seg_fn` = `cc_seg` 0x421ddc1c (route segment line). | Read by `call_seg` 0x4205befa. Not in the cc27 feature list. | UNSURE |
| 13 | `0x420496d8`–`0x420496db` | 3 | trampfix | .local/mining/build_trampfix.py:20; firmware/loop_start/tramp.S:1-7 | cc23 loop-start trampoline frame 48 (crash fix 2026-11-16). 1 changed byte. | Safety fix. Keep only with cc23 (row below). | UNSURE |
| 14 | `0x420496db`–`0x420496e4` | 9 | cc23 | loop_start_build.py@1c1fa45:14-15 | cc23 loop-start trampoline body (`call8 cc_loop_match`). | Reached (tier B). Ordinary loop departure. Not in the cc27 feature list. | UNSURE |
| 15 | `0x420496e4`–`0x420496e6` | 2 | trampfix | .local/mining/build_trampfix.py:23-24 | cc23 trampoline fix: `l32i` offset (1 changed byte). | Same decision as the cc23 trampoline. | UNSURE |
| 16 | `0x420496e6`–`0x420496fe` | 24 | cc23 | loop_start_build.py@1c1fa45:14-15 | cc23 loop-start trampoline body (tail). | Same decision as the cc23 trampoline. | UNSURE |
| 17 | `0x42049718`–`0x4204971f` | 7 | cc27 | cc27_build.py:47, 199; firmware/wayback/guard_tramp.S | Route-exit guard trampoline `guard_tramp` (32 B). | Called by guard call 0x4204dad5 (tier A, direct). | KEEP |
| 18 | `0x42049720`–`0x42049738` | 24 | cc27 | cc27_build.py:199 | Route-exit guard trampoline, tail. | Part of the same trampoline. | KEEP |
| 19 | `0x4204c9bb`–`0x4204c9c9` | 14 | v21 | v21 tramp.S:35 | Gate trampoline `tramp_gate` (20 B, v21): calls `cc_gate` (map pass while off route). | Called from the map frame at 0x4204da3e (tier A, direct). | KEEP |
| 20 | `0x4204c9ca`–`0x4204c9cc` | 2 | v21 | v21 tramp.S:35 | Gate trampoline `tramp_gate` (20 B, v21): calls `cc_gate` (map pass while off route). | Called from the map frame at 0x4204da3e (tier A, direct). | KEEP |
| 21 | `0x4204ca2e`–`0x4204ca30` | 2 | cc27 | cc27_build.py:46, 195 | Overlay call changed to `km_tramp` (2 changed bytes, 3 written). | Called from stock 0x4204c9d4 (tier A, direct). Remaining-distance and climb text. | KEEP |
| 22 | `0x4204da5a`–`0x4204da5d` | 3 | v21 | v21 tramp.S:37-40 | Map-frame call `call_rt1` to `tramp_rt`. | Route line path. Tier A direct source of `tramp_rt`. | KEEP |
| 23 | `0x4204da6b`–`0x4204da6e` | 3 | v21 | v21 tramp.S:41-44 | Map-frame call `call_rt2` to `tramp_rt`. | Same as call_rt1. | KEEP |
| 24 | `0x4204dad5`–`0x4204dad8` | 3 | cc27 | cc27_build.py:47, 198 | Stock call changed to `guard_tramp`. | Route-exit guard. | KEEP |
| 25 | `0x42050153`–`0x4205016c` | 25 | v21 | v21 tramp.S:34; blk.c:126 | Map block trampoline `tramp_blk` to `cc_blk` (road index). | Reached (tier A, call8 0x42051001). No cc27 document names it. | UNSURE |
| 26 | `0x420547dd`–`0x420547e0` | 3 | cc23 | loop_start_build.py@1c1fa45:14-15, 34 | Stock matcher call changed to the cc23 `tramp_loop_start` (3 B). | Ordinary loop departure. | UNSURE |
| 27 | `0x4205bd93`–`0x4205bd98` | 5 | v21 | v21 tramp.S:32 | Branch-line trampoline `tramp_line` (v21), part of the body. | Called from 0x4204c21d (tier A, direct). Literal now area-2 `cc_line`. | KEEP |
| 28 | `0x4205bd98`–`0x4205bd9c` | 4 | cc27 | cc27_build.py:192; cc26_build.py:35 | Literal of `tramp_line`: area-2 `cc_line` 0x4237eaf4 (was v21 `cc_line` 0x421dc988). | Read at 0x4205bd9c (tier A). | KEEP |
| 29 | `0x4205bd9c`–`0x4205bda7` | 11 | v21 | tramp.S:32 | Tail bytes of `tramp_line` (v21). | Part of the same trampoline. | KEEP |
| 30 | `0x4205bdaa`–`0x4205bdac` | 2 | v21 | tramp.S:32 | Tail bytes of `tramp_line` (v21). | Part of the same trampoline. | KEEP |
| 31 | `0x4205bdb0`–`0x4205bdb5` | 5 | cc22 | guidance_build.py:55-58 | Card cue trampoline (cc22), 26 B. Calls `cc_guidance_card`. | Reached (tier B). Presentation only. | UNSURE |
| 32 | `0x4205bdb6`–`0x4205bdca` | 20 | cc22 | guidance_build.py:55-58 | Card cue trampoline (cc22), 26 B. Calls `cc_guidance_card`. | Reached (tier B). Presentation only. | UNSURE |
| 33 | `0x4205bdd0`–`0x4205bdec` | 28 | cc27 | cc27_build.py:46, 196; firmware/wayback/km_tramp.S | Overlay trampoline `km_tramp` (28 B) to `wb_km` 0x4237e768. | Called from 0x4204ca2e (tier A, direct). Literal read at 0x4205bddc. | KEEP |
| 34 | `0x4205becd`–`0x4205becf` | 2 | v21 | v21 tramp.S (v9 comment) | Route colour call `col_route` (2 changed bytes): `l32r a10, route_rgb`. | Stock route line colour. Not in the cc27 feature list. | UNSURE |
| 35 | `0x4205befb`–`0x4205befd` | 2 | v21 | v21 tramp.S (v11 comment) | Route segment call `call_seg` (2 changed bytes): `l32r a8, seg_fn`. | Reaches `cc_seg` only (tier B). | UNSURE |
| 36 | `0x42081ee2`–`0x42081ee5` | 3 | cc22 | guidance_build.py:14-19 | Call changed to `tramp_guidance_card` (cc22, timer). | Presentation only. | UNSURE |
| 37 | `0x420822cd`–`0x420822d0` | 3 | cc22 | guidance_build.py:14-19 | Call changed to `tramp_guidance_card` (cc22, initial). | Presentation only. | UNSURE |
| 38 | `0x420870ca`–`0x420870cd` | 3 | cc22 | guidance_build.py:14-19 | Call changed to `tramp_guidance_popup` (cc22, timer). | Presentation only. | UNSURE |
| 39 | `0x4208758d`–`0x42087590` | 3 | cc22 | guidance_build.py:14-19 | Call changed to `tramp_guidance_popup` (cc22, initial). | Presentation only. | UNSURE |
| 40 | `0x421dc5d0`–`0x421ddf20` | 6,480 | v21 | tramp.S; patch.ld | v21 `.text` (6,480 B): 11 KEEP functions 2,632 B, 2 UNSURE hook targets 198 B, 9 DROP functions 3,427 B, pools and padding 223 B. Table 3. | Table 3 gives the owner of each function. | SPLIT |
| 41 | `0x421ddf20`–`0x421de048` | 296 | v21 | cc26_build.py:38; cc27_build.py:108 | v21 `.rodata`: map tables LEVEL, FILLS, OPS (296 B). | Area-2 literal pool word 0x4237edc0 holds 0x3c1ddf20 (LEVEL). | KEEP |
| 42 | `0x421de050`–`0x421de118` | 200 | cc22 | firmware/guidance/guidance.c | cc22 `.text`: `suppress`, `cc_guidance_card`, `cc_guidance_popup` (200 B). | Reached by the four cc22 call sites. Off-route cue hiding. | UNSURE |
| 43 | `0x421de120`–`0x421de800` | 1,760 | cc23 | firmware/loop_start/loop_start.c | cc23 `.text`: loop-departure matcher (1,760 B). | Reached (tier B). Not in the cc27 feature list. | UNSURE |
| 44 | `0x421de800`–`0x421debac` | 940 | c4 | cc25_build.py:18, 21, 28; firmware/mapdec/README.md | cc25 `.text`: `md_zz`, `cc_entries` (scheme D decoder), `md_put32`, `md_var` (940 B). | cc_entries reached through the literal (tier A, tier B). | KEEP |
| 45 | `0x421debac`–`0x421df890` | 3,300 | cc27 | cc27_build.py:40, 44, 200 | cc27 IROM tail: `elev.o` and `view.o` (3,300 B): lens chart and view fit. | Referenced from area-2 literal pools (tier A). Climb chart and zoom. | KEEP |
| 46 | `0x4237b134`–`0x42380000` | 20,172 | cc27 | area2_image.py:11-14, 26-31; cc27_build.py:116 | cc27 area 2 (DROM alias): 17,320 B code plus 2,852 B zero fill. | Linked with `--gc-sections` from `wb_rt` and the trampolines. | KEEP |
| 47 | `0x0`–`0x10` | 16 | structural | area2_image.py:16 | Pad segment (16 B, load 0) before IROM. Segment table only. | Structural. | KEEP |
| 48 | `0x421dc5c4`–`0x421dc5d0` | 12 | zero gap | cc27_build.py:200 | Zero fill from stock IROM end to v21 `.text`. | Zero bytes, no owner. | KEEP |
| 49 | `0x421de048`–`0x421de050` | 8 | zero gap | guidance_build.py:56 | Zero fill from v21 `.rodata` end to cc22 `.text`. | Zero bytes, no owner. | KEEP |
| 50 | `0x421de118`–`0x421de120` | 8 | zero gap | loop_start_build.py@1c1fa45:14 | Zero fill from cc22 `.text` end to cc23 `.text`. | Zero bytes, no owner. | KEEP |

## 6. Table 3: functions in the tail and area 2

v21 `.text` (6,480 B): KEEP 2,001 B, UNSURE 198 B, DROP 4,058 B, literal pools and padding 223 B (not split). Sizes come from `nm -S` of each stage ELF.

| Function | Address | Bytes | Owner | Decision | Evidence |
|---|---|---|---|---|---|
| line | `0x421dc5dc` | 51 | v21 | DROP | map.c:50. No call, jump or literal reaches it (tier A, tier B). |
| dash | `0x421dc610` | 298 | v21 | DROP | map.c:57. Called only by the dead `cc_line` (tier A). |
| fill | `0x421dc748` | 399 | v21 | DROP | map.c:75. Called only by dead code (tier A). |
| fw_text | `0x421dc8e4` | 39 | v21 | DROP | map.c:117. Called only by dead code (tier A). |
| draw_entry | `0x421dc910` | 99 | v21 | DROP | map.c:190. Called only by dead `cc_iter` and `cc_line` (tier A). |
| cc_line | `0x421dc988` | 383 | v21 | DROP | map.c:145. Hook literal 0x4205bd98 now holds area-2 `cc_line`. No other reference (tier A: 0 words). |
| cc_iter | `0x421dcb2c` | 1,324 | v21 | DROP | map.c:197. Hook literal 0x42049678 now holds area-2 `cc_iter`. No other reference (tier A: 0 words). |
| cc_nearest_sec | `0x421dd118` | 248 | v21 | DROP | blk.c:20. No reference in bytes or source. |
| cc_arrow_geo | `0x421dd694` | 631 | v21 | DROP | arrow.c:33. No call in source (grep) and no reference in bytes (tier A: 0). Tier B reach came from a branch inside literal data. |
| __divdi3 (libgcc) | `0x421ddcd0` | 586 | v21 | DROP | No reference in bytes (tier A, tier B). |
| seg_d2 | `0x421dd05c` | 172 | v21 | KEEP | blk.c:11. Called by `cc_map_road` (tier B, call8 0x421dd399). |
| cc_pos | `0x421dd218` | 131 | v21 | KEEP | blk.c:67; arrow.c:86. Called by `cc_rt`. Area-2 `wbd_pos` (0x4237b3c0) reads its address at 0x4237b3df (tier B). |
| cc_map_road | `0x421dd2a4` | 374 | v21 | KEEP | blk.c:86. Called by `cc_arrow_road` (tier B, call8 0x421dd455). |
| cc_arrow_road | `0x421dd420` | 60 | v21 | KEEP | blk.c:118. Called by `cc_rt` (tier B, call8 0x421dd96f). |
| cc_gate | `0x421dd4dc` | 26 | v21 | KEEP | blk.c:142. Hook literal of `tramp_gate` (tier A word 0x4204c9c0). |
| vec | `0x421dd4fc` | 173 | v21 | KEEP | arrow.c:21. Called by `cc_rt` (tier B, call8 0x421ddaba). |
| move | `0x421dd5ac` | 72 | v21 | KEEP | arrow.c:24. Called by `cc_rt` (tier B, call8 0x421ddb95). |
| turn_at | `0x421dd5f8` | 141 | v21 | KEEP | arrow.c:26. Reached by a branch in `move` (tier B, bnez.n 0x421dd5f4). |
| cc_rt | `0x421dd920` | 760 | v21 | KEEP | arrow.c:82. Area-2 `wb_rt` holds its address in the literal word 0x4237ea74, read at 0x4237ea7e (tier A). Turn arrow. |
| __divsf3 (libgcc) | `0x421ddc74` | 92 | v21 | KEEP | Called by `cc_rt` (tier B, call8 0x421dd9b1). |
| cc_blk | `0x421dd464` | 110 | v21 | UNSURE | blk.c:126. Hook literal of `tramp_blk` (tier A word 0x42050158). See Table 4, row U-4. |
| cc_seg | `0x421ddc1c` | 88 | v21 | UNSURE | arrow.c:121. Hook literal `seg_fn` (tier A word 0x420496d4). See Table 4, row U-3. |
| suppress | `0x421de060` | 96 | cc22 | UNSURE | guidance.c. Called by `cc_guidance_card` and `cc_guidance_popup` (tier A, call8 at 0x421de0d9 and 0x421de105). |
| cc_guidance_card | `0x421de0c8` | 36 | cc22 | UNSURE | guidance.c. Literal word 0x4205bdb8 in `tramp_guidance_card` (tier A). |
| cc_guidance_popup | `0x421de0f4` | 36 | cc22 | UNSURE | guidance.c. Literal word 0x42049698 in `tramp_guidance_popup` (tier A). |
| word16 | `0x421de120` | 19 | cc23 | UNSURE | loop_start.c. Called by `retry_start` (tier A, call8 0x421de4ed). |
| coordinate | `0x421de144` | 134 | cc23 | UNSURE | loop_start.c. Called by `retry_start` (tier B, call8 0x421de50e). |
| distance | `0x421de1e8` | 246 | cc23 | UNSURE | loop_start.c. Called by `retry_start` (tier B, call8 0x421de559). |
| normal | `0x421de2e0` | 26 | cc23 | UNSURE | loop_start.c. Called by `retry_start` (tier B, call8 0x421de625). |
| word32 | `0x421de2fc` | 35 | cc23 | UNSURE | loop_start.c. Called by `retry_start` (tier B, call8 0x421de5e2). |
| retry_start | `0x421de380` | 954 | cc23 | UNSURE | loop_start.c. Called from stock function 0x421bbe00 (tier B, call0 0x421bc365). |
| cc_loop_match | `0x421de73c` | 101 | cc23 | UNSURE | loop_start.c. Literal word read at 0x420496e8 in `tramp_loop_start` (tier B). |
| md_zz | `0x421de800` | 34 | cc25 | KEEP | mapdec.c. Called by `cc_entries` (tier A, call8 0x421de9b5). |
| cc_entries | `0x421de840` | 774 | cc25 | KEEP | mapdec.c. Hook literal 0x4203e3ec, read at 0x4204963e (tier A). |
| md_put32 | `0x421deb48` | 26 | cc25 | KEEP | mapdec.c. Called by `cc_entries` (tier A, call8 at 0x421deaad). |
| md_var | `0x421deb64` | 71 | cc25 | KEEP | mapdec.c. Called by `cc_entries` and `md_zz` (tier A, call8 at 0x421de935 and 0x421de807). |
| cc27 tail: `el_*` (23 functions) and `vw_fit`, `vw_map` | `0x421debac` | 3,300 | cc27 | KEEP | elev.c, view.c. Referenced from area-2 literal pools (tier A, e.g. 0x4237e754 for `el_draw`). |
| cc27 area 2: 74 functions (`wb_rt` 0x4237ea78, `wb_km` 0x4237e768, `cc_iter` 0x4237edd0, `cc_line` 0x4237eaf4, and the rest) | `0x4237b134` | 17,320 | cc27 | KEEP | Linked with `--gc-sections` from `wb_rt` and the trampolines (cc27_build.py:115-116). Area 2 holds `cc_iter` and `cc_line` for the map hooks. |

## 7. Table 4: minimal patch from stock

| Row | Content | Bytes | Edits | Decision | Evidence |
|---|---|---|---|---|---|
| K-1 | DROM area 2 (`0x3c37b134`–`0x3c380000`): 17,320 B code plus 2,852 B zero fill | 20,172 | 1 | KEEP | `area2_image.py:11-14`, `:26-31` |
| K-2 | Segment table: 6 segments, 16 B pad before IROM, DRAM 0x3fc98200 moved to file end | 16 (+ headers) | 1 | KEEP | `area2_image.py:16` |
| K-3 | IROM tail `0x421dc5c4`–`0x421df890`: 12 B gap, v21 `.text` 6,480 B, v21 `.rodata` 296 B, gaps 16 B, cc22/cc23 zero fill 1,976 B, cc25 `.text` 940 B, cc27 tail 3,300 B | 13,004 | 1 | KEEP | Table 2 rows; `cc27_build.py:151-154` |
| K-4 | Stock bodies: 4 call sites (km, guard, call_rt1, call_rt2) 12 B; cc25 literal `0x4203e3ec` 4 B; 6 trampoline bodies (`tramp_iter`, `tramp_rt`, `tramp_line`, `tramp_gate`, `km_tramp`, `guard_tramp`) 164 B | 180 | 11 | KEEP | Table 2; `cc27_build.py:194-199` |
|  | **Total KEEP, in place** | **33,372** | **14** |  |  |
| U-1 | cc23 loop departure: call 3 B, trampoline 38 B (contains the 2 trampfix bytes), tail text 1,760 B | 41 (+1,768 tail) | 2 | UNSURE | Table 2; `loop_start_build.py@1c1fa45` |
| U-2 | cc22 cue hiding: 4 call sites 12 B, 2 trampolines 52 B, tail text 200 B | 64 (+208 tail) | 6 | UNSURE | Table 2; `guidance_build.py:14-19` |
| U-3 | v21 route colour (`col_route` 3 B, `lit_route` 4 B) and route segment (`call_seg` 3 B, `lit_seg` 4 B); `cc_seg` 88 B in tail | 14 | 4 | UNSURE | Table 2; `.local/patch-v21/src/tramp.S` |
| U-4 | Map block hook `tramp_blk` 28 B; `cc_blk` 110 B in tail | 28 | 1 | UNSURE | Table 2; `tramp.S:34` |
| U-5 | Version text (DROM, 12 changed bytes, 32 written) | 32 | 1 | UNSURE | `cc27_build.py:189` |
|  | **Total UNSURE add-on** | **179 stock + 1,976 tail** | **14** |  |  |

Answer on IROM growth: the in-place patch cannot shrink the IROM tail below 13,004 B. The stock IROM page has 14,908 B free (`0x421e0000 - 0x421dc5c4`), so any kept code must fit there.
A relink with new addresses keeps only the code that has a reference: 2,001 B v21, 296 B rodata, 940 B cc25 and 3,300 B cc27 tail. That is 6,537 B, or 6.9 KB with the UNSURE v21 code and the literal pools. The segment shift follows the growth.
The area-2 DROM block cannot take the cc27 tail. Area 2 has 2,852 B free. The tail is 3,300 B, 448 B too large.

## 8. Open questions (top 3)

1. Keep or drop the UNSURE groups U-1 to U-5. They decide 179 stock-body bytes and 1,976 tail bytes. Owner decision.
2. Does the cc27 map need `cc_blk` (`tramp_blk`, stock call at 0x42051001)? Both tiers show a live path. No cc27 document names it. Needs a host test or a document line.
3. In place or relink? In place: IROM +13,004 B and 4,058 B of dead v21 code stay. Relink: IROM +6.5 to 6.9 KB, but new addresses for `cc_rt`, `cc_gate`, `cc_seg`, `cc_entries` and new literals in area 2. The owner must choose before a builder is written.

## 9. Data

Scripts and JSON (not in git): `/private/tmp/claude-501/-Users-baris-cc700-map/798ff3e8-d447-4c45-ad67-3aaaffe0e7f5/scratchpad/inv/` (`owner_runs.json`, `tierA.json`, `tierB.json`, `make_doc.py`).

## Review note (1 Dec)

- Checked: the IROM segment data starts at file `0x1a0020` (segment header at `0x1a0018`, load `0x42000020`).
- Conflict: area 2 is a 20,172 B block (17,320 B code plus 2,852 B zero fill), but README and the build limit give
  18,404 B. Find the source of the 18,404 B limit before the minimal builder uses the 2,852 B.

## Update (1 Dec, later)

- The stock-to-C4 part is now frozen data: `tools/patch/legacy` (19 edits 253 B, IROM tail 9,704 B). `patch_build.py
  source` builds the release from stock, that folder and `firmware/`.
- The old image builders are removed from `tools/` (cc25_build, guidance_build, loop_start_build,
  build_render_candidate, build_replay_probe and their tests). Their output is the legacy folder. Older commits keep
  them: the file:line links above point to those commits.
- Install and recovery: `tools/patch_device.py`, `docs/current/patch-install-recover.md`.
- The 10 DROP functions of Table 3 (4,058 B) are now zero bytes in `tools/patch/legacy/irom_tail.bin` (zero is the
  Xtensa `ill` opcode). Check before the change: no aligned word in the image points into them, and the only
  branches into them start in literal data. The legacy image is now d64fee68 (was C4 ac48ba3d). The release from
  source differs from the old one only in these ranges (4,039 B; 19 B were zero before). Not yet run on the unit.
- The base SHA has one source: `patch_build.LEGACY_SHA` (the legacy manifest). cc26_build, cc27_build, review_gate
  and the tests build the base from the stock image; they no longer read `.local/cc25/ota_1_cc25.bin`.
- Decision on U-1 to U-5 and the open questions of section 8: KEEP all five groups, in place, no relink.
  - All five groups run in the installed image 68a34f22, and that image rides correctly.
  - Removing them changes what the rider sees (loop departure, cue hiding, route colour, map block) and makes
    no room that is needed: the IROM tail uses 13,004 of 14,908 B.
  - The version text (U-5) is the image identity.
  - A relink gives new addresses to `cc_rt`, `cc_gate`, `cc_seg` and `cc_entries` for 6 KB of flash that is not
    needed. That is a stability risk with no gain.
  - Open again only if a group causes a ride failure.
