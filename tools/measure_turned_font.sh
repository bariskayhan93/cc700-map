#!/bin/bash
# Build area 2 with the live label font (scratch copy only). Output: $S/cc27_live (same command as the previous agent).
set -e
S=${S:-${TMPDIR:-/tmp}/cc700-measure}
R=$(cd "$(dirname "$0")/.." && pwd)
M=$S/measure
mkdir -p $M $S
if [ ! -d $M/.git ]; then rsync -a --exclude .local $R/ $M/; fi
rsync -a --delete $R/firmware/ $M/firmware/
rsync -a --delete $R/tools/ $M/tools/
cp "${1:-$R/firmware/mapdraw/map.c}" "$M/firmware/mapdraw/map.c"
python3 - "$M/firmware/mapdraw/map.c" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
old = "  return 0;                                  // device font layout: to confirm on the unit; upright until then"
new = "  return *(const lv_font_t *volatile *)0x3c38a570;   // MEASURE ONLY (scratch copy)"
assert s.count(old) == 1, s.count(old)
open(p, 'w').write(s.replace(old, new))
PY
cd $M && python3 -I -B tools/cc27_build.py --base $R/.local/cc25/ota_1_cc25.bin --output "${2:-$S/cc27_live}"
