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
import { ALIAS, FAMILIES, GROUP_DEFAULTS, MANIFEST, P_MODES, SOUNDS, normalise, resolve, scopesOf } from '../src/audio/manifest.js';
import { SYNTH_RECIPES } from '../src/audio/audio.js';
import { SONGS } from '../src/audio/songs.js';
import { SPEAKERS } from '../src/story/script.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const ALL_READY = fs.existsSync(path.join(ROOT, 'docs/audio/.files_ready')) || process.env.AUDIO_STRICT_FILES === '1';
const KiB = 1024, MiB = 1024 * 1024;
const size = (f) => { try { return fs.statSync(path.join(PUBLIC, f)).size; } catch { return null; } };
// Music loops sit outside the scope budgets (SOUND_ARCHITECTURE §11: "music streams separately");
// the one decoded, clock-locked track has its own cap below.
const musicLoop = (e) => e.bus === 'music' && e.loop;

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
      if (e.fallback !== null) {
        expect(e.fallback, e.id).toMatch(/^(synth|legacy):[A-Za-z0-9_]+$/);
        // Music falls back to a synth song (SONGS key), everything else to a recipe.
        const name = e.fallback.slice(e.fallback.indexOf(':') + 1);
        const known = e.bus === 'music' ? name in SONGS : recipes.has(name);
        expect(known, e.id + ' ' + e.fallback).toBe(true);
      }
      if (e.variants > 1) expect(e.files.length, e.id).toBe(e.variants * 2);
      for (const f of e.files) expect(f, e.id).toMatch(/^audio\/(music|ui|sfx|ambience|voice)\/[a-z0-9_]+\.(ogg|m4a)$/);
    }
  });

  // AUDIO_SPEC §9 "Manifest field names". `source` keeps the generator's own parameter names
  // (flow_id, generation_id, settings.duration_seconds), as in the AUDIO_SPEC §7 example.
  it('uses the AUDIO_SPEC §9 field names and shapes on disk', () => {
    const camel = /^[a-z][a-zA-Z0-9]*$/;
    const keysOf = (o, where, out = []) => {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
      for (const [k, v] of Object.entries(o)) {
        out.push([where + '.' + k, k]);
        if (k !== 'source') keysOf(v, where + '.' + k, out);
      }
      return out;
    };
    for (const k of Object.keys(RAW)) expect(k, 'top-level key').toMatch(camel);
    for (const [where, k] of keysOf(RAW.buses, 'buses')) expect(k, where).toMatch(camel);
    // Durations and gaps carry their unit: a repeat gap is `minGapMs`, never minInterval/min_gap.
    const banned = ['minInterval', 'min_gap', 'minGap', 'ducking', 'positional', 'is3d'];
    const FLAT_MUSIC = ['bpm', 'beatsPerBar', 'bars', 'loopSeconds'];
    for (const e of RAW.sounds) {
      for (const [where, k] of keysOf(e, e.id)) {
        expect(k, where).toMatch(camel);
        expect(banned, where).not.toContain(k);
      }
      // fallback: "synth:<name>" | "legacy:<name>" | null, always present (checked above)
      expect('fallback' in e, e.id + ' fallback').toBe(true);
      // spatial: false | "2d" | "3d"
      expect([false, '2d', '3d'], e.id + ' spatial').toContain(e.spatial);
      // duck: "impact" | "voice" | { db, holdMs }
      if (e.duck !== undefined) {
        if (typeof e.duck === 'string') expect(['impact', 'voice'], e.id + ' duck').toContain(e.duck);
        else {
          expect(Object.keys(e.duck).sort(), e.id + ' duck').toEqual(['db', 'holdMs']);
          expect(e.duck.db, e.id).toBeLessThan(0);
          expect(e.duck.holdMs, e.id).toBeGreaterThanOrEqual(0);
        }
      }
      if (e.minGapMs !== undefined) expect(Number.isInteger(e.minGapMs) && e.minGapMs > 0, e.id + ' minGapMs').toBe(true);
      if (e.pMode !== undefined) expect(['pitch', 'volume'], e.id + ' pMode').toContain(e.pMode);
      if (e.pClamp !== undefined) {
        expect(e.pMode, e.id + ' pClamp needs pMode pitch').toBe('pitch');
        expect(e.pClamp.length === 2 && e.pClamp[0] > 0 && e.pClamp[0] < e.pClamp[1], e.id + ' pClamp').toBe(true);
      }
      // music: { bpm, beatsPerBar, bars, loopSeconds }, only on music loops
      if (e.music !== undefined) {
        expect(e.bus === 'music' && e.loop, e.id + ' music block on a music loop').toBe(true);
        expect(Object.keys(e.music).sort(), e.id).toEqual([...FLAT_MUSIC].sort());
        for (const k of FLAT_MUSIC) expect(e.music[k] > 0, e.id + ' music.' + k).toBe(true);
      }
      // Music timing lives only in the block: no flat copy that could drift from it.
      for (const k of FLAT_MUSIC) expect(k in e, e.id + ' flat ' + k + ' (use music.' + k + ')').toBe(false);
    }
    // Ducks and gaps that used to live in manifest.js now come from the entries.
    expect(GROUP_DEFAULTS.duckIds.length).toBeGreaterThan(0);
    for (const id of GROUP_DEFAULTS.duckIds) expect(RAW.sounds.find((e) => e.id === id)?.duck, id).toBe('impact');
    expect(GROUP_DEFAULTS.byId.sfx_explosion.minInterval).toBeCloseTo(0.09);
    expect(GROUP_DEFAULTS.byId.ui_tally_tick.minInterval).toBeCloseTo(0.03);
  });

  it('normalises entries on load to the flat fields the engine and director read', () => {
    const l5 = MANIFEST.get('mus_level5');
    expect([l5.bpm, l5.beatsPerBar, l5.bars, l5.loopSeconds, l5.clockLocked]).toEqual([128, 4, 31, 58.125, true]);
    for (const raw of RAW.sounds) {
      const e = MANIFEST.get(raw.id);
      expect(e.spatial, raw.id).toBe(raw.spatial === '3d');
      expect(e.spatialMode, raw.id).toBe(raw.spatial);
      if (raw.fallback === null) expect('fallback' in e, raw.id).toBe(false);
      else expect(e.fallback, raw.id).toBe(raw.fallback);
      if (raw.music) for (const [k, v] of Object.entries(raw.music)) expect(e[k], raw.id + ' ' + k).toBe(v);
    }
    expect(SOUNDS.map((e) => e.id)).toEqual(RAW.sounds.map((e) => e.id));
    expect(normalise({ id: 'x', spatial: '2d', fallback: null }).spatial).toBe(false);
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
      const m = e.music;
      expect(Number.isInteger(m.bars) && m.bars > 0, e.id).toBe(true);
      expect(m.beatsPerBar, e.id).toBe(4);
      expect(m.loopSeconds, e.id).toBeCloseTo((m.bars * 60 * m.beatsPerBar) / m.bpm, 5);
      expect(e.clockLocked, e.id).toBe(e.id === 'mus_level5');
    }
    const l5 = RAW.sounds.find((e) => e.id === 'mus_level5').music;
    expect([l5.bpm, l5.bars, l5.loopSeconds]).toEqual([128, 31, 58.125]);
    expect(l5.bpm).toBe(SONGS.level5.bpm); // the transport that MarketClock reads
  });
});

/**
 * Legacy synth names (audio.js SYNTH_RECIPES) are recipes, not ids: callers name manifest ids, and
 * ALIAS keeps only the names something still plays. These call sites keep a legacy name on purpose.
 * Key `file:name`; every entry must still be in use, so the list only shrinks.
 */
const LOOP = 'synth fallback while its loop sample is not playing (SOUND_ARCHITECTURE §5.4): the name is the recipe';
const ROAR = 'resolved at runtime by the boss key (legacyResolvers.bossRoar)';
const LEGACY_CALLS = {
  'src/player/player.js:gust': LOOP,
  'src/player/rideMotion.js:whirr': LOOP,
  'src/entities/chaser.js:suck': LOOP,
  'src/entities/chaser.js:whirr': LOOP,
  'src/entities/props2.js:whirr': LOOP,
  'src/entities/props2.js:roll': LOOP,
  'src/entities/environment.js:roll': LOOP,
  'src/entities/river.js:suck': LOOP,
  'src/entities/river.js:sizzle': LOOP,
  'src/bosses/evilCone.js:suck': LOOP,
  'src/game/session.js:bossRoar': ROAR,
  'src/game/rushSession.js:bossRoar': ROAR,
  'src/bosses/common.js:bossRoar': ROAR + ' (BaseBoss.roar() for a boss with no BOSS_VOICE)',
  'src/levels/l1CoconutChase.js:roll': 'chase-start rumble; its id is the loop sfx_enemy_coconut_roll_loop, not wired here yet (legacyCallSiteOverrides)',
  'src/bosses/queenArena.js:blipLow': 'Crash warning blip; its id sfx_world_alarm_beep falls back to beep, not blipLow (legacyCallSiteOverrides)',
  'src/bosses/pumpQueen.js:blipLow': 'Crash warning blips, as queenArena.js (queen-powers counts three)',
  'src/game/trailMenus.js:menu': 'trailMenus.js belonged to another package in this pass; ui_move / ui_back next',
};
/** ALIAS names no src call site uses, and who still needs them. */
const ENGINE_TEST = 'tests/audio-engine.test.js plays or resolves it through the sample engine';
const ALIAS_KEPT_FOR = { jump: ENGINE_TEST, break: ENGINE_TEST, bark: ENGINE_TEST, whoosh: ENGINE_TEST, paw: ENGINE_TEST, stomp: ENGINE_TEST };

describe('legacy names', () => {
  it('maps each legacy name still in use to a real id whose fallback is that recipe', () => {
    expect(SYNTH_RECIPES).toHaveLength(70); // every recipe stays: they are the fallbacks
    for (const [name, id] of Object.entries(ALIAS)) {
      expect(SYNTH_RECIPES, name).toContain(name);
      expect(MANIFEST.has(id), name + ' → ' + id).toBe(true);
    }
    for (const name of Object.keys(P_MODES)) expect(Object.keys(ALIAS)).toContain(name);
    for (const id of GROUP_DEFAULTS.duckIds) expect(MANIFEST.has(id), id).toBe(true);
    // A name's default id plays its recipe, except where one id stands for two names (gust → sfx_whoosh).
    for (const [name, id] of Object.entries(ALIAS)) {
      const legacy = MANIFEST.get(id).legacy || [];
      expect(legacy, name + ' → ' + id).toContain(name);
    }
  });

  it('gives the id a legacy name reaches the same p mapping, so naming the id plays the same', () => {
    for (const name of Object.keys(P_MODES)) {
      const a = resolve(name), b = resolve(ALIAS[name]);
      expect([b.pMode, b.clamp], name + ' → ' + ALIAS[name]).toEqual([a.pMode, a.clamp]);
    }
    expect(resolve('sfx_world_outflow_gurgle')).toMatchObject({ pMode: 'volume', clamp: null });
    expect(resolve('sfx_nobu_jump')).toMatchObject({ pMode: 'pitch', clamp: null });
  });

  it('names real ids in legacyResolvers and legacyCallSiteOverrides', () => {
    // Their values may be annotated ("sfx_x (note)", "(remove: ...)", "sfx_dog_<breed>_bark").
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
      expect(ALIAS, name).toHaveProperty(name);
      for (const [key, value] of Object.entries(table)) if (key !== 'by') check(value, name + '.' + key);
    }
    // An override is an unconverted site: its legacy name must still be allowed there.
    for (const o of RAW.legacyCallSiteOverrides) {
      check(o.id, o.legacy + ' @ ' + o.site);
      for (const [, file] of o.site.matchAll(/(src\/[\w/]+\.js)/g)) expect(LEGACY_CALLS, o.legacy + ' @ ' + file).toHaveProperty(file + ':' + o.legacy);
    }
  });

  it('resolves bossRoar by boss key, ids to themselves, and nothing else', () => {
    expect(resolve('bossRoar', { bossKey: 'cat' }).id).toBe('vo_boss_cat_yowl');
    expect(resolve('bossRoar', { bossKey: 'titan' }).id).toBe('vo_boss_titan_voice');
    expect(resolve('bossRoar').id).toBe('sfx_boss_intro_impact');
    expect(resolve('menu')).toMatchObject({ id: 'ui_move', synth: 'menu' });
    expect(resolve('sfx_nobu_jump')).toMatchObject({ id: 'sfx_nobu_jump', synth: 'jump' });
    expect(resolve('chime')).toBeNull(); // pruned: callers name sfx_pickup_chime, sfx_world_shutter, …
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
// `audio.play`, `audio?.play?.` (controlsScreen) and the bosses' `this.cue(id, p, opts)`.
const CALL = /\b(?:audio\??\.(?:play|loop|playMusic)|engine\.(?:play|loop|spot|setBed)|\.music\.(?:start|crossfade|prefetch)|\.cue)(?:\?\.)?\(/g;
/** Every name a play/cue call site can pass: [file, line, name] for each literal. */
function oneShotLiterals() {
  const out = [];
  for (const { file, text } of SOURCES) {
    for (const m of text.matchAll(CALL)) {
      if (!/(?:play|cue)(?:\?\.)?\($/.test(m[0]) || /playMusic/.test(m[0])) continue;
      const line = text.slice(0, m.index).split('\n').length;
      for (const name of analyse(firstArg(text, m.index + m[0].length - 1)).literals) out.push([file, line, name]);
    }
  }
  return out;
}
const isLegacy = (name) => SYNTH_RECIPES.includes(name) && !MANIFEST.has(name);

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

  it('names manifest ids at call sites; a legacy name only where LEGACY_CALLS says why', () => {
    const used = new Set(), stray = [];
    for (const [file, line, name] of oneShotLiterals()) {
      if (!isLegacy(name)) continue;
      const key = file + ':' + name;
      if (LEGACY_CALLS[key]) used.add(key);
      else stray.push(`${file}:${line} '${name}' → ${resolve(name)?.id ?? 'no alias: name the id whose fallback is synth:' + name}`);
    }
    expect(stray).toEqual([]);
    // The allowlist only shrinks: an entry nobody uses any more must go.
    expect(Object.keys(LEGACY_CALLS).filter((k) => !used.has(k))).toEqual([]);
    // Every ALIAS name is still played by a listed site, or kept for a stated reason.
    const played = new Set([...used].map((k) => k.slice(k.lastIndexOf(':') + 1)));
    for (const name of Object.keys(ALIAS)) expect(played.has(name) || !!ALIAS_KEPT_FOR[name], name + ' is unused: prune it from legacyMap').toBe(true);
    for (const name of Object.keys(ALIAS_KEPT_FOR)) expect(played.has(name), name + ' is played in src: drop it from ALIAS_KEPT_FOR').toBe(false);
    // Names carried as data and played through a variable (ui.js plays SPEAKERS[who].blip).
    for (const [who, sp] of Object.entries(SPEAKERS)) expect(MANIFEST.has(sp.blip), who + ' blip ' + sp.blip).toBe(true);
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
    if (musicLoop(e) || !scopesOf(e).includes(scope)) continue;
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

  // Ambience beds are fetched with their scope and decoded whole (only music streams), so they
  // count here, at 64k stereo Opus. The limits are the largest scope measured once all 402 sounds
  // were in (level:1 2.02 MiB, boss:queen and boss:titan 1.30 MiB) plus 15% headroom (§11).
  const LEVEL_SCOPE_BUDGET = 2.33 * MiB, BOSS_SCOPE_BUDGET = 1.5 * MiB;
  it('keeps each level scope ≤ 2.33 MiB and each boss scope ≤ 1.5 MiB (music aside)', () => {
    for (const scope of RAW.scopes) {
      const { bytes } = scopeTotals(scope);
      if (scope.startsWith('level:')) expect(bytes, scope).toBeLessThanOrEqual(LEVEL_SCOPE_BUDGET);
      if (scope.startsWith('boss:')) expect(bytes, scope).toBeLessThanOrEqual(BOSS_SCOPE_BUDGET);
    }
  });

  it('keeps each clock-locked music track ≤ 1 MiB, since it is fetched and decoded whole', () => {
    const locked = RAW.sounds.filter((e) => e.bus === 'music' && e.clockLocked);
    for (const e of locked) expect(opusBytes(e), e.id).toBeLessThanOrEqual(1 * MiB);
  });
});
