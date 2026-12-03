/* Join behaviour study (3 Dec): runs the way-back core (version 3, WB_TIE + WB_BONUS as in the device build) over
 * simulated off-route fixes and keeps the last piece between fixes as wb_device.c does (valid 5 s after the last line).
 * Usage: join_sim_host FILE ROUTE_ID_HEX32 < lines. Line "R": new episode (no last piece). Line "t lat_e7 lon_e7":
 * one fix at second t. Output per fix: "state distance_dm piece last_lat_e7 last_lon_e7 points".
 * Built by tools/join_sim.mjs. Host only. */
#define main wayback_host_main
#include "wayback_host.c"
#undef main

int main(int argc, char **argv) {
  uint8_t route[16];
  host_ctx c;
  wb_engine *eng;
  FILE *f;
  long size, t, lat, lon, last_t = -1000000;
  uint32_t keep = 0u;
  char line[256];
  if (argc != 3 || !parse_route_id(argv[2], route)) return 2;
  f = fopen(argv[1], "rb");
  if (!f || fseek(f, 0, SEEK_END) != 0) return 2;
  size = ftell(f);
  if (size < 0 || fseek(f, 0, SEEK_SET) != 0) return 2;
  eng = malloc(wb_size());
  if (!eng) return 2;
  memset(&c, 0, sizeof c);
  c.f = f;
  c.fail_after = -1;
  c.grey_fail = -1;
  if (!wb_mount(eng, host_reader, &c, (uint32_t)size, route)) { printf("unmounted\n"); return 3; }
  while (fgets(line, sizeof line, stdin)) {
    wb_input in;
    wb_output out;
    int32_t pt[2] = {0, 0};
    uint32_t n = 0;
    if (line[0] == 'R') { keep = 0u; last_t = -1000000; continue; }
    if (sscanf(line, "%ld %ld %ld", &t, &lat, &lon) != 3) break;
    in.lat_e7 = (int32_t)lat;
    in.lon_e7 = (int32_t)lon;
    in.exit_progress_cm = 0u;
    in.flags = WB_GPS_VALID | WB_OFF_ROUTE;
    in.keep = (keep && t - last_t <= 5) ? keep : 0u;
    wb_tick(eng, &in, &out);
    if (out.state == WB_LINE) {
      c.in_points = 1;
      while (n < 4096u && wb_read_point(eng, n, pt)) n++;
      c.in_points = 0;
      if (n) wb_read_point(eng, n - 1u, pt);
      keep = (out.piece & 0x00FFFFFFu) + 1u;
      last_t = t;
    } else keep = 0u;   /* wb_device.c: a fix with no line clears the last piece */
    printf("%" PRIu32 " %" PRIu32 " %" PRIu32 " %" PRId32 " %" PRId32 " %" PRIu32 "\n", out.state, out.distance_dm, out.piece, pt[0], pt[1], n);
  }
  wb_unmount(eng);
  free(eng);
  fclose(f);
  return 0;
}
