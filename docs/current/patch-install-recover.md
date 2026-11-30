# Patch install and recovery (1 Dec 2026)

Goal (owner, 1 Dec): one stable release that patches a unit from stock V1.415 and recovers it to stock. Each
failure case of both directions has a defined result. Document only: no device command was run for it.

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

1. Read ota_0 and check its SHA-256 against the stock image the patch is made for (`patch_build.py`: stock_sha256).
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

## Gaps (not proven)

- **Device factory reset:** it is not known what the menu reset clears. No evidence that it writes otadata. Do
  not use it as recovery until a host study of the stock app shows its writes.
- **Vendor update:** a stock update over BLE may write the other OTA slot and otadata. Not studied.
- **Download mode during a crash loop:** expected (ROM), not tested on this unit.
