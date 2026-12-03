// Builds the way-back host command once per process and runs it on a file and tick lines.
// Used by the tests and by tools/wayback_replay.mjs. Host only; no device, no network.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'wayback-core-'));
process.on('exit', () => { try { fs.rmSync(work, {recursive: true, force: true}); } catch {} });
const exes = new Map();

// defines: extra -D names for the core (for example ['WB_TIE']); one binary per set. v3: the frozen version 3 core
// (tools/wayback_v3, 3 Dec) instead of the format 4 core of firmware/wayback.
function binary(defines = [], v3 = false) {
  const k = (v3 ? ['WB_V3REF'] : []).concat(defines).join(',');
  if (exes.has(k)) return exes.get(k);
  const out = path.join(work, 'wayback_host' + (k ? '_' + k.replace(/\W/g, '_') : ''));
  execFileSync('cc', ['-std=c11', '-O1', '-g', '-Wall', '-Wextra', '-Werror', ...(v3 ? ['-DWB_V3REF', '-I', path.join(root, 'tools/wayback_v3')] : []),
    ...defines.map(d => '-D' + d), '-fsanitize=address,undefined', '-fno-sanitize-recover=all',
    '-I', path.join(root, 'firmware/wayback'),
    path.join(root, 'tools/wayback_host.c'), '-o', out], {stdio: ['ignore', 'pipe', 'pipe']});
  exes.set(k, out);
  return out;
}

// lines: [{latE7, lonE7, exitCm = 0, flags, maxPoints = 64, failReadAfter = -1, keep = 0}] (keep: wb_input.keep, WB_BONUS)
// Returns one object per line: {mounted, state, reason, distanceDm, forward, changed, reads, points, piece}.
// The core follows the file: version 3 (byte 4) runs the frozen version 3 core, any other the format 4 core. v3: force it.
// cache: 'cold' or 'warm' runs the reads through the unit page cache with a fresh mount per line (reads = file reads).
export function runCore(fileBytes, routeId, lines, {defines = [], v3 = fileBytes[4] === 3, cache = null, cands = false} = {}) {
  const dir = fs.mkdtempSync(path.join(work, 'run-'));
  const file = path.join(dir, 'file.ccwb');
  fs.writeFileSync(file, Buffer.from(fileBytes));
  const hex = Buffer.from(routeId).toString('hex');
  const input = lines.map(l => [l.latE7, l.lonE7, l.exitCm ?? 0, l.flags, l.maxPoints ?? 64, l.failReadAfter ?? -1, l.keep ?? 0].join(' ')).join('\n') + '\n';
  let text;
  try {
    text = execFileSync(binary(defines, v3), [file, hex], {input, maxBuffer: 1 << 30, encoding: 'utf8', env: {...process.env, WB_HOST_CACHE: cache || '', ...(cands ? {WB_HOST_CANDS: '1'} : {})}});
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
  return text.split('\n').filter(Boolean).map(line => {
    const r = JSON.parse(line);
    return {
      mounted: r.mounted, state: r.state ?? 0, reason: r.reason ?? 0, distanceDm: r.distanceDm ?? 0,
      forward: r.forward ?? 0, changed: r.changed ?? 0, reads: r.reads ?? 0, points: r.points ?? [],
      piece: r.piece ?? 0xFFFFFFFF, calls: r.calls ?? r.reads ?? 0, decodes: r.decodes ?? 0, cands: r.cands, candHash: r.candHash,
    };
  });
}

// Self tests of the core (C, static helpers included) on one file: wb_out against the old far test, and the scan order.
export function runSelfTest(fileBytes, routeId, {v3 = fileBytes[4] === 3} = {}) {
  const dir = fs.mkdtempSync(path.join(work, 'self-'));
  const file = path.join(dir, 'file.ccwb');
  fs.writeFileSync(file, Buffer.from(fileBytes));
  try {
    const out = execFileSync(binary([], v3), ['--selftest', file, Buffer.from(routeId).toString('hex')], {maxBuffer: 1 << 20, encoding: 'utf8'});
    return JSON.parse(out.trim());
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}
