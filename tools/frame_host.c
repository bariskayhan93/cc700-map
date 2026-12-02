/* Device-like map frames on the PC: the real drawing code of the unit on one 240 x 256 canvas.
 * Real: firmware/mapdraw/map.c (detail map, names, POI symbols), firmware/raster, firmware/mapdraw/proj.c (own
 * projection), firmware/wayback/wb_far.c (far map), firmware/elev (lens chart); the glyphs of the stock fonts, read
 * from the base image by tools/font_widths.py --glyphs (a local file: nothing of the fonts goes into git).
 * Modelled: the stock projection (web mercator of the zoom level, rider at (120, 216), heading-up: the stock chain
 * decoded 20 Nov, firmware/common/fw.h), the route line, the rider mark and the test row. The turn card and the bottom
 * panel are not drawn here (the stock UI: tools/render_frames.mjs puts them around the canvas).
 * Driver: tools/render_frames.mjs. One frame per run; the commands come from stdin:
 *   Z n  R n  HEAD deg  RIDER lat lon (map units)  FONT file
 *   FAR file at size lat_e7 lon_e7      the far map section (type 4)
 *   ELEV file at size prog_m            the elevation section (type 3) and the ridden metres
 *   BLOCK n, then E style lat lon cnt lat lon ...  |  L style lat lon hex-text   (one map block, in file order)
 *   ROUTE n k lat lon ...                route points in order; k = the first one ahead of the rider (the rider itself when on route)
 *   ROW6 text  ROW24 text                the test rows of an F_TEXT block at (6, 6) and (6, 24): off route the way-back row, always the map time
 *   SCALE text                           the stock scale label at (8, 214)
 * Off route (the way-back line of firmware/wayback/wb_device.c, drawn with the raster ops 17 and 14):
 *   DETOUR n lat_e7 lon_e7 ...           the line points from the real way-back core (tools/wayback_core_host.mjs)
 *   REJOIN lat lon                       the route point the stock draws its straight red line to, from the rider (map units)
 *   OUT file.ppm
 *   LEGEND n                    no map: draw legend page 1 (roads, ways, areas) or 2 (route, names, far map)
 * Last line of stdout: {entries, names, icons, far, farPoints, farStop, farCells, whitePct} (far: 1 = the far map completed). FRAME_DEBUG in the\n * environment prints the far map anchors to stderr. */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "fw.h"
#include "raster.h"
#include "view.h"
#include "wb_far.h"
#include "elev.h"
#include "elev_font.h"

void cc_iter(proj_cb_t);
void cc_line(const pt_t *, uint32_t, int32_t, int32_t);
line_dsc_t host_dsc;
void *host_canvas = (void *)1;
uint16_t *host_buf, host_w = 240, host_h = 256;
uint32_t host_cnt, host_selection_checks;
ent_t *host_ents;
static uint32_t clock_now;
float host_map_head; int host_proj_zoom, host_proj_rot; void *host_label_font;

/* ---------- glyphs of the stock fonts ---------- */
typedef struct { uint8_t adv, w, h; int8_t ox, oy; uint32_t off; } glyph_t;
enum { F_NAME, F_LABEL, F_NUM, F_UNIT, F_NAME14, F_COUNT };
static struct { uint16_t line_h, base; uint8_t bpp; const glyph_t *g; const uint8_t *bits; } font[F_COUNT];
static void font_load(const char *path) {
  FILE *f = fopen(path, "rb"); uint8_t *b; long n; uint32_t cnt, i, off;
  if (!f || fseek(f, 0, SEEK_END) || (n = ftell(f)) < 12 || fseek(f, 0, SEEK_SET) || !(b = malloc((size_t)n)) || fread(b, 1, (size_t)n, f) != (size_t)n) { fprintf(stderr, "font file\n"); exit(2); }
  fclose(f);
  cnt = b[4] | b[5] << 8 | b[6] << 16 | (uint32_t)b[7] << 24;
  if (memcmp(b, "CCGF", 4) || cnt != F_COUNT) { fprintf(stderr, "font format\n"); exit(2); }
  for (i = 0, off = 8; i < cnt; i++) {
    font[i].line_h = (uint16_t)(b[off] | b[off + 1] << 8); font[i].base = (uint16_t)(b[off + 2] | b[off + 3] << 8); font[i].bpp = b[off + 4]; off += 6;
    font[i].g = (const glyph_t *)(b + off); off += 12 * 95;
    font[i].bits = b + off;
    for (uint32_t c = 0; c < 95; c++) off += (font[i].g[c].w * font[i].g[c].h * font[i].bpp + 7) / 8;
  }
  if (off != (uint32_t)n) { fprintf(stderr, "font size\n"); exit(2); }
}
static uint16_t mix(uint16_t dst, uint16_t src, unsigned a, unsigned levels) {   /* per channel, as LVGL blends */
  unsigned r5 = ((dst >> 11) * (levels - a) + (src >> 11) * a) / levels, g6 = (((dst >> 5) & 63) * (levels - a) + ((src >> 5) & 63) * a) / levels, b5 = ((dst & 31) * (levels - a) + (src & 31) * a) / levels;
  return (uint16_t)(r5 << 11 | g6 << 5 | b5);
}
static unsigned text_w(unsigned f, const char *s) { unsigned w = 0; while (*s) w += (unsigned char)*s++ - 32u < 95u ? font[f].g[(unsigned char)s[-1] - 32u].adv : 6; return w; }
/* One line with its top at y, as the stock label draws it: the baseline at y + line height - base line. */
static void text_blit(unsigned f, int x, int y, const char *s, uint16_t col) {
  int pen = x; const unsigned levels = (1u << font[f].bpp) - 1u;
  for (; *s; s++) {
    unsigned c = (unsigned char)*s;
    if (c - 32u >= 95u) { pen += 6; continue; }
    const glyph_t *g = &font[f].g[c - 32u];
    for (unsigned r = 0; r < g->h; r++) for (unsigned q = 0; q < g->w; q++) {
      size_t bit = ((size_t)r * g->w + q) * font[f].bpp; unsigned v = 0;
      for (unsigned k = 0; k < font[f].bpp; k++) v = v << 1 | (font[f].bits[g->off + (bit + k) / 8] >> (7 - (bit + k) % 8) & 1u);
      int px = pen + g->ox + (int)q, py = y + font[f].line_h - font[f].base - g->h - g->oy + (int)r;
      if (v && px >= 0 && px < host_w && py >= 0 && py < host_h) host_buf[py * host_w + px] = mix(host_buf[py * host_w + px], col, v, levels);
    }
    pen += g->adv;
  }
}
static void halo_text(unsigned f, int x, int y, int right, uint16_t col, const char *s) {   /* tx_halo: 4 white copies, then the colour; right: right edge (0 = left edge) */
  static const int dx[4] = {-1, 1, 0, 0}, dy[4] = {0, 1, -1, 1};
  int x0 = right ? right - (int)text_w(f, s) : x;
  for (unsigned k = 0; k < 4; k++) text_blit(f, x0 + dx[k], y + dy[k], s, 0xffffu);
  text_blit(f, x0, y, s, col);
}
static unsigned name_font(void) { return host_label_font == (void *)4 ? F_NAME14 : host_label_font == (void *)2 ? F_UNIT : F_NAME; }   /* map.c NAME_FONT_OF */
unsigned host_name_adv(void *f, unsigned c) { unsigned k = f == (void *)4 ? F_NAME14 : f == (void *)2 ? F_UNIT : F_NAME; return c - 32u < 95u ? font[k].g[c - 32u].adv : 6; }
static char row6[64], row24[64] = "m", scale_text[32] = "100 m";
static int32_t rejoin_lat, rejoin_lon; static uint32_t has_rejoin;
static uint32_t stat_names, stat_icons, stat_far, stat_cells; static fm_stat stat_st; static int stat_view;   /* the map time row: white shadow at (7, y + 1), then black (tx_row) */
void host_text(int x, int y, const char *t, uint16_t col) {
  if (x == 6 && y == 24) return;                                   /* the map time row: ROW24 draws it (the same text) */
  halo_text(name_font(), x, y, 0, col, t);
  if (t[0] && !t[1]) stat_icons++; else stat_names++;
}
void host_icon(void) { stat_icons++; }                             /* map.c (fb81e92): the white symbol letter of a POI disc */

/* ---------- the modelled stock projection ---------- */
static int zoom, rot; static double head, mz, metres_per_pixel; static int32_t ox, oy;
static double mx(double lon) { return mz * 256.0 * (lon * (M_PI / 180.0)) / (2.0 * M_PI) + 128.0 * mz; }
static double my(double lat) { return 128.0 * mz - mz * 256.0 * atanh(sin(lat * (M_PI / 180.0))) / (2.0 * M_PI); }
static int16_t clip16(double v) { return (int16_t)(v > 32000.0 ? 32000 : v < -32000.0 ? -32000 : (long)v); }
static pt_t screen(float lat, float lon) {
  int32_t x = (int32_t)mx(lon) - ox + 120, y = (int32_t)my(lat) - oy + 216;   /* the rider at (120, 216) */
  if (rot) { double c = cos(head * (M_PI / 180.0)), s = sin(head * (M_PI / 180.0)); double dx = x - 120.0, dy = y - 216.0; x = (int32_t)(120.0 + dx * c + dy * s); y = (int32_t)(216.0 - dx * s + dy * c); }
  pt_t p = { clip16(x), clip16(y) }; return p;
}
static void stock_proj(const float *ll, uint32_t n) {
  pt_t p[64];
  if (n > 64) n = 64;
  for (uint32_t i = 0; i < n; i++) p[i] = screen(ll[2 * i], ll[2 * i + 1]);
  cc_line(p, n, 8, 2);
}
uint16_t host_color_hex(uint32_t c) { return (uint16_t)(((c >> 8) & 0xf800) | ((c >> 5) & 0x7e0) | ((c >> 3) & 0x1f)); }
void host_nop(void) {}
void *host_malloc(uint32_t n, uint32_t caps) { (void)caps; return malloc(n); }
void host_free(void *p) { free(p); }
uint32_t host_clock(void) { return clock_now++; }
void host_draw_line(void *cv, const pt_t *p, uint32_t n, const line_dsc_t *d) {   /* LVGL lines: no caller with F_OWN blocks; the smooth raster if one comes */
  rs_canvas c = { host_buf, (int16_t)host_w, (int16_t)host_h };
  if (cv == host_canvas && n) rs_line_aa(&c, p, n, (int)d->width * 2, d->color, 255, d->width >= 3);
}

/* ---------- legend (tools/render_legend.mjs): every swatch through the real code path ---------- */
static int legend_page;
static void sw_opf(int op, uint16_t flags, const pt_t *p, uint32_t n) {   /* one OPS operation through cc_line, with flags */
  int16_t sel = FW_DASH;
  FW_DASH = (int16_t)(OP_PATCH | OP_OWN | flags | op);
  cc_line(p, n, 0, 0);
  FW_DASH = sel;
}
static void sw_op(int op, const pt_t *p, uint32_t n) { sw_opf(op, 0, p, n); }
static void sw_two(int edge, int core, int y) {                     /* the edge pass, then the core pass, as draw_level does */
  pt_t p[2] = { {8, y}, {66, y} };
  sw_op(edge, p, 2); sw_op(core, p, 2);
}
static void sw_rect(int fill, int outline, int y) {                 /* an area fill, with its 1 px outline where the map draws one */
  pt_t r[4] = { {8, y - 7}, {66, y - 7}, {66, y + 7}, {8, y + 7} }, o[5] = { {8, y - 7}, {66, y - 7}, {66, y + 7}, {8, y + 7}, {8, y - 7} };
  sw_op(fill, r, 4);
  if (outline) sw_op(outline, o, 5);
}
static void sw_dot(int edge, int core, int x, int y) { pt_t p = {x, y}; sw_op(edge, &p, 1); sw_op(core, &p, 1); }

static void draw_legend(rs_canvas *cv, int page) {
  int y = 30, step = page == 3 ? 15 : 16, i;
  text_blit(F_LABEL, 6, 6, page == 1 ? "Roads" : page == 2 ? "Ways and areas" : "Route, names, far map", 0);
  if (page == 1) {
    static const char *label[] = { "Main road", "Minor road", "Service road", "Tunnel", "Minor road, far", "Service road, far", "Bridge" };
    for (i = 0; i < 7; i++, y += step) {
      int sy = y + 6;
      text_blit(F_NAME, 74, y, label[i], 0);
      pt_t row[2] = { {8, sy}, {66, sy} };
      switch (i) {
      case 0: sw_two(5, 6, sy); break;
      case 1: sw_two(7, 8, sy); break;
      case 2: sw_two(9, 10, sy); break;
      case 3: sw_opf(5, OP_TUNNEL, row, 2); sw_opf(6, OP_TUNNEL, row, 2); break;   /* dashed edge, faded core */
      case 4: sw_two(28, 29, sy); break;                               /* A2, when the file has no far map */
      case 5: sw_two(30, 31, sy); break;
      case 6: sw_two(26, 27, sy); break;
      }
    }
    return;
  }
  if (page == 2) {
    static const char *label[] = { "Path", "Rough track", "Cycleway", "Rail", "Tram", "Built-up area", "Green area", "Water", "Stream" };
    for (i = 0; i < 9; i++, y += step) {
      int sy = y + 6;
      text_blit(F_NAME, 74, y, label[i], 0);
      pt_t row[2] = { {8, sy}, {66, sy} };
      switch (i) {
      case 0: sw_op(11, row, 2); break;
      case 1: sw_op(18, row, 2); break;
      case 2: sw_op(13, row, 2); break;
      case 3: sw_op(12, row, 2); break;
      case 4: sw_two(14, 15, sy); break;
      case 5: sw_rect(1, 0, sy); break;
      case 6: sw_rect(2, 24, sy); break;
      case 7: sw_rect(3, 25, sy); break;
      case 8: sw_op(4, row, 2); break;
      }
    }
    return;
  }
  static const char *label3[] = { "Route", "Turn arrow", "Traffic signal", "Tram stop", "Rough ride dots", "Way-back line",
    "Far map: street", "Far map: main road", "Far map: forest", "Far map: park, meadow", "Street name", "Water name", "Green name", "POI name", "POI symbols" };
  for (i = 0; i < 15; i++, y += step) {
    int sy = y + 5;
    text_blit(F_NAME, 74, y, label3[i], 0);
    pt_t row[2] = { {8, sy}, {66, sy} };
    switch (i) {
    case 0:                                                          /* the route line: dark edge, red core (modelled, as in the frames) */
      rs_line_aa(cv, row, 2, 20, host_color_hex(0x140b08u), 255, 1); rs_line_aa(cv, row, 2, 16, host_color_hex(0xd62828u), 255, 1); break;
    case 1: sw_two(16, 17, sy); break;
    case 2: sw_dot(19, 20, 37, sy); break;
    case 3: sw_dot(21, 22, 37, sy); break;
    case 4: sw_op(32, row, 2); break;
    case 5: sw_op(17, row, 2); sw_op(14, row, 2); break;             /* the way-back line: white pass, then dark violet (wbd_line) */
    case 6: rs_line(cv, row, 2, 4, RS_RGB(0x7a7e83u), 255u, 1); rs_line(cv, row, 2, 2, RS_RGB(0xffffffu), 255u, 0); break;
    case 7: rs_line(cv, row, 2, 4, RS_RGB(0xf2c94cu), 255u, 1); break;
    case 8: { pt_t f[4] = { {8, sy - 6}, {66, sy - 6}, {66, sy + 6}, {8, sy + 6} };
      rs_fill(cv, f, 4, RS_RGB(0xa2d683u)); break; }                 /* forest, wood: the dark green of the detail map, without outline */
    case 9: { pt_t f[4] = { {8, sy - 6}, {66, sy - 6}, {66, sy + 6}, {8, sy + 6} };
      rs_fill(cv, f, 4, RS_RGB(0xc8e6b0u)); break; }                 /* park, meadow, grass: the lighter green, far map only */
    case 10: halo_text(F_NAME, 8, sy - 6, 0, 0, "Bahnstr."); break;
    case 11: halo_text(F_NAME, 8, sy - 6, 0, host_color_hex(0x1f6fd0u), "Rhein"); break;
    case 12: halo_text(F_NAME, 8, sy - 6, 0, host_color_hex(0x2a8f2au), "Hofgarten"); break;
    case 13: halo_text(F_NAME, 8, sy - 6, 0, host_color_hex(0xa52a2au), "Dom"); break;
    case 14: { int k; char s[2] = {0, 0};
      for (k = 0; k < 3; k++) { s[0] = k == 0 ? 'S' : k == 1 ? '+' : 'W'; halo_text(F_NAME, 8 + k * 18, sy - 6, 0, host_color_hex(0xa52a2au), s); } break; }
    }
  }
}

/* ---------- input ---------- */
#define MAX_ENT 6000
#define MAX_TOK 100000
#define MAX_I32 200000
static int32_t pts[MAX_I32], *ent_pts[MAX_ENT], lat0[MAX_ENT], lon0[MAX_ENT], style[MAX_ENT], cnt[MAX_ENT]; static char *text[MAX_ENT]; static uint32_t nent;
static float detour[64];
static uint32_t detour_count;   /* the way-back line: at most 32 points */
static int32_t route[MAX_I32]; static uint32_t nroute, next_k;
static char font_file[1024], far_file[1024], elev_file[1024], out_file[1024]; static uint32_t far_at, far_size, elev_at, elev_size, prog_m;
static int32_t rider_lat, rider_lon, far_lat, far_lon;
static void *xmalloc(size_t n) { void *p = malloc(n); if (!p) { fprintf(stderr, "memory\n"); exit(2); } return p; }
static int hexval(int c) { int v = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; if (v < 0) { fprintf(stderr, "hex digit\n"); exit(2); } return v; }
static int32_t num(const char *s) { char *e; long v = strtol(s, &e, 10); if (*e) { fprintf(stderr, "number %s\n", s); exit(2); } return (int32_t)v; }
static int32_t *numbers(char **v, int n) {   /* n numbers from the tokens into pts[] (the caller keeps the start) */
  static uint32_t used; int32_t *p;
  if (used + (uint32_t)n > MAX_I32) { fprintf(stderr, "too many points\n"); exit(2); }
  p = pts + used; for (int i = 0; i < n; i++) p[i] = num(v[i]); used += (uint32_t)n; return p;
}
static void read_input(void) {
  static char line[1 << 20], *v[MAX_TOK]; int nv;   /* 30 Nov: a 70 km route is one 118 KB ROUTE line */
  while (fgets(line, sizeof line, stdin)) {
    if (!strncmp(line, "SCALE ", 6) || !strncmp(line, "ROW6 ", 5) || !strncmp(line, "ROW24 ", 6)) {   /* text commands with spaces: the rest of the line */
      line[strcspn(line, "\r\n")] = 0;
      if (!strncmp(line, "SCALE ", 6)) snprintf(scale_text, sizeof scale_text, "%s", line + 6);
      else if (!strncmp(line, "ROW6 ", 5)) snprintf(row6, sizeof row6, "%s", line + 5);
      else snprintf(row24, sizeof row24, "%s", line + 6);
      continue;
    }
    nv = 0; for (char *s = strtok(line, " \t\r\n"); s && nv < MAX_TOK; s = strtok(0, " \t\r\n")) v[nv++] = s;
    if (nv < 2) continue;
    if (!strcmp(v[0], "Z")) zoom = atoi(v[1]);
    else if (!strcmp(v[0], "MPP")) metres_per_pixel = atof(v[1]);
    else if (!strcmp(v[0], "R")) rot = atoi(v[1]);
    else if (!strcmp(v[0], "HEAD")) head = atof(v[1]);
    else if (!strcmp(v[0], "RIDER")) { rider_lat = num(v[1]); rider_lon = num(v[2]); }
    else if (!strcmp(v[0], "FONT")) { snprintf(font_file, sizeof font_file, "%s", v[1]); font_load(font_file); }
    else if (!strcmp(v[0], "FAR") && nv == 6) { snprintf(far_file, sizeof far_file, "%s", v[1]); far_at = (uint32_t)num(v[2]); far_size = (uint32_t)num(v[3]); far_lat = num(v[4]); far_lon = num(v[5]); }
    else if (!strcmp(v[0], "ELEV") && nv == 5) { snprintf(elev_file, sizeof elev_file, "%s", v[1]); elev_at = (uint32_t)num(v[2]); elev_size = (uint32_t)num(v[3]); prog_m = (uint32_t)num(v[4]); }
    else if (!strcmp(v[0], "BLOCK")) { if ((uint32_t)atoi(v[1]) > MAX_ENT) { fprintf(stderr, "block too large\n"); exit(2); } }
    else if (!strcmp(v[0], "E") && nv >= 5) {
      uint32_t k = (uint32_t)num(v[4]); int32_t *q;
      if (nent >= MAX_ENT || (size_t)nv != 5 + 2 * (size_t)k) { fprintf(stderr, "E line\n"); exit(2); }
      style[nent] = (uint32_t)num(v[1]); lat0[nent] = num(v[2]); lon0[nent] = num(v[3]); cnt[nent] = k; q = numbers(v + 5, (int)(2 * k));
      text[nent] = 0; ent_pts[nent] = q; nent++;
    }
    else if (!strcmp(v[0], "L") && nv == 5) {
      size_t n = strcmp(v[4], "-") ? strlen(v[4]) : 0;           // "-": no text (a symbol alone)
      if (nent >= MAX_ENT || n % 2 || n > 8190) { fprintf(stderr, "L line\n"); exit(2); }
      style[nent] = (uint32_t)num(v[1]); lat0[nent] = num(v[2]); lon0[nent] = num(v[3]);
      text[nent] = xmalloc(n / 2 + 1);
      for (size_t i = 0; i < n / 2; i++) text[nent][i] = (char)(hexval(v[4][2 * i]) * 16 + hexval(v[4][2 * i + 1]));
      text[nent][n / 2] = 0; cnt[nent] = (uint32_t)(n / 2 / 8 + 1); ent_pts[nent] = 0; nent++;
    }
    else if (!strcmp(v[0], "DETOUR")) {
      detour_count = (uint32_t)num(v[1]);
      if (detour_count > 32 || nv != 2 + 2 * (int)detour_count) exit(2);
      for (uint32_t i = 0; i < 2 * detour_count; i++) detour[i] = (float)num(v[2 + i]) * 1e-7f;
    }
    else if (!strcmp(v[0], "ROUTE") && nv >= 3) {
      uint32_t n = (uint32_t)num(v[1]), k; int32_t *q;
      if (num(v[2]) < 0 || (uint32_t)num(v[2]) >= n || n > MAX_I32 / 2 || (size_t)nv != 3 + 2 * (size_t)n) { fprintf(stderr, "ROUTE line\n"); exit(2); }
      k = (uint32_t)num(v[2]); q = numbers(v + 3, (int)(2 * n));
      memcpy(route, q, 8 * n); nroute = n; next_k = k;
    }
    else if (!strcmp(v[0], "REJOIN") && nv == 3) { rejoin_lat = num(v[1]); rejoin_lon = num(v[2]); has_rejoin = 1; }
    else if (!strcmp(v[0], "LEGEND")) legend_page = atoi(v[1]);
    else if (!strcmp(v[0], "OUT")) snprintf(out_file, sizeof out_file, "%s", v[1]);
    else { fprintf(stderr, "unknown command %s\n", v[0]); exit(2); }
  }
}

/* ---------- far map and lens chart, as the device adapter calls them ---------- */
static int file_read(void *ctx, uint32_t off, void *dst, uint32_t n) { FILE *f = ctx; return fseek(f, (long)off, SEEK_SET) == 0 && fread(dst, 1, n, f) == n; }
static uint32_t zero_clock(void) { return 0; }
static int far_anchor(void *ctx, const int32_t *ll, pt_t *s) {   /* map.c far_anchor: the probe path of cc_line */
  line_dsc_t *d = FW_LINE_DSC; float b[2]; int ok; int32_t mu[2] = { (int32_t)(((int64_t)ll[0] * 5004000) >> 22), (int32_t)(((int64_t)ll[1] * 5004000) >> 22) };
  (void)ctx;
  b[0] = (float)mu[0] * (float)(180.0 / 2147483648.0); b[1] = (float)mu[1] * (float)(180.0 / 2147483648.0);
  d->dash_width = (int16_t)(OP_PATCH | OP_ANCHOR); d->dash_gap = 0; stock_proj(b, 1);
  ok = d->dash_gap; s->x = (int16_t)d->color; s->y = d->width; d->dash_gap = 0;
  if (getenv("FRAME_DEBUG")) { pt_t q = screen(b[0], b[1]); fprintf(stderr, "anchor ll %d %d -> deg %.7f %.7f -> screen %d %d (direct %d %d)\n", ll[0], ll[1], (double)b[0], (double)b[1], s->x, s->y, q.x, q.y); }
  return ok;
}
static void far_frame(void) {
  FILE *f; fm_layer fl; fm_stat st; vw_t v; pt_t s[4]; rs_canvas cv = { host_buf, (int16_t)host_w, (int16_t)host_h }; uint8_t *buf; uint32_t x, y, i, cells[GL_CELLS];
  if (!far_size || !(f = fopen(far_file, "rb")) || !(buf = xmalloc(GL_BUF))) return;
  if (fm_open(&fl, file_read, f, far_at, far_size, buf) && fm_units(&fl, far_lat, far_lon, &x, &y)) {
    for (i = 0; i < 4; i++) { int32_t ll[2]; fm_point(&fl, (int32_t)(x + (i & 1u) * (uint32_t)VW_REF), (int32_t)(y + (i >> 1) * (uint32_t)VW_REF), ll); if (!far_anchor(0, ll, &s[i])) break; }
    if (getenv("FRAME_DEBUG")) { fprintf(stderr, "far: rider units %u %u, course %u, anchors", x, y, (uint32_t)(int32_t)(810.5f - (float)host_map_head) % 360u); for (uint32_t k = 0; k < i; k++) fprintf(stderr, " (%d,%d)", s[k].x, s[k].y); fputc('\n', stderr); }
    if (i == 4) stat_view = vw_fit(&v, (int32_t)x, (int32_t)y, s);
    if (stat_view) { stat_cells = gl_cells(x, y, (uint32_t)(int32_t)(810.5f - (float)host_map_head) % 360u, cells); stat_far = fm_draw(&fl, &cv, &v, x, y, (uint32_t)(int32_t)(810.5f - (float)host_map_head) % 360u, zero_clock, 0, 150000u, &st); stat_st = st; }
  }
  free(buf); fclose(f);
}
static void elev_frame(void) {
  FILE *f; uint8_t *buf; el_head h; el_view v; rs_canvas cv = { host_buf, (int16_t)host_w, (int16_t)host_h }; uint32_t len, nb, k0 = 0, climb = 0; char num[8], unit[3], cl[8]; int32_t r;
  if (!elev_size || !(f = fopen(elev_file, "rb")) || !(buf = xmalloc(EL_HEAD2 + 5 * EL_BLOCK))) return;
  if (elev_size >= EL_HEAD2 && fseek(f, (long)elev_at, SEEK_SET) == 0 && fread(buf, 1, EL_HEAD2, f) == EL_HEAD2 && el_head_parse(&h, buf)) {
    len = h.len_cm / 100u;
    v.h = &h; v.coarse = buf + 16; v.blk = buf + EL_HEAD2; v.len_m = len; v.prog_m = prog_m < len ? prog_m : len;   /* ridden metres, as the unit derives them from the distance left */
    nb = el_blocks_for(&h, v.prog_m, &k0); v.k0 = k0; v.nblk = nb;
    if (nb && EL_HEAD2 + (k0 + nb) * EL_BLOCK <= elev_size && fseek(f, (long)(elev_at + EL_HEAD2 + k0 * EL_BLOCK), SEEK_SET) == 0 && fread(buf + EL_HEAD2, 1, nb * EL_BLOCK, f) == nb * EL_BLOCK) { el_draw(&cv, &v); climb = el_climb(&v); }
    else el_plain(&cv, len, v.prog_m);
    /* wb_device.c wbd_km_text: unit right edge 232, the number 3 px left of it, the climb on its own line above */
    el_fmt_dist(num, unit, len > prog_m ? (uint32_t)(len - prog_m) : 0u); el_fmt_climb(cl, climb);   /* the distance left, as the stock overlay shows it */
    halo_text(F_UNIT, 0, 217, 232, host_color_hex(0x111316u), unit);
    r = 232 - el_text_w(0, unit) - 3; halo_text(F_NUM, 0, 215, r, host_color_hex(0x111316u), num);
    if (cl[0]) halo_text(F_UNIT, 0, 197, 232, host_color_hex(0x111316u), cl);
  }
  free(buf); fclose(f);
}

static int write_ppm(const char *path) {
  FILE *f = path[0] ? fopen(path, "wb") : 0; uint32_t i;
  if (!f) return 2;
  fprintf(f, "P6\n240 256\n255\n");
  for (i = 0; i < 240u * 256u; i++) { uint16_t c = host_buf[i]; unsigned r = ((c >> 11) << 3) | ((c >> 13) & 7), g = (((c >> 5) & 63) << 2) | ((c >> 9) & 3), b = ((c & 31) << 3) | ((c >> 2) & 7); putc((int)r, f); putc((int)g, f); putc((int)b, f); }
  fclose(f);
  return 0;
}

int main(void) {
  static ent_t ents[MAX_ENT]; uint32_t i; pt_t *line; rs_canvas cv;
  host_buf = xmalloc(240 * 256 * sizeof *host_buf);
  cv.buf = host_buf; cv.w = (int16_t)host_w; cv.h = (int16_t)host_h;
  read_input();
  for (i = 0; i < 240u * 256u; i++) host_buf[i] = 0xffffu;            /* the stock clears the canvas to white */
  if (legend_page) {                                                  /* the legend needs only FONT, LEGEND and OUT */
    draw_legend(&cv, legend_page);
    if (write_ppm(out_file)) return 2;
    printf("{\"legend\":%d}\n", legend_page);
    return 0;
  }
  mz = metres_per_pixel > 0 ? 40075016.686 * cos((double)rider_lat * M_PI / 2147483648.0) / (256 * metres_per_pixel) : ldexp(1.0, zoom);
  ox = (int32_t)mx((double)rider_lon * (180.0 / 2147483648.0)); oy = (int32_t)my((double)rider_lat * (180.0 / 2147483648.0));
  host_proj_zoom = zoom; host_proj_rot = rot; host_map_head = (float)(450.0 - head);
  far_frame();                                                       /* under the detail map, as cc_iter does */
  for (i = 0; i < nent; i++) { ents[i].n = i + 1; ents[i].style = style[i]; ents[i].lat = lat0[i]; ents[i].lon = lon0[i]; ents[i].cnt = cnt[i]; ents[i].pts = text[i] ? (int32_t *)text[i] : ent_pts[i]; }
  host_cnt = nent; host_ents = ents; cc_iter(stock_proj);
  line = xmalloc((nroute + 1) * sizeof *line);
  if (nroute >= 2) {                                                 /* the route line, as the unit photos of 21 Nov show it: the driven part
                                                                      * in the stock gray (the dark-past code is not on the unit), ahead the dark
                                                                      * edge with the red core. Off route the device treats the rider as being at
                                                                      * the rejoin point, so the colours change there, not at the nearest point. */
    for (i = 0; i < next_k && i < nroute; i++) line[i] = screen((float)route[2 * i] * (float)(180.0 / 2147483648.0), (float)route[2 * i + 1] * (float)(180.0 / 2147483648.0));
    pt_t split = detour_count ? screen((float)route[2 * next_k] * (float)(180.0 / 2147483648.0),
                                      (float)route[2 * next_k + 1] * (float)(180.0 / 2147483648.0)) : (pt_t){120, 216};
    line[next_k] = split;
    if (next_k) rs_line_aa(&cv, line, next_k + 1, 20, host_color_hex(0xc8d0deu), 255, 1);
    for (i = next_k; i < nroute; i++) line[i - next_k + 1] = screen((float)route[2 * i] * (float)(180.0 / 2147483648.0), (float)route[2 * i + 1] * (float)(180.0 / 2147483648.0));
    line[0] = split;
    rs_line_aa(&cv, line, nroute - next_k + 1, 20, host_color_hex(0x140b08u), 255, 1);
    rs_line_aa(&cv, line, nroute - next_k + 1, 16, host_color_hex(0xd62828u), 255, 1);
  }
  if (nroute >= 2) {                                               /* small white chevrons along the route ahead, every 63 px */
    double walked = 0.0, nextc = 63.0;
    for (uint32_t i = 1; i < nroute - next_k + 1; i++) {
      double ax = line[i - 1].x, ay = line[i - 1].y, bx = line[i].x, by = line[i].y, len = hypot(bx - ax, by - ay), ux, us;
      if (!len) continue;
      ux = (bx - ax) / len; us = (by - ay) / len;
      while (nextc <= walked + len) {
        double q = nextc - walked, x = ax + ux * q, y = ay + us * q;
        if (x >= 0 && x < 240 && y >= 0 && y < 256) { pt_t c[3] = { {clip16(x - ux * 2.5 - us * 2), clip16(y - us * 2.5 + ux * 2)}, {clip16(x + ux * 2.5), clip16(y + us * 2.5)}, {clip16(x - ux * 2.5 + us * 2), clip16(y - us * 2.5 - ux * 2)} }; rs_line_aa(&cv, c, 3, 3, 0xffffu, 255, 0); }
        nextc += 63.0;
      }
      walked += len;
    }
  }
  if (has_rejoin) {                                                 /* the stock's straight red line from the rider to the route (unit photos of 21 Nov) */
    pt_t r[2] = { {120, 216}, screen((float)rejoin_lat * (float)(180.0 / 2147483648.0), (float)rejoin_lon * (float)(180.0 / 2147483648.0)) };
    rs_line_aa(&cv, r, 2, 16, host_color_hex(0xd62828u), 255, 1);
  }
  if (detour_count) {
    FW_DASH = (int16_t)(OP_PATCH | OP_OWN | 17);
    stock_proj(detour, detour_count);
    FW_DASH = (int16_t)(OP_PATCH | OP_OWN | 14);
    stock_proj(detour, detour_count);
    FW_DASH = 0;
  }
  if (row6[0]) { halo_text(F_NAME, 7, 7, 0, 0, row6); text_blit(F_NAME, 6, 6, row6, 0); }    /* tx_row: white copy at (+1, +1), then black */
  if (row24[0]) { halo_text(F_NAME, 7, 25, 0, 0, row24); text_blit(F_NAME, 6, 24, row24, 0); }
  elev_frame();
  { /* stock page objects (docs/mining/map-page-ui-2026-11-23.md): scale bracket x 7..47, y 228..236; its label at (8, 214);
     * compass box x 8..40, y 173..205, the needle to north (up when north-up) */
    uint16_t ink = host_color_hex(0x273545u), red = host_color_hex(0xe34842u); double a = rot ? head * (M_PI / 180.0) : 0.0;
    double nx = -sin(a), ny = -cos(a), px = -ny, py = nx; pt_t n[3], q[4];
    rs_rect(&cv, 7, 228, 9, 236, ink); rs_rect(&cv, 7, 234, 47, 236, ink); rs_rect(&cv, 45, 228, 47, 236, ink);
    text_blit(F_LABEL, 8, 214, scale_text, 0);
    rs_disk(&cv, 24, 189, 34, ink); rs_disk(&cv, 24, 189, 32, 0xffffu);
    n[0] = (pt_t){(int16_t)lround(24 + nx * 13), (int16_t)lround(189 + ny * 13)}; n[1] = (pt_t){(int16_t)lround(24 + px * 4), (int16_t)lround(189 + py * 4)}; n[2] = (pt_t){(int16_t)lround(24 - px * 4), (int16_t)lround(189 - py * 4)};
    rs_fill(&cv, n, 3, red);
    q[0] = n[2]; q[1] = (pt_t){(int16_t)lround(24 - nx * 13), (int16_t)lround(189 - ny * 13)}; q[2] = n[1]; q[3] = (pt_t){24, 189};
    rs_fill(&cv, q, 4, 0xffffu);
  }
  rs_disk(&cv, 120, 216, 38, 0xffffu); rs_disk(&cv, 120, 216, 36, host_color_hex(0x2f86e0u));   /* rider icon: image 84, 40 x 40 */
  { pt_t a[5] = { {120, 205}, {112, 226}, {120, 222}, {128, 226}, {120, 205} }; rs_fill(&cv, a, 5, 0xffffu); }
  if (write_ppm(out_file)) return 2;
  { uint32_t white = 0; for (i = 0; i < 240u * 256u; i++) white += host_buf[i] == 0xffffu;   // untouched canvas: no far map, no line, no text there
  printf("{\"entries\":%u,\"names\":%u,\"icons\":%u,\"far\":%u,\"farPoints\":%u,\"farStop\":%u,\"farCells\":%u,\"whitePct\":%u}\n",
         nent, stat_names, stat_icons, stat_far, stat_st.points, stat_st.stop, stat_cells, white * 100u / (240u * 256u)); }   // one line for the driver
  return 0;
}
