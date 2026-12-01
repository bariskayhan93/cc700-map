"""patch_device.py with a fake esptool on a fake flash: no port is opened."""
import shutil
import struct
import subprocess
import tempfile
import unittest
import zlib
from pathlib import Path

import patch_build as pb
import patch_device as pd
import test_patch_build as tpb


def seq_of(flash):
    seq, state, crc = struct.unpack_from('<I', flash, pd.OTADATA)[0], *struct.unpack_from('<II', flash, pd.OTADATA + 24)
    return seq if state == 2 and crc == zlib.crc32(struct.pack('<I', seq), 0xffffffff) else None


class PatchDevice(unittest.TestCase):
    def setUp(self):
        t = tpb.PatchBuild('test_diff_then_build_gives_the_same_image')
        t.setUp()
        self.dir, self.patched = t.dir, t.patched
        pb.diff(t.dir / 'stock.bin', t.dir / 'img.bin', t.dir / 'p')
        self.flash = bytearray(b'\xff' * (pd.OTA1 + pd.SLOT))
        self.flash[pd.OTA0:pd.OTA0 + len(t.stock)] = t.stock
        self.flash[pd.OTADATA:pd.OTADATA + 2 * pd.SECTOR] = pd.otadata(1)
        self.fail_on = None

    def tearDown(self):
        shutil.rmtree(self.dir)

    def runner(self, port, apply):
        def call(*args):
            args = [str(a) for a in args if str(a) not in ('--after', 'no_reset')]
            if args[0] == self.fail_on:
                raise subprocess.CalledProcessError(2, args)
            if args[0] == 'read_flash':
                off, size = int(args[1], 16), int(args[2], 16)
                Path(args[3]).write_bytes(self.flash[off:off + size])
            elif args[0] == 'write_flash':
                data = Path(args[2]).read_bytes()
                self.flash[int(args[1], 16):int(args[1], 16) + len(data)] = data
            elif args[0] == 'verify_flash':
                data = Path(args[2]).read_bytes()
                if self.flash[int(args[1], 16):int(args[1], 16) + len(data)] != data:
                    raise subprocess.CalledProcessError(1, args)
        return call

    def test_install_writes_ota1_then_selects_it(self):
        pd.main(['--apply', 'install', str(self.dir / 'p')], self.runner)
        self.assertEqual(bytes(self.flash[pd.OTA1:pd.OTA1 + len(self.patched)]), self.patched)
        self.assertEqual(seq_of(self.flash), 2)

    def test_install_reads_only_the_stock_image(self):
        reads = []
        def runner(port, apply):
            call = self.runner(port, apply)
            def spy(*args):
                if str(args[2]) == 'read_flash':
                    reads.append(int(str(args[4]), 16))
                return call(*args)
            return spy
        pd.main(['--apply', 'install', str(self.dir / 'p')], runner)
        self.assertEqual(reads, [pb.parse(bytes(self.flash[pd.OTA0:pd.OTA0 + pd.SLOT]))[2]])

    def test_recover_selects_ota0(self):
        pd.main(['--apply', 'install', str(self.dir / 'p')], self.runner)
        pd.main(['--apply', 'recover'], self.runner)
        self.assertEqual(seq_of(self.flash), 1)

    def test_wrong_stock_writes_nothing(self):
        self.flash[pd.OTA0 + 40] ^= 1
        before = bytes(self.flash)
        with self.assertRaises(ValueError):
            pd.main(['--apply', 'install', str(self.dir / 'p')], self.runner)
        self.assertEqual(bytes(self.flash), before)

    def test_failed_write_or_verify_keeps_stock_selected(self):
        for step in ('write_flash', 'verify_flash'):
            self.fail_on = step
            with self.assertRaises(subprocess.CalledProcessError):
                pd.main(['--apply', 'install', str(self.dir / 'p')], self.runner)
            self.assertEqual(seq_of(self.flash), 1)

    def test_dry_run_writes_nothing(self):
        before = bytes(self.flash)
        pd.main(['install', str(self.dir / 'p')], self.runner)
        pd.main(['recover'], self.runner)
        self.assertEqual(bytes(self.flash), before)

    def test_torn_otadata_has_no_valid_entry(self):
        self.assertEqual(len(pd.otadata(2)), 2 * pd.SECTOR)
        torn = bytearray(self.flash)
        torn[pd.OTADATA:pd.OTADATA + pd.SECTOR] = b'\xff' * pd.SECTOR
        self.assertIsNone(seq_of(torn))


if __name__ == '__main__':
    unittest.main()
