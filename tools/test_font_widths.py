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

    def test_the_name_font_tables_match_the_base(self):
        # 28 Nov: map.c reads the widths of the street name font on the unit (NAME_FONT); the page placement and the host
        # renderer hold them as one hex digit for each ASCII character.
        digits = fw.name_digits((ROOT / '.local/cc25/ota_1_cc25.bin').read_bytes())
        self.assertEqual(len(digits), 95)
        self.assertRegex((ROOT / 'firmware/common/fw.h').read_text(), r'#define FW_NAME_FONT \(\(void \*\)%#x\)' % fw.NAME_FONT)
        self.assertIn('#define NAME_FONT FW_NAME_FONT', (ROOT / 'firmware/mapdraw/map.c').read_text())   # G8: the address lives in fw.h
        self.assertIn("const NAME_ADV='" + digits + "';", (ROOT / 'js/map_labels.js').read_text())
        self.assertIn('name_adv[] = "' + digits + '";', (ROOT / 'tools/renderer_host.c').read_text())


if __name__ == '__main__':
    unittest.main()
