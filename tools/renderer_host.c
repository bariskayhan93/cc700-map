/* Actual map.c dispatch, fill and label-placement probe; stock projection,
 * line rasterization, and glyph drawing remain explicit host fixtures. */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include "fw.h"
#ifndef BLK_FLAGS_MAGIC                 /* the v21 fw.h (6bacafc) has no block flags */
#define BLK_FLAGS_MAGIC 0x7F434346
#endif
#ifndef F_SIZE_SHIFT                    /* fw.h before 2 Dec: no text size */
#define F_SIZE_SHIFT 7
#endif

void cc_iter(proj_cb_t);
void cc_line(const pt_t *, uint32_t, int32_t, int32_t);
line_dsc_t host_dsc;
void *host_canvas = (void *)1;
uint16_t *host_buf, host_w = 240, host_h = 256;
uint32_t host_cnt, host_selection_checks;
ent_t *host_ents;
static unsigned locks, unlocks, held, callbacks, draws, allocations, fail_alloc, projected_points;
static unsigned live_bytes, peak_bytes;
static unsigned failed_projection, labels, label_mode, probe_far, icons, label_size;
void host_icon(void) { icons++; }
int host_proj_zoom = 15, host_proj_rot = 1; float host_map_head = 30.0f;
static pt_t input_anchors[256];
static unsigned input_order[512];   /* labels_json: the entry of each projection, in the order of draw_names */
static int32_t input_names[256][64];
static unsigned input_kinds[256];   /* labels_json: style bits 12-14 of each name (the kind, 0 = street), 16-17 (symbol) */
static unsigned accepted[24];
static int accepted_boxes[24][4];
static unsigned long long label_trace = 1469598103934665603ULL;   /* placed labels: x, y and the entry */
static uint64_t trace=1469598103934665603ULL, visible_trace=1469598103934665603ULL;
static unsigned visible_draws, first_frame_callbacks;
static uint32_t clock_now, clock_step;
static char map_text[16];   /* cc27: the map time text of cc_iter at (6, 24) */
uint32_t host_clock(void) {clock_now+=clock_step;return clock_now;}   /* microseconds; the step is set by the case */
#define NAME_FONT ((void *)3)       /* NAME_FONT of map.c in HOST builds (fw.h: FW_FONT_NUM is 1, FW_FONT_UNIT is 2) */
void *host_label_font = (void *)7;   /* the label font outside the names (any value but NAME_FONT) */
static unsigned font_errors;         /* names drawn while another font was set */
static uint16_t name_cols[24];       /* the colour of each drawn name: the kind of its entry decides */
/* Widths in px of the stock name fonts 12, 14 and 16 px (text size 0, 1, 2), ASCII 32..126, one hex digit each. The base
 * image holds them (glyph records of fonts 0x3c2fb97c, 0x3c308410, 0x3c29188c); map.c reads them on the unit.
 * tools/font_widths.py checks these tables and those of js/map_labels.js against the image. */
static const char *const name_adv[3] = {
  "23566973445634346666666666336665A67676677367687878766769666343666665663663363966664546585554346",
  "34677B94446744457777777777447776C788877894787A998987797B777444777786874773374B878856577A6764347",
  "35788DA4557845458888888888448887E999A88AA4898CAB9B999A8D889555889897985894484D999967698C7875458"};
static unsigned name_size(void *font) { return font == (void *)4 ? 1u : font == (void *)2 ? 2u : 0u; }   /* map.c NAME_FONT_OF */
unsigned host_name_adv(void *font, unsigned c) {
  if (c - 32u >= 95u) return 6;                 /* as map.c: any other character counts 6 px */
  char h = name_adv[name_size(font)][c - 32u];
  return h <= '9' ? (unsigned)(h - '0') : (unsigned)(h - 'A' + 10);
}
static unsigned name_w(void *font, const char *t, unsigned max) {   /* the width rule of text() in map.c */
  unsigned nb = 0, w = 4;
  while (nb < max && t[nb]) { unsigned c = (unsigned char)t[nb]; if ((c & 0xc0) != 0x80) w += host_name_adv(font, c); nb++; }
  return w;
}
void host_text(int x,int y,const char *t,uint16_t col) {
  if(x==6 && y==24) {snprintf(map_text,sizeof map_text,"%s",t);return;}
  unsigned slot=labels%24, k=host_cnt;
  for(unsigned i=0;i<host_cnt;i++) if((const char *)host_ents[i].pts==t) {k=i;break;}
  accepted[slot]=k;
  label_trace=(label_trace^(unsigned)x)*1099511628211ULL; label_trace=(label_trace^(unsigned)y)*1099511628211ULL;
  label_trace=(label_trace^k)*1099511628211ULL;
  accepted_boxes[slot][0]=x-3;accepted_boxes[slot][1]=y-3;
  accepted_boxes[slot][2]=x+(int)name_w(host_label_font, t, k<host_cnt ? host_ents[k].cnt*8 : (unsigned)strlen(t)+1u)+3;
  accepted_boxes[slot][3]=y+14+2*(int)name_size(host_label_font)+3;
  name_cols[slot]=col;
  font_errors += name_size(host_label_font) != label_size || (label_size == 0 && host_label_font != NAME_FONT);   /* every name in the font of its size */
  labels++;
}
static void hash(unsigned v) {trace=(trace^v)*1099511628211ULL;}
/* cc27 cases: entry i has lat = 1000 * (i + 1) semicircles, so the projection knows the entry of each pass. */
static unsigned entry_mode, seen_ops[64][40], seen_n[64], fills_seen;
static int32_t shape[] = {-4000,-4000, -4000,4000, 4000,4000, 4000,-4000};
static int32_t long_shape[120];

static void require(int ok, const char *why) {
  if (!ok) {fprintf(stderr, "%s\n", why); exit(3);}
}
uint16_t host_color_hex(uint32_t c) {
  return ((c >> 8) & 0xf800) | ((c >> 5) & 0x7e0) | ((c >> 3) & 0x1f);
}
void host_nop(void) {
  if (held) {unlocks++; held = 0;} else {locks++; held = 1;}
}
void *host_malloc(uint32_t n, uint32_t caps) {
  require(held && caps == CAPS_PSRAM && !live_bytes, "allocation contract");
  allocations++;
  if (fail_alloc) return 0;
  void *p = malloc(n);
  require(p != 0, "host out of memory");
  live_bytes = n;
  if (n > peak_bytes) peak_bytes = n;
  return p;
}
void host_free(void *p) {require(held && live_bytes, "free contract"); free(p); live_bytes = 0;}
void host_draw_line(void *canvas, const pt_t *p, uint32_t n, const line_dsc_t *d) {
  require(held && canvas == host_canvas && p && d, "draw contract");
  /* Rasterizer is a stub. Actual polygon fills write the canvas in map.c. */
  draws++;
  hash(d->color);hash((uint16_t)d->width);hash(d->opa);hash(d->flags);hash(n);
  for(unsigned i=0;i<n;i++){hash((uint16_t)p[i].x);hash((uint16_t)p[i].y);}
  for (unsigned i=0; i<n; i++) require(p[i].x>=-4000 && p[i].x<=4000, "unclean projection");
  /* A call that can paint: its box meets the canvas widened by half the line width plus a round cap. */
  int x0=p[0].x,x1=x0,y0=p[0].y,y1=y0,m=d->width/2+2;
  for(unsigned i=1;i<n;i++){if(p[i].x<x0)x0=p[i].x;if(p[i].x>x1)x1=p[i].x;if(p[i].y<y0)y0=p[i].y;if(p[i].y>y1)y1=p[i].y;}
  if(x1>=-m && y1>=-m && x0<host_w+m && y0<host_h+m) {
    visible_draws++;
    uint64_t t=visible_trace;
    #define VH(v) (t=(t^(v))*1099511628211ULL)
    VH(d->color);VH((uint16_t)d->width);VH(d->opa);VH(d->flags);VH(n);
    for(unsigned i=0;i<n;i++){VH((uint16_t)p[i].x);VH((uint16_t)p[i].y);}
    visible_trace=t;
  }
}
static void project(const float *ll, uint32_t n) {
  require(held && ll && n <= 61, "projection contract");
  pt_t projected[61];
  for (unsigned i=0; i<n; i++) {
    projected[i].x = (int16_t)(120 + ll[2*i+1] * 100000);
    projected[i].y = (int16_t)(128 - ll[2*i] * 100000);
  }
  if(label_mode && n==1) {
    unsigned i=callbacks%20;
    projected[0]=(pt_t){120,128};
    if(label_mode==2) projected[0]=(pt_t){25+50*(i%4),25+30*(i/4)};
    if(label_mode==3) projected[0]=(pt_t){0,128};
    if(label_mode==4) projected[0]=(pt_t){30,200};
    if(label_mode==5) projected[0]=(pt_t){120+17*(i%2),128};
    if(label_mode==6) projected[0]=input_anchors[input_order[callbacks%512u]];   /* draw_names: the symbols, then the names */
  }
  if (failed_projection && n>1) projected[1].x=5000;
  if (probe_far && n==1) projected[0].x=5000;                 /* the stock probe of the own projection fails */
  if (entry_mode) {
    float fi=ll[0]/(180.0f/2147483648.0f)/1000.0f+0.5f; unsigned op=(uint16_t)host_dsc.dash_width&0xff, i=fi>=1.0f && fi<1e6f?(unsigned)fi-1:999u;   /* probes: other points */
    if (op==1) fills_seen++;
    if (i<64 && seen_n[i]<40) seen_ops[i][seen_n[i]++]=op;
  }
  hash((uint16_t)host_dsc.dash_width);hash(n);
  for(unsigned j=0;j<2*n;j++){uint32_t bits;memcpy(&bits,ll+j,4);hash(bits);}
  callbacks++;
  projected_points+=n;
  cc_line(projected, n, 8, 2);
}
int main(int argc, char **argv) {
  require(argc == 2, "case required");
  const char *which = argv[1];
  if(!strcmp(which,"fill_json")) {
    unsigned n,w,h;require(scanf("%u%u%u",&n,&w,&h)==3 && n<=128 && w>0 && w<=240 && h>0 && h<=256,"fill input");
    pt_t points[128];
    for(unsigned i=0;i<n;i++){int x,y;require(scanf("%d%d",&x,&y)==2 && x>=-4000 && x<=4000 && y>=-4000 && y<=4000,"point input");points[i]=(pt_t){x,y};}
    host_w=w;host_h=h;host_buf=calloc(w*h,sizeof(uint16_t));require(host_buf!=0,"canvas");
    host_nop();host_dsc.dash_width=0x8002;cc_line(points,n,0,0);host_nop();
    printf("{\"mask\":\"");
    for(unsigned i=0;i<w*h;i++) putchar(host_buf[i]?'1':'0');
    printf("\"}\n");free(host_buf);return 0;
  }
  if(!strcmp(which,"dash_pieces")) {   /* every dash op (LVGL path: one draw call per piece) on fixed random polylines */
    const uint16_t ops[] = { 0x800b, 0x800c, 0x8012, 0x8020, 0x8005 | 0x0200 };   /* path, rail, track, A5, tunnel edge */
    uint32_t r = 12345u; pt_t p[6];
    host_buf = calloc(host_w * host_h, sizeof(uint16_t)); require(host_buf != 0, "canvas");
    host_nop();
    for (unsigned it = 0; it < 20000u; it++) {
      unsigned n = 2u + it % 5u, big = it % 3u == 0u;
      for (unsigned k = 0; k < n; k++) {
        r = r * 1103515245u + 12345u; p[k].x = (int16_t)((int)((r >> 8) % (big ? 8001u : 600u)) - (big ? 4000 : 180));
        r = r * 1103515245u + 12345u; p[k].y = (int16_t)((int)((r >> 8) % (big ? 8001u : 600u)) - (big ? 4000 : 180));
      }
      if (it % 97u == 0u) { p[0].x = -4000; p[0].y = -4000; p[1].x = 4000; p[1].y = 4000; }
      host_dsc.dash_width = (int16_t)ops[it % 5u]; cc_line(p, n, 0, 0);
    }
    host_nop(); free(host_buf);
    printf("{\"draws\":%u,\"trace\":%llu}\n", draws, (unsigned long long)trace);
    return 0;
  }
  unsigned frames = 1, n = 0;
  if(!strcmp(which,"labels_json")) {
    char row[600];
    label_mode=6;require(fgets(row,sizeof row,stdin) && sscanf(row,"%u %u",&n,&label_size)>=1 && n<=256 && label_size<=2,"labels input");   /* "n [text size]" */
    for(unsigned i=0;i<n;i++) {
      int x,y,kind=0;char hex[511];
      require(fgets(row,sizeof row,stdin) && sscanf(row,"%d%d%510s%d",&x,&y,hex,&kind)>=3 && strlen(hex)%2==0,"label input");   /* "x y hex [kind]" */
      input_kinds[i]=kind<0?0u:(unsigned)kind & 0x37000u;   /* the kind and the symbol type (bits 16-17) */
      input_anchors[i]=(pt_t){x,y};
      for(unsigned j=0;j<strlen(hex)/2;j++){unsigned b;require(sscanf(hex+2*j,"%2x",&b)==1,"hex input");((char *)input_names[i])[j]=b;}
    }
  }
  else if (!strcmp(which,"styles")) {n = 16*5*4; frames = 3;}
  else if (!strcmp(which,"oom")) {n = 2; fail_alloc = 1;}
  else if (!strcmp(which,"dense1201")) n = 1201;
  else if (!strcmp(which,"dense4000")) n = 4000;
  else if (!strcmp(which,"mixed") || !strcmp(which,"mixed_v21")) n=1024;   /* mixed_v21: no main road with bit 11 (v21 has no ops 33, 34) */
  else if (!strcmp(which,"main_near") || !strcmp(which,"main_far")) n=8;    /* 25 Nov A2 main road: 10/7 px near, 6/4 px far */
  else if (!strncmp(which,"labels",6)) {
    n=30;label_mode=1;
    if(!strcmp(which,"labels_cap")) {n=20;frames=3;label_mode=2;}
    if(!strcmp(which,"labels_edge")) {n=1;label_mode=3;}
    if(!strcmp(which,"labels_hud")) {n=1;label_mode=4;}
    if(!strcmp(which,"labels_touch")) {n=2;label_mode=5;}
  }
  else if (!strcmp(which,"geometry60")) n=1;
  else if (!strcmp(which,"offscreen")) n=64;                 /* long paths and streets, mostly off the canvas */
  else if (!strcmp(which,"slow")) {n=1201;frames=2;clock_step=1000;}   /* frame 1: 1 ms for each clock read */
  else if (!strcmp(which,"failed_projection")) {n=1;failed_projection=1;}
  else if (!strcmp(which,"own") || !strcmp(which,"own_off") || !strcmp(which,"flags_text") || !strcmp(which,"own_aa") || !strcmp(which,"nodraw")
           || !strcmp(which,"cyc") || !strcmp(which,"cyc_off") || !strcmp(which,"cyc_aa") || !strcmp(which,"cyc_aa16")
           || !strcmp(which,"proj") || !strcmp(which,"proj_text") || !strcmp(which,"proj_badzoom") || !strcmp(which,"proj_far")
           || !strcmp(which,"wat_aa") || !strcmp(which,"wat_own") || !strcmp(which,"grn_aa") || !strcmp(which,"grn_own")) {n=40;entry_mode=1;}
  else if (!strcmp(which,"level_stop")) {n=60;entry_mode=1;clock_step=150000;}    /* 150 ms for each clock read */
  else if (!strcmp(which,"level_stop_text")) {n=60;entry_mode=1;clock_step=150000;}
  else if (!strcmp(which,"fill_stop")) {n=20;entry_mode=1;clock_step=250000;}
  else require(!strcmp(which,"empty") || !strcmp(which,"unloaded") || !strcmp(which,"hole") || !strcmp(which,"hole_reverse"), "unknown case");
  unsigned pixels = host_w * host_h;
  uint16_t *guarded = malloc((pixels+2)*sizeof(uint16_t));
  require(guarded != 0, "canvas allocation");
  guarded[0] = guarded[pixels+1] = 0xbeef;
  host_buf = guarded+1;
  memset(host_buf,0,pixels*2);
  host_ents = calloc(n ? n : 1,sizeof(ent_t));
  require(host_ents != 0, "entry allocation");
  host_cnt = n;
  for (unsigned i=0; i<n; i++) {
    unsigned style = 6 | (2<<4);
    if (!strcmp(which,"styles")) {
      unsigned cls = i%16, level = (i/16)%5, flags = i/(16*5);
      style = cls ? cls | (level<<4) | ((flags&1)?0x80:0) | ((flags&2)?0x100:0) : 0;
    }
    if (fail_alloc && i==0) style=0;
    if (!strncmp(which,"mixed",5)) {unsigned v=(i*2654435761u)^0xdeadbeef;style=(v>>8)&0xfff; if(i%17==0)style=0;}
    if (!strcmp(which,"mixed_v21") && (style&15)==5) style&=~0x800u;
    if (!strncmp(which,"main_",5)) style = 5 | (2<<4) | (which[5]=='f' ? 0x800u : 0);
    if (!strncmp(which,"labels",6)) style=12;
    host_ents[i] = (ent_t){i,style,4000,-4000,4,shape};
  }
  if (!strncmp(which,"labels",6)) {
    static int32_t names[2]={0x0041,0};
    for(unsigned i=0;i<n;i++){host_ents[i].pts=names;host_ents[i].cnt=1;host_ents[i].lat=0;host_ents[i].lon=0;}
    if(!strcmp(which,"labels_icons")) for(unsigned i=0;i<n;i++) {
      host_ents[i].style=0x402c|((1+i%3)<<16);host_ents[i].pts=0;host_ents[i].cnt=0;
    }
    if(!strcmp(which,"labels_unterminated")) names[0]=names[1]=0x41414141;
    if(label_mode==6) for(unsigned i=0;i<n;i++) {host_ents[i].pts=input_names[i];host_ents[i].cnt=32;host_ents[i].style|=input_kinds[i];}
    if(label_mode==6) {unsigned k=0;for(unsigned i=0;i<n;i++) if(input_kinds[i]>>16) input_order[k++]=i;for(unsigned i=0;i<n;i++) input_order[k++]=i;}
    if(label_size) {                                         /* 2 Dec: the text size in the flags entry, last (bits 7-8) */
      ent_t *e=realloc(host_ents,(n+1)*sizeof(ent_t));require(e!=0,"entry allocation");host_ents=e;
      host_ents[n]=(ent_t){n,15,BLK_FLAGS_MAGIC,(int32_t)(label_size<<F_SIZE_SHIFT),0,0};host_cnt=n+1;
    }
  }
  if (!strcmp(which,"geometry60")) {
    for (unsigned i=0;i<60;i++) {
      unsigned side=i/15, t=i%15;
      long_shape[2*i]=side==0?-4000:side==1?-4000+533*t:side==2?4000:4000-533*t;
      long_shape[2*i+1]=side==0?-4000+533*t:side==1?4000:side==2?4000-533*t:-4000;
    }
    host_ents[0].style=2|(2<<4);host_ents[0].cnt=60;host_ents[0].pts=long_shape;
  }
  if (!strcmp(which,"offscreen")) {
    static int32_t far_pts[64][8];
    uint32_t v=12345;
    for (unsigned i=0;i<n;i++) {
      for (unsigned j=0;j<8;j++) {v=v*1664525u+1013904223u; far_pts[i][j]=(int32_t)(v>>8)%380000;}
      unsigned cls=(i%3==0)?8:(i%3==1)?7:9;                      /* path (dash), minor road, rail (dash) */
      host_ents[i]=(ent_t){i,cls|(2<<4),(int32_t)(v>>9)%380000,(int32_t)(v>>10)%380000,4,far_pts[i]};
    }
  }
  if (entry_mode) {                                          /* road classes 5..7 at levels 0..4; fill_stop: 10 fills first */
    for (unsigned i=0;i<n;i++) {
      unsigned style=(5+i%3)|(((i/3)%5)<<4);
      if (!strncmp(which,"cyc",3)) style=10|(2<<4);              /* cycleways (class 10) */
      if (!strncmp(which,"wat",3)) style=3|(2<<4);               /* cc28d: water areas (class 3): fill and outline */
      if (!strncmp(which,"grn",3)) style=2|(2<<4);               /* green areas (class 2) */
      if (!strcmp(which,"fill_stop") && i<10) style=1|(2<<4);
      host_ents[i]=(ent_t){i,style,(int32_t)(1000*(i+1)),0,4,shape};
    }
    unsigned flags=!strcmp(which,"own")?1u:!strcmp(which,"flags_text")?2u:!strcmp(which,"own_aa")?1u|8u:!strcmp(which,"nodraw")?1u|32u:
                   !strcmp(which,"cyc")?1u|16u:!strcmp(which,"cyc_off")?1u:!strcmp(which,"cyc_aa")?1u|8u:!strcmp(which,"cyc_aa16")?1u|8u|16u:
                   !strcmp(which,"wat_aa")||!strcmp(which,"grn_aa")?1u|8u:!strcmp(which,"wat_own")||!strcmp(which,"grn_own")?1u:
                   !strcmp(which,"level_stop_text")?2u:!strcmp(which,"proj_text")?1u|2u|8u|64u:!strncmp(which,"proj",4)?1u|8u|64u:0u;   /* F_PROJ 64 */
    if (!strcmp(which,"proj_badzoom")) host_proj_zoom=0;
    if (!strcmp(which,"proj_far")) probe_far=1;   /* F_OWN 1, F_TEXT 2, F_AA 8, F_CYC 16 and 32 (retired) */
    if (flags) {                                             /* the flags entry, last (cc27) */
      ent_t *e=realloc(host_ents,(n+1)*sizeof(ent_t));require(e!=0,"entry allocation");host_ents=e;
      host_ents[n]=(ent_t){n,15,BLK_FLAGS_MAGIC,(int32_t)flags,0,0};host_cnt=++n;
    }
  }
  if (!strcmp(which,"unloaded")) {host_cnt=4000; free(host_ents); host_ents=0;}
  if(!strncmp(which,"hole",4)) {
    pt_t ring[]={{10,10},{60,10},{60,60},{10,60},{10,10},{20,23},{20,43},{40,43},{40,23},{20,23},{10,10}};
    if(!strcmp(which,"hole_reverse")) for(unsigned i=0;i<11/2;i++){pt_t t=ring[i];ring[i]=ring[10-i];ring[10-i]=t;}
    host_nop();host_dsc.dash_width=0x8002;cc_line(ring,11,0,0);host_nop();
  }
  for (unsigned frame=0; frame<frames; frame++) {
    cc_iter(project);
    if (frame==0) first_frame_callbacks=callbacks;
    if (!strcmp(which,"slow")) clock_step=0;                    /* frame 2: a fast clock */
  }
  if(!strncmp(which,"hole",4)) for(unsigned y=0;y<host_h;y++) for(unsigned x=0;x<host_w;x++) {
    unsigned expected=x>=10 && x<60 && y>=10 && y<60 && !(x>=20 && x<40 && y>=23 && y<43);
    require((host_buf[y*host_w+x]!=0)==expected,"hole pixel mismatch");
  }
  if(label_mode==6) {
    printf("{\"accepted\":[");for(unsigned i=0;i<labels;i++)printf("%s%u",i?",":"",accepted[i]);
    printf("],\"boxes\":[");for(unsigned i=0;i<labels;i++)printf("%s[%d,%d,%d,%d]",i?",":"",accepted_boxes[i][0],accepted_boxes[i][1],accepted_boxes[i][2],accepted_boxes[i][3]);
    printf("],\"cols\":[");for(unsigned i=0;i<labels;i++)printf("%s%u",i?",":"",name_cols[i]);
    printf("],\"font_errors\":%u,\"font_restored\":%u}\n",font_errors,host_label_font==(void *)7);free(host_ents);free(guarded);return 0;
  }
  if (entry_mode) {
    int whole=1, maxlv=-1, drawn=0;
    for (unsigned i=0;i<n && i<64;i++) {
      int edge=0, core=0; unsigned c=host_ents[i].style&15;
      for (unsigned k=0;k<seen_n[i];k++) {unsigned op=seen_ops[i][k]; if(op==5||op==7||op==9) edge=1; if(op==6||op==8||op==10) core=1;}
      if (c>=5 && c<=7) { if (edge!=core) whole=0; if (edge||core) {drawn++; int lv=(host_ents[i].style>>4)&7; if(lv>maxlv) maxlv=lv;} }
    }
    unsigned painted=0, ink=0; uint32_t px=2166136261u;       // px: FNV-1a of every canvas pixel (pinned frames)
    for (unsigned i=0;i<pixels;i++) {painted += host_buf[i]!=0; ink += (host_buf[i]>>5)&63; px=(px^host_buf[i])*16777619u;}
    printf("{\"px\":%u,\"ink\":%u,\"whole\":%d,\"max_level\":%d,\"roads_drawn\":%d,\"fills\":%u,\"draws\":%u,\"callbacks\":%u,\"painted\":%u,\"labels\":%u,\"map_text\":\"%s\",\"locks\":%u,\"unlocks\":%u,\"live_bytes\":%u}\n",
           px,ink,whole,maxlv,drawn,fills_seen,draws,callbacks,painted,labels,map_text,locks,unlocks,live_bytes);
    free(host_ents); free(guarded); require(!held && !live_bytes,"leaked renderer state"); return 0;
  }
  unsigned painted=0;
  for (unsigned i=0;i<pixels;i++) painted += host_buf[i]!=0;
  printf("{\"locks\":%u,\"unlocks\":%u,\"callbacks\":%u,\"draws\":%u,"
         "\"allocations\":%u,\"peak_bytes\":%u,\"live_bytes\":%u,"
         "\"selection_checks\":%u,\"labels\":%u,\"label_trace\":%llu,\"trace\":%llu,\"visible_trace\":%llu,\"visible_draws\":%u,\"first_frame_callbacks\":%u,\"guard_changed\":%u,\"painted\":%u,\"projected_points\":%u,\"font_errors\":%u,\"font_restored\":%u,\"icons\":%u}\n",locks,unlocks,callbacks,draws,
         allocations,peak_bytes,live_bytes,host_selection_checks,labels,label_trace,(unsigned long long)trace,(unsigned long long)visible_trace,visible_draws,first_frame_callbacks,
         guarded[0]!=0xbeef || guarded[pixels+1]!=0xbeef,painted,projected_points,font_errors,host_label_font==(void *)7,icons);
  free(host_ents); free(guarded);
  require(!held && !live_bytes,"leaked renderer state");
  return 0;
}
