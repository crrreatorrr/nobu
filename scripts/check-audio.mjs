#!/usr/bin/env node
// Asset QA for public/audio (docs/audio/SOUND_ARCHITECTURE.md §10; AUDIO_SPEC §6, §8).
//
//   npm run audio:check [-- --only <id-prefix>] [--jobs 4]
//
// For every manifest file that exists, runs the shared checker
//   node ~/games/audio-overhaul/scripts/process-audio.mjs --check <file> --kind <kind> [--loop]
// (loudness, peak, clipping, leading silence, loop seam) and prints a table. Music loops are also
// checked for length: the decoded audio must be bars × 60 × beatsPerBar / bpm within 5 ms
// (0.5 ms for the clock-locked track). Exits 1 if anything fails, or if a sound id has no file and is
// not in the synth-only list of audio-files.mjs (listed ids are printed, not failed). Not part of `npm test`: it needs
// ffmpeg and the shared audio-overhaul repo (override with AUDIO_OVERHAUL=<path>).
//
// Loop seams: process-audio compares the RMS of the last and first 30 ms of a loop and flags a
// jump above 6 dB. A loop cut on a bar line starts on a downbeat, so a track with strong downbeat
// transients jumps that much at every bar line in its body too, and the seam is no worse than the
// music itself. So when process-audio flags the seam of a loop with a tempo, this script measures
// the same jump at each internal bar line and passes the seam if it is at most the median
// bar-line jump + 3 dB.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYNTH_ONLY, auditFiles } from './audio-files.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OVERHAUL = process.env.AUDIO_OVERHAUL || path.join(os.homedir(), 'games/audio-overhaul');
const CHECKER = path.join(OVERHAUL, 'scripts/process-audio.mjs');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const ONLY = opt('only', '');
const JOBS = Math.max(1, Number(opt('jobs', String(Math.min(6, os.cpus().length)))));
const SEAM_MARGIN_DB = 3;
const RATE = 48000;

if (!fs.existsSync(CHECKER)) { console.error('check-audio: missing ' + CHECKER + ' (set AUDIO_OVERHAUL)'); process.exit(2); }
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { console.error('check-audio: ffmpeg not found'); process.exit(2); }

const onDisk = (rel) => fs.existsSync(path.join(ROOT, 'public', rel));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/audio/sound_manifest.json'), 'utf8'));

function kindOf(e) {
  if (e.bus === 'music') return e.loop ? 'music' : 'stinger';
  if (e.bus === 'ambience') return e.loop ? 'ambience' : 'sfx';
  if (e.bus === 'ui') return 'ui';
  return 'sfx';
}

function runChecker(file, kind, loop) {
  return new Promise((resolve) => {
    const argv = [CHECKER, '--check', file, '--kind', kind, ...(loop ? ['--loop'] : [])];
    const p = spawn(process.execPath, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', () => {
      try { resolve(JSON.parse(out)); } catch { resolve({ ok: false, problems: ['checker failed: ' + (err.trim().split('\n').pop() || 'no output')] }); }
    });
  });
}

/** Mono float PCM at 48 kHz, decoded the way a browser does (Opus pre-skip and AAC priming removed). */
function decode(file) {
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  return new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
}

/** |RMS(30 ms before) − RMS(30 ms after)| at the seam and at every internal bar line (barjumps). */
function barJumps(x, bpm, beatsPerBar = 4) {
  const n = x.length, W = Math.round(RATE * 0.03), bar = Math.round((RATE * 60 * beatsPerBar) / bpm);
  const rms = (a, b) => {
    let s = 0;
    for (let i = a; i < b; i++) { const v = x[((i % n) + n) % n]; s += v * v; }
    return 10 * Math.log10(s / (b - a) + 1e-12);
  };
  const jumps = [];
  for (let p = bar; p < n - bar / 2; p += bar) jumps.push(Math.abs(rms(p - W, p) - rms(p, p + W)));
  jumps.sort((a, b) => a - b);
  return { seam: Math.abs(rms(n - W, n) - rms(0, W)), median: jumps.length ? jumps[jumps.length >> 1] : null, max: jumps.at(-1) ?? null };
}

async function checkFile(e, rel) {
  const file = path.join(ROOT, 'public', rel);
  const kind = kindOf(e), loop = !!e.loop;
  const r = await runChecker(file, kind, loop);
  const problems = [...(r.problems || [])], notes = [];
  // Seam tolerance against the track's own bar lines.
  const seamIdx = problems.findIndex((p) => p.startsWith('loop seam'));
  let pcm = null;
  if (seamIdx >= 0 && e.bpm) {
    pcm = decode(file);
    const j = barJumps(pcm, e.bpm, e.beatsPerBar || 4);
    if (j.median !== null && r.seamJumpDb <= j.median + SEAM_MARGIN_DB) {
      problems.splice(seamIdx, 1);
      notes.push(`seam ${r.seamJumpDb} dB ≤ bar-line median ${j.median.toFixed(2)} + ${SEAM_MARGIN_DB}`);
    } else if (j.median !== null) {
      problems[seamIdx] += ` (bar-line median ${j.median.toFixed(2)} dB, max ${j.max.toFixed(2)} dB)`;
    }
  }
  // Loop length of tempo-mapped music.
  let lengthMs = null;
  if (kind === 'music' && e.bpm && e.bars) {
    pcm ??= decode(file);
    const want = (e.bars * 60 * (e.beatsPerBar || 4)) / e.bpm;
    lengthMs = (pcm.length / RATE - want) * 1000;
    const tol = e.clockLocked ? 0.5 : 5;
    if (Math.abs((e.loopSeconds ?? want) - want) > 1e-4) problems.push(`manifest loopSeconds ${e.loopSeconds} ≠ ${want.toFixed(6)}`);
    if (Math.abs(lengthMs) > tol) {
      // AAC decodes up to one frame (1024 samples) long; the engine trims a decoded loop to
      // loopSeconds, but a streamed <audio> loop plays the tail. Opus must be exact.
      const msg = `decodes ${lengthMs.toFixed(2)} ms ${lengthMs > 0 ? 'long' : 'short'} (tolerance ${tol} ms)`;
      if (rel.endsWith('.m4a') && lengthMs > 0 && lengthMs < 1024 / RATE * 1000 + 0.5) notes.push('WARN ' + msg);
      else problems.push(msg);
    }
  }
  return { id: e.id, file: rel, kind, loop, ok: problems.length === 0, r, problems, notes, lengthMs };
}

const jobs = [];
// Music timing lives in the nested `music` block (AUDIO_SPEC §9); checkFile reads it flat.
for (const raw of manifest.sounds) {
  const e = { ...raw, ...(raw.music || {}) };
  if (ONLY && !e.id.startsWith(ONLY)) continue;
  for (const rel of e.files) if (onDisk(rel)) jobs.push([e, rel]);
}
const audit = auditFiles(manifest.sounds.filter((e) => !ONLY || e.id.startsWith(ONLY)), onDisk);

const results = [];
let next = 0;
await Promise.all(Array.from({ length: Math.min(JOBS, jobs.length) }, async () => {
  while (next < jobs.length) {
    const [e, rel] = jobs[next++];
    results.push(await checkFile(e, rel));
  }
}));
results.sort((a, b) => a.file.localeCompare(b.file));

const fmt = (v, w, d = 1) => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(d)).padStart(w);
console.log('file'.padEnd(36) + 'kind'.padEnd(9) + '   dur' + '   LUFS' + '    TP' + '  seam' + '  len ms' + '  result');
for (const x of results) {
  const r = x.r;
  console.log(path.basename(x.file).padEnd(36) + x.kind.padEnd(9) + fmt(r.duration, 6) + fmt(r.lufs, 7) + fmt(r.truePeak, 6) + fmt(r.seamJumpDb, 6, 2)
    + fmt(x.lengthMs, 8, 2) + '  ' + (x.ok ? 'ok' : 'FAIL') + (x.problems.length ? ' — ' + x.problems.join('; ') : '') + (x.notes.length ? '  [' + x.notes.join('; ') + ']' : ''));
}
const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length} files checked, ${failed.length} failed.`);
for (const id of audit.synthOnly) console.log(`synth only: ${id} (${SYNTH_ONLY[id]})`);
for (const m of audit.missing) console.log(`NO FILE: ${m.id}${m.files.length ? ' — ' + m.files.join(', ') : ''}`);
const stale = ONLY ? [] : audit.stale;
for (const id of stale) console.log(`STALE: ${id} is listed as synth only but has files or left the manifest (scripts/audio-files.mjs)`);
process.exit(failed.length || audit.missing.length || stale.length ? 1 : 0);
