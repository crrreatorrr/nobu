// Music director (SOUND_ARCHITECTURE.md §6, §7, §9). A pure state machine over the sample engine:
// gameplay keeps calling audio.playMusic(legacyKey) / stopMusic(); the director maps each request to a
// sample track using the game's context, polls the game for ducks, boss stages, low health, beds,
// spot sweeteners and load scopes, and silences the legacy step sequencer (audio.songMuted) only while
// a sample track is audible. With no sample engine (tests, no unlock yet, failed load) it touches
// nothing, so the synth plays exactly as before.
//
// Importing this file has no side effect besides registering the director with audio.setDirector?.().
// It never fetches, never creates an AudioContext and never touches the DOM at import time.
import { audio } from './audio.js';
import { SOUNDS } from './manifest.js';

// ---------------------------------------------------------------------------------------------
// Tables

// Music metadata comes straight from each manifest entry's §9 `music` block (bpm, beatsPerBar, bars,
// loopSeconds) plus its `clockLocked` flag (manifest.js): there is no second copy to drift. Bars are the measured whole bars of
// each file (31, 29, 24, 23 or 20 for some loops; Level 5 is 31 bars = 58.125 s), never an assumed 32.
// The deck's Track.meta (built from the same entry) wins when the engine supplies it.
export const MUSIC_META = Object.freeze(Object.fromEntries(SOUNDS
  .filter((e) => e.bus === 'music' && e.loop && e.music?.bpm > 0)
  .map((e) => [e.id, Object.freeze({
    bpm: e.music.bpm, bars: e.music.bars, beatsPerBar: e.music.beatsPerBar || 4,
    loopSeconds: e.music.loopSeconds > 0 ? e.music.loopSeconds : null, clockLocked: !!e.clockLocked,
  })])));

export function trackMeta(id, track = null) {
  const m = track?.meta || MUSIC_META[id];
  if (!m || !(m.bpm > 0)) return null;
  const beatsPerBar = m.beatsPerBar || 4;
  const bars = m.bars > 0 ? Math.round(m.bars) : null;
  const loopSeconds = m.loopSeconds > 0 ? m.loopSeconds : bars ? bars * 60 * beatsPerBar / m.bpm : null;
  return { bpm: m.bpm, beatsPerBar, bars, loopSeconds, clockLocked: !!m.clockLocked };
}

// The next bar (or beat) line of a looping track, in context time. `pos` is the song position at
// context time `after` (seconds from bar 1, wrapped or not) and `rate` the track's playback rate
// (legacy rate × semitone factor: invincibility ×1.35, gauntlet ×1.08, +1 st ×1.0595), so a line
// `d` song seconds away is `d / rate` context seconds away. The position is taken modulo the loop:
// when the loop seam comes before the next line (a trailing part bar, or a loop that wraps during
// the wait), the seam is the boundary, because the seam is bar 1 again. A track scheduled to start
// later (pos < 0) has its first line at its start.
export function nextLine(meta, pos, rate, unit = 'bar', after = 0) {
  if (!meta || !(meta.bpm > 0) || !(rate > 0) || !Number.isFinite(pos)) return null;
  const len = (60 / meta.bpm) * (unit === 'bar' ? meta.beatsPerBar || 4 : 1);
  const L = meta.loopSeconds > 0 ? meta.loopSeconds : 0;
  const p = L && pos >= 0 ? pos % L : pos;
  let b = Math.ceil(p / len - 1e-9) * len;
  if (L && p >= 0 && b > L - 1e-6) b = L;
  return after + (b - p) / rate;
}

// The manifest's `legacySong` defaults (§6.2, last row). `boss:<key>` means that boss's stage plan.
export const LEGACY_SONG = {
  title: 'mus_title', map: 'mus_map', cutscene: 'mus_cutscene', victory: 'mus_victory',
  level1: 'mus_level1', level2: 'mus_level2', level3: 'mus_level3', level4: 'mus_level4', level5: 'mus_level5', level6: 'mus_level6',
  boss: 'boss:bird', finalBoss: 'boss:cone', boss4: 'boss:titan', boss5: 'boss:queen',
  mus_kennel: 'mus_kennel',
};
export const STINGERS = { complete: 'stg_level_complete', gameOver: 'stg_game_over' };
const TRACK_STATE = { title: 'title', map: 'map', cutscene: 'cutscene', victory: 'victory', mus_kennel: 'kennel' };

// Per-boss stage plans (§6.5). `+1st` = one semitone up with a +2 dB high shelf.
const P1 = { part: 'p1', semitones: 0, highShelfDb: 0 };
const P1_UP = { part: 'p1', semitones: 1, highShelfDb: 2 };
const P2 = { part: 'p2', semitones: 0, highShelfDb: 0 };
const P2_UP = { part: 'p2', semitones: 1, highShelfDb: 2 };
export const BOSS_PLANS = {
  bird: { stages: [P1, P1_UP, P2] },
  cat: { stages: [P1, P1_UP, P2] },
  cone: { stages: [P1, P1_UP, P2] },
  titan: { stages: [P1, P1_UP, P2] },
  queen: { stages: [P1, P1_UP, P2, P2_UP], sweep: { 4: 2.5 } },
};
// The resolved steps, built once: planStep() runs every frame of a fight and must not allocate.
const PLAN_STEPS = Object.fromEntries(Object.entries(BOSS_PLANS).map(([key, plan]) => [key,
  plan.stages.map((s) => Object.freeze({ id: `mus_boss_${key}_${s.part}`, semitones: s.semitones, highShelfDb: s.highShelfDb }))]));
export function planStep(key, stage) {
  const steps = PLAN_STEPS[key] || PLAN_STEPS.bird;
  return steps[Math.max(0, Math.min(steps.length, stage | 0 || 1) - 1)];
}

export const ARENA_BOSS = { boss1: 'bird', boss2: 'cat', boss3: 'cone', boss4: 'titan', boss5: 'queen' };

// §7: theme → bed and spot sweetener. Zone beds come from stage.bedZones (P3).
export const THEME_BEDS = {
  1: { bed: 'amb_jungle', spot: 'sfx_amb_jungle_bird' },
  house: { bed: 'amb_house', spot: 'sfx_amb_house_spot' },
  2: { bed: 'amb_canyon', spot: 'sfx_amb_canyon_hawk' },
  cave: { bed: 'amb_cave', spot: 'sfx_amb_cave_drip' },
  3: { bed: 'amb_factory', spot: 'sfx_amb_factory_clank' },
  4: { bed: 'amb_laundry', spot: 'sfx_amb_laundry_buzz' },
  river: { bed: 'amb_river', spot: 'sfx_amb_river_frog' },
  5: { bed: 'amb_pipeline', spot: 'sfx_amb_pipeline_bell' },
  boss1: { bed: 'amb_arena_cliff' },
  boss2: { bed: 'amb_arena_litterbox' },
  boss3: { bed: 'amb_arena_throne' },
  boss4: { bed: 'amb_arena_livingroom' },
  boss5: { bed: 'amb_arena_candle' },
};
const MENU_BEDS = { map: { bed: 'amb_map', spot: 'sfx_amb_map_gull' }, kennel: { bed: 'amb_kennel', spot: 'sfx_amb_kennel_chime' } };
const NO_BED_STATES = new Set(['title', 'cutscene', 'credits', 'gameover']);
const STAGE_STATES = new Set(['play', 'pause', 'wardrobe', 'complete']);

// Ducks (§3). `db: 0` releases a key, so the filter-only low-health request uses a hair of gain.
const DUCK = {
  pause: { db: -8, lowpassHz: 900, attack: 0.15, release: 0.3 },
  pause_ambience: { db: -10, attack: 0.15, release: 0.3, bus: 'ambience' }, // §9
  dialogue: { db: -6, attack: 0.03, release: 0.3 },
  dying: { db: -10, lowpassHz: 2000, attack: 0.2, release: 0.6 },
  // A maskless Nobu can spend a whole fight at one hit from death, so this stays gentle (4 kHz, not
  // the 1.2 kHz in SOUND_ARCHITECTURE §6.4): the boss theme must stay clear while the heartbeat warns.
  low_health: { db: -1.5, lowpassHz: 4000, attack: 0.5, release: 0.4 },
  boss_intro: { db: -18, attack: 0.4, release: 0.4 },
  ult: { db: -3, attack: 0.3, release: 0.3 },
  // The boss's last hit is open (final stage, hp 1, vulnerable): the music thins over a slow 1.5 s
  // so the killing blow lands in near-silence. Released if the window closes or Nobu dies.
  last_hit: { db: -6, lowpassHz: 5000, attack: 1.5, release: 0.5 },
};
const EVOLVE = { db: -10, from: 8000, to: 500, dur: 1.9, release: 0.3 };
const MOODS = {
  dark: { lowpassHz: 700, gainDb: -4 },
  frenzy: { semitones: 1, highShelfDb: 3 },
  void: { lowpassHz: 2500 },
};
const NO_MOOD = {};
const FLAT_TONE = { semitones: 0, highShelfDb: 0, lowpassHz: 20000, gainDb: 0 };
const LOW_HEALTH_ENTER = 0.4;
const HEARTBEAT = 'sfx_boss_heartbeat_loop';
// The heartbeat's −8 dB (§9) is the manifest entry's gainDb; the loop itself plays at volume 1.
const HEARTBEAT_OPTS = { key: 'low_health', volume: 1 };
const SPOT_GAP = [4, 12];
const SPOT_OPTS = { minDist: 10, maxDist: 30 };
const TITLE_BOOT_DELAY = 3;
const LOG_MAX = 50;
const AUDIO_LOG_MAX = 1000;
// §9 music timing: the next bar at least 0.1 s ahead, the next beat when that bar is more than
// 2.5 s away; a boss's track change (p1 → p2) crossfades over 0.4 s carrying the play offset.
const LEAD = 0.1;
const MAX_BAR_WAIT = 2.5;
const BOSS_XFADE = 0.4;
// The clock-locked track follows the game's MarketClock: a drift over 30 ms held for 3 frames
// re-locks it on the next bar with a short equal-power crossfade.
const LOCK_DRIFT = 0.03;
const LOCK_FRAMES = 3;
const LOCK_XFADE = 0.12;
// §9 final-blow near-silence, passed to engine.hush (its defaults are the same values).
const HUSH = { holdMs: 220, keep: ['boss', 'boss_voice'], musicDb: -30, ambienceDb: -30, sfxDb: -12, attack: 0.01, release: 0.3 };
const HUSH_CUES = 0.26; // the boss voice and stg_boss_defeated, with the bosses' own defeat cue
const mod = (x, L) => ((x % L) + L) % L;

// ---------------------------------------------------------------------------------------------
// Snapshot: everything the director reads from the game, as plain values.

function blankSnapshot() {
  return {
    state: null, held: false, talking: false, themeKey: null, themeMusic: null, bedZone: null, sessionPhase: null,
    def: { gauntlet: false, bossKey: null, bonus: false },
    remix: false, rush: false, trial: false, dying: false,
    boss: null, mask: 0, guardCharges: 0, invincibleT: 0,
    clockT: null, clockRate: 1,
    legacy: { name: null, rate: 1 },
    // spare nested objects, reused every frame (boss is either null or _boss)
    _boss: { ref: null, key: null, phase: 1, stages: 3, hp: 0, vulnerable: false, active: false, defeated: false,
      evolving: null, ultReady: false, ulting: false, musicMood: null, pos: null },
    _ev: { ref: null, n: 0, t: 0, burst: false },
    _themeRaw: undefined,
  };
}

// Fills `out` (a new object when omitted). The director passes the same object every frame, so a
// frame allocates nothing here.
export function snapshot(game, synth = audio, out = blankSnapshot()) {
  const s = game?.session || null;
  const stage = s?.stage || game?.stage || null;
  const boss = s?.boss || null;
  const player = game?.player;
  const body = player?.body;
  let bedZone = null;
  const zones = stage?.bedZones;
  if (Array.isArray(zones) && zones.length) {
    // Nobu's track position: physics keeps body.s current; project the position if it is missing.
    const pos = player?.pos;
    let at = Number.isFinite(body?.s) ? body.s : null;
    if (at === null && pos && stage?.track?.project) at = stage.track.project(pos.x, pos.z)?.s ?? null;
    const y = pos?.y;
    if (at !== null) {
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (at >= z.s0 && at <= z.s1 && (z.y0 == null || !(y < z.y0)) && (z.y1 == null || !(y > z.y1))) { bedZone = z.bed || null; break; }
      }
    }
  }
  out.state = game?.state ?? null;
  out.held = !!game?.held;
  out.talking = !!game?.ui?.talking;
  const raw = stage?.themeKey;
  if (raw !== out._themeRaw) { out._themeRaw = raw; out.themeKey = raw != null ? String(raw) : null; }
  out.themeMusic = stage?.gauntletInfo?.music || stage?.theme?.music || null;
  out.bedZone = bedZone;
  out.sessionPhase = s?.phase ?? null;
  const def = s?.def;
  out.def.gauntlet = !!def?.gauntlet; out.def.bossKey = def?.bossKey ?? null; out.def.bonus = !!def?.bonus;
  out.remix = !!(stage?.remix || (s?.remix && s?.phase !== 'boss'));
  out.rush = !!s?.rush; out.trial = !!s?.trial; out.dying = !!s?.dying;
  if (boss) {
    const b = out._boss;
    b.ref = boss; b.key = boss.key || def?.bossKey || null;
    b.phase = boss.phase | 0 || 1; b.stages = boss.stages | 0 || 3;
    b.hp = Number.isFinite(boss.hp) ? boss.hp : 0; b.vulnerable = !!boss.vulnerable;
    b.active = !!boss.active; b.defeated = !!boss.defeated;
    const ev = boss.evolving;
    if (ev) { const e = out._ev; e.ref = ev; e.n = ev.n; e.t = ev.t || 0; e.burst = !!ev.burst; b.evolving = e; } else b.evolving = null;
    b.ultReady = !!boss.ultReady; b.ulting = !!boss.ulting; b.musicMood = boss.musicMood || null; b.pos = boss.pos || null;
    out.boss = b;
  } else out.boss = null;
  out.mask = s?.mask ?? 0;
  out.guardCharges = player?.guardCharges ?? 0;
  out.invincibleT = s?.invincibleT ?? 0;
  const clock = stage?.marketClock;
  out.clockT = Number.isFinite(clock?.t) ? clock.t : null; out.clockRate = clock?.rate > 0 ? clock.rate : 1;
  out.legacy.name = synth?.songName ?? null; out.legacy.rate = synth?.rate ?? 1;
  return out;
}

// §6.2: a legacy request in context → target. First match wins.
export function resolveRequest(name, snap = {}) {
  if (name == null) return { state: 'silent' };
  const theme = snap.themeKey, jukebox = snap.state === 'kennel';
  if (!jukebox) {
    const b = snap.boss;
    if (name === 'cutscene' && snap.sessionPhase === 'boss' && b && !b.active && !b.defeated && snap.state !== 'cutscene') return { state: 'boss_intro', name };
    if ((name === 'level1' || name === 'level3' || name === 'level4') && snap.def?.gauntlet) return { state: 'gauntlet', name, track: LEGACY_SONG[name] };
    if (name === 'level1' && theme === 'house') return { state: 'bonus', name, track: 'mus_ride' };
    if (name === 'level3' && theme === 'cave') return { state: 'bonus', name, track: 'mus_cave' };
    if (name === 'boss' && (theme === 'boss2' || snap.def?.bossKey === 'cat')) return { state: 'boss_stage', name, boss: 'cat' };
  }
  if (name === 'mus_kennel') return { state: 'kennel', name, track: 'mus_kennel' };
  if (STINGERS[name]) return { state: 'stinger_end', name, stinger: STINGERS[name] };
  const def = LEGACY_SONG[name];
  if (!def) return { state: 'synth', name };
  if (def.startsWith('boss:')) {
    const key = def.slice(5);
    return jukebox ? { state: 'jukebox', name, track: `mus_boss_${key}_p1` } : { state: 'boss_stage', name, boss: key };
  }
  if (jukebox) return { state: 'jukebox', name, track: def };
  if (TRACK_STATE[name]) return { state: TRACK_STATE[name], name, track: def };
  return { state: snap.def?.gauntlet ? 'gauntlet' : 'explore', name, track: def };
}

// §7: the bed for this frame. undefined = leave the bed as it is (loading and other transient states).
// Fills `out` (a new object when omitted), so the per-frame call allocates nothing.
function setBedOut(out, id, spot, gainDb, lowpassHz) { out.id = id; out.spot = spot; out.gainDb = gainDb; out.lowpassHz = lowpassHz; return out; }
export function bedFor(snap, out = {}) {
  const st = snap.state;
  if (NO_BED_STATES.has(st)) return setBedOut(out, null, null, 0, null);
  const menu = MENU_BEDS[st];
  if (menu) return setBedOut(out, menu.bed, menu.spot, 0, null);
  if (!STAGE_STATES.has(st) || snap.themeKey == null) return undefined;
  const t = THEME_BEDS[snap.themeKey];
  if (!t) return setBedOut(out, null, null, 0, null);
  return setBedOut(out, snap.bedZone || t.bed, st === 'complete' ? null : t.spot || null,
    (snap.remix ? -3 : 0) + (st === 'complete' ? -8 : 0), snap.remix ? 3000 : null);
}

// §9: the active scopes. null = keep the current list.
export function scopesFor(snap, bootOk) {
  const st = snap.state;
  if (st === 'title') return bootOk ? ['boot'] : [];
  if (st === 'map') return ['boot', 'menu'];
  if (st === 'kennel') return ['boot', 'kennel'];
  if (STAGE_STATES.has(st) && snap.themeKey != null) {
    const arena = ARENA_BOSS[snap.themeKey];
    if (arena) return ['boot', `boss:${snap.boss?.key || snap.def?.bossKey || arena}`];
    return ['boot', `level:${snap.themeKey}`];
  }
  return null;
}

// ---------------------------------------------------------------------------------------------

export class MusicDirector {
  constructor({ now = null, random = Math.random } = {}) {
    this._nowFn = now;
    this.random = random;
    this.engine = null;
    this.synth = null;
    this.log = [];
    this.state = 'silent';
    this.reqName = undefined;      // undefined: nothing requested yet
    this.target = null;
    this.trackId = null;           // the sample track the director has made audible
    this.pending = null;           // {id, opts} waiting for engine.ready(id)
    this.synthOn = true;
    this.muteAt = Infinity;
    this._silenceDue = false;
    this._game = null;
    this._resolvedBlind = false;
    this._snapBuf = blankSnapshot();
    this._bedBuf = {};
    this.faults = 0;
    this._faultLogged = false;
    // boss
    this.bossRef = null; this.bossKey = null; this.bossStage = 1;
    this.seenAlive = null; this.defeatRef = null;
    this.evolveRef = null; this.burstRef = null; this._evolveHz = undefined;
    this._evolveDuck = { db: EVOLVE.db, lowpassHz: EVOLVE.from, attack: 0.05, release: EVOLVE.release };
    this.mood = null;
    this._pfKey = null; this._pfPhase = 0; // the boss stage whose next stream was prefetched
    this.lowSince = null; this.low = false;
    this.hushUntil = -Infinity;
    this.lockHold = -Infinity; this.driftFrames = 0; // clock-locked track re-lock
    this._audioLog = undefined;
    this.timers = [];
    this.mods = new Set();
    // music tone (deck.setTone): the applied values, and a change held back until a bar line
    this.tone = { set: false, semitones: 0, highShelfDb: 0, lowpassHz: 20000, gainDb: 0 };
    this._toneWant = { semitones: 0, highShelfDb: 0, lowpassHz: 20000, gainDb: 0 };
    this.toneAt = -Infinity; this.toneRamp = 0.3;
    // ambience, scopes
    this.bed = { set: false, id: null, gainDb: 0, lowpassHz: null };
    this.spotT = null;
    this.scopesKey = undefined; this._scopeSig = null; this.titleSince = null; this.bootOk = false;
    this.themeKey = undefined; this.prefetched = new Set();
    this.rate = 1;
  }

  now() { return this._nowFn ? this._nowFn() : (this.engine?.now ?? this.synth?.now ?? 0); }
  get deck() { return this.engine?.music || null; }

  // Audio is never authoritative (AUDIO_SPEC §1): nothing the director does may throw into the
  // game. Every entry point is guarded; the first fault is logged (console and the transition log),
  // later ones are only counted.
  _fault(where, err) {
    this.faults++;
    if (this._faultLogged) return;
    this._faultLogged = true;
    try { this._log(this.state, this.state, `fault in ${where}: ${err?.message || err}`); } catch { /* logging must not throw */ }
    try { console.warn(`[music director] ${where} failed; further faults are counted only`, err); } catch { /* no console */ }
  }

  // ---- registration (audio.setDirector → bind; audio.unlock creates the engine → bind again)
  bind(engine, synth) {
    try { this._bind(engine, synth); } catch (err) { this._fault('bind', err); }
  }

  _bind(engine, synth) {
    if (synth) this.synth = synth;
    const fresh = !!engine && engine !== this.engine;
    this.engine = engine || null;
    if (!fresh) return;
    this.bed.set = false; this.scopesKey = undefined; this._scopeSig = null; this.mods.clear();
    this.tone.set = false; this.toneAt = -Infinity; this.prefetched.clear(); this._pfKey = null;
    this.trackId = null; this.pending = null; this.synthOn = true; this.muteAt = Infinity;
    this.rate = this.synth?.rate ?? 1;
    this.deck?.setRate?.(this.rate);
    // A request made before the engine existed (title music before unlock): start it now. A
    // clock-locked track starts at the MarketClock's position.
    if (this.reqName !== undefined) { const snap = this._snap(); this._enter(resolveRequest(this.reqName, snap), snap, { force: true, why: 'bind' }); }
  }

  // The game comes from update(); before the first engine frame, from audio.attach(game).
  _snap() { return snapshot(this._game || this.synth?._game || null, this.synth || audio, this._snapBuf); }

  // ---- the legacy transport calls this after playMusic(name) / stopMusic()
  request(name) {
    try { this._request(name); } catch (err) { this._fault('request', err); }
  }

  _request(name) {
    name = name ?? null;
    const changed = name !== this.reqName;
    this.reqName = name;
    if (!this.synth) this.synth = audio;
    // A new name restores the synth (audio.playMusic resets songMuted and the trim). A repeated
    // request (playMusic's idempotent path still notifies) must not undo a handover in progress.
    if (changed && !this.synth.songMuted) { this.synthOn = true; this.muteAt = Infinity; }
    const snap = this._snap();
    if (!this._game && !this.synth?._game) this._resolvedBlind = true;
    // stopMusic() from onBossDefeated runs inside the killing hit, before this frame's poll.
    const b = snap.boss;
    if (name === null && b?.defeated && this.defeatRef !== b.ref) {
      if (!this.engine) { this.defeatRef = b.ref; (this.synth || audio).play?.('bossRoar'); } // synth only: as before
      else if (this.seenAlive === b.ref) this._defeat(snap);
    }
    this._enter(resolveRequest(name, snap), snap, { why: `request ${name}` });
  }

  _sameTarget(a, b) {
    return !!a && !!b && a.state === b.state && a.track === b.track && a.boss === b.boss && a.stinger === b.stinger && a.name === b.name;
  }

  _enter(target, snap, { force = false, why = '' } = {}) {
    if (!force && this._sameTarget(this.target, target) && target.state !== 'silent') return;
    const prev = this.state;
    if (this.state !== 'boss_defeat' || target.state !== 'silent') this.state = target.state;
    this.target = target;
    this._log(prev, this.state, why || target.name || '');
    this.pending = null;
    if (target.state !== 'silent') this._silenceDue = false;
    if (target.state !== 'boss_intro') this._mod('boss_intro', false);
    if (target.state !== 'boss_stage') this._resetTone();
    if (!this.engine) return;
    const deck = this.deck, now = this.now();
    switch (target.state) {
      case 'silent':
        // Applied on the next poll, so stopMusic() followed by playMusic() of the same track in one
        // frame (the jukebox closing back to mus_kennel) does not restart it.
        this._silenceDue = true;
        break;
      case 'synth':
        this._fadeDeck(0.3);
        this._wantSynth(true);
        break;
      case 'stinger_end':
        this._fadeDeck(0.3);
        if (this.engine.ready?.(target.stinger)) { this.engine.play?.(target.stinger, 1, {}); this._wantSynth(false, 0.05); }
        else this._wantSynth(true);
        break;
      case 'boss_intro': {
        this._mod('boss_intro', true);
        const cur = deck?.current;
        if (cur) deck.fadeOut?.(cur, { at: now + DUCK.boss_intro.attack, fade: 1.5 });
        this.trackId = null;
        this._wantSynth(false, 0.4);
        break;
      }
      case 'boss_stage':
        this._startBoss(target.boss, snap);
        break;
      default:
        this._playTrack(target.track, { legacy: target.name });
    }
  }

  // ---- tracks
  _playTrack(id, opts = {}) {
    const engine = this.engine, deck = this.deck;
    if (!engine || !deck) return;
    if (engine.has && !engine.has(id)) {
      this._log(this.state, this.state, `no sample ${id}: synth`);
      this._fadeDeck(0.3);
      this._wantSynth(true);
      return;
    }
    if (!opts.restart && this.trackId === id && deck.current?.id === id) { this._wantSynth(false, 0.05); return; }
    if (engine.ready && !engine.ready(id)) {
      deck.prefetch?.(id);
      if (deck.current && deck.current.id !== id) this._fadeDeck(0.3);
      this.pending = { id, opts };
      this._wantSynth(true);
      return;
    }
    this._startNow(id, opts);
  }

  _startNow(id, opts = {}) {
    const deck = this.deck, now = this.now();
    const meta = trackMeta(id);
    const cur = deck.current;
    const audible = !!cur && this.trackId === cur.id;
    let track;
    if (meta?.clockLocked) {
      const { at, offset } = this._lockedStart(id);
      if (cur) deck.fadeOut?.(cur, { at: now, fade: 0.25 });
      track = deck.start(id, { at, offset, fadeIn: 0.02 });
      this._log(this.state, this.state, `locked ${id} offset ${offset.toFixed(3)}`);
    } else if (opts.hit) {
      // Hit-synchronous: the evolve burst is the downbeat.
      if (cur) deck.fadeOut?.(cur, { at: now, fade: 0.05 });
      track = deck.start(id, { at: now, fadeIn: 0.02 });
    } else if (opts.fight) {
      if (cur) deck.fadeOut?.(cur, { at: now, fade: 0.05 });
      track = deck.start(id, { at: now + 0.05, fadeIn: 0.02 });
    } else if (opts.handover) {
      track = deck.crossfade(id, { at: now, dur: 1 });
    } else if (audible && cur.id !== id && trackMeta(cur.id, cur) && meta) {
      // §9: the old track's next bar; it fades over up to 0.25 s ending on that line
      const at = this._boundary(cur, now), fade = Math.min(0.25, at - now);
      deck.fadeOut?.(cur, { at: at - fade, fade });
      track = deck.start(id, { at, fadeIn: 0.02 });
    } else {
      track = deck.crossfade(id, { at: now, dur: 1.5 });
    }
    this.trackId = id;
    this.pending = null;
    this._wantSynth(false, opts.handover ? 1 : 0.05);
    return track;
  }

  // §9: the old track's next bar at least 0.1 s ahead, or its next beat when that bar is more than
  // 2.5 s away.
  _boundary(cur, now) {
    const after = now + LEAD;
    let at = this._line(cur, 'bar', after);
    if (!(at >= after) || at - now > MAX_BAR_WAIT) at = this._line(cur, 'beat', after);
    return at >= after ? at : after;
  }

  // Song position (seconds from bar 1, unwrapped) of a deck track at context time t.
  _pos(cur, t) {
    const deck = this.deck;
    let pos = typeof deck?.posAt === 'function' ? deck.posAt(cur, t) : NaN;
    if (!Number.isFinite(pos) && Number.isFinite(cur.startAt)) pos = (cur.offset || 0) + (t - cur.startAt) * (cur.rate > 0 ? cur.rate : this._factor());
    return pos;
  }

  // A bar/beat line of `cur` from its real loop length (the decoded loop the engine reports in
  // Track.meta, else the manifest's bars, bpm and loopSeconds), its song position and its playback
  // rate (legacy rate × semitones), wrap-aware (nextLine).
  _line(cur, unit, after) {
    const meta = trackMeta(cur.id, cur);
    const rate = cur.rate > 0 ? cur.rate : this._factor();
    const at = nextLine(meta, this._pos(cur, after), rate, unit, after);
    return at ?? this.deck.nextBoundary?.(cur, unit, after) ?? null;
  }

  _factor() {
    const f = this.deck?.factor;
    return f > 0 ? f : (this.rate || 1) * Math.pow(2, (this.tone.semitones || 0) / 12);
  }

  // Clock-locked tracks follow the game's MarketClock (rule 4: music follows game time, never the
  // reverse): started at now + 0.05 at the clock's position then, mod the loop. Without a clock (the
  // jukebox) the track starts from bar 1.
  _lockedStart(id) {
    const now = this.now(), snap = this._snapBuf;
    const loop = trackMeta(id)?.loopSeconds || 60;
    this.lockHold = now + 0.05 + 0.25; this.driftFrames = 0;
    if (snap.clockT == null) return { at: now + 0.05, offset: 0 };
    return { at: now + 0.05, offset: mod(snap.clockT + 0.05 * snap.clockRate, loop) };
  }

  // Keeps the clock-locked track on the clock. The drift is measured on unpaused play frames only,
  // because the clock stands still while the world does (pause, hidden tab, hitstop) and the music
  // does not; once it is over 30 ms for 3 frames in a row, the track re-locks at its next bar with a
  // short equal-power crossfade into itself at the clock's position then. Never a hard jump.
  _keepLock(snap, now) {
    const deck = this.deck, cur = deck?.current;
    const meta = cur && this.trackId === cur.id ? trackMeta(cur.id, cur) : null;
    if (!meta?.clockLocked || snap.clockT == null || snap.state !== 'play' || snap.held || now < this.lockHold) { this.driftFrames = 0; return; }
    const L = meta.loopSeconds, rate = cur.rate > 0 ? cur.rate : this._factor();
    const pos = this._pos(cur, now);
    if (!(L > 0) || !Number.isFinite(pos)) return;
    let d = mod(pos - snap.clockT, L);
    if (d > L / 2) d -= L;
    if (Math.abs(d / rate) <= LOCK_DRIFT) { this.driftFrames = 0; return; }
    if (++this.driftFrames < LOCK_FRAMES) return;
    const at = this._boundary(cur, now);
    const offset = mod(snap.clockT + (at - now) * snap.clockRate, L);
    deck.crossfade(cur.id, { at, dur: LOCK_XFADE, offset });
    this.trackId = cur.id;
    this.lockHold = at + LOCK_XFADE + 0.1; this.driftFrames = 0;
    this._log(this.state, this.state, `relock ${cur.id}: drift ${Math.round(d / rate * 1000)} ms, offset ${offset.toFixed(3)} at ${at.toFixed(3)}`);
  }

  _fadeDeck(fade) {
    const deck = this.deck;
    if (deck?.current) deck.fadeOut?.(deck.current, { at: this.now(), fade });
    this.trackId = null;
  }

  // Synth sequencer audibility. songMuted itself is written on the next poll (after `ramp`).
  _wantSynth(on, ramp = 0.05) {
    if (!this.engine) return;
    if (on) {
      if (!this.synthOn) this.deck?.synthFade?.(1, 0.05);
      this.synthOn = true; this.muteAt = Infinity;
      if (this.synth) this.synth.songMuted = false;
    } else {
      if (this.synthOn) { this.deck?.synthFade?.(0, ramp); this.muteAt = this.now() + ramp; }
      this.synthOn = false;
    }
  }

  // ---- bosses
  _startBoss(key, snap) {
    const b = snap.boss;
    this.bossKey = key;
    if (b) { this._adoptBoss(b); this.bossStage = b.phase; }
    else this.bossStage = 1;
    const step = planStep(key, this.bossStage);
    this._mod('boss_intro', false);
    this._playTrack(step.id, { fight: true, restart: true });
    this.toneAt = -Infinity;
    this._applyTone(snap, 0.02);
  }

  _adoptBoss(b) {
    if (this.bossRef === b.ref) return;
    this.bossRef = b.ref; this.evolveRef = null; this.burstRef = null; this.mood = null; this._pfKey = null;
    if (!b.defeated) this.seenAlive = b.ref;
  }

  // A stage change. The same track (p1 → p1 +1st, queen p2 → p2 +1st) keeps playing and only its
  // key changes: on the evolve burst (`hit`), or on the next bar line after a respawn. A different
  // track (p1 → p2, or back after a respawn) comes in on the old track's next bar with a 0.4 s
  // equal-power crossfade, carrying the play offset modulo the new loop (§9), and the new stage's
  // tone starts on that line. The same stream is never started twice.
  _switchStage(stage, snap, how) {
    this.bossStage = stage;
    const step = planStep(this.bossKey, stage);
    const deck = this.deck, cur = deck?.current, now = this.now();
    const audible = !!cur && this.trackId === cur.id;
    const tag = `stage ${stage} ${step.id}${step.semitones ? ' +1st' : ''}`;
    if (audible && cur.id === step.id) {
      const at = how === 'hit' ? now : this._boundary(cur, now);
      this._log('boss_stage', 'boss_stage', `${tag} (${how}: tone at ${at.toFixed(3)})`);
      this._toneFrom(at, 0.02, snap);
      return;
    }
    const ready = this.engine?.ready?.(step.id) !== false && this.engine?.has?.(step.id) !== false;
    if (audible && ready && trackMeta(cur.id, cur)) {
      const at = this._boundary(cur, now);
      const L1 = trackMeta(cur.id, cur).loopSeconds, L2 = trackMeta(step.id)?.loopSeconds;
      let pos = this._pos(cur, at);
      if (!Number.isFinite(pos)) pos = 0;
      if (L1 > 0) pos = mod(pos, L1);
      const offset = L2 > 0 ? mod(pos, L2) : 0;
      deck.crossfade(step.id, { at, dur: BOSS_XFADE, offset });
      this.trackId = step.id;
      this._log('boss_stage', 'boss_stage', `${tag} (${how}: bar at ${at.toFixed(3)}, offset ${offset.toFixed(3)})`);
      this._toneFrom(at, 0.02, snap);
      return;
    }
    this._log('boss_stage', 'boss_stage', `${tag} (${how}: not audible yet)`);
    this._playTrack(step.id, { restart: true });
    this._toneFrom(now, 0.3, snap);
  }

  // The stage's tone applies from context time `at` (held back until then, so the old track keeps
  // its own key and tempo up to the bar line it was quantised to).
  _toneFrom(at, ramp, snap) {
    this.toneAt = at; this.toneRamp = ramp;
    if (this.now() >= at) { this._applyTone(snap, ramp); this.toneRamp = 0.3; }
  }

  _tone(snap) {
    const step = planStep(this.bossKey, this.bossStage);
    const b = snap.boss, mood = MOODS[b?.musicMood] || NO_MOOD;
    const ultHold = !!(b && b.ultReady && b.active && !b.ulting);
    const t = this._toneWant;
    t.semitones = step.semitones + (mood.semitones || 0);
    t.highShelfDb = step.highShelfDb + (mood.highShelfDb || 0) + (ultHold ? -3 : 0);
    t.lowpassHz = mood.lowpassHz || 20000;
    t.gainDb = mood.gainDb || 0;
    return t;
  }

  _applyTone(snap, ramp = 0.3) {
    if (!this.deck) return;
    this._setTone(this._tone(snap), ramp);
  }

  _setTone(t, ramp) {
    const cur = this.tone;
    if (cur.set && cur.semitones === t.semitones && cur.highShelfDb === t.highShelfDb && cur.lowpassHz === t.lowpassHz && cur.gainDb === t.gainDb) return;
    cur.set = true; cur.semitones = t.semitones; cur.highShelfDb = t.highShelfDb; cur.lowpassHz = t.lowpassHz; cur.gainDb = t.gainDb;
    this.deck.setTone?.({ semitones: t.semitones, highShelfDb: t.highShelfDb, lowpassHz: t.lowpassHz, gainDb: t.gainDb }, ramp);
  }

  _resetTone() {
    this.toneAt = -Infinity;
    if (!this.deck || !this.tone.set) return;
    this._setTone(FLAT_TONE, 0.3);
  }

  _defeat(snap) {
    const b = snap.boss, now = this.now();
    this.defeatRef = b.ref;
    const prev = this.state;
    this.state = 'boss_defeat';
    this._log(prev, 'boss_defeat', `final blow ${b.key}`);
    this._lowHealth(false);
    this._mod('evolve', false); this._mod('ult', false); this._mod('last_hit', false);
    // §9 near-silence: music and ambience −30 dB, other sfx −12 dB, 10 ms in, 220 ms held, 300 ms out
    this.engine?.hush?.(HUSH.holdMs, { keep: HUSH.keep, musicDb: HUSH.musicDb, ambienceDb: HUSH.ambienceDb, sfxDb: HUSH.sfxDb, attack: HUSH.attack, release: HUSH.release });
    this.hushUntil = now + HUSH.attack + HUSH.holdMs / 1000;
    if (this.engine) this._fadeDeck(0.08);
    const pos = b.pos ? { x: b.pos.x, y: b.pos.y, z: b.pos.z } : undefined;
    const key = b.key || this.bossKey || 'bird';
    const ref = b.ref;
    this._at(now + HUSH_CUES, () => {
      this._play('bossRoar', pos ? { pos } : {});
      this._play('stg_boss_defeated', {});
    });
    // Each boss's defeatAnim plays its own sfx_boss_<key>_defeat at 0.26 s of game time and sets
    // boss.defeatCued (P4). The game clock can trail the context clock, so the director waits a
    // little and plays the cue itself only for a boss that never did.
    this._at(now + 0.6, () => { if (!ref?.defeatCued) this._play(`sfx_boss_${key}_defeat`, pos ? { pos } : {}); });
  }

  _play(name, opts) {
    if (this.engine?.play) this.engine.play(name, 1, opts);
    else (this.synth || audio)?.play?.(name, 1, opts);
  }

  _at(t, fn) { this.timers.push({ t, fn }); }

  // ---- modifiers
  _mod(key, on, override = null) {
    const engine = this.engine;
    if (!engine?.duck) { if (!on) this.mods.delete(key); else this.mods.add(key); return; }
    if (on) {
      if (this.mods.has(key) && !override) return;
      const d = override || DUCK[key];
      if (!this.mods.has(key)) this._log(this.state, this.state, `+${key}`);
      this.mods.add(key);
      engine.duck(key, d.db, { attack: d.attack, release: d.release, lowpassHz: d.lowpassHz ?? null, ...(d.bus ? { bus: d.bus } : {}) });
    } else if (this.mods.has(key)) {
      this.mods.delete(key);
      const d = DUCK[key] || EVOLVE;
      this._log(this.state, this.state, `-${key}`);
      engine.duck(key, 0, { release: d.release ?? 0.3, ...(d.bus ? { bus: d.bus } : {}) });
    }
  }

  _lowHealth(on) {
    if (!on) this.lowSince = null;
    if (on === this.low) return;
    this.low = on;
    this._mod('low_health', on);
    if (!on) this.engine?.stopLoop?.('low_health', 0.2);
  }

  _log(from, to, why) {
    const t = Math.round(this.now() * 1000) / 1000;
    this.log.push({ t, from, to, why });
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX);
    // §9 debugging: ?audiolog=1 keeps the transitions in window.__audioLog as { t, from, to, reason }
    if (this._audioLog === undefined) this._audioLog = audioLogOn();
    if (this._audioLog) {
      const out = window.__audioLog || (window.__audioLog = []);
      out.push({ t, from, to, reason: why });
      if (out.length > AUDIO_LOG_MAX) out.splice(0, out.length - AUDIO_LOG_MAX);
    }
  }

  // ---- per frame. Allocation-free in steady state: the snapshot, bed and tone objects are reused,
  // and engine calls happen only on changes (the heartbeat keep-alive reuses one options object).
  update(dt, game) {
    try {
      if (game) this._game = game;
      if (!this.synth) this.synth = audio;
      devHook(this);
      const snap = this._snap();
      if (this._resolvedBlind && this._game && this.reqName !== undefined) {
        this._resolvedBlind = false;
        this._enter(resolveRequest(this.reqName, snap), snap, { why: 're-resolve' });
      }
      this.tick(dt, snap);
    } catch (err) { this._fault('update', err); }
  }

  tick(dt, snap) {
    const engine = this.engine, now = this.now();
    // timers (final-blow follow-ups), in place
    for (let i = 0; i < this.timers.length;) {
      const x = this.timers[i];
      if (x.t <= now) { this.timers.splice(i, 1); x.fn(); } else i++;
    }
    // legacy rate (gauntlet 1.08, invincible 1.35) reaches the deck
    const rate = this.synth?.rate ?? 1;
    if (rate !== this.rate) {
      this._log(this.state, this.state, rate === 1.35 ? 'invincible ×1.35' : `rate ×${rate}`);
      this.rate = rate;
      this.deck?.setRate?.(rate);
    }
    this._poll(snap, dt, now);
    if (!engine) return;
    if (this._silenceDue) {
      this._silenceDue = false;
      if (this.state === 'silent' || this.state === 'boss_defeat') this._fadeDeck(now < this.hushUntil ? 0.08 : 0.3);
    }
    // a streamed track arriving after its synth song started: hand over
    if (this.pending && engine.ready?.(this.pending.id)) {
      const { id, opts } = this.pending;
      const handover = !!this.synth?.song && this.synthOn;
      this._log(this.state, this.state, `ready ${id}${handover ? ' (handover)' : ''}`);
      this._startNow(id, { ...opts, handover: handover && !opts.fight && !opts.hit && !trackMeta(id)?.clockLocked });
    }
    this._keepLock(snap, now);
    this._checkDead();
    const wantMuted = !this.synthOn && now >= this.muteAt;
    if (this.synth && this.synth.songMuted !== wantMuted) this.synth.songMuted = wantMuted;
    this._ambience(snap, dt);
    this._scopes(snap, now);
  }

  // A dead stream never leaves silence: when the track the director made audible failed (the engine
  // marks a rejected el.play(), an error or a stall as state 'failed') or is gone from the deck, the
  // synth comes back at once (songMuted false, trim faded up). The next request tries samples again.
  _checkDead() {
    if (!this.trackId) return;
    const cur = this.deck?.current;
    if (cur && cur.id === this.trackId && cur.state !== 'failed' && cur.state !== 'stopped') return;
    this._log(this.state, this.state, `dead stream ${this.trackId}${cur?.state ? ` (${cur.state})` : ''}: synth`);
    if (cur && cur.id === this.trackId) this.deck.fadeOut?.(cur, { at: this.now(), fade: 0.05 });
    this.trackId = null;
    this._wantSynth(true);
  }

  _clearBossMods() {
    this._lowHealth(false); this._mod('evolve', false); this._mod('ult', false); this._mod('last_hit', false);
    this._evolveHz = undefined;
  }

  _poll(snap, dt, now) {
    // theme change: stop world loops, prefetch the next stream
    if (snap.themeKey !== this.themeKey) {
      const had = this.themeKey !== undefined;
      this.themeKey = snap.themeKey;
      if (had) this.engine?.stopLoops?.();
      if (snap.themeKey != null && snap.themeMusic) {
        const t = resolveRequest(snap.themeMusic, snap);
        this._prefetch(t.track || (t.boss ? planStep(t.boss, 1).id : null));
      }
    }
    // modifiers
    const paused = snap.state === 'pause' || snap.held;
    this._mod('pause', paused);
    this._mod('pause_ambience', paused);
    this._mod('dialogue', snap.talking);
    this._mod('dying', snap.dying);

    const b = snap.boss;
    if (!b || snap.sessionPhase !== 'boss') { this._clearBossMods(); return; }
    if (this.bossRef !== b.ref) this._adoptBoss(b);
    if (!b.defeated) this.seenAlive = b.ref;
    else if (this.seenAlive === b.ref && this.defeatRef !== b.ref) this._defeat(snap);
    // the next stage's stream, one stage ahead (the queen needs p2 at stage 3 of 4)
    const key = this.bossKey || b.key;
    if (b.phase < b.stages && (key !== this._pfKey || b.phase !== this._pfPhase)) {
      this._pfKey = key; this._pfPhase = b.phase;
      this._prefetch(planStep(key, b.phase + 1).id);
    }

    // Only in live, unpaused play: the heartbeat and the thinned music never outlive the fight
    // (defeat, death, pause, cutscene, leaving the arena all clear them).
    const live = snap.state === 'play' && !snap.held && b.active && !b.defeated && !snap.dying;
    // low health (§6.4): 0.4 s to enter, leaves at once
    const low = live && snap.mask === 0 && !(snap.guardCharges > 0) && !(snap.invincibleT > 0);
    if (low) {
      if (this.lowSince === null) this.lowSince = now;
      if (!this.low && now - this.lowSince >= LOW_HEALTH_ENTER - 1e-9) this._lowHealth(true);
    } else this._lowHealth(false);
    if (this.low) this.engine?.loop?.(HEARTBEAT, HEARTBEAT_OPTS);
    // the last hit is open: near-silence builds before the final blow
    this._mod('last_hit', live && b.vulnerable && b.hp === 1 && b.phase >= b.stages);

    if (this.state !== 'boss_stage') return;
    // stage change (§6.5 step 3)
    const ev = b.evolving;
    if (ev && !ev.burst) {
      const sweep = (BOSS_PLANS[this.bossKey]?.sweep?.[ev.n]) || EVOLVE.dur;
      const k = Math.min(1, ev.t / sweep);
      const hz = Math.round(EVOLVE.from * Math.pow(EVOLVE.to / EVOLVE.from, k));
      if (this.evolveRef !== ev.ref) { this.evolveRef = ev.ref; this._log('boss_stage', 'boss_stage', `evolve → ${ev.n}`); }
      if (this._evolveHz === undefined || Math.abs(hz - this._evolveHz) / this._evolveHz > 0.02 || !this.mods.has('evolve')) {
        this._evolveHz = hz;
        this._evolveDuck.lowpassHz = hz;
        this._mod('evolve', true, this._evolveDuck);
      }
    } else if (ev && ev.burst && this.burstRef !== ev.ref) {
      this.burstRef = ev.ref;
      this._evolveHz = undefined;
      this._mod('evolve', false);
      this._switchStage(ev.n || b.phase, snap, 'hit');
    } else if (!ev) {
      if (this.mods.has('evolve')) { this._evolveHz = undefined; this._mod('evolve', false); }
      // respawn mid-fight / Rush: the phase moved without an evolve → next bar
      if (b.active && b.phase !== this.bossStage) this._switchStage(b.phase, snap, 'bar');
    }
    // ultimate hold, moods
    this._mod('ult', !!(b.ultReady && b.active && !b.ulting));
    if (b.musicMood !== this.mood) {
      if (b.musicMood === 'crash') this.deck?.tapeStop?.(0.6, 0.8, 0.2);
      this._log('boss_stage', 'boss_stage', `mood ${b.musicMood || 'none'}`);
      this.mood = b.musicMood;
    }
    if (now >= this.toneAt) { this._applyTone(snap, this.toneRamp); this.toneRamp = 0.3; }
  }

  _prefetch(id) {
    if (!id || this.prefetched.has(id) || !this.deck?.prefetch) return;
    if (this.engine.has && !this.engine.has(id)) return;
    this.prefetched.add(id);
    this.deck.prefetch(id);
  }

  _ambience(snap, dt) {
    const engine = this.engine;
    const bed = bedFor(snap, this._bedBuf);
    if (bed !== undefined) {
      const cur = this.bed, gainDb = bed.gainDb || 0, lowpassHz = bed.lowpassHz ?? null;
      if (!cur.set || cur.id !== bed.id || cur.gainDb !== gainDb || cur.lowpassHz !== lowpassHz) {
        cur.set = true; cur.id = bed.id; cur.gainDb = gainDb; cur.lowpassHz = lowpassHz;
        engine.setBed?.(bed.id, { fade: 1.5, gainDb, lowpassHz });
      }
    }
    // spot sweeteners: one every 4–12 s, frozen while paused
    const spot = bed?.spot;
    const live = spot && !snap.held && (snap.state === 'play' || snap.state === 'map' || snap.state === 'kennel');
    if (!live) { if (!spot) this.spotT = null; return; }
    if (this.spotT === null) this.spotT = this._gap();
    this.spotT -= dt;
    if (this.spotT <= 0) {
      engine.spot?.(spot, SPOT_OPTS);
      this.spotT = this._gap();
    }
  }

  _gap() { return SPOT_GAP[0] + this.random() * (SPOT_GAP[1] - SPOT_GAP[0]); }

  _scopes(snap, now) {
    if (snap.state === 'title') { if (this.titleSince === null) this.titleSince = now; if (now - this.titleSince >= TITLE_BOOT_DELAY) this.bootOk = true; }
    else if (snap.state && snap.state !== 'loading') this.bootOk = true;
    // scopesFor allocates its list, so it runs only when one of its inputs changed
    const sig = this._scopeSigBuf || (this._scopeSigBuf = { state: undefined, theme: undefined, boss: undefined, boot: undefined });
    const bossKey = snap.boss?.key || snap.def?.bossKey || null;
    if (this._scopeSig === sig && sig.state === snap.state && sig.theme === snap.themeKey && sig.boss === bossKey && sig.boot === this.bootOk) return;
    this._scopeSig = sig; sig.state = snap.state; sig.theme = snap.themeKey; sig.boss = bossKey; sig.boot = this.bootOk;
    const list = scopesFor(snap, this.bootOk);
    if (!list) return;
    const key = list.join(',');
    if (key === this.scopesKey) return;
    this.scopesKey = key;
    const p = this.engine.useScopes?.(list);
    p?.catch?.(() => {});
  }
}

function audioLogOn() {
  try { return typeof window !== 'undefined' && new URLSearchParams(window.location?.search || '').get('audiolog') === '1'; } catch { return false; }
}

// Dev only (§10 browser playtest): window.__nobu.audio = audio, and audio.director for the log.
function devHook(director) {
  if (!import.meta.env?.DEV || typeof window === 'undefined') return;
  const synth = director.synth || audio;
  if (synth && !('director' in synth)) synth.director = director;
  const g = window.__nobu;
  if (g && typeof g === 'object' && g.audio !== synth) g.audio = synth;
}

export const director = new MusicDirector();
audio.setDirector?.(director);
