/* Host driver of the screen cells and the pixel work (cc27 Task 7): gl_cells of firmware/wayback/wb_grey.c, vw_fit and
 * vw_map of firmware/view, rs_work of firmware/raster. The same C runs on the unit (far map). 30 Nov: the grey draw is retired.
 *   screen_host batch: stdin lines, one answer line each:
 *     c X Y COURSE                      -> the gl_cells keys, nearest first
 *     w N UX UY S0X S0Y .. S3X S3Y X0 Y0 .. (N unit points) -> "OK WORK": vw_fit, then rs_work (width 4) of the mapped points */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "wb_grey.h"
#include "raster.h"
#include "view.h"

static int batch(void) {
  char line[8192];
  while (fgets(line, sizeof line, stdin)) {
    char *s = line + 1;
    if (line[0] == 'c') {
      uint32_t x = (uint32_t)strtoul(s, &s, 10), y = (uint32_t)strtoul(s, &s, 10), c = (uint32_t)strtoul(s, &s, 10), cells[GL_CELLS], n, i;   /* GL_CELLS: the size of one screen (wb_grey.h) */
      n = gl_cells(x, y, c, cells);
      for (i = 0; i < n; i++) printf("%s%u", i ? " " : "", cells[i]);
      printf("\n");
    } else if (line[0] == 'w') {
      int32_t n = (int32_t)strtol(s, &s, 10), ux = (int32_t)strtol(s, &s, 10), uy = (int32_t)strtol(s, &s, 10), i;
      pt_t a[4], p[64]; vw_t v; int ok;
      for (i = 0; i < 4; i++) { a[i].x = (int16_t)strtol(s, &s, 10); a[i].y = (int16_t)strtol(s, &s, 10); }
      ok = vw_fit(&v, ux, uy, a);
      for (i = 0; i < n && i < 64; i++) { int32_t x = (int32_t)strtol(s, &s, 10), y = (int32_t)strtol(s, &s, 10); p[i] = vw_map(&v, x, y); }
      printf("%d %u\n", ok, rs_work(p, (uint32_t)(n < 64 ? n : 64), 4));
    }
  }
  return 0;
}

int main(int argc, char **argv) {
  if (argc == 2 && !strcmp(argv[1], "batch")) return batch();
  return 2;
}
