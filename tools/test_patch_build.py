"""patch_build.py on synthetic images: no private stock image needed."""
import json
import os
import random
import struct
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import patch_build as pb

rnd = random.Random(7)
noise = lambda n: bytes(rnd.randrange(256) for _ in range(n))


def image(segs):
    return pb.serialize(bytes([0xE9, 0]) + bytes(21) + b'\x01', segs)


class PatchBuild(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        drom, dram, irom = noise(4000), noise(500), noise(6000)
        self.stock = image([(0x3C000020, drom), (0x3FC98200, dram), (0x42010020, irom)])
        irom2 = bytearray(irom)
        irom2[100:103] = b'\x01\x02\x03'
        drom2 = drom + noise(300)
        pad = (0x42010020 - (24 + 8 + len(drom2) + 8 + 8)) % 0x10000
        self.patched = image([(0x3C000020, drom2), (0, bytes(pad)), (0x42010020, bytes(irom2) + noise(200)),
                              (0x3FC98200, dram)])
        (self.dir / 'stock.bin').write_bytes(self.stock)
        (self.dir / 'img.bin').write_bytes(self.patched)

    def test_diff_then_build_gives_the_same_image(self):
        pb.diff(self.dir / 'stock.bin', self.dir / 'img.bin', self.dir / 'p')
        pb.build(self.dir / 'stock.bin', self.dir / 'p', self.dir / 'out.bin')
        self.assertEqual((self.dir / 'out.bin').read_bytes(), self.patched)
        self.assertNotIn('"old"', (self.dir / 'p/manifest.json').read_text())

    def test_wrong_stock_is_refused(self):
        pb.diff(self.dir / 'stock.bin', self.dir / 'img.bin', self.dir / 'p')
        other = [(l, bytes([d[0] ^ 1]) + d[1:] if l == 0x3C000020 else d) for l, d in pb.parse(self.stock)[1]]
        (self.dir / 'other.bin').write_bytes(image(other))
        with self.assertRaisesRegex(ValueError, 'not the stock'):
            pb.build(self.dir / 'other.bin', self.dir / 'p', self.dir / 'out.bin')

    def test_changed_old_bytes_are_refused(self):
        pb.diff(self.dir / 'stock.bin', self.dir / 'img.bin', self.dir / 'p')
        m = json.loads((self.dir / 'p/manifest.json').read_text())
        m['edits'][0]['old_sha256'] = '0' * 16
        (self.dir / 'p/manifest.json').write_text(json.dumps(m))
        with self.assertRaisesRegex(ValueError, 'old bytes'):
            pb.build(self.dir / 'stock.bin', self.dir / 'p', self.dir / 'out.bin')

    def test_stock_code_in_a_block_is_refused(self):
        _, segs, _ = pb.parse(self.stock)
        irom = dict(segs)[0x42010020]
        bad = [(l, d + irom[:128] if l == 0x42010020 else d) for l, d in pb.parse(self.patched)[1]]
        (self.dir / 'bad.bin').write_bytes(image(bad))
        with self.assertRaisesRegex(ValueError, 'stock code'):
            pb.diff(self.dir / 'stock.bin', self.dir / 'bad.bin', self.dir / 'p')

    def test_block_larger_than_the_last_page_is_refused(self):
        self.assertEqual(pb.room_of(0x3C1E0020, 1683732), 20172)   # V1.415: area 2
        self.assertEqual(pb.room_of(0x42000020, 1951140), 14908)   # V1.415: IROM tail
        pb.diff(self.dir / 'stock.bin', self.dir / 'img.bin', self.dir / 'p')
        m = json.loads((self.dir / 'p/manifest.json').read_text())
        big = noise(pb.room_of(0x42010020, 6000) + 1)
        (self.dir / 'p/irom_tail.bin').write_bytes(big)
        m['irom_tail']['sha256'] = pb.sha(big)
        (self.dir / 'p/manifest.json').write_text(json.dumps(m))
        with self.assertRaisesRegex(ValueError, 'room for'):
            pb.build(self.dir / 'stock.bin', self.dir / 'p', self.dir / 'out.bin')

    def test_bad_checksum_is_refused(self):
        broken = bytearray(self.stock)
        broken[40] ^= 1
        with self.assertRaisesRegex(ValueError, 'checksum'):
            pb.parse(bytes(broken))
        broken[30] ^= 0x40   # a segment length past the end of the file
        with self.assertRaisesRegex(ValueError, 'past the end'):
            pb.parse(bytes(broken))


if __name__ == '__main__':
    unittest.main()
