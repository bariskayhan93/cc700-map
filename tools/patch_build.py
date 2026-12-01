#!/usr/bin/env python3
"""One patch over the stock CC700 app image (firmware V1.415). No manufacturer bytes in the patch.

  build: stock image + patch folder -> patched app image. Checks the stock SHA-256, every old byte of every edit and
         the SHA-256 of the result. Writes a file only; it never writes to a unit.
  diff:  stock image + patched image -> patch folder (manifest.json, area2.bin, irom_tail.bin). Refuses blocks that
         contain stock code: a run of 64 bytes or more that also occurs in the stock image.

The patch: in-place edits of the DROM and IROM segment data (the new bytes and a hash of the old bytes), a block appended to the DROM segment
(area 2), a block appended to the IROM segment (the IROM tail), a zero pad segment so that the IROM data stays on its
64 KB page offset, and the order of the other stock segments, which are copied unchanged. The bootloader maps only
the last DROM and IROM segment, so the code grows these segments in place.

usage: patch_build.py build STOCK PATCH_DIR OUT
       patch_build.py source STOCK OUT          (legacy patch + cc27 code from firmware/; needs the toolchain)
       patch_build.py diff STOCK IMAGE PATCH_DIR
"""
import hashlib
import json
import struct
import sys
from pathlib import Path
from types import SimpleNamespace

DROM, IROM, PAGE = 0x3C000000, 0x42000000, 0x10000
# The frozen v21-cc25 code (the C4 image without its dead v21 functions): the base of the cc27 build.
LEGACY = Path(__file__).parent / 'patch/legacy'
LEGACY_SHA = json.loads((LEGACY / 'manifest.json').read_text())['image_sha256']


def kind(addr):
    return 'drom' if DROM <= addr < 0x3E000000 else 'irom' if IROM <= addr < 0x44000000 else None


def parse(image):
    """Header (24 B) and segments [(load, data)]; the image must end with its checksum and SHA-256."""
    if image[0] != 0xE9:
        raise ValueError('not an ESP app image')
    segs, off = [], 24
    for _ in range(image[1]):
        load, size = struct.unpack_from('<II', image, off)
        if off + 8 + size > len(image):
            raise ValueError('segment table runs past the end of the file')
        segs.append((load, image[off + 8:off + 8 + size]))
        off += 8 + size
    end = (off + 16) // 16 * 16 + (32 if image[23] == 1 else 0)
    if serialize(image[:24], segs) != image[:end]:
        raise ValueError('image checksum or SHA-256 does not match its segments')
    return image[:24], segs, end


def serialize(header, segs):
    out, check = bytearray(header), 0xEF
    out[1] = len(segs)
    for load, data in segs:
        out += struct.pack('<II', load, len(data)) + data
        for b in data:
            check ^= b
    out += bytes((-len(out) - 1) % 16) + bytes([check])
    if header[23] == 1:
        out += hashlib.sha256(out).digest()
    return bytes(out)


def read(image):
    """The espimg form for the source builders: mutable header and [load, data] lists."""
    header, segs, end = parse(image)
    return bytearray(header), [[load, bytearray(data)] for load, data in segs], end


ESPIMG = SimpleNamespace(read=read, build=serialize)   # the module form the source builders call (esp.read, esp.build)


def room_of(load, size):
    """Bytes from the segment end to the end of its last 64 KB page. The stock app maps this page already, so code
    there takes no new MMU page. A larger block needs a new page; the stock app's own run-time maps can use free
    pages, so that is not proven safe. The IROM pages end where the DROM pages start (index 0x1e on V1.415)."""
    return -(load + size) % PAGE


def sha(b):
    return hashlib.sha256(b).hexdigest()


def runs(a, b):
    """Changed byte runs of two equal-length buffers; gaps under 4 bytes join the run."""
    out, i = [], 0
    while i < len(a):
        if a[i] == b[i]:
            i += 1
            continue
        j = i
        while j < len(a) and (a[j] != b[j] or a[j:j + 4] != b[j:j + 4]):
            j += 1
        out.append((i, j))
        i = j
    return out


def stock_chunks(stock, block, size=32):
    """Windows of the block (every 4 bytes, 32 bytes long, not plain fill) that also occur in the stock image."""
    seen = {stock[k:k + size] for k in range(0, len(stock) - size + 1, 4)}
    return [k for k in range(0, len(block) - size + 1, 4) if len(set(block[k:k + size])) > 4 and block[k:k + size] in seen]


def diff(stock_file, image_file, folder):
    stock_image, image = Path(stock_file).read_bytes(), Path(image_file).read_bytes()
    _, ssegs, send = parse(stock_image)
    header, isegs, iend = parse(image)
    stock = dict(ssegs)
    edits, blocks = [], {}
    for load, data in isegs:
        k = kind(load)
        if k:
            old = stock[load]
            if data[:len(old)] != old:
                edits += [{'segment': k, 'addr': f'{load + s:#x}', 'old_sha256': sha(old[s:e])[:16], 'new': data[s:e].hex()}
                          for s, e in runs(old, data[:len(old)])]
            blocks[k] = data[len(old):]
        elif load in stock and data != stock[load]:
            raise ValueError(f'segment {load:#x} changed: only DROM and IROM may change')
    for k, block in blocks.items():
        found, groups = stock_chunks(stock_image[:send], block), []
        for w in found:   # join overlapping windows into matching runs
            if groups and w <= groups[-1][1]:
                groups[-1][1] = w + 32
            else:
                groups.append([w, w + 32])
        for start, end in groups:   # short runs: the same compiler makes the same small function (for example 36 B)
            print(f'{k} block +{start:#x}: {end - start} B also occur in stock')
            if end - start >= 64:
                raise ValueError(f'{k} block contains stock code: {end - start} B at +{start:#x}')
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'area2.bin').write_bytes(blocks['drom'])
    (folder / 'irom_tail.bin').write_bytes(blocks['irom'])
    manifest = {'stock_sha256': sha(stock_image[:send]), 'stock_bytes': send, 'image_sha256': sha(image[:iend]),
                'header': header.hex(), 'order': [f'{load:#x}' for load, _ in isegs],
                'area2': {'file': 'area2.bin', 'sha256': sha(blocks['drom'])},
                'irom_tail': {'file': 'irom_tail.bin', 'sha256': sha(blocks['irom'])}, 'edits': edits}
    (folder / 'manifest.json').write_text(json.dumps(manifest, indent=1) + '\n')
    print(f'{len(edits)} edits, {sum(len(e["new"]) // 2 for e in edits)} B in place; area 2 {len(blocks["drom"])} B; '
          f'IROM tail {len(blocks["irom"])} B; no stock code in the blocks')


def apply(stock_image, folder):
    """Stock image bytes + patch folder -> patched image bytes."""
    folder = Path(folder)
    m = json.loads((folder / 'manifest.json').read_text())
    _, ssegs, send = parse(stock_image)
    if sha(stock_image[:send]) != m['stock_sha256']:
        raise ValueError('this is not the stock V1.415 image the patch is made for')
    segs = {load: bytearray(data) for load, data in ssegs}
    for e in m['edits']:
        addr, new = int(e['addr'], 16), bytes.fromhex(e['new'])
        load = next(l for l in segs if kind(l) == e['segment'])
        at = addr - load
        if sha(segs[load][at:at + len(new)])[:16] != e['old_sha256']:
            raise ValueError(f'old bytes at {addr:#x} do not match')
        segs[load][at:at + len(new)] = new
    for k, name in (('drom', 'area2'), ('irom', 'irom_tail')):
        block = (folder / m[name]['file']).read_bytes()
        if sha(block) != m[name]['sha256']:
            raise ValueError(f'{m[name]["file"]} changed')
        load = next(l for l in segs if kind(l) == k)
        room = room_of(load, len(segs[load]))
        if len(block) > room:
            raise ValueError(f'{name} is {len(block)} B; the last stock page has room for {room} B')
        print(f'{name}: {len(block)} of {room} B (the rest of the last 64 KB page that stock maps)')
        segs[load] += block
    order, out, off = [int(a, 16) for a in m['order']], [], 24
    for load in order:
        if load == 0:   # pad segment: the next segment data starts on its 64 KB page offset
            nxt = order[order.index(0) + 1]
            size = (nxt - (off + 8 + 8)) % PAGE
            out.append((0, bytes(size)))
            off += 8 + size
            continue
        out.append((load, bytes(segs[load])))
        off += 8 + len(segs[load])
    image = serialize(bytes.fromhex(m['header']), out)
    if sha(image) != m['image_sha256']:
        raise ValueError('the result is not the expected image')
    return image


def build(stock_file, folder, out_file):
    image = apply(Path(stock_file).read_bytes(), folder)
    Path(out_file).write_bytes(image)
    print(f'{out_file}: {len(image)} B, SHA-256 {sha(image)[:8]}')


def source(stock_file, out_file):
    """Stock image -> the legacy patch (tools/patch/legacy: the frozen v21-cc25 code, the C4 image) -> the cc27 code
    compiled from firmware/ (tools/cc27_build.py). Needs the Xtensa toolchain."""
    sys.path.insert(0, str(Path(__file__).parent))
    import cc27_build
    base = apply(Path(stock_file).read_bytes(), LEGACY)
    image, receipt = cc27_build.build(base, Path(out_file).parent)
    Path(out_file).write_bytes(image)
    print(f'{out_file}: {len(image)} B, SHA-256 {sha(image)[:8]}, {receipt["version"]}, code {receipt["code_bytes"]} B')


if __name__ == '__main__':
    cmd, *args = sys.argv[1:] or ['']
    {'build': build, 'source': source, 'diff': diff}.get(cmd, lambda *_: sys.exit(__doc__))(*args)
