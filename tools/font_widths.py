#!/usr/bin/env python3
"""Glyph widths of the stock map fonts from the C4 base: prints firmware/elev/elev_font.h (design 5, plan Task 4).
Font 0x3c2a54d8 (the distance number, line 20) and 0x3c29188c (unit and climb, line 18). lv_font_t: dsc at +16.
The font dsc: glyph_bitmap, glyph_dsc, cmaps (one cmap). cmap: u32 range_start 32, range_length 95, glyph_id_start 1.
glyph_dsc entries are 16 B: u32 bitmap_index, u32 adv_w (1/16 px), u16 box_w, u16 box_h, i16 ofs_x, i16 ofs_y.
Width px = (adv_w + 8) >> 4: the value that the stock get_glyph_dsc (0x42020cd0) returns. Run: python3 tools/font_widths.py
> firmware/elev/elev_font.h
The street names (28 Nov) use font 0x3c2fb97c (the stock 12 px text font, line 14): firmware/mapdraw/map.c reads its
records on the unit. name_digits() prints the same widths as one hex digit each; js/map_labels.js and tools/renderer_host.c
hold that string (tools/test_font_widths.py compares them).
glyph_blob() writes the glyph bitmaps of four stock fonts for the host frame renderer (tools/render_frames.mjs). The blob
stays outside git, like the base image: only rendered pictures of the glyphs go into the repository, as a device photo would.
Run: python3 tools/font_widths.py --glyphs > OUT.bin"""
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import cc26_build as c26  # noqa: E402

FONTS = (('big', 0x3c2a54d8), ('small', 0x3c29188c))
CHARS = '0123456789.+ km'
NAME_FONT = 0x3c2fb97c   # the street names: the stock 12 px text font (28 Nov), firmware/mapdraw/map.c NAME_FONT


def ascii_records(base_bytes, font):
    """A stock font of the base image with an ASCII cmap: (u32 reader, its glyph records, first glyph id, first code)."""
    _, segs, _ = c26.esp_module().read(base_bytes)
    u32 = lambda a: struct.unpack('<I', c26.read_any(segs, a, 4))[0]
    dsc = u32(font + 16)
    glyph, cmap = u32(dsc + 4), u32(dsc + 8)
    start, length, first = u32(cmap), struct.unpack('<H', c26.read_any(segs, cmap + 4, 2))[0], u32(cmap + 8)
    if (start, length, first) != (32, 95, 1):
        raise ValueError(f'font {font:#x}: cmap {start} {length} {first}')
    return u32, glyph, first, start


def widths(base_bytes):
    out = {}
    for name, font in FONTS:
        u32, glyph, first, start = ascii_records(base_bytes, font)
        out[name] = {c: (u32(glyph + 16 * (first + ord(c) - start) + 4) + 8) >> 4 for c in CHARS}
    return out


def name_digits(base_bytes, font=NAME_FONT):
    """95 widths in px of a name font, ASCII 32..126, one hex digit each (10 = A): the tables of the page and of the host."""
    u32, glyph, first, start = ascii_records(base_bytes, font)
    return ''.join('%X' % ((u32(glyph + 16 * (first + c - start) + 4) + 8) >> 4) for c in range(32, 127))


NAME_FONTS = (NAME_FONT, 0x3c308410, 0x3c29188c)   # 2 Dec: the text sizes 0, 1, 2 (12, 14, 16 px), map.c NAME_FONT_OF
BLOB_FONTS = (('name', NAME_FONT), ('label', 0x3c1e6f98), ('num', 0x3c2a54d8), ('unit', 0x3c29188c), ('name14', NAME_FONTS[1]))   # lines 14, 16, 20, 18, 16


def glyph_blob(base_bytes):
    """The ASCII glyphs (32..126) of BLOB_FONTS as one byte string, for the host frame renderer (tools/render_frames.mjs).
    Header "CCGF", u32 font count; per font: u16 line height, u16 base line, u8 bpp, u8 zero, 95 records of 12 B (u8 advance
    px, u8 box w, u8 box h, i8 ofs x, i8 ofs y, u32 bitmap offset), then the bitmaps: each glyph packed from the first bit
    of its first byte, rows not padded, as in the stock image (its bitmap index counts bytes)."""
    _, segs, _ = c26.esp_module().read(base_bytes)
    rd = lambda a, n: c26.read_any(segs, a, n)
    u32 = lambda a: struct.unpack('<I', rd(a, 4))[0]
    out = [b'CCGF', struct.pack('<I', len(BLOB_FONTS))]
    for _, font in BLOB_FONTS:
        _, glyph, first, start = ascii_records(base_bytes, font)
        dsc = u32(font + 16)
        bpp = (u32(dsc + 16) >> 25) & 0xF
        if u32(dsc + 16) >> 30 or bpp not in (1, 2, 4, 8):
            raise ValueError(f'font {font:#x}: not a plain {bpp} bpp font')
        out.append(rd(font + 8, 2) + rd(font + 10, 2) + struct.pack('<BB', bpp, 0))
        recs, bitmaps, off = [], [], 0
        for c in range(95):
            r = glyph + 16 * (first + c)                  # code 32 + c; glyph ids count from the first
            index, _, w, h, ox, oy = struct.unpack('<IIHHhh', rd(r, 16))
            nbits = w * h * bpp
            data = rd(u32(dsc) + index, (nbits + 7) // 8)
            bits = ''.join(f'{b:08b}' for b in data)
            packed = bytes(int((bits[i:i + 8] + '00000000')[:8], 2) for i in range(0, nbits, 8))
            recs.append(struct.pack('<BBBbbxxxI', (u32(r + 4) + 8) >> 4, w, h, ox, oy, off))
            bitmaps.append(packed); off += len(packed)
        out += recs + bitmaps
    return b''.join(out)


def header(w):
    """One compact function: the digits, '+' and 'k' share one width in each font (asserted)."""
    rows = []
    for name in ('big', 'small'):
        x = w[name]
        n = {x[c] for c in '0123456789+k'}
        if len(n) != 1:
            raise ValueError(f'{name}: digits, + and k differ in width: {sorted(n)}')
        rows.append((n.pop(), x['m'], x['.'], x[' ']))
    (bn, bm, bd, bs), (sn, sm, sd, ss) = rows
    return f"""/* Generated by tools/font_widths.py from the C4 base: glyph widths in px of the stock map fonts.
 * big = FW_FONT_NUM (the distance number), small = FW_FONT_UNIT (unit, climb), fw.h. Characters: 0-9 + k (one width),
 * m . space.
 * No table: no data in the second code area. */
#pragma once

static __attribute__((noinline)) int el_text_w(int big, const char *s) {{
  int w = 0, c;
  while ((c = *s++) != 0) w += c == 'm' ? (big ? {bm} : {sm}) : c == '.' ? (big ? {bd} : {sd}) : c == ' ' ? (big ? {bs} : {ss}) : (big ? {bn} : {sn});
  return w;
}}
"""


if __name__ == '__main__':
    base = (ROOT / '.local/cc25/ota_1_cc25.bin').read_bytes()
    if sys.argv[1:] == ['--glyphs']:   # to stdout
        sys.stdout.buffer.write(glyph_blob(base))
    else:
        sys.stdout.write(header(widths(base)))
