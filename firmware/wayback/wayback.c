/* Way-back core: finds the street piece near the rider and follows the stored next values.
 * Integer code only: no float, no heap, no 64-bit division. The only library-free helper that
 * touches memory is the reader callback. File layout: firmware/wayback/README.md. 3 Dec: format 4 only (256 m cells,
 * varint bodies, js/wayback_format.js encodeWaybackV4); the version 3 reader is in tools/wayback_v3 for host tests. */
#include "wayback.h"
#include "wb_grey.h"   /* gl_var, gl_unzig: the varint helpers of the far map reader */
#ifdef CC26_AREA2      /* the device build: the tick-only core, the near-tie rule and the last-piece bonus (25 Nov study) */
#define WB_TICK_ONLY 1
#define WB_TIE 1
#define WB_BONUS 1
#endif
#if defined(WB_BONUS) && !defined(WB_TIE)
#error "WB_BONUS needs WB_TIE"
#endif

#define WB_HEADER_BYTES 64u
#define WB_DIR_BYTES 8u               /* format 4 directory record: key, body offset */
#define WB_NIL 0xFFFFFFFFu
#define WB_D2_LIMIT 57600u          /* 15 m = 240 units; 240 * 240 */
#define WB_MAX_POINTS 4096u
#define WB_NEAR 1940u             /* 240 units (15 m) + 1,700 units (longest piece on one axis) */
#define WB_GREY_BITS (1u << 24)     /* candidate bits 24: grey flag */
#define WB_EXTRA_FLAG 0x800000u     /* candidate id bit 23: extra piece (E10) */
#define WB_SHIFT 12u                /* 256 m cells: 4,096 units */
#define WB_LOCAL 1023u              /* node handle: (directory index << 10) | local index */
/* Decoded entry flags (word 3): bits 0-9 local index, 10-13 neighbour cell (3 x 3, 4 = own), 14 grey, 15 next. */
#define WB_HAS 0x8000u
#define WB_GREY 0x4000u

/* One decoded cell (format 4). Node entry l < n: x, y (stored units of 1/8 m from the cell corner), distance (2 m
 * steps), flags. Extra entry n + j: end a (local), length (0.1 m), flags (bit 0 grey, bit 1 toA, bit 2 toB), end b. */
typedef struct { uint32_t ci, used, n, ne, g0, x0, cx, cy; uint16_t v[WB_ENTRIES][4]; } wb_slot;
struct wb_work { uint32_t tick; uint8_t raw[WB_BODY_MAX]; wb_slot s[WB_SLOTS]; };
_Static_assert(sizeof(struct wb_work) == WB_WORK_BYTES, "WB_WORK_BYTES does not match the work layout");

struct wb_engine {
  wb_reader reader;
  void *ctx;
  struct wb_work *w;
  uint32_t file_bytes;
  int32_t lat0_e7, lon0_e7;
  uint32_t lat_u, lon_u, lat_e, lon_e;
  uint32_t node_count, cell_count, extra_count;
  uint32_t off_body, body_bytes, hsum;     /* hsum: byte sum of the header, part of each body check */
  uint8_t mounted, has_line, kind, end_first;
  uint32_t a, b, len, end, end_dm, cur_next, npts;
  int32_t p_lat, p_lon;
};

/* 128 bytes on the 32-bit device; host pointers are 8 bytes wide, so the host limit is larger. */
#define WB_ENGINE_MAX (128u + 2u * (sizeof(void *) - 4u))
_Static_assert(sizeof(struct wb_engine) <= WB_ENGINE_MAX, "wb_engine is larger than 128 bytes on the device");

/* The line state before a tick: the change test needs it after the scan has started. */
typedef struct { uint8_t has; uint32_t kind, a, b; } wb_prev;

/* The best piece of a scan, with its squared distance and its position on the piece (0..256). */
typedef struct { uint32_t X, Y, d2, t; int have; wb_cand cand;
#ifdef WB_TIE
  uint32_t d, ride;
#endif
#ifdef WB_BONUS
  uint32_t keep;
#endif
} wb_pick;

uint32_t wb_u32(const uint8_t *p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

/* Reads n bytes at offset off. Refuses any range outside the file. */
static int rd(const wb_engine *e, uint32_t off, uint8_t *dst, uint32_t n) {
  if (off > e->file_bytes || n > e->file_bytes - off) return 0;
  return e->reader(e->ctx, off, dst, n) != 0;
}

/* floor(v * s / 65536) for the unit scales. */
static uint32_t wb_scale(uint32_t v, uint32_t s) {
  return (uint32_t)(((uint64_t)v * s) >> 16);
}

void wb_grid_get(const wb_engine *e, wb_grid *g) {
  g->lat0_e7 = e->lat0_e7;
  g->lon0_e7 = e->lon0_e7;
  g->lat_u = e->lat_u;
  g->lon_u = e->lon_u;
  g->lat_e = e->lat_e;
  g->lon_e = e->lon_e;
}

int wb_units(const wb_grid *g, int32_t lat_e7, int32_t lon_e7, uint32_t *x, uint32_t *y) {
  uint32_t dlat, dlon, X, Y;
  if (lat_e7 < g->lat0_e7 || lon_e7 < g->lon0_e7) return 0;
  dlat = (uint32_t)lat_e7 - (uint32_t)g->lat0_e7;
  dlon = (uint32_t)lon_e7 - (uint32_t)g->lon0_e7;
  Y = wb_scale(dlat, g->lat_u);
  X = wb_scale(dlon, g->lon_u);
  if (X >= 0x1000000u || Y >= 0x1000000u) return 0;
  *x = X;
  *y = Y;
  return 1;
}

void wb_point(const wb_grid *g, uint32_t x, uint32_t y, int32_t point_e7[2]) {
  point_e7[0] = (int32_t)((uint32_t)g->lat0_e7 + wb_scale(y, g->lat_e));
  point_e7[1] = (int32_t)((uint32_t)g->lon0_e7 + wb_scale(x, g->lon_e));
}

/* One format 4 node: X and Y in 1/16 m units, the next node handle (WB_NIL: a route node), the ride distance in dm
 * and the grey flag of the piece to next. */
typedef struct { uint32_t x, y, next, dist, grey; } wb_node;

/* Directory index of the cell key, or WB_NIL when no cell has it. 0 on a read failure. */
static int wb_find(const wb_engine *e, uint32_t key, uint32_t *ci) {
  uint8_t r[4];
  uint32_t lo = 0u, hi = e->cell_count;
  *ci = WB_NIL;
  while (lo < hi) {
    uint32_t mid = lo + (hi - lo) / 2u, k;
    if (!rd(e, WB_HEADER_BYTES + mid * WB_DIR_BYTES, r, 4u)) return 0;
    k = wb_u32(r);
    if (k == key) { *ci = mid; break; }
    if (k < key) lo = mid + 1u;
    else hi = mid;
  }
  return 1;
}

/* local and neighbour of a body reference (local * 9 + neighbour) as entry flags; 0 when the local index is too large. */
static uint32_t wb_ref(uint32_t r) {
  uint32_t l = r / 9u;
  return l < WB_ENTRIES ? WB_HAS | ((r - 9u * l) << 10) | l : 0u;
}

/* The decoded cell of directory index ci (ci < cell_count). From the work slots, else read and decoded into the least
 * recently used slot other than keep. 0 on a read failure or a bad body: the size, the check byte (body, key and header),
 * a value out of range,
 * a cut body or bytes after the last entry. */
static wb_slot *wb_cell(const wb_engine *e, uint32_t ci, const wb_slot *keep) {
  struct wb_work *w = e->w;
  wb_slot *s = 0;
  const uint8_t *p, *q;
  uint8_t r[16];
  uint32_t i, key, len, sum, n, ne, x = 0u, y = 0u, d = 0u, v[3];
  for (i = 0u; i < WB_SLOTS; i++) {
    wb_slot *t = &w->s[i];
    if (t->ci == ci) { t->used = ++w->tick; return t; }
    if (t != keep && (!s || t->used < s->used)) s = t;
  }
  s->ci = WB_NIL;
  if (!rd(e, WB_HEADER_BYTES + ci * WB_DIR_BYTES, r, 16u)) return 0;
  key = wb_u32(r);
  len = wb_u32(r + 12) - wb_u32(r + 4);
  if (wb_u32(r + 12) > e->body_bytes || len - 1u >= WB_BODY_MAX) return 0;     /* also an end before the start */
  if (!rd(e, e->off_body + wb_u32(r + 4), w->raw, len)) return 0;
  sum = key + (key >> 16) + e->hsum;
  for (i = 0u; i < len; i++) sum += w->raw[i];
  if (sum & 0xFFu) return 0;
  p = w->raw;
  q = p + len - 1u;
  if (!gl_var(&p, q, &n) || !gl_var(&p, q, &s->g0) || n > WB_ENTRIES || s->g0 > e->node_count || n > e->node_count - s->g0) return 0;
  for (i = 0u; i < n; i++) {
    uint16_t *o = s->v[i];
    if (!gl_var(&p, q, &v[0]) || !gl_var(&p, q, &v[1]) || !gl_var(&p, q, &v[2])) return 0;
    x += (uint32_t)gl_unzig(v[0]);
    y += (uint32_t)gl_unzig(v[1]);
    d += (uint32_t)gl_unzig(v[2] >> 3);
    if (x >= 2048u || y >= 2048u || d > 0xFFFFu || (v[2] & 3u) == 3u) return 0;
    o[0] = (uint16_t)x; o[1] = (uint16_t)y; o[2] = (uint16_t)d;
    o[3] = (uint16_t)((v[2] & 4u) << 12);
    if ((v[2] & 3u) == 1u) o[3] |= (uint16_t)(WB_HAS | (4u << 10) | (i + 1u));   /* the following node (wb_node_of checks it) */
    if ((v[2] & 3u) == 2u) {
      if (!gl_var(&p, q, &v[0]) || !(v[0] = wb_ref(v[0]))) return 0;
      o[3] |= (uint16_t)v[0];
    }
  }
  if (!gl_var(&p, q, &ne) || ne > WB_ENTRIES - n) return 0;
  s->x0 = 0u;
  if (ne && (!gl_var(&p, q, &s->x0) || s->x0 > e->extra_count || ne > e->extra_count - s->x0)) return 0;
  for (i = n; i < n + ne; i++) {
    uint16_t *o = s->v[i];
    if (!gl_var(&p, q, &v[0]) || !gl_var(&p, q, &v[1]) || !gl_var(&p, q, &v[2])) return 0;
    if ((v[0] >> 3) >= n || v[2] > 0xFFFFu || !(v[1] = wb_ref(v[1]))) return 0;
    o[0] = (uint16_t)(v[0] >> 3); o[1] = (uint16_t)v[2]; o[2] = (uint16_t)(v[0] & 7u); o[3] = (uint16_t)v[1];
  }
  if (p != q) return 0;
  s->n = n;
  s->ne = ne;
  s->cx = (key & 0xFFFFu) << WB_SHIFT;
  s->cy = (key >> 16) << WB_SHIFT;
  s->ci = ci;
  s->used = ++w->tick;
  return s;
}

/* The handle of the node that entry flags f of cell s name. 0 on a read failure or a missing cell or node. */
static int wb_target(const wb_engine *e, const wb_slot *s, uint32_t f, uint32_t *h) {
  uint32_t nb = (f >> 10) & 15u, ci = s->ci;
  if (nb != 4u) {
    uint32_t key = (((s->cy >> WB_SHIFT) + nb / 3u - 1u) << 16) | (((s->cx >> WB_SHIFT) + nb % 3u - 1u) & 0xFFFFu);
    if (!wb_find(e, key, &ci) || ci == WB_NIL) return 0;
  }
  *h = (ci << 10) | (f & WB_LOCAL);
  return 1;
}

/* Node l of cell s. next: also the handle of its next node (one more lookup in a neighbour cell). */
static int wb_node_of(const wb_engine *e, const wb_slot *s, uint32_t l, wb_node *o, int next) {
  const uint16_t *v = s->v[l];
  if (l >= s->n) return 0;
  o->x = s->cx + 2u * v[0];
  o->y = s->cy + 2u * v[1];
  o->dist = 20u * v[2];
  o->grey = (v[3] >> 14) & 1u;
  o->next = WB_NIL;
  return !next || !(v[3] & WB_HAS) || wb_target(e, s, v[3], &o->next);
}

/* The node of handle h; keep: a slot that must stay (the cell of a running scan). */
static int load_node(const wb_engine *e, uint32_t h, wb_node *o, const wb_slot *keep, int next) {
  const wb_slot *s;
  if ((h >> 10) >= e->cell_count || !(s = wb_cell(e, h >> 10, keep))) return 0;
  return wb_node_of(e, s, h & WB_LOCAL, o, next);
}

/* 1 when a coordinate v lies outside the box [lo, hi] by more than the near limit: no point of a piece that
 * starts at v can then be 15 m or less from the box. A piece is at most 1,700 units long on each axis. For
 * lo = hi = c this is the old test "far" of the rider at c. Requires lo <= hi. */
static int wb_out(uint32_t v, uint32_t lo, uint32_t hi) {
  return v - lo + WB_NEAR > (hi - lo) + 2u * WB_NEAR;
}

/* Returns 1 and sets *d2 (units squared) and *t (0..256 from A to B), or 0 to skip the piece. */
static int wb_measure(int32_t ax, int32_t ay, int32_t bx, int32_t by, uint32_t *d2, uint32_t *t) {
  int32_t dx, dy, dot, cx, cy;
  uint32_t l2, q;
  if (ax < -4095 || ax > 4095 || ay < -4095 || ay > 4095) return 0;
  dx = bx - ax;
  dy = by - ay;
  if (dx < -1700 || dx > 1700 || dy < -1700 || dy > 1700) return 0;
  l2 = (uint32_t)(dx * dx + dy * dy);
  if (!l2) return 0;
  dot = -(ax * dx + ay * dy);
  q = dot <= 0 ? 0u : (uint32_t)dot >= l2 ? 256u : (uint32_t)dot * 256u / l2;
  cx = ax + dx * (int32_t)q / 256;
  cy = ay + dy * (int32_t)q / 256;
  *d2 = (uint32_t)(cx * cx + cy * cy);
  *t = q;
  return 1;
}

size_t wb_size(void) {
  return sizeof(struct wb_engine);
}

int wb_mount(wb_engine *e, wb_reader r, void *ctx, uint32_t file_bytes, const uint8_t route_id[16], void *work) {
  uint8_t h[WB_HEADER_BYTES];
  uint32_t i, cell_count;
  e->mounted = 0;
  e->has_line = 0;
  e->reader = r;
  e->ctx = ctx;
  e->file_bytes = file_bytes;
  e->w = (struct wb_work *)work;
  if (!r || !work || file_bytes < WB_HEADER_BYTES) return 0;
  if (!rd(e, 0u, h, WB_HEADER_BYTES)) return 0;
  if (wb_u32(h) != (((uint32_t)'B' << 24) | ((uint32_t)'W' << 16) | ('C' << 8) | 'C') || wb_u32(h + 4) != 4u) return 0;   /* "CCWB", version 4, flags 0 */
  e->hsum = 0u;
  for (i = 0; i < WB_HEADER_BYTES; i++) e->hsum += h[i];
  for (i = 0; i < 16u; i++) if (h[8 + i] != route_id[i]) return 0;
  for (i = 32u; i < 48u; i += 4u) if (!wb_u32(h + i)) return 0;      /* the four scales */
  cell_count = wb_u32(h + 48);
  e->node_count = wb_u32(h + 52);
  e->extra_count = wb_u32(h + 56);
  e->body_bytes = wb_u32(h + 60);
  /* Ids (wb_cand.id) keep the index in bits 0-22: bit 23 is the extra flag. */
  if (e->node_count >= WB_EXTRA_FLAG || e->extra_count >= WB_EXTRA_FLAG || cell_count > e->node_count || cell_count >= (1u << 22)) return 0;
  e->off_body = WB_HEADER_BYTES + (cell_count + 1u) * WB_DIR_BYTES;
  if (e->body_bytes > file_bytes || e->off_body + e->body_bytes != file_bytes) return 0;   /* counts < 2^22: no overflow */
  /* The sentinel record must follow the last cell: key 0xFFFFFFFF and the body bytes. */
  if (!rd(e, e->off_body - WB_DIR_BYTES, h + 48, WB_DIR_BYTES)) return 0;   /* over the counts: they are kept */
  if (wb_u32(h + 48) != 0xFFFFFFFFu || wb_u32(h + 52) != e->body_bytes) return 0;
  e->lat0_e7 = (int32_t)wb_u32(h + 24);
  e->lon0_e7 = (int32_t)wb_u32(h + 28);
  e->lat_u = wb_u32(h + 32);
  e->lon_u = wb_u32(h + 36);
  e->lat_e = wb_u32(h + 40);
  e->lon_e = wb_u32(h + 44);
  e->cell_count = cell_count;
  for (i = 0; i < WB_SLOTS; i++) e->w->s[i].ci = WB_NIL;            /* the work holds no cell of this file */
  e->w->tick = 0u;
  e->mounted = 1;
  return 1;
}


void wb_unmount(wb_engine *e) {
  e->mounted = 0;
  e->has_line = 0;
}

/* The cell rectangle of one scan (256 m cells). Rows cy0..cy1 in order; in each row the cells cx0..cx1 in order; in each
 * cell the tree pieces (nodes in body order), then the extra pieces. Pieces whose start node is outside the box are not
 * visited. */
int wb_scan(wb_engine *e, uint32_t cx0, uint32_t cy0, uint32_t cx1, uint32_t cy1,
            uint32_t x0, uint32_t y0, uint32_t x1, uint32_t y1, wb_visit visit, void *ctx) {
  uint32_t cx, cy;
#ifndef WB_TICK_ONLY   /* the device build has one caller, wb_tick: at most 2 x 2 cells and the box of one point; the
                          limit of 7 cells across is the version 3 interface */
  if (cx1 < cx0 || cy1 < cy0 || cx1 - cx0 > 6u) return 0;
  if (x1 < x0 || y1 < y0) return 0;
#endif
  for (cy = cy0; cy <= cy1; cy++) {
    for (cx = cx0; cx <= cx1; cx++) {
      const wb_slot *s;
      uint32_t ci, i;
      if (!wb_find(e, (cy << 16) | cx, &ci)) return 0;
      if (ci == WB_NIL) continue;
      if (!(s = wb_cell(e, ci, 0))) return 0;
      for (i = 0u; i < s->n + s->ne; i++) {
        const uint16_t *q = s->v[i];
        wb_node u, v;
        wb_cand cc;
        uint32_t ext = i >= s->n;
        if (ext && !(q[2] & 6u)) continue;                           /* an extra piece with no way to the route */
        if (!wb_node_of(e, s, ext ? q[0] : i, &u, 0)) return 0;
        if (wb_out(u.x, x0, x1) || wb_out(u.y, y0, y1)) continue;
        if (!ext && !(q[3] & WB_HAS)) continue;                       /* a route node */
        if (!wb_target(e, s, q[3], &cc.b) || !load_node(e, cc.b, &v, s, 0)) return 0;
        cc.a = (s->ci << 10) | (ext ? q[0] : i);
        cc.da = u.dist;
        cc.db = v.dist;
        cc.vn = 0u;
        cc.xa = u.x; cc.ya = u.y; cc.xb = v.x; cc.yb = v.y;
        if (ext) {
          cc.id = WB_EXTRA_FLAG | (s->x0 + i - s->n);
          cc.len = q[1];
          cc.bits = ((q[2] >> 1) & 3u) | ((q[2] & 1u) ? WB_GREY_BITS : 0u);
        } else {
          if (u.dist < v.dist) continue;
          cc.id = s->g0 + i;
          cc.len = u.dist - v.dist;
          cc.bits = u.grey ? WB_GREY_BITS : 0u;
        }
        if (!visit(ctx, &cc)) return 1;
      }
    }
  }
  return 1;
}

/* Field by field: a struct assignment would call memcpy, and the unit has no C library. */
static void cand_set(wb_cand *d, const wb_cand *s) {
  d->id = s->id; d->a = s->a; d->b = s->b; d->da = s->da; d->db = s->db; d->len = s->len;
  d->bits = s->bits; d->vn = s->vn; d->xa = s->xa; d->ya = s->ya; d->xb = s->xb; d->yb = s->yb;
}

#ifdef WB_TIE
/* WB_TIE (25 Nov study; on in the device build): among the pieces within WB_TIE_UNITS of the nearest one, take the piece with
 * the shortest ride to the route. At a node shared by two pieces, or where two streets cross with no shared node, the
 * rider is within a few decimetres of both; stock then picks by rounding, and the ride distance can change by 300 to
 * 750 m between two frames. One pass in scan order, no state between frames. */
#define WB_TIE_UNITS 32u            /* 2 m */
#ifdef WB_BONUS
/* WB_BONUS (25 Nov second pass; on in the device build): the last frame's piece (wb_input.keep) stays a candidate up to
 * 20 m, and every other piece counts 5 m farther. Then the tie rule as above. Host replay: it passes the correct-move
 * test (real turns, parallel streets) and cuts the distance jumps toward the route from 812 to 105 (3 m noise). */
#define WB_BONUS_UNITS 80u          /* 5 m */
#define WB_KEEP_D2 102400u          /* 20 m = 320 units; 320 * 320 */
#endif
static uint32_t wb_isqrt(uint32_t v) {
  uint32_t r = 0u, b = 1u << 30;
  while (b > v) b >>= 2;
  while (b) {
    if (v >= r + b) { v -= r + b; r = (r >> 1) + b; } else r >>= 1;
    b >>= 2;
  }
  return r;
}
/* The ride distance (0.1 m) that wb_commit gives for this piece and position t. */
static uint32_t wb_ride(const wb_cand *c, uint32_t t) {
  uint32_t ca = 0xFFFFFFFFu, cb = 0xFFFFFFFFu;
  if (!(c->id & WB_EXTRA_FLAG)) return c->db + c->len * (256u - t) / 256u;
  if (c->bits & 1u) ca = c->len * t / 256u + c->da;
  if (c->bits & 2u) cb = c->len * (256u - t) / 256u + c->db;
  return ca < cb ? ca : cb;
}
#endif

static int pick_visit(void *vp, const wb_cand *c) {
  wb_pick *p = (wb_pick *)vp;
  uint32_t d2, t;
  if (!wb_measure((int32_t)c->xa - (int32_t)p->X, (int32_t)c->ya - (int32_t)p->Y,
                  (int32_t)c->xb - (int32_t)p->X, (int32_t)c->yb - (int32_t)p->Y, &d2, &t)) return 1;
#ifdef WB_TIE
#ifdef WB_BONUS
  uint32_t same = (c->id & 0x00FFFFFFu) + 1u == p->keep;
  if (d2 <= (same ? WB_KEEP_D2 : WB_D2_LIMIT)) {
    uint32_t d = wb_isqrt(d2) + (same ? 0u : WB_BONUS_UNITS), r = wb_ride(c, t);
#else
  if (d2 <= WB_D2_LIMIT) {
    uint32_t d = wb_isqrt(d2), r = wb_ride(c, t);
#endif
    if (!p->have || d + WB_TIE_UNITS < p->d || (d <= p->d + WB_TIE_UNITS && r < p->ride)) {
      cand_set(&p->cand, c);
      p->d2 = d2;
      p->t = t;
      p->d = d;
      p->ride = r;
      p->have = 1;
    }
  }
  return 1;
#endif
  if (!p->have || d2 < p->d2) {
    cand_set(&p->cand, c);
    p->d2 = d2;
    p->t = t;
    p->have = 1;
  }
  return 1;
}

static void prev_take(wb_engine *e, wb_prev *p) {
  p->has = e->has_line;
  p->kind = e->kind;
  p->a = e->a;
  p->b = e->b;
  e->has_line = 0;
  e->npts = WB_NIL;
}

static void out_reset(wb_output *out) {
  out->state = WB_NONE;
  out->reason = WB_OK;
  out->distance_dm = 0;
  out->forward = 0;
  out->changed = 0;
  out->piece = WB_NIL;
}

/* The end choice, the change test and the output of a chosen piece (the end of wb_tick). */
static void wb_commit(wb_engine *e, const wb_cand *c, uint32_t t, const wb_prev *pr, wb_output *out) {
  uint32_t kind = (c->id & WB_EXTRA_FLAG) ? 2u : 1u, end = WB_NIL, end_first = 0u, end_dist = 0u, way, dist_dm;
#ifdef WB_TICK_ONLY   /* the device mounts a fresh engine for each frame: there is no line before, so always a change */
  int changed = 1;
  (void)pr;
#else
  int changed = !pr->has || kind != pr->kind || c->a != pr->a || c->b != pr->b;
#endif
  int32_t p[2];
  wb_grid g;
  if (changed) {
    if (kind == 1u) {
      end = c->b;
      end_dist = c->db;
    } else {
      uint32_t cost_a = 0xFFFFFFFFu, cost_b = 0xFFFFFFFFu, use_a = 0u;
      if (c->bits & 1u) cost_a = c->len * t / 256u + c->da;
      if (c->bits & 2u) cost_b = c->len * (256u - t) / 256u + c->db;
      if (c->bits & 1u) use_a = (!(c->bits & 2u) || cost_a <= cost_b) ? 1u : 0u;
      end_first = use_a;
      end = use_a ? c->a : c->b;
      end_dist = use_a ? c->da : c->db;
    }
    e->kind = (uint8_t)kind;
    e->a = c->a;
    e->b = c->b;
    e->len = c->len;
    e->end = end;
    e->end_first = (uint8_t)end_first;
    e->end_dm = end_dist;
  }
  out->changed = changed ? 1u : 0u;
  out->forward = 0u;
  way = e->end_first ? c->len * t / 256u : c->len * (256u - t) / 256u;
  dist_dm = way + e->end_dm;
  {
    int32_t dxp = (int32_t)c->xb - (int32_t)c->xa, dyp = (int32_t)c->yb - (int32_t)c->ya;
    int32_t px = (int32_t)c->xa + dxp * (int32_t)t / 256, py = (int32_t)c->ya + dyp * (int32_t)t / 256;
    wb_grid_get(e, &g);
    wb_point(&g, (uint32_t)px, (uint32_t)py, p);
    e->p_lat = p[0];
    e->p_lon = p[1];
  }
  e->has_line = 1;
  out->state = WB_LINE;
  out->reason = WB_OK;
  out->distance_dm = dist_dm;
  out->piece = c->id & 0x00FFFFFFu;
}

void wb_tick(wb_engine *e, const wb_input *in, wb_output *out) {
  wb_grid g;
  wb_pick pk;
  wb_prev pr;
  uint32_t X, Y, cx, cy;
  out_reset(out);
  prev_take(e, &pr);
  pk.have = 0;
#ifdef WB_BONUS
  pk.keep = in->keep;
#endif
#ifndef WB_TICK_ONLY   /* the device adapter ticks only after a good mount, with both flags set (wb_device.c:198-201) */
  if (!e->mounted) { out->reason = WB_NO_FILE; return; }
  if (!(in->flags & WB_GPS_VALID)) { out->reason = WB_GPS; return; }
  if (!(in->flags & WB_OFF_ROUTE)) { out->reason = WB_ON_ROUTE; return; }
#endif
  wb_grid_get(e, &g);
  if (!wb_units(&g, in->lat_e7, in->lon_e7, &X, &Y)) { out->reason = WB_NO_STREET; return; }
  cx = X > WB_NEAR ? (X - WB_NEAR) >> WB_SHIFT : 0u;
  cy = Y > WB_NEAR ? (Y - WB_NEAR) >> WB_SHIFT : 0u;
  pk.X = X;
  pk.Y = Y;
  /* The 1 to 4 cells within the near limit of the rider (format 4: 256 m cells), with the box of the rider point. */
  if (!wb_scan(e, cx, cy, (X + WB_NEAR) >> WB_SHIFT, (Y + WB_NEAR) >> WB_SHIFT, X, Y, X, Y, pick_visit, &pk)) {
    out->reason = WB_READ;
    return;
  }
#ifdef WB_BONUS
  if (!pk.have) { out->reason = WB_NO_STREET; return; }   /* the pick admits only pieces in their limit */
#else
  if (!pk.have || pk.d2 > WB_D2_LIMIT) { out->reason = WB_NO_STREET; return; }
#endif
  wb_commit(e, &pk.cand, pk.t, &pr, out);
}

void wb_line_info(const wb_engine *e, uint32_t info[3]) {
  info[0] = e->end_dm;
  info[1] = e->len;
  info[2] = e->end_first;
}

int wb_read_point(wb_engine *e, uint32_t index, int32_t point_e7[2]) {
  uint32_t n;
  wb_node o;
  wb_grid grid;
  if (!e->has_line || index >= WB_MAX_POINTS) return 0;
  if (index == 0u) {
    if (e->npts != WB_NIL) return 0;
    point_e7[0] = e->p_lat;
    point_e7[1] = e->p_lon;
    e->npts = 0u;
    return 1;
  }
  if (index == 1u) {
    if (e->npts != 0u) return 0;
    n = e->end;
  } else {
    if (e->npts != index - 1u || e->cur_next == WB_NIL) return 0;
    n = e->cur_next;
  }
  if (!load_node(e, n, &o, 0, 1)) { e->has_line = 0; return 0; }
  e->cur_next = o.next;
  wb_grid_get(e, &grid);
  wb_point(&grid, o.x, o.y, point_e7);
  e->npts = index;
  return 1;
}
