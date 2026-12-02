"""Glyph widths of the stock map fonts (plan Task 4). Real C4 base. Run: python3 -I -m unittest discover -s tools -p test_font_widths.py"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import font_widths as fw  # noqa: E402


class FontWidths(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.w = fw.widths((ROOT / '.local/cc25/ota_1_cc25.bin').read_bytes())

    def test_every_char_has_a_plausible_width(self):
        for name in ('big', 'small'):
            for c, px in self.w[name].items():
                self.assertTrue(1 <= px <= 20, f'{name} {c!r} {px}')

    def test_the_header_matches_the_base(self):
        self.assertEqual((ROOT / 'firmware/elev/elev_font.h').read_text(), fw.header(self.w))

    def test_glyph_blob_holds_four_plain_fonts_with_their_advances(self):
        # the host frame renderer (tools/frame_host.c) reads this blob: header, 4 fonts, 95 records of 12 B, the bitmaps
        import struct
        blob = fw.glyph_blob((ROOT / '.local/cc25/ota_1_cc25.bin').read_bytes())
        count = struct.unpack('<I', blob[4:8])[0]
        self.assertEqual(blob[:4], b'CCGF'); self.assertEqual(count, 5)
        at, fonts = 8, []
        for _ in range(count):
            line_h, base, bpp, zero = struct.unpack('<HHBB', blob[at:at + 6]); at += 6
            recs = [struct.unpack('<BBBbbxxxI', blob[at + 12 * k:at + 12 * k + 12]) for k in range(95)]; at += 12 * 95
            size = sum((r[1] * r[2] * bpp + 7) // 8 for r in recs); at += size
            self.assertEqual(zero, 0)
            fonts.append((line_h, base, bpp, recs))
        self.assertEqual(at, len(blob))
        self.assertEqual([f[:3] for f in fonts], [(14, 3, 2), (16, 3, 4), (20, 4, 2), (18, 4, 2), (16, 3, 2)])   # name, label, number, unit, name 14 px
        name = fonts[0][3]
        self.assertEqual(''.join('%X' % r[0] for r in name), fw.name_digits((ROOT / '.local/cc25/ota_1_cc25.bin').read_bytes()))   # advances as the width table
        self.assertEqual([(name[ord(c) - 32][1], name[ord(c) - 32][2]) for c in ' A'], [(0, 0), (7, 8)])   # space: no bitmap; A: 7 x 8

    def test_the_name_font_tables_match_the_base(self):
        # 28 Nov: map.c reads the widths of the street name font on the unit (NAME_FONT); the page placement and the host
        # renderer hold them as one hex digit for each ASCII character.
        base = (ROOT / '.local/cc25/ota_1_cc25.bin').read_bytes()
        digits = [fw.name_digits(base, f) for f in fw.NAME_FONTS]   # 2 Dec: the text sizes 12, 14, 16 px
        self.assertEqual([len(d) for d in digits], [95] * 3)
        self.assertRegex((ROOT / 'firmware/common/fw.h').read_text(), r'#define FW_NAME_FONT \(\(void \*\)%#x\)' % fw.NAME_FONT)
        self.assertIn('#define NAME_FONT FW_NAME_FONT', (ROOT / 'firmware/mapdraw/map.c').read_text())   # G8: the address lives in fw.h
        self.assertRegex((ROOT / 'firmware/common/fw.h').read_text(), r'#define FW_NAME_FONT14 \(\(void \*\)%#x\)' % fw.NAME_FONTS[1])
        self.assertRegex((ROOT / 'firmware/common/fw.h').read_text(), r'#define FW_FONT_UNIT +\(\(void \*\)%#x\)' % fw.NAME_FONTS[2])
        self.assertIn("const NAME_ADV=['" + "','".join(digits) + "'];", (ROOT / 'js/map_labels.js').read_text())
        self.assertIn('name_adv[3] = {\n  "' + '",\n  "'.join(digits) + '"};', (ROOT / 'tools/renderer_host.c').read_text())


if __name__ == '__main__':
    unittest.main()
