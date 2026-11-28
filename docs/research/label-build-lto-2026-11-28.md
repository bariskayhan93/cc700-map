# Compiler comparison for the upright-label build

The control uses source commit `6e73dd8` and Xtensa GCC 13.2.0. Its area 2 SHA-256 matches the label build (`efae72d1d9d8421ff3617b3220070c103879a2b45bb4a34c9b13db2016c79a8c`).

| Area 2 build | Code (B) | Free under 18,404 B | Largest frame (B) | Map iterator frame (B) |
|---|---:|---:|---:|---:|
| Control | 16,932 | 1,472 | 496 | 400 |
| Plain LTO | 16,380 | 2,024 | 864 | 864 |
| LTO with frame growth limits | 16,584 | 1,820 | 496 | 320 |

Use the ordinary arguments from `tools/cc27_build.py`. Add the options below only to the GCC invocation that compiles and links the area 2 sources. Compile the two tail objects with their ordinary flags.

- Plain LTO uses `-flto`.
- Bounded LTO uses `-flto -fipa-pta --param large-stack-frame=64 --param large-stack-frame-growth=10`.

The compiler stack reports and linked entry instructions agree on each maximum. Plain LTO exceeds the 512 B frame limit in both `cc_iter` (864 B) and `wbd_core` (752 B). Bounded LTO saves 348 B. Its largest frame is in `wb_scan`. Each link retains the 32 B `wb_rt` frame and the 3,224 B tail. All four hook literals resolve to their intended functions. All symbols resolve.

Keep the control for the first label test. The bounded build is a separate candidate if a feature needs the extra space. Its full call-chain stack use, frame timing and navigation behaviour still need verification on the unit.
