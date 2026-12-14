// The sound manifest as lookup tables. Pure: importing this module fetches nothing, creates no
// AudioContext and does not touch the DOM (tests/audio-coverage.test.js checks it).
// docs/audio/SOUND_ARCHITECTURE.md §2, §4 and §13.1.
import RAW from './sound_manifest.json';

/**
 * One on-disk entry (AUDIO_SPEC §9 field names) → the flat entry the engine and director read:
 * - `music: {bpm, beatsPerBar, bars, loopSeconds}` is spread onto the entry (`entry.bpm`, …);
 * - `spatial: false | "2d" | "3d"` becomes `entry.spatial`, true only for "3d" (a panned voice), with
 *   the on-disk value kept as `entry.spatialMode`;
 * - `fallback: null` (no synth stand-in) becomes an absent `fallback`.
 * `duck` ("impact" | "voice" | {db, holdMs}) and `minGapMs` stay as they are; GROUP_DEFAULTS below
 * turns them into `duckIds` and the per-id dedupe gaps.
 */
export function normalise(raw) {
  const e = { ...raw, ...(raw.music || {}) };
  e.spatialMode = raw.spatial || false;
  e.spatial = raw.spatial === '3d';
  if (e.fallback == null) delete e.fallback;
  return e;
}

/** Every manifest entry, normalised (see normalise()), in manifest order. */
export const SOUNDS = Object.freeze(RAW.sounds.map(normalise));

/** id → normalised manifest entry. */
export const MANIFEST = new Map(SOUNDS.map((e) => [e.id, e]));

/**
 * Legacy synth name → default manifest id (the manifest's `legacyMap`). Callers name manifest ids;
 * only the legacy names something still plays are here (tests/audio-coverage.test.js lists why):
 * loop synth fallbacks, `bossRoar` (resolved by boss key), and names other modules still pass.
 */
export const ALIAS = Object.freeze({ ...RAW.legacyMap });

// `legacyResolvers`: `bossRoar` picks the boss's own voice by `ctx.bossKey` (or a string
// `ctx.variant` that names a key of its table).
const RESOLVERS = {};
for (const [name, entries] of Object.entries(RAW.legacyResolvers || {})) {
  const table = {};
  for (const [key, id] of Object.entries(entries)) if (key !== 'by' && MANIFEST.has(id)) table[key] = id;
  RESOLVERS[name] = table;
}

/**
 * How `p` maps onto a sample for legacy names whose `p` never meant pitch (§4.5).
 * 'volume': gain × clamp(p, 0, 1.5) at rate 1. 'pitch' with `clamp`: rate = clamp(p, ...clamp).
 * The ids these names (and the call sites converted from them) reach carry the same mapping as
 * `pMode`/`pClamp` in their manifest entries, so naming the id plays exactly what the name did.
 */
export const P_MODES = Object.freeze({
  paw: { mode: 'volume' },
  ...Object.fromEntries(['whirr', 'roll', 'bossRoar', 'whoosh', 'sizzle', 'suck']
    .map((name) => [name, { mode: 'pitch', clamp: [0.7, 1.4] }])),
});

/**
 * Per-group engine settings the manifest does not carry (§4.3, §5.2): range in metres
 * (Infinity = never culled), panner refDistance and rolloff, and the dedupe minInterval in seconds.
 * `byId` overrides single ids (from the entries' `minGapMs`); `duckIds` are the one-shots whose
 * entry says `duck: "impact"` (the `impact` music duck). Voice lines duck music by bus
 * (`buses.voice.ducksMusicDb`), not per entry.
 */
const D = (range, ref = 3, rolloff = 1.4, minInterval = 0.02) => Object.freeze({ range, ref, rolloff, minInterval });
export const GROUP_DEFAULTS = Object.freeze({
  boss: D(Infinity, 6, 1.0),
  boss_voice: D(Infinity, 6, 1.0),
  enemy: D(30),
  prop: D(25),
  world: D(25),
  dogs: D(14),
  pickup: D(20),
  player: D(Infinity),
  player_steps: D(Infinity),
  ui: D(Infinity),
  ambience: D(Infinity, 2, 1.6),
  ambience_spot: D(Infinity, 6, 1.0),
  music: D(Infinity),
  stinger: D(Infinity),
  default: D(35),
  /** World loops: equalpower, ref 2 m, rolloff 1.6 (§5.2). */
  worldLoop: D(25, 2, 1.6),
  byId: Object.freeze(Object.fromEntries(SOUNDS.filter((e) => e.minGapMs > 0)
    .map((e) => [e.id, Object.freeze({ minInterval: e.minGapMs / 1000 })]))),
  duckIds: Object.freeze(SOUNDS.filter((e) => e.duck === 'impact').map((e) => e.id)),
});

/** The engine settings for one entry: its group's defaults with the per-id overrides applied. */
export function defaultsFor(entry) {
  const g = GROUP_DEFAULTS[entry?.group] || GROUP_DEFAULTS.default;
  const base = entry?.loop && entry.group === 'world' ? GROUP_DEFAULTS.worldLoop : g;
  const own = GROUP_DEFAULTS.byId[entry?.id];
  return own ? { ...base, ...own } : base;
}

const idsMatching = (re) => [...MANIFEST.keys()].filter((id) => re.test(id)).sort();
/**
 * Dynamic id families: ids that code builds from a variable (`'sfx_nobu_step_' + surface`).
 * The coverage test checks that every template it finds in src/ matches members of one of these.
 */
export const FAMILIES = Object.freeze({
  'sfx_nobu_step_${surface}': idsMatching(/^sfx_nobu_step_[a-z]+$/),
  'sfx_nobu_death_${kind}': idsMatching(/^sfx_nobu_death_[a-z]+$/),
  'sfx_nobu_idle_${idle}': idsMatching(/^sfx_nobu_idle_[a-z_]+$/),
  'sfx_dog_${breed}_bark': idsMatching(/^sfx_dog_[a-z]+_bark$/),
  'sfx_dog_${breed}_whimper': idsMatching(/^sfx_dog_[a-z]+_whimper$/),
  'sfx_boss_${boss}_defeat': idsMatching(/^sfx_boss_(bird|cat|cone|titan|queen)_defeat$/),
  'sfx_boss_${boss}_ult_charge': idsMatching(/^sfx_boss_(bird|cat|cone|titan|queen)_ult_charge$/),
  'sfx_boss_${boss}_ult_release': idsMatching(/^sfx_boss_(bird|cat|cone|titan|queen)_ult_release$/),
  'vo_boss_${boss}_hurt': idsMatching(/^vo_boss_[a-z]+_hurt$/),
  'mus_boss_${boss}_${phase}': idsMatching(/^mus_boss_[a-z]+_p[12]$/),
  'mus_level${n}': idsMatching(/^mus_level\d$/),
  'amb_${bed}': idsMatching(/^amb_[a-z_]+$/),
  'sfx_amb_${spot}': idsMatching(/^sfx_amb_[a-z_]+$/),
});

/** The synth recipe an entry falls back to (`fallback: "synth:<recipe>"`), or null. */
export function fallbackRecipe(entry) {
  const f = entry?.fallback;
  return typeof f === 'string' && f.startsWith('synth:') ? f.slice(6) : null;
}

/**
 * name → {id, entry, pMode, clamp, synth}, or null for an unknown name.
 * - A manifest id resolves to itself; `synth` is its fallback recipe, `pMode`/`clamp` its entry's
 *   `pMode`/`pClamp` (pitch, unclamped, by default).
 * - A legacy name goes through ALIAS (`bossRoar` by boss key); `synth` is the legacy recipe.
 */
export function resolve(name, ctx = {}) {
  const own = MANIFEST.get(name);
  if (own) return { id: name, entry: own, pMode: own.pMode || 'pitch', clamp: own.pClamp || null, synth: fallbackRecipe(own) };
  let id = ALIAS[name];
  if (!id) return null;
  const table = RESOLVERS[name];
  if (table) {
    const key = typeof ctx.variant === 'string' && table[ctx.variant] ? ctx.variant : ctx.bossKey;
    id = (key && table[key]) || table.default || id;
  }
  const mode = P_MODES[name];
  return { id, entry: MANIFEST.get(id) || null, pMode: mode?.mode || 'pitch', clamp: mode?.clamp || null, synth: name };
}

let pickedExt = null;
/** 'ogg' (Opus) where the browser plays it, else 'm4a' (AAC). Probed once, lazily. */
export function pickExt() {
  if (pickedExt) return pickedExt;
  let ok = '';
  try {
    if (typeof document !== 'undefined') ok = document.createElement('audio').canPlayType?.('audio/ogg; codecs="opus"') || '';
  } catch { /* no media element: AAC */ }
  pickedExt = ok ? 'ogg' : 'm4a';
  return pickedExt;
}

const BASE = (() => {
  try { return import.meta.env?.BASE_URL ?? '/'; } catch { return '/'; }
})();

/** URLs of an entry's files in one format, one per variant, in variant order. */
export function urlsFor(entry, ext = pickExt()) {
  return (entry?.files || []).filter((f) => f.endsWith('.' + ext)).map((f) => BASE + f);
}

/** The scopes of an entry as an array (`scope` is a string or an array). */
export const scopesOf = (entry) => [].concat(entry?.scope ?? []);

/** Entries (normalised) that belong to any of the given scopes. */
export function entriesInScopes(names) {
  const want = new Set(names);
  return SOUNDS.filter((e) => scopesOf(e).some((s) => want.has(s)));
}

/** Buses and scopes as declared by the manifest. */
export const BUSES = RAW.buses;
export const SCOPES = RAW.scopes;
export const LEGACY_RESOLVERS = RAW.legacyResolvers;
export const LEGACY_CALL_SITE_OVERRIDES = RAW.legacyCallSiteOverrides;
