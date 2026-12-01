#!/usr/bin/env python3
"""Install the patch on a CC700 from its own stock app, or recover the stock app. Design and failure cases:
docs/current/patch-install-recover.md. Dry run by default: it prints the esptool calls. --apply runs them.

  install PATCH_DIR  read the stock image in ota_0 (its length is in the manifest), check it is the stock image of
                     the patch, build the patched image from it, write it to ota_1, verify ota_1 on the chip,
                     and only then select ota_1 in otadata.
  recover            select ota_0 (stock) in otadata.

ota_0, nvs, coredump and storage are never written. Needs esptool (pip install esptool) and the unit on USB.

usage: patch_device.py [--apply] [--port PORT] install PATCH_DIR | recover
"""
import json
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import patch_build as pb  # noqa: E402

OTA0, OTA1, SLOT = 0x20000, 0x440000, 0x420000
OTADATA, SECTOR = 0xd000, 0x1000


def otadata(seq):
    """Both otadata sectors: entry 0 = seq (1: ota_0, 2: ota_1), state 2 (valid); entry 1 erased. A torn write
    leaves no valid entry: the bootloader then tries all app partitions, ota_0 first."""
    entry = struct.pack('<I', seq) + b'\xff' * 20 + struct.pack('<II', 2, zlib.crc32(struct.pack('<I', seq), 0xffffffff))
    return entry + b'\xff' * (2 * SECTOR - len(entry))


def esptool(port, apply):
    def call(*args):
        cmd = [sys.executable, '-m', 'esptool', '--chip', 'esp32s3', *(['--port', port] if port else []), *map(str, args)]
        print(' '.join(cmd))
        if apply:
            subprocess.run(cmd, check=True)   # a failed call stops here: no later step runs
    return call


def install(run, folder, tmp, apply):
    stock = tmp / 'ota_0.bin'
    size = json.loads((folder / 'manifest.json').read_text()).get('stock_bytes', SLOT)   # the stock image, not the slot
    run('--after', 'no_reset', 'read_flash', hex(OTA0), hex(size), stock)
    if not apply:
        print('dry run: the build and the writes follow the read')
        return
    image = pb.apply(stock.read_bytes(), folder)   # refuses a wrong stock image or a changed patch
    (tmp / 'ota_1.bin').write_bytes(image)
    (tmp / 'otadata.bin').write_bytes(otadata(2))
    run('--after', 'no_reset', 'write_flash', hex(OTA1), tmp / 'ota_1.bin')
    run('--after', 'no_reset', 'verify_flash', hex(OTA1), tmp / 'ota_1.bin')
    run('write_flash', hex(OTADATA), tmp / 'otadata.bin')   # last step: before it the unit still boots stock


def recover(run, tmp):
    (tmp / 'otadata.bin').write_bytes(otadata(1))
    run('write_flash', hex(OTADATA), tmp / 'otadata.bin')


def main(argv, runner=esptool):
    apply = '--apply' in argv
    argv = [a for a in argv if a != '--apply']
    if argv[-1:] == ['--port']:
        sys.exit(__doc__)
    port = argv[argv.index('--port') + 1] if '--port' in argv else None
    argv = [a for i, a in enumerate(argv) if a != '--port' and (i == 0 or argv[i - 1] != '--port')]
    run = runner(port, apply)
    with tempfile.TemporaryDirectory() as t:
        if argv[:1] == ['install'] and len(argv) == 2:
            install(run, Path(argv[1]), Path(t), apply)
        elif argv == ['recover']:
            recover(run, Path(t))
        else:
            sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
