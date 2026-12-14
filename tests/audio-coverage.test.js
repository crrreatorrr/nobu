// Sound coverage and budgets (docs/audio/SOUND_ARCHITECTURE.md §10, §11; AUDIO_SPEC §8).
//
// Files that do not exist yet: SFX, UI, voice and ambience generation is still running (it was
// stopped by a daily generation limit), so an entry with no files at all is counted as PENDING and
// does not fail the test. An entry with only some of its files always fails.
// THE SWITCH: create `docs/audio/.files_ready` (or run with AUDIO_STRICT_FILES=1) once every group
// has been generated; from then on every `new`/`existing` entry must have every file in both
// formats. (`docs/audio/.groups_ready` is not the switch: it records the step-C groups whose
// prompts and manifest entries were written, not generated files.) Budgets always sum only the
// files that exist.
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import RAW from '../src/audio/sound_manifest.json';
import { ALIAS, FAMILIES, GROUP_DEFAULTS, MANIFEST, P_MODES, resolve, scopesOf } from '../src/audio/manifest.js';
import { SYNTH_RECIPES } from '../src/audio/audio.js';
import { SONGS } from '../src/audio/songs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const ALL_READY = fs.existsSync(path.join(ROOT, 'docs/audio/.files_ready')) || process.env.AUDIO_STRICT_FILES === '1';
const KiB = 1024, MiB = 1024 * 1024;
const size = (f) => { try { return fs.statSync(path.join(PUBLIC, f)).size; } catch { return null; } };
const streamed = (e) => e.bus === 'music' && e.loop && !e.clockLocked && e.stream !== false;

/**
 * First-argument literals the grep may meet that are not sound ids. Keep it short and explained.
 */
const IGNORE = new Set([]);

describe('manifest schema', () => {
  it('has unique ids, known buses, groups and scopes, and synth fallbacks that exist', () => {
    expect(MANIFEST.size).toBe(RAW.sounds.length);
    const scopes = new Set(RAW.scopes);
    const recipes = new Set(SYNTH_RECIPES);
    for (const e of RAW.sounds) {
      expect(e.id, 'id').toMatch(/^[a-z0-9_]+$/);
      expect(Object.keys(RAW.buses), e.id).toContain(e.bus);
      const subgroups = RAW.buses[e.bus].subgroups || [];
      expect([...subgroups, e.bus, 'ui', 'stinger', 'ambience_spot'], e.id).toContain(e.group);
      expect(GROUP_DEFAULTS[e.group], e.id + ' group defaults').toBeTruthy();
      for (const s of scopesOf(e)) expect(scopes.has(s), e.id + ' scope ' + s).toBe(true);
      expect(['new', 'existing', 'synth'], e.id).toContain(e.status);
      if (e.fallback !== undefined) {
        expect(e.fallback, e.id).toMatch(/^synth:/);
        // Music falls back to a synth song (SONGS key), everything else to a recipe.
        const known = e.bus === 'music' ? e.fallback.slice(6) in SONGS : recipes.has(e.fallback.slice(6));
        expect(known, e.id + ' ' + e.fallback).toBe(true);
      }
      if (e.variants > 1) expect(e.files.length, e.id).toBe(e.variants * 2);
      for (const f of e.files) expect(f, e.id).toMatch(/^audio\/(music|ui|sfx|ambience|voice)\/[a-z0-9_]+\.(ogg|m4a)$/);
    }
  });

  it('has every file of new and existing entries in both formats (pending entries are counted until all groups are ready)', () => {
    let present = 0;
    const pending = [], partial = [];
    for (const e of RAW.sounds) {
      if (e.status === 'synth') continue;
      const have = e.files.filter((f) => size(f) !== null);
      if (have.length === e.files.length) present++;
      else if (have.length === 0) pending.push(e.id);
      else partial.push(e.id + ' (' + have.length + '/' + e.files.length + ')');
    }
    console.info(`[audio-coverage] ${present} entries complete, ${pending.length} pending (no files yet), ${partial.length} partial`);
    // A half-written entry is always a mistake: every variant comes in both formats together.
    expect(partial).toEqual([]);
    // The engine fetches a `new` entry only once its generation record is in the manifest
    // (engine.js generated()), so files that exist must have it, and recorded ones must exist.
    for (const e of RAW.sounds) {
      if (e.status !== 'new') continue;
      const exists = e.files.every((f) => size(f) !== null);
      expect(!!e.source?.generation_id, e.id + (exists ? ' has files but no source.generation_id' : ' has a generation record but no files')).toBe(exists);
    }
    if (ALL_READY) expect(pending).toEqual([]);
    // The music loops and stingers are generated and must stay present.
    for (const e of RAW.sounds) if (e.bus === 'music') expect(pending, e.id).not.toContain(e.id);
  });

  it('carries music metadata from the generation log; only Level 5 is clock-locked (31 bars, 58.125 s)', () => {
    for (const e of RAW.sounds.filter((s) => s.bus === 'music')) {
      expect(e.status, e.id).toBe('new');
      expect(e.source?.generation_id, e.id).toBeTruthy();
      expect(e.source?.flow_id, e.id).toBeTruthy();
      expect(JSON.stringify(e.source), e.id).not.toMatch(/https?:/);
      if (!e.loop) continue;
      // Every loop has a synth song for the transport when no sample plays (playMusic('mus_kennel')).
      expect(e.fallback?.slice(6) in SONGS || (e.legacySong || []).some((k) => k in SONGS), e.id + ' synth song').toBe(true);
      expect(Number.isInteger(e.bars) && e.bars > 0, e.id).toBe(true);
      expect(e.beatsPerBar, e.id).toBe(4);
      expect(e.loopSeconds, e.id).toBeCloseTo((e.bars * 60 * e.beatsPerBar) / e.bpm, 5);
      expect(e.clockLocked, e.id).toBe(e.id === 'mus_level5');
    }
    const l5 = MANIFEST.get('mus_level5');
    expect([l5.bpm, l5.bars, l5.loopSeconds]).toEqual([128, 31, 58.125]);
    expect(l5.bpm).toBe(SONGS.level5.bpm); // the transport that MarketClock reads
  });
});

describe('legacy names', () => {
  it('maps all 70 synth recipes to real ids', () => {
    expect(SYNTH_RECIPES).toHaveLength(70);
    expect(Object.keys(ALIAS).sort()).toEqual([...SYNTH_RECIPES].sort());
    for (const [name, id] of Object.entries(ALIAS)) expect(MANIFEST.has(id), name + ' → ' + id).toBe(true);
    for (const name of Object.keys(P_MODES)) expect(SYNTH_RECIPES).toContain(name);
    for (const id of GROUP_DEFAULTS.duckIds) expect(MANIFEST.has(id), id).toBe(true);
  });

  it('names real ids in legacyResolvers and legacyCallSiteOverrides', () => {
    // Their values are annotated ("sfx_x (pitch 1.5)", "(remove: ...)", "sfx_dog_<breed>_bark").
    const check = (value, where) => {
      const token = String(value).trim().split(/\s/)[0];
      if (token.startsWith('(')) return; // an instruction, not an id
      if (token.includes('<')) {
        const re = new RegExp('^' + token.replace(/<[a-z]+>/g, '[a-z]+') + '$');
        expect([...MANIFEST.keys()].some((id) => re.test(id)), where + ' ' + token).toBe(true);
        return;
      }
      expect(MANIFEST.has(token), where + ' ' + token).toBe(true);
    };
    for (const [name, table] of Object.entries(RAW.legacyResolvers)) {
      for (const [key, value] of Object.entries(table)) if (key !== 'by') check(value, name + '.' + key);
    }
    for (const o of RAW.legacyCallSiteOverrides) check(o.id, o.legacy + ' @ ' + o.site);
  });

  it('resolves bossRoar and laugh by boss key', () => {
    expect(resolve('bossRoar', { bossKey: 'cat' }).id).toBe('vo_boss_cat_yowl');
    expect(resolve('bossRoar', { bossKey: 'titan' }).id).toBe('vo_boss_titan_voice');
    expect(resolve('bossRoar').id).toBe('sfx_boss_intro_impact');
    expect(resolve('laugh', { bossKey: 'queen' }).id).toBe('vo_boss_queen_laugh');
    expect(resolve('laugh', { bossKey: 'queen', variant: 'cone' }).id).toBe('vo_boss_cone_laugh');
    expect(resolve('menu')).toMatchObject({ id: 'ui_move', synth: 'menu' });
    expect(resolve('sfx_nobu_jump')).toMatchObject({ id: 'sfx_nobu_jump', synth: 'jump' });
    expect(resolve('nope')).toBeNull();
  });

  it('declares every family with members', () => {
    for (const [name, ids] of Object.entries(FAMILIES)) expect(ids.length, name).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------- grep of src/

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name.endsWith('.js')) out.push(p);
  }
  return out;
}
const SOURCES = walk(path.join(ROOT, 'src')).map((file) => ({ file: path.relative(ROOT, file), text: fs.readFileSync(file, 'utf8') }));

/** The source text of the first argument of the call whose '(' is at `open`. */
function firstArg(text, open) {
  let depth = 0, quote = null, tpl = 0;
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (quote === '`' && c === '$' && text[i + 1] === '{') { tpl++; quote = null; i++; depth++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) return text.slice(open + 1, i);
      depth--;
      if (c === '}' && tpl > 0) { tpl--; quote = '`'; }
    } else if (c === ',' && depth === 0) return text.slice(open + 1, i);
  }
  return '';
}
const LITERAL = /^\s*(['"])([^'"\\]*)\1\s*$/;
/** The ids an argument can name: plain literals (both arms of ternaries), or patterns for built ids. */
function analyse(arg) {
  const a = arg.trim();
  if (!a) return { literals: [], patterns: [] };
  if (a.startsWith('`')) {
    if (!a.includes('${')) return { literals: [a.slice(1, -1)], patterns: [] };
    const re = a.slice(1, -1).split(/\$\{[^}]*\}/).map((s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('[a-z0-9_]+');
    return { literals: [], patterns: [re] };
  }
  // Top-level `+` concatenation with a literal piece: a pattern.
  const pieces = splitTop(a, '+');
  if (pieces.length > 1 && pieces.some((p) => LITERAL.test(p))) {
    const re = pieces.map((p) => { const m = LITERAL.exec(p); return m ? m[2].replace(/[.*+?^$()|[\]\\]/g, '\\$&') : '[a-z0-9_]+'; }).join('');
    return { literals: [], patterns: [re] };
  }
  // A ternary: only its two arms name sounds (the condition may compare other strings).
  const q = ternary(a);
  if (q) {
    const x = analyse(q[0]), y = analyse(q[1]);
    return { literals: [...x.literals, ...y.literals], patterns: [...x.patterns, ...y.patterns] };
  }
  // Everything else: every string literal in it (`||` and `??` defaults).
  const literals = [...a.matchAll(/(['"])([A-Za-z0-9_]+)\1/g)].map((m) => m[2]);
  return { literals, patterns: [] };
}
/** [then, else] of a top-level `c ? a : b`, or null. Skips `?.` and `??`. */
function ternary(s) {
  let depth = 0, quote = null, qAt = -1, nested = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth === 0 && c === '?') {
      if (s[i + 1] === '.' || s[i + 1] === '?') { i++; continue; }
      if (qAt < 0) qAt = i; else nested++;
    } else if (depth === 0 && c === ':' && qAt >= 0) {
      if (nested) { nested--; continue; }
      return [s.slice(qAt + 1, i), s.slice(i + 1)];
    }
  }
  return null;
}
function splitTop(s, sep) {
  const out = [];
  let depth = 0, quote = null, start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === sep && depth === 0) { out.push(s.slice(start, i)); start = i + 1; }
  }
  out.push(s.slice(start));
  return out;
}
const CALL = /\b(?:audio\.(?:play|loop|playMusic)|engine\.(?:play|loop|spot|setBed)|\.music\.(?:start|crossfade|prefetch))(?:\?\.)?\(/g;

describe('every sound the code names resolves', () => {
  it('resolves literal ids and matches built ids to manifest families', () => {
    const ids = [...MANIFEST.keys()];
    const known = (name) => !!resolve(name) || name in SONGS || IGNORE.has(name);
    const unknown = [];
    let literals = 0, patterns = 0;
    for (const { file, text } of SOURCES) {
      for (const m of text.matchAll(CALL)) {
        const open = m.index + m[0].length - 1;
        const { literals: lits, patterns: pats } = analyse(firstArg(text, open));
        const line = text.slice(0, m.index).split('\n').length;
        for (const name of lits) { literals++; if (!known(name)) unknown.push(`${file}:${line} '${name}'`); }
        for (const re of pats) {
          patterns++;
          const rx = new RegExp('^' + re + '$');
          if (!ids.some((id) => rx.test(id)) && !Object.keys(SONGS).some((k) => rx.test(k))) unknown.push(`${file}:${line} /${re}/`);
        }
      }
    }
    console.info(`[audio-coverage] grep: ${literals} literal ids, ${patterns} built-id patterns`);
    expect(literals).toBeGreaterThan(300);
    expect(patterns).toBeGreaterThanOrEqual(0);
    expect(unknown).toEqual([]);
  });

  it('never awaits audio', () => {
    for (const { file, text } of SOURCES) expect(/await\s+audio\./.test(text), file).toBe(false);
  });

  it('fetches nothing and creates no AudioContext on import', async () => {
    vi.resetModules();
    const fetchSpy = vi.fn(), AC = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('AudioContext', AC);
    vi.stubGlobal('webkitAudioContext', AC);
    try {
      await import('../src/audio/manifest.js');
      await import('../src/audio/engine.js');
      const { audio } = await import('../src/audio/audio.js');
      if (fs.existsSync(path.join(ROOT, 'src/audio/director.js'))) await import('../src/audio/director.js');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(AC).not.toHaveBeenCalled();
      expect(audio.ctx).toBeNull();
      expect(audio.x).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});

// ---------------------------------------------------------------- budgets (§11)

// One client downloads one format; Opus is the reference (AAC is a little larger, served to Safari).
const opusBytes = (e) => e.files.filter((f) => f.endsWith('.ogg')).reduce((s, f) => s + (size(f) || 0), 0);
const opusCount = (e) => e.files.filter((f) => f.endsWith('.ogg') && size(f) !== null).length;
function scopeTotals(scope) {
  let bytes = 0, requests = 0;
  for (const e of RAW.sounds) {
    if (streamed(e) || !scopesOf(e).includes(scope)) continue;
    bytes += opusBytes(e); requests += opusCount(e);
  }
  return { bytes, requests };
}

describe('audio budgets (existing files only)', () => {
  it('keeps public/audio within 64 MiB on disk and 32 MiB per client', () => {
    let disk = 0, client = 0;
    for (const e of RAW.sounds) for (const f of e.files) { const s = size(f) || 0; disk += s; if (f.endsWith('.ogg')) client += s; }
    console.info(`[audio-coverage] public/audio ${(disk / MiB).toFixed(1)} MiB on disk, ${(client / MiB).toFixed(1)} MiB per client (Opus)`);
    expect(disk).toBeLessThanOrEqual(64 * MiB);
    expect(client).toBeLessThanOrEqual(32 * MiB);
  });

  it('keeps boot small: the ui sounds, Nobu core moves and generic pickups, ≤ 200 KiB and ≤ 40 requests', () => {
    const boot = RAW.sounds.filter((e) => scopesOf(e).includes('boot'));
    for (const e of boot) expect(/^(ui_|sfx_nobu_(jump|land|bark|hurt|death|bite)$|sfx_pickup_|sfx_mask_lost$)/.test(e.id), e.id).toBe(true);
    // Counted from the manifest, so the request budget holds before the files exist.
    expect(boot.reduce((n, e) => n + e.files.filter((f) => f.endsWith('.ogg')).length, 0)).toBeLessThanOrEqual(40);
    const t = scopeTotals('boot');
    expect(t.bytes).toBeLessThanOrEqual(200 * KiB);
  });

  it('keeps each level scope ≤ 1.2 MiB and each boss scope ≤ 1.0 MiB (streamed music aside)', () => {
    for (const scope of RAW.scopes) {
      const { bytes } = scopeTotals(scope);
      if (scope.startsWith('level:')) expect(bytes, scope).toBeLessThanOrEqual(1.2 * MiB);
      if (scope.startsWith('boss:')) expect(bytes, scope).toBeLessThanOrEqual(1.0 * MiB);
    }
  });
});
