// node tools/benchmark_pbf_directory.mjs region.osm.pbf [--full-scan]
// Düsseldorf cells. Run separately for comparable process peak RSS and timings.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {convertCells} from '../js/osm.js';
import {bytesSource} from '../js/osm_pbf.js';

const src = bytesSource(fs.readFileSync(process.argv[2]));
if (process.argv.includes('--full-scan')) delete src.directory;
const adjacent = Array.from({length: 17}, (_, i) => (1020 + Math.floor(i / 4)) + ',' + (83 + i % 4));
for (const keys of [['1023,87'], adjacent]) {
  const hash = createHash('sha256'), start = Date.now();
  const stats = await convertCells(src, keys, {onCell(key, value) {
    delete value.nodes.t; // wall clock cache insertion time
    hash.update(JSON.stringify([key, value]));
  }});
  console.log(JSON.stringify({
    cells: keys.length, elapsedMs: Date.now() - start, sha256: hash.digest('hex'),
    peakKiB: process.resourceUsage().maxRSS,
    directoryBytes: src.directory ? JSON.stringify(src.directory).length : 0,
    passes: stats.map(({blocks, scanned, passMs}) => ({blocks, scanned, passMs})),
  }));
}
