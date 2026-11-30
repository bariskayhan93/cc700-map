/* Cell layer reader (cc27 grey layer; since 23 Nov the far map, firmware/wayback/wb_far.c): the screen cells and the
 * cell bodies of a layer of 256 m cells. Integer code only, no float, no static memory. One heap buffer of GL_BUF bytes
 * for each frame, after the header of the layer (head bytes): the directory (at most 256 keys), the cell records of one
 * row (72 x 8 B), one cell body (at most 2,048 B). Reads of one frame: rows + cells with a body. 30 Nov: the grey
 * section (type 2) and its reader gl_open and gl_lines are retired; wb_far.c opens its own header. */
#pragma once
#include <stdint.h>
#include "wayback.h"

#define GL_BUF 4096u
#define GL_CELLS 24u                 /* cells of one screen: 24 cover the level 15 screen at every heading (was 20 for 2.5 m per px) */
#define GL_POINTS 32u                /* points of one line */

/* head: header bytes before the directory (grey 28, far map 48, 23 Nov); the buffer parts follow it: records at
 * head + 1024, one body at head + 1600, line points at head + 3648. */
typedef struct { wb_reader rd; void *ctx; uint32_t at, size, n, body, pix_cap, pt_cap, stride, m, head; uint8_t *buf; } gl_layer;

/* The cell keys ((cy << 16) | cx) under the heading-up screen of a rider at (x, y) units: 600 m wide, 520 m ahead and
 * 100 m behind, turned to course_deg (clockwise from north). Nearest cell centre first, at most 20. js/screen_proof.js
 * greyCells gives the same keys. */
uint32_t gl_cells(uint32_t x, uint32_t y, uint32_t course_deg, uint32_t cells[GL_CELLS]);

/* The table and body reads with an own body parser (far map). body: the cell body at p (len bytes) in the
 * buffer; returns 0 = next cell, 1 = stop (all done), -1 = a bad body. 1 = all cells or stopped; 0 = a read error. */
typedef int (*gl_body_fn)(void *ctx, uint32_t key, const uint8_t *p, uint32_t len);
int gl_bodies(gl_layer *l, const uint32_t *cells, uint32_t n, gl_body_fn body, void *ctx);
/* One varint of [*p, end): 0 = past the end or above 32 bits. */
int gl_var(const uint8_t **p, const uint8_t *end, uint32_t *v);
int32_t gl_unzig(uint32_t z);
