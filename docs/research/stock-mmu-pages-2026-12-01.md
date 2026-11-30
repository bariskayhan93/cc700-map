# Stock app MMU pages, 2026-12-01

Status: offline research. No device command. Page indices checked by the main session: IROM 0x00–0x1D, DROM 0x1E–0x37.

## 1. Answer

- Verdict for a new 64 KB page at 0x3C380000 (MMU entry 0x38): **UNSAFE outside the image DROM segment. SAFE inside it, if no boot-time writer remaps entry 0x38 (section 6.2b, UNPROVEN).**
- Inside the DROM segment, the bootloader sets entry 0x38 valid. The stock mmap init then marks it used. No DATA mmap takes it.
- Free range searched by the stock DATA allocator: entries 0x000 to 0x1FF (all 512).
- First free entry after boot: 0x38 (0x3C380000). The allocator takes the lowest free entry first.
- Runtime mapping: **UNPROVEN.** The stock image holds the full spi_flash mmap code. Two static paths reach it (6.2, 6.3). A third path (6.4) has no static caller. A boot-time writer (6.2b) changes table entries without the allocator. Each path needs a runtime value or a traced argument to confirm.

## 2. Sources and tools

- Stock image: `.local/re-20261120/flash/ota_0_stock.bin`. Segments (ESP image header, verified):
  - IROM 0x42000020, length 1,951,140 B, file offset 0x1A0020.
  - DROM 0x3C1E0020, length 1,683,732 B, file offset 0x20.
  - IRAM 0x40374000, length 82,184 B, file offset 0x37DFE4.
  - DRAM 0x3FC98200 (20,188 B) and 0x3FC9D0DC (6,672 B).
- App descriptor at file offset 0x20: version `CC700_V1.414-dirty`, `idf_ver` `17977806-dirty`.
- Disassembly: GNU objdump, `~/xtensa-esp-elf/bin/xtensa-esp32s3-elf-objdump`. Same tool as `tools/incoming_refs.py:14`.
- IDF commit `17977806` is not public. GitHub API returns 422 ("No commit found"). Sources used:
  - Release tags `v4.4.7` (raw.githubusercontent.com/espressif/esp-idf/v4.4.7/...).
  - Release tags `v5.5.2` and `v5.3.2` (same host, tag v5.5.2 or v5.3.2).
- TRM: `esp32-s3_technical_reference_manual_en.md` in the repo root. It is gitignored and not committed.
  - Table 4.3-2, lines 18258-18264: DCache 0x3C00_0000 to 0x3DFF_FFFF (32 MB). ICache 0x4200_0000 to 0x43FF_FFFF (32 MB).
  - The TRM text has no MMU table register description. The grep for "MMU" finds only line 18237.
- Scratch scripts and disassembly (not committed): `/private/tmp/claude-501/-Users-baris-cc700-map/798ff3e8-d447-4c45-ad67-3aaaffe0e7f5/scratchpad/mmu/`.

## 3. MMU layout (one shared table)

- Table base `DR_REG_MMU_TABLE` = 0x600C5000.
  - IDF v4.4.7 `components/soc/esp32s3/include/soc/soc.h:104`.
  - IDF v5.5.2 `components/soc/esp32s3/include/soc/soc.h:24`.
- One table serves both buses.
  - IDF v4.4.7 `components/soc/esp32s3/include/soc/cache_memory.h:45-66` gives the I-bus and D-bus ranges as the same 0x800 bytes (512 entries).
  - Line 76: `FLASH_MMU_TABLE` is `DR_REG_MMU_TABLE` for both buses.
  - IDF v5.5.2 `components/hal/esp32s3/include/hal/mmu_ll.h:143-149`: entry = `(vaddr & 0x1FFFFFF) >> 16`. The D-bus and I-bus aliases of one page give the same entry.
  - Line 176-182: write goes to `DR_REG_MMU_TABLE + entry_id*4`. `mmu_id` is ignored.
- Entry format.
  - Bit 14 is `MMU_INVALID` (0x4000). The low bits hold the physical page.
  - IDF v4.4.7 `cache_memory.h:68-82`. IDF v5.5.2 `components/soc/esp32s3/include/soc/ext_mem_defs.h:46-57`.
  - 512 entries: `ext_mem_defs.h:70`.
- Entry n maps 0x42000000 + n*0x10000 and 0x3C000000 + n*0x10000. Entry 0x38 is 0x3C380000 and 0x42380000.

## 4. Stock allocator (checked in stock IRAM)

Stock IRAM addresses. Names follow IDF v4.4.7 `components/spi_flash/flash_mmap.c` by behaviour.

| Stock address | Name (v4.4.7 source) | Evidence |
|---|---|---|
| 0x4037BBE8 | `spi_flash_mmap_init` (flash_mmap.c:88-115) | Loop of 0x200 (`movi a10,0x200` at 0x4037BBFB). Bit 14 test at 0x4037BC06. Store of 0x4000 (`slli a3,a3,14` at 0x4037BC20). Guard on refcnt[0] (0x4037BBEE). |
| 0x4037BC50 | `get_mmu_region` (flash_mmap.c:117-130) | DATA branch: base 0x3C000000 (`slli a8,a8,26` with 15), begin 0, size from call at 0x4037BC59. |
| 0x4037BCFC | `spi_flash_mmap_pages` (flash_mmap.c:158-300) | Init call at 0x4037BD7E. INVALID_ARG 0x102 at 0x4037BD45. NO_MEM 0x101 at 0x4037BDB5. Table read at 0x4037BDC3. |
| 0x4037BEC8 | `spi_flash_mmap` (flash_mmap.c:132-157) | Calls pages at 0x4037BF26. |
| 0x4037BF34 | `spi_flash_munmap` (flash_mmap.c:303-330) | Table write at 0x4037BF4E. |
| 0x4037BFB4 | `spi_flash_mmap_get_free_pages` (flash_mmap.c:365-383) | Init call at 0x4037BFBA. Table read at 0x4037BFCD. |

Init logic, verified at 0x4037BBE8-0x4037BC25 and matching flash_mmap.c:94-111:

- For each entry i in 0..0x1FF:
  - If bit 14 is 0 and (i == 0 or entry != 0), set refcnt[i] = 1 (used).
  - Otherwise write 0x4000 (invalid) to the entry.
- Result: every valid entry is used. Every other entry is free.

DATA region size, verified at 0x403808EC-0x403808F4 and 0x4037BC59-0x4037BC65:

- Callee 0x403808EC returns 0x800 (`movi a2,1; slli a2,a2,11; retw.n`).
- The caller shifts right by 2, which gives 0x200 pages.
- IDF v4.4.7 instead calls the ROM function `Cache_Get_DROM_MMU_End` (ROM 0x40001968, `components/esp_rom/esp32s3/ld/esp32s3.rom.ld:440`, used by `cache_memory.h:57`).
- The stock code has no call and no literal for 0x40001968. **The stock build differs from the v4.4.7 source here.**

Search, verified against flash_mmap.c:197-216:

- First-fit from the region begin.
- A page conflicts only when `refcnt != 0` and the entry differs from the wanted page.
- So every page with `refcnt == 0` is free. After init, those pages hold INVALID.

## 5. Table state at boot

- The bootloader calls ROM `Cache_MMU_Init` (ROM 0x40001998, `esp32s3.rom.ld:444`) in `bootloader_reset_mmu`.
  - IDF v4.4.7 `components/bootloader_support/src/esp32s3/bootloader_esp32s3.c:75-80`, call at line 357.
  - The ROM header says "mark all entries as invalid" (`components/esp_rom/include/esp32s3/rom/cache.h:224-229`).
  - **UNPROVEN:** the ROM code is not in the repo.
- The bootloader maps one IROM and one DROM segment.
  - `components/bootloader_support/src/bootloader_utility.c:672-690`: the loop keeps the last segment of each kind. A second segment logs an error and is not mapped.
  - Lines 745-793: `Cache_Dbus_MMU_Set` and `Cache_Ibus_MMU_Set` on the segment pages.
  - The page-count helper `bootloader_cache_pages_to_map` (lines 747, 768) is not found in the v4.4.7 tree. **UNPROVEN** formula.
- Stock result:
  - IROM 0x42000020 to 0x421DC5C4 gives pages 0x00 to 0x1D (30 pages).
  - DROM 0x3C1E0020 to 0x3C37B134 gives pages 0x1E to 0x37 (26 pages).
  - Startup code computes the same counts: 0x78 / 4 = 0x1E and 0x1A (IDF v4.4.7 `components/esp_system/port/cpu_start.c:398-408` and `:529-535`; stock code around 0x403750A5).
- Result (depends on G2): entries 0x00 to 0x37 are valid. Entries 0x38 to 0x1FF are invalid. The first DATA page is 0x38.

## 6. Stock mmap users

### 6.1 Table writers

- Literal 0x600C5000 is at IRAM 0x403748CC. Five `l32r` uses in the mmap family: 0x4037BBF5 (init), 0x4037BCD4 (lookup), 0x4037BDC3 (pages), 0x4037BF4E (munmap), 0x4037BFCD (free pages).
- A second base form, 0x18031400 (the table base shifted right by 2, so `<< 2` gives 0x600C5000), is used at IRAM 0x4037BC3D (read), IROM 0x4214D5F5 (read, bit 14 test) and IRAM 0x4038424B (write, section 6.2b).
- The stock app has no call and no literal for ROM `Cache_Ibus_MMU_Set` (0x400019A4) or `Cache_Dbus_MMU_Set` (0x400019B0).

### 6.2 Path U1: PRO CPU boot path (reaches spi_flash_mmap)

- Startup function 0x40374F18. At 0x40374F7F to 0x40374F87 it loads `table[core]` from DROM word 0x3C1E014C and calls the entry (`addx4`, `l32i`, `callx8`).
  - Core 0 entry: word 0x3C1E014C = 0x42002DDC (root B).
  - Core 1 entry: word 0x3C1E0150 = 0x40375488.
- Root B, 0x42002DDC:
  - Calls 0x42002680 (call at 0x42002E7B) and 0x4214D798 (call at 0x42002E84). A non-zero result exits (0x42002E7E).
  - Calls 0x4214D710 by `callx8` (literal 0x4200016C, call at 0x42002E8A). A non-zero result exits (0x42002E8D).
- 0x4214D710 loads DRAM pointer 0x3FC9D590 (0x4214D770) and calls 0x4037C1D0 (callx at 0x4214D779).
- 0x4037C1D0 reads `*(*(0x3FC9D590))` (0x4037C1DB to 0x4037C1E2). A zero value returns 0x102 (0x4037C294).
  - Image value: `*(0x3FC9D590)` = 0x3FC9D5B0. Words 0x3FC9D5B0 and 0x3FC9D5B4 are zero (DRAM segment 0x3FC9D0DC, segment offset 0x4B4 onward).
  - So the path returns early **unless startup code writes those words first.**
- If the path continues, it calls `spi_flash_mmap` at 0x4037C82C (`call8 0x4037BEC8`) with DATA memory.
- **Status: UNPROVEN.** The RAM value and the two call results are not traced.

### 6.2b Boot-time app writer (bypasses the allocator)

- Writer 0x40384200 stores `page | flags` into table entry `(vaddr >> 16) & 0x1FF` for each page. The loop runs at 0x40384253 to 0x4038427E, and the store is at 0x40384273.
- Its argument test (0x40384203 to 0x4038420F) matches `cache_flash_mmu_set(cpu, pid, vaddr, paddr, psize, num)`. The bootloader calls that signature at `bootloader_utility.c:751`. The name is inferred from the signature.
- Wrapper 0x42007B8C (entry a1,64):
  - Tests a busy byte at DRAM 0x3FC9F1AC and sets it.
  - Calls IRAM 0x4037F770, 0x4037F9D8, 0x4037F9F4, 0x4037FA00, 0x4037FB18 and 0x4037FB58.
  - Calls the writer at 0x42007C0E.
  - Toggles the cache control registers 0x600C4064 and 0x600C4004 (0x42007C45 to 0x42007C71).
- Caller: startup code at 0x403750C0 (`callx8` through literal 0x403744A4). The call decodes cleanly in IRAM.
- The call runs before the first mmap init. Its entries are valid when init runs, so the allocator treats them as used.
- Arguments: a2 is the return value of IROM 0x4214CB94, which calls 0x421DA448 (0x4214CB97). a3 comes from an earlier call site (not traced).
- Effect on the patch: if the writer maps entry 0x38, it replaces the patch page mapping at boot. Target page range: **UNPROVEN.**

### 6.3 Path U2: IROM wrapper 0x4214CF64 (partition-style mmap)

- 0x4214CF64 checks offset and size against 0x102 and 0x104 (0x4214CF7E to 0x4214CF9C). This matches IDF v4.4.7 `components/spi_flash/partition.c:554-575` (`esp_partition_mmap`).
- It calls `spi_flash_mmap` through literal 0x421389F8 (call at 0x4214CFF2).
- Static callers, found by linear disassembly and confirmed by a raw CALL-byte scan: 0x42137B01, 0x4214D158, 0x4214D269, 0x4214D2F5, 0x4214D489, 0x4214F0D0, 0x42150055.
- Root found: 0x4215004C (calls 0x4214CF64 at 0x42150055).
  - 0x4215004C is word index 12 of a DROM pointer table at 0x3C36BC6C (word at 0x3C36BC9C).
  - Table users: IROM 0x421500AC and 0x421518D0. These hold literals for `phy`, `cal_version`, `cal_mac`, `cal_data` (DROM 0x3C36BCB8 onward). These are PHY calibration names (IDF v4.4.7 `components/esp_phy/src/phy_init.c:512-515`).
- **Status: UNPROVEN.** Not traced to boot or to the app loop.

### 6.4 Path U3: partition-table loader 0x4214CB60 and region mapper 0x4214CB18

- 0x4214CB60 has the partition magic 0x50AA (literal at 0x4214CC30), the MD5 magic 0xEBEB (0x4214CC21), and size 0x1000 (0x4214CC66). It calls `spi_flash_mmap` at 0x4214CBE8 and `spi_flash_munmap` at 0x4214CD16. This matches IDF v4.4.7 `components/spi_flash/partition.c:164-296` (`load_partitions`).
- 0x4214CB18 calls `spi_flash_mmap` through literal 0x421389F8 (at 0x4214CB37). It reads a flag at DRAM 0x3FCA31D0 (0x4214CB1B).
- Callers: only 0x4218FFF4 (calls at 0x421901E9, 0x4219002A, 0x4219009B, 0x42190155, 0x421902E1).
- Callers of 0x4218FFF4: only itself (0x421902BE, 0x421903A5). No data word points to 0x4218FFF4.
- **Status: no static path from any root.** Dead code or an unseen indirect call. UNPROVEN.

### 6.5 Partition table (flash 0x8000, read only)

Source: `.local/re-20261120/flash/full-16MB.bin`, offset 0x8000. Magic 0xAA50 at 0x8000.

| Name | Type/subtype | Offset | Size |
|---|---|---|---|
| nvs | data/nvs | 0x9000 | 16,384 B |
| otadata | data/ota | 0xD000 | 8,192 B |
| phy_init | data/phy | 0xF000 | 4,096 B |
| coredump | data/coredump | 0x10000 | 65,536 B |
| ota_0 | app | 0x20000 | 4,325,376 B |
| ota_1 | app | 0x440000 | 4,325,376 B |
| storage | data/0x83 | 0x860000 | 7,987,200 B |

- The only large data partition is `storage`. Any DATA mmap on it takes the same first-free-page rule.
- IDF v4.4.7 reads `phy_init` with `esp_partition_read`, not mmap (`components/esp_phy/src/phy_init.c:418-433`).

## 7. Rules for the patch

1. Put the new page inside the image's single DROM segment. Extend the segment end past 0x3C380000. The bootloader then sets entry 0x38 valid (`bootloader_utility.c:745-759`). The first init marks it used, and no DATA mmap takes it.
2. Do not add a second DROM segment. The bootloader maps only the last DROM segment (`bootloader_utility.c:672-690`).
2b. Even inside the DROM segment, the page is at risk if the boot writer (6.2b) remaps entry 0x38. Check that target range first.
3. A page outside the DROM segment is UNSAFE. Entry 0x38 stays invalid. The first DATA mmap takes it (flash_mmap.c:197-216, stock 0x4037BCFC). Mapping then replaces the patch bytes with flash data.
4. Area 2 (0x3C37B134 to 0x3C380000) lies in page 0x37, which the bootloader maps. It is not a new page and does not depend on the allocator.
5. `tools/patch_build.py:71-73` already says a new page is not proven safe. This report gives the conflict: the first free DATA page is 0x38.
6. Caveat, **UNPROVEN:** `Cache_Set_IDROM_MMU_Info` (IDF v4.4.7 `cpu_start.c:529-535`) takes the rodata end from a linker symbol. A DROM extension without relink leaves that value stale. Effect not measured.

## 8. Gaps

- G1. Exact IDF commit `17977806` is not public. The sources above are release tags. The stock region size differs from v4.4.7 (section 4).
- G2. ROM code not inspected: `Cache_MMU_Init` (0x40001998), `Cache_Get_*_MMU_End` (0x4000195C, 0x40001968), `Cache_Set_IDROM_*` (0x40001914, 0x40001950). No ROM dump in the repo.
- G3. `bootloader_cache_pages_to_map` not located in the v4.4.7 tree. Page-count formula not confirmed.
- G4. CODE branch of `get_mmu_region` (IROM region size) not decoded. Objdump desync at 0x4037BC6C.
- G5. Runtime values not known: DRAM 0x3FC9D5B0; return values of 0x42002680, 0x4214D798, 0x40387E70; callers of the DROM table at 0x3C36BC6C.
- G6. One raw CALL match (0x421B5E4A) is a false positive inside the `l32r` at 0x421B5E48. The call graph uses objdump. The raw scan agrees on all other hits.
- G7. No device read. The table after boot is not measured.
- G8. Boot writer (6.2b): arguments a3 and the return of 0x421DA448 are not traced. The target page range is unknown.

## 9. Next check

1. Trace the boot writer (6.2b) offline. Decode the arguments at 0x403750B4 to 0x403750C0 and the return of 0x421DA448. Show whether any entry set includes entry 0x38. This check decides the patch rule 2b.
2. Trace U1 offline. Show that 0x3FC9D5B0 is non-zero before 0x4214D710 runs, and that 0x42002680 and 0x4214D798 return 0. If both hold, the stock maps DATA page 0x38 at boot, and a patch page at 0x38 without a valid entry is unsafe.
3. Confirm the bootloader page count for the patched DROM segment. Get `bootloader_cache_pages_to_map` from the IDF 4.4 release, and check that entry 0x38 is covered.
4. Only with owner approval: one read-only dump of the MMU table at boot. Not run in this pass.
