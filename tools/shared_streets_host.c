/* Host timing (3 Dec): real wb_far.c fm_draw for the current far map, against fm_draw of the far map without streets
 * plus the way-back links of the screen drawn with rs_line (2-point lines, far-map widths). Desktop CPU, not the unit.
 *   cc -O2 -DHOST -I firmware/{common,raster,view,wayback} tools/shared_streets_host.c firmware/wayback/{wb_far,wb_grey,wayback}.c
 *      firmware/raster/raster.c firmware/view/view.c -lm -o shared_host   (unset LD_PRELOAD first)
 *   shared_host FAR.bin FARNS.bin SCREENS.bin SCALE REPEAT   (files from tools/shared_streets.mjs) */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "wb_far.h"

static uint16_t canvas_buf[240 * 256];
static int n_reads;
static int file_read(void *ctx, uint32_t off, void *dst, uint32_t n) {
  n_reads++;
  if (fseek((FILE *)ctx, (long)off, SEEK_SET) != 0) return 0;
  return fread(dst, 1, n, (FILE *)ctx) == n;
}
static uint32_t clock0(void) { return 0u; }
static double now_us(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e6 + t.tv_nsec / 1e3; }
static pt_t fake(double dx, double dy, double course, double scale) {
  double c = course * M_PI / 180.0, e = dx / 16.0, n = dy / 16.0;
  pt_t p = { (int16_t)lround(120.0 + (e * cos(c) - n * sin(c)) / scale), (int16_t)lround(216.0 - (e * sin(c) + n * cos(c)) / scale) };
  return p;
}
static long fsize(FILE *f) { fseek(f, 0, SEEK_END); return ftell(f); }
int main(int argc, char **argv) {
  if (argc != 6) return 2;
  FILE *ff = fopen(argv[1], "rb"), *fn = fopen(argv[2], "rb"), *fs = fopen(argv[3], "rb");
  double scale = strtod(argv[4], 0); int rep = atoi(argv[5]);
  uint8_t *b1 = malloc(GL_BUF), *b2 = malloc(GL_BUF); fm_layer l1, l2; fm_stat st; rs_canvas cv = { canvas_buf, 240, 256 };
  if (!ff || !fn || !fs || !fm_open(&l1, file_read, ff, 0, (uint32_t)fsize(ff), b1) || !fm_open(&l2, file_read, fn, 0, (uint32_t)fsize(fn), b2)) return 3;
  uint32_t ns; if (fread(&ns, 4, 1, fs) != 1) return 4;
  double tc = 0, tsf = 0, tsl = 0, worst_c = 0, worst_s = 0; unsigned long long wc = 0, ws = 0; int capstop_c = 0, capstop_s = 0, k;
  for (uint32_t s = 0; s < ns; s++) {
    int32_t hd[4]; if (fread(hd, 4, 4, fs) != 4) return 5;
    int32_t (*seg)[5] = malloc(sizeof(int32_t[5]) * (hd[3] ? hd[3] : 1));
    if (hd[3] && fread(seg, 20, hd[3], fs) != (size_t)hd[3]) return 6;
    pt_t a[4]; vw_t v; int i;
    for (i = 0; i < 4; i++) a[i] = fake((i & 1u) * VW_REF, (i >> 1) * VW_REF, hd[2], scale);
    if (!vw_fit(&v, hd[0], hd[1], a)) { free(seg); continue; }
    double t0 = now_us();
    for (k = 0; k < rep; k++) { memset(canvas_buf, 0xff, sizeof canvas_buf); n_reads = 0; fm_draw(&l1, &cv, &v, hd[0], hd[1], hd[2], clock0, 0u, 1000000u, &st); }
    double c = (now_us() - t0) / rep; tc += c; wc += st.work; capstop_c += st.stop == 1u;
    t0 = now_us();
    for (k = 0; k < rep; k++) { memset(canvas_buf, 0xff, sizeof canvas_buf); fm_draw(&l2, &cv, &v, hd[0], hd[1], hd[2], clock0, 0u, 1000000u, &st); }
    double sf = (now_us() - t0) / rep; tsf += sf; capstop_s += st.stop == 1u;
    uint32_t lw = 0;
    t0 = now_us();
    for (k = 0; k < rep; k++) {
      lw = 0;
      for (int pass = 0; pass < 2; pass++) for (i = 0; i < hd[3]; i++) {
        int cls = seg[i][4], w; uint16_t col;
        if (pass && cls != FM_MINOR) continue;
        if (cls == FM_MAIN) { w = 4; col = RS_RGB(0xf2c94cu); } else if (cls == FM_MINOR) { w = pass ? 2 : 4; col = pass ? RS_RGB(0xffffffu) : RS_RGB(0x7a7e83u); }
        else if (cls == FM_PATH) { w = 1; col = RS_RGB(0x66615au); } else { w = 2; col = RS_RGB(0x7040b0u); }
        pt_t p[2] = { vw_map(&v, seg[i][0], seg[i][1]), vw_map(&v, seg[i][2], seg[i][3]) };
        lw += rs_work(p, 2, w);
        rs_line(&cv, p, 2, w, col, 255u, w >= 3);
      }
    }
    double sl = (now_us() - t0) / rep; tsl += sl; ws += lw;
    if (c > worst_c) worst_c = c;
    if (sf + sl > worst_s) worst_s = sf + sl;
    free(seg);
  }
  printf("{\"screens\":%u,\"curUs\":%.1f,\"sharedFarUs\":%.1f,\"sharedLinkUs\":%.1f,\"worstCurUs\":%.1f,\"worstSharedUs\":%.1f,\"curWork\":%llu,\"linkWork\":%llu,\"capStopCur\":%d,\"capStopShared\":%d}\n",
         ns, tc / ns, tsf / ns, tsl / ns, worst_c, worst_s, wc / ns, ws / ns, capstop_c, capstop_s);
  return 0;
}
