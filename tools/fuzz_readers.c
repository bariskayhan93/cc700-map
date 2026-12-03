/* Damaged-file test of the way-back reader (host, ASan + UBSan). Usage:
 *   fuzz_readers WAYBACK_FILE ROUTE_ID_HEX32 ROUNDS SEED
 * Each round changes 1-8 places of a copy of the file (bit flips, random bytes, edge values in 32-bit words,
 * a shorter length), then mounts it and runs the reader on 8 rider points of the good file. The far map reader has
 * its own damaged-section test (tools/test_far_unit.mjs). 30 Nov: the grey reader part is retired.
 * The copy is an exact-size heap block, so any read past the file or the engine is an ASan error.
 * Output: one JSON line with the counts. Used by tools/test_fuzz_readers.mjs. 3 Dec (format 4): "wrong" counts the lines
 * of damaged files that differ from the line of the good file at the same point; then ROUNDS single bit flips in the
 * cell bodies ("flips"): a flip must give no line, the good line or its first points up to the damaged cell ("flipCut",
 * as a failed read in version 3); "flipWrong" (another point) must be 0: the body check byte. "wrong" also counts a
 * changed frame in the header, which no check covers (as in version 3). */
#include "wayback.c"
#include "wb_grey.c"   /* format 4: gl_var, gl_unzig (3 Dec) */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct { const uint8_t *b; uint32_t n; } mem;
static int mem_read(void *vp, uint32_t off, void *dst, uint32_t bytes) {
  const mem *m = (const mem *)vp;
  if ((uint64_t)off + bytes > m->n) return 0;
  memcpy(dst, m->b + off, bytes);
  return 1;
}
static uint8_t *load(const char *p, uint32_t *n) {
  FILE *f = fopen(p, "rb"); long s; uint8_t *b;
  if (!f || fseek(f, 0, SEEK_END) || (s = ftell(f)) <= 0 || fseek(f, 0, SEEK_SET)) exit(2);
  b = malloc((size_t)s);
  if (!b || fread(b, 1, (size_t)s, f) != (size_t)s) exit(2);
  fclose(f); *n = (uint32_t)s; return b;
}
static uint32_t rs = 1u;
static uint32_t rnd(void) { rs = rs * 1664525u + 1013904223u; return rs >> 8; }
/* A damaged copy: exact size, so ASan stops a read past its end. Half of the changes hit the first 128 B (headers). */
static uint8_t *damage(const uint8_t *src, uint32_t n, uint32_t *out_n) {
  static const uint32_t edge[] = {0u, 1u, 0x7FFFFFFFu, 0x80000000u, 0xFFFFFFFFu, 0xFFFFu, 0x10000u, 0xFFFFFFu};
  uint32_t m = n, k = 1u + rnd() % 8u, i;
  uint8_t *b;
  if (rnd() % 8u == 0u) m = n - rnd() % (n < 256u ? n : 256u);
  if (m == 0u) m = 1u;
  b = malloc(m); memcpy(b, src, m);
  for (i = 0; i < k; i++) {
    uint32_t at = (rnd() & 1u) && m > 128u ? rnd() % 128u : rnd() % m, w = rnd() % 3u;
    if (w == 0u) b[at] ^= (uint8_t)(1u << (rnd() % 8u));
    else if (w == 1u) b[at] = (uint8_t)rnd();
    else if (at + 4u <= m) { uint32_t v = edge[rnd() % 8u]; at &= ~3u; memcpy(b + at, &v, 4); }
  }
  *out_n = m; return b;
}

int main(int argc, char **argv) {
  uint32_t wn, rounds, r, i, j, xs[8], ys[8];
  uint8_t id[16], *wf;
  int32_t e7[8][2];
  long mounted = 0, lines = 0, points = 0, wrong = 0, flip_wrong = 0, flip_cut = 0;
  uint32_t body0;
  static int32_t good[8][33][2];
  static uint32_t good_n[8];
  void *work = malloc(WB_WORK_BYTES);
  wb_engine *e;
  wb_grid g;
  mem m;
  if (argc != 5 || strlen(argv[2]) != 32) return 2;
  for (i = 0; i < 16; i++) { unsigned v; if (sscanf(argv[2] + 2 * i, "%2x", &v) != 1) return 2; id[i] = (uint8_t)v; }
  wf = load(argv[1], &wn);
  rounds = (uint32_t)strtoul(argv[3], 0, 10); rs = (uint32_t)strtoul(argv[4], 0, 10);
  e = malloc(wb_size());
  m.b = wf; m.n = wn;
  if (!work || !wb_mount(e, mem_read, &m, wn, id, work)) return 3;   /* the good file mounts */
  wb_grid_get(e, &g);
  for (j = 0; j < 8; j++) {                                    /* rider points: 0-12 m from random nodes */
    wb_node o;
    if (!load_node(e, (rnd() % e->cell_count) << 10, &o, 0, 0)) return 3;   /* the first node of a random cell */
    xs[j] = o.x + rnd() % 200u; ys[j] = o.y + rnd() % 200u;
    wb_point(&g, xs[j], ys[j], e7[j]);
  }
  body0 = e->off_body;
  for (j = 0; j < 8; j++) {                                    /* the lines of the good file (at most 33 points) */
    wb_input in = {e7[j][0], e7[j][1], 0u, WB_GPS_VALID | WB_OFF_ROUTE, 0u};
    wb_output out;
    wb_tick(e, &in, &out);
    good_n[j] = 0u;
    if (out.state == WB_LINE) while (good_n[j] < 33u && wb_read_point(e, good_n[j], good[j][good_n[j]])) good_n[j]++;
  }
  for (r = 0; r < 2u * rounds; r++) {
    uint32_t n;
    uint8_t *b;
    if (r < rounds) b = damage(wf, wn, &n);
    else {                                                     /* one bit flip in the cell bodies */
      uint32_t at = body0 + rnd() % (wn - body0);
      b = malloc(wn); n = wn;
      if (!b) return 3;
      memcpy(b, wf, wn);
      b[at] ^= (uint8_t)(1u << (rnd() % 8u));
    }
    m.b = b; m.n = n;
    if (wb_mount(e, mem_read, &m, n, id, work)) {
      if (r < rounds) mounted++;
      for (j = 0; j < 8; j++) {
        wb_input in = {e7[j][0], e7[j][1], 0u, WB_GPS_VALID | WB_OFF_ROUTE, 0u};
        wb_output out;
        int32_t p[2];
        int bad = 0;
        wb_tick(e, &in, &out);
        if (out.state == WB_LINE) {
          if (r < rounds) lines++;
          for (i = 0; i < WB_MAX_POINTS && wb_read_point(e, i, p); i++) {
            if (r < rounds) points++;
            if (i < 33u && (i >= good_n[j] || p[0] != good[j][i][0] || p[1] != good[j][i][1])) bad = 1;
          }
          if (!bad && i < good_n[j] && r >= rounds) flip_cut++;   /* a walk that stops at the damaged cell: a prefix */
          if (bad && i > 1u) { if (r < rounds) wrong++; else flip_wrong++; }   /* a line of one point is not drawn */
        }
      }
    }
    free(b);
  }
  printf("{\"rounds\":%u,\"mounted\":%ld,\"lines\":%ld,\"points\":%ld,\"wrong\":%ld,\"flips\":%u,\"flipWrong\":%ld,\"flipCut\":%ld}\n",
         rounds, mounted, lines, points, wrong, rounds, flip_wrong, flip_cut);
  free(e); free(wf); free(work);
  return 0;
}
