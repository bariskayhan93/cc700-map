# Navigation follow-up · 13 December 2026

## Ready for local app testing

- With Way Back off, 700 m applies to the far map. Nearby detail keeps its existing footprint. With recovery enabled, the far map and Way Back step down together through verified 3/2/1 km coverage. A failed optional import retries mandatory data alone. A missing mandatory source still stops generation. Cache write failure warns that another build may need the source again.
- Enable **Compare smaller files** before building to compare actual padded bytes for the effective selection, smaller successful reaches and Off. Extra encodes run sequentially from the same cells. Changing settings discards stale results. Comparison is off by default. It does not estimate transfer time or count usable exits. The [D2 measurements](wayback-ride-2026-12-13.md) show that choosing 2 km over 3 km saved 128 KiB for that route.
- The phone can inspect a nearby but separate finish, or the longest rough climb with complete heights. Missing heights fall back to a rough stretch. Return restores the preview position. Neither feature changes arrival detection. The street-gap warning now checks actual distance to road segments.
- [Turn generation](turn-timing-2026-12-13.md) handles close forks and isolated rounded corners including wider bends. Rebuild the GPX to use it. In the 18 m radius fixture the cue moved from metre 94 to 82. The previously missing 30 m radius cue now appears at metre 70. Rebuilding the decoded Rhein Runde geometry kept 52 cues at the same whole metres and 143,360 bytes. The original GPX and a synchronized screen recording were unavailable.
- The offline share fallback handles the redirect query. Transfer reserves unused names, blocks on an unreadable initial list and distinguishes missing verification after a send. A name match cannot prove contents. Packet size stays at 200 bytes. Test first and repeated offline sharing on Android and actual device list responses before release.

## Host experiments and gaps

The [D2 trial](wayback-ride-2026-12-13.md) covers a single directed alternative. The host now rejects equal-cost ambiguous paths and checks motion before holding a forward join. On Lotzweg, clean 5 m, noisy 2 m and noisy 5 m samples first held at 20, 22 and 25 m respectively and kept the choice through the tested interior. The replay supplies trusted departure and motion evidence. The trial binary contains a fixed path. Neither demonstrates automatic switching on the unit.

Live selection and interactive missed-turn previews still need reliable ordered visits, permitted transitions and departure evidence. Five unverified barriers remain excluded. Directional access tags are checked, and a geometric crossing alone grants no access. Keep ordinary guidance when evidence is missing. No new firmware, hardware acceptance, deployment or device read in this pass.

The previous ride used the deployed build. Returning to the start left roughly 55 m to the planned finish. The blank display cause remains unconfirmed. Keep stationary matching unchanged. Noisy and sparse tracks still produced 25 and 3 turns against a 15-turn control. Source indexing across neighbouring builds, phone generation timings and measured send estimates remain open.

## Short field check

The hypothesis is that rounded-corner cue placement contributes to a late countdown. On the existing compatible firmware use a fresh, unused route ID for a familiar loop with a sharp corner, broad turn, close fork and separate finish. Record the original selected route and preserve original files. Limit to 15 minutes. A mounted recorder or observer should capture the display with timestamps aligned to FIT. Compare first heading change, card switch and selected branch. A delay on sharp and broad turns alike points to a wider issue. Early dismissal before the correct exit fails the test. Record any blank screen with popup timing and position. Stop safely for missing guidance or a restart and preserve logs. Remove only the new test file, restore the original selection and confirm its map and guidance. Run the separate D2 procedure only with its stated precautions.

## Follow-up · PBF scan reuse

Implemented same-session block reuse for the most recently converted region. The first pass records each block's kinds, node ID range and cell bounds. Later batches skip unrelated first-pass blocks, retain all relations, and still read any distant coordinates needed by a selected way. A replacement import, a different file, missing directory or mismatched size starts a full scan. Reloading clears the in-memory directory. No change to firmware, route format or cell batch size.

On the December Düsseldorf extract, a neighbouring 17-cell conversion spanning two batches took 37.147 s at commit 2ce625f and 33.453 s with reuse. First-pass reads fell from 2,898 blocks per batch to 2,328 and 2,338. SHA-256 matched for both the initial cell and the 17-cell run, excluding the cache write timestamp. The directory serialized to 299,841 bytes. Node process peak RSS including the entire extract was about 1,887 and 1,822 MiB respectively. These are single host samples. Cold timings varied with concurrent work. Phone speed, heap usage and final device rendering remain unmeasured.

Run `node tools/benchmark_pbf_directory.mjs path/to/duesseldorf-regbez-261201-internal.osm.pbf` with and without `--full-scan` to isolate reuse on the current code. Map data © OpenStreetMap contributors.
