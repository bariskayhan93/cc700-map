# Patch install and recovery (1 Dec 2026)

Goal (owner, 1 Dec): one stable release that patches a unit from stock V1.415 and recovers it to stock. Each
failure case of both directions has a defined result.

## Facts (offline, from the full flash backup `../cc700-backup/cc700_full_flash_16MB.bin`)

| Item | Value | Source |
|---|---|---|
| Partitions | nvs 0x9000, otadata 0xd000 (0x2000), phy_init 0xf000, coredump 0x10000, ota_0 0x20000 (0x420000), ota_1 0x440000 (0x420000), storage 0x860000 | partition table at 0x8000 |
| Factory partition | none | partition table |
| Stock otadata | entry 0: seq 1, state 2 (valid), CRC 0x4743989a; entry 1 erased. seq 1 boots ota_0 | 0xd000 |
| Bootloader rollback | not built in: no rollback or pending-verify text in the bootloader | strings of 0x0–0x8000 |
| Bootloader on a bad image | refuses an image with a bad magic, segment, checksum or SHA ("is not bootable") and tries the next app partition | bootloader text |
| Bootloader on an erased otadata | "ota data partition invalid and no factory, will try all partitions": ota_0 first | bootloader text |
| otadata entry | seq (u32), 20 × 0xFF, state (u32), CRC = zlib.crc32(seq as u32le, 0xffffffff) | `../cc700-backup/FINDINGS.md` |

## Install (stock to patched)

1. Read the stock image from ota_0 (`stock_bytes` in the manifest: 3,744,016 B, not the 4,325,376 B slot) and check its SHA-256 against the stock image the patch is made for (`patch_build.py`: stock_sha256).
   Wrong SHA: stop, no write.
2. `patch_build.py build` makes the image from that read-back: no manufacturer bytes travel with the patch.
3. Write the image to ota_1. Verify ota_1 on the chip (MD5, esptool verify_flash).
4. Only after step 3 passes: write otadata with seq 2, state 2 (boots ota_1).
5. Reset. Record the boot log.

ota_0 is never written. nvs, coredump and storage are never written.

## Recover (patched to stock)

1. Write the stock otadata entry (seq 1, state 2) to otadata, or erase otadata. Both boot ota_0.
2. Optional: erase ota_1. Not needed for a clean boot.

A full 16 MB backup restore is the last step only: it also writes nvs and storage (old routes and rides).

## Failure cases

| Case | Result | Why |
|---|---|---|
| Wrong or changed stock in ota_0 | No write | stock SHA check before step 3 |
| Patch folder changed | No write | SHA of each block, old-byte hash of each edit, SHA of the result |
| Write to ota_1 stops (cable, power) | Unit boots stock | otadata still selects ota_0 (step 4 not reached) |
| ota_1 verify fails | No otadata write; unit boots stock | step 4 needs step 3 |
| Power loss during the otadata write | Unit boots stock or the patch | two otadata entries with CRC: a torn entry is invalid, the bootloader uses the other one or tries all partitions (ota_0 first) |
| Patched image is not valid (checksum, SHA) | Bootloader skips it and boots ota_0 | bootloader text |
| Patched image starts and then crashes in a loop | Recover over USB: otadata to seq 1 | no rollback in the bootloader. The ROM download mode is in mask ROM and the app cannot change it |
| Unit does not answer on USB | Unplug, wait, long press on the power button, then try again | `technical-context.md` (device workflow) |

## Device factory reset and vendor update (offline study of stock 7545ae4d, 1 Dec)

- **Menu factory reset is not a recovery.** The reset function (0x4200b9ec, log "Do FactoryReset!") deletes the
  files under `/littlefs/CONFIG` (system.bin, FileVer.info, wifi.bin, WifiList.config, user_info.bin,
  avatar_file.bmp, riding_bike.bin, ProductInfo.config, ProductInfo.bak) and `/littlefs/NOTIFY`, then calls 11
  init functions. Its direct calls, followed 8 levels deep (1,181 functions), do not reach the boot-select code.
  So otadata stays as it is: a patched unit stays patched after a factory reset. Limit: calls through function
  pointers are not followed.
- **The boot select has one caller.** `esp_ota_set_boot_partition` (0x4214d450) has one direct call (0x420ecd95, in
  `esp_ota_update_boot_partition` of the MidOTA module, which stores the file in `/littlefs/APP`). This is the
  vendor update path.
- **Vendor update on a patched unit (expected, not tested):** ESP-IDF writes the slot that is not running. The
  patched unit runs ota_1, so the update writes ota_0 and selects it. The result is the vendor image with no patch.
  `patch_device.py install` then refuses (the ota_0 SHA is not stock V1.415) and writes nothing. A new patch for
  the new stock is necessary.

## Device test (1 Dec, owner approved)

Hypothesis: `patch_device.py` changes only the boot selection and ota_1, in both directions. Logs in
`.local/patch-device-test/`.

| Step | Command | Result |
|---|---|---|
| 0 | read otadata | copy 1: seq 1, state 2; copy 2: seq 2, state 0xffffffff (boots ota_1). Saved as `otadata_before.bin` |
| 1 | `--apply recover` | boot log: "Loaded app from partition at offset 0x20000" (stock) |
| 2 | `--apply install tools/patch/cc27` (folder retired in bd80942; same bytes as git show 237f190:tools/patch/cc27) | read ota_0 485 s, stock SHA accepted, ota_1 written 28 s and verified, otadata written last. Boot log: "Loaded app from partition at offset 0x440000" (68a34f22) |

| 3 | `--apply install tools/patch/release` | release image 67a516d1 (dead v21 code zeroed, source 237f190). Boot log: "Loaded app from partition at offset 0x440000". The release folder now builds `956e2010` (source ed0a460: text size 12/14/16 px, 17 px POI symbols, names clear of the bottom overlays); not yet on the unit |
| 4 | routes over USB | N3 and N4 sent over BLE; N5 and N2c refused with status 05 (unit full). R70 and Tour D3 removed, N5 written over USB (240 blocks, verified). Boot clean, no crash |

The read of the full ota_0 slot (4,325,376 B at 71 kbit/s) was 95 % of the install time in these tests. Since then
`install` reads only the stock image (3,744,016 B): about 420 s (estimate, not yet run on the unit).

## Gaps (not proven)

- Vendor update path: expected from ESP-IDF, not traced in the stock code and not tested.
- Download mode during a crash loop: expected (ROM), not tested on this unit.
