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

// ---------------------------------------------------------------------------------------------
// Tables

// Music metadata, as in src/audio/sound_manifest.json (bpm, bars, clockLocked). The deck's Track.meta
// wins when the engine supplies it; this copy is only used before a track exists (the clock-locked
// start offset) and for the "both tracks have a bpm" transition rule. Bars are the measured whole bars
// of each file (some loops are 29 or 31 bars), never an assumed 32.
export const MUSIC_META = {
  mus_title: { bpm: 118, bars: 31 },
  mus_map: { bpm: 100, bars: 24 },
  mus_kennel: { bpm: 92, bars: 20 },
  mus_cutscene: { bpm: 96, bars: 16 },
  mus_victory: { bpm: 124, bars: 23 },
  mus_level1: { bpm: 132, bars: 32 },
  mus_level2: { bpm: 154, bars: 31 },
  mus_level3: { bpm: 126, bars: 32 },
  mus_level4: { bpm: 112, bars: 31 },
  mus_level5: { bpm: 128, bars: 31, clockLocked: true },
  mus_level6: { bpm: 136, bars: 31 },
  mus_ride: { bpm: 140, bars: 31 },
  mus_cave: { bpm: 96, bars: 24 },
  mus_boss_bird_p1: { bpm: 146, bars: 32 },
  mus_boss_bird_p2: { bpm: 146, bars: 32 },
  mus_boss_cat_p1: { bpm: 150, bars: 32 },
  mus_boss_cat_p2: { bpm: 150, bars: 31 },
  mus_boss_cone_p1: { bpm: 158, bars: 32 },
  mus_boss_cone_p2: { bpm: 158, bars: 31 },
  mus_boss_titan_p1: { bpm: 140, bars: 32 },
  mus_boss_titan_p2: { bpm: 140, bars: 29 },
  mus_boss_queen_p1: { bpm: 132, bars: 32 },
  mus_boss_queen_p2: { bpm: 132, bars: 32 },
};

export function trackMeta(id, track = null) {
  const m = track?.meta || MUSIC_META[id];
  if (!m || !(m.bpm > 0)) return null;
  const beatsPerBar = m.beatsPerBar || 4;
  const bars = m.bars > 0 ? Math.round(m.bars) : null;
  const loopSeconds = m.loopSeconds > 0 ? m.loopSeconds : bars ? bars * 60 * beatsPerBar / m.bpm : null;
  return { bpm: m.bpm, beatsPerBar, bars, loopSeconds, clockLocked: !!m.clockLocked };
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
export function planStep(key, stage) {
  const plan = BOSS_PLANS[key] || BOSS_PLANS.bird;
  const s = plan.stages[Math.max(0, Math.min(plan.stages.length, stage | 0 || 1) - 1)];
  return { id: `mus_boss_${BOSS_PLANS[key] ? key : 'bird'}_${s.part}`, semitones: s.semitones, highShelfDb: s.highShelfDb };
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
  pause_ambience: { db: -60, attack: 0.15, release: 0.3, bus: 'ambience' },
  dialogue: { db: -6, attack: 0.03, release: 0.3 },
  dying: { db: -10, lowpassHz: 2000, attack: 0.2, release: 0.6 },
  // A maskless Nobu can spend a whole fight at one hit from death, so this stays gentle (4 kHz, not
  // the 1.2 kHz in SOUND_ARCHITECTURE §6.4): the boss theme must stay clear while the heartbeat warns.
  low_health: { db: -1.5, lowpassHz: 4000, attack: 0.5, release: 0.4 },
  boss_intro: { db: -18, attack: 0.4, release: 0.4 },
  ult: { db: -3, attack: 0.3, release: 0.3 },
};
const EVOLVE = { db: -10, from: 8000, to: 500, dur: 1.9, release: 0.3 };
const MOODS = {
  dark: { lowpassHz: 700, gainDb: -4 },
  frenzy: { semitones: 1, highShelfDb: 3 },
  void: { lowpassHz: 2500 },
};
const LOW_HEALTH_ENTER = 0.4;
const HEARTBEAT = 'sfx_boss_heartbeat_loop';
const SPOT_GAP = [4, 12];
const TITLE_BOOT_DELAY = 3;
const LOG_MAX = 50;

// ---------------------------------------------------------------------------------------------
// Snapshot: everything the director reads from the game, as plain values.

export function snapshot(game, synth = audio) {
  const s = game?.session || null;
  const stage = s?.stage || game?.stage || null;
  const boss = s?.boss || null;
  const body = game?.player?.body;
  let bedZone = null;
  const zones = stage?.bedZones;
  if (Array.isArray(zones) && zones.length) {
    // Nobu's track position: physics keeps body.s current; project the position if it is missing.
    const pos = game?.player?.pos;
    let at = Number.isFinite(body?.s) ? body.s : null;
    if (at === null && pos && stage?.track?.project) at = stage.track.project(pos.x, pos.z)?.s ?? null;
    const y = pos?.y;
    if (at !== null) {
      bedZone = zones.find((z) => at >= z.s0 && at <= z.s1
        && (z.y0 == null || !(y < z.y0)) && (z.y1 == null || !(y > z.y1)))?.bed || null;
    }
  }
  const ev = boss?.evolving;
  return {
    state: game?.state ?? null,
    held: !!game?.held,
    talking: !!game?.ui?.talking,
    themeKey: stage?.themeKey != null ? String(stage.themeKey) : null,
    themeMusic: stage?.gauntletInfo?.music || stage?.theme?.music || null,
    bedZone,
    sessionPhase: s?.phase ?? null,
    def: { gauntlet: !!s?.def?.gauntlet, bossKey: s?.def?.bossKey ?? null, bonus: !!s?.def?.bonus },
    remix: !!(stage?.remix || (s?.remix && s?.phase !== 'boss')),
    rush: !!s?.rush, trial: !!s?.trial, dying: !!s?.dying,
    boss: boss ? {
      ref: boss, key: boss.key || s?.def?.bossKey || null, phase: boss.phase | 0 || 1, stages: boss.stages | 0 || 3,
      active: !!boss.active, defeated: !!boss.defeated,
      evolving: ev ? { ref: ev, n: ev.n, t: ev.t || 0, burst: !!ev.burst } : null,
      ultReady: !!boss.ultReady, ulting: !!boss.ulting, musicMood: boss.musicMood || null, pos: boss.pos || null,
    } : null,
    mask: s?.mask ?? 0,
    guardCharges: game?.player?.guardCharges ?? 0,
    invincibleT: s?.invincibleT ?? 0,
    legacy: { name: synth?.songName ?? null, rate: synth?.rate ?? 1 },
  };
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
export function bedFor(snap) {
  const st = snap.state;
  if (NO_BED_STATES.has(st)) return { id: null };
  if (MENU_BEDS[st]) return { id: MENU_BEDS[st].bed, spot: MENU_BEDS[st].spot, gainDb: 0, lowpassHz: null };
  if (!STAGE_STATES.has(st) || snap.themeKey == null) return undefined;
  const t = THEME_BEDS[snap.themeKey];
  if (!t) return { id: null };
  return {
    id: snap.bedZone || t.bed,
    spot: st === 'complete' ? null : t.spot || null,
    gainDb: (snap.remix ? -3 : 0) + (st === 'complete' ? -8 : 0),
    lowpassHz: snap.remix ? 3000 : null,
  };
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
    // boss
    this.bossRef = null; this.bossKey = null; this.bossStage = 1;
    this.seenAlive = null; this.defeatRef = null;
    this.evolveRef = null; this.evolveOn = false; this.burstRef = null;
    this.mood = null; this.toneKey = '';
    this.lowSince = null; this.low = false;
    this.hushUntil = -Infinity;
    this.timers = [];
    this.mods = new Set();
    // ambience, scopes
    this.bedKey = undefined; this.spotT = null;
    this.scopesKey = undefined; this.titleSince = null; this.bootOk = false;
    this.themeKey = undefined; this.prefetched = new Set();
    this.rate = 1;
  }

  now() { return this._nowFn ? this._nowFn() : (this.engine?.now ?? this.synth?.now ?? 0); }
  get deck() { return this.engine?.music || null; }

  // ---- registration (audio.setDirector → bind; audio.unlock creates the engine → bind again)
  bind(engine, synth) {
    if (synth) this.synth = synth;
    const fresh = !!engine && engine !== this.engine;
    this.engine = engine || null;
    if (!fresh) return;
    this.bedKey = undefined; this.scopesKey = undefined; this.toneKey = ''; this.mods.clear();
    this.trackId = null; this.pending = null; this.synthOn = true; this.muteAt = Infinity;
    this.rate = this.synth?.rate ?? 1;
    this.deck?.setRate?.(this.rate);
    // A request made before the engine existed (title music before unlock), or the clock-locked
    // Level 5 track after unlock re-anchored the transport: (re)start it now.
    if (this.reqName !== undefined) this._enter(resolveRequest(this.reqName, this._snap()), this._snap(), { force: true, why: 'bind' });
  }

  // The game comes from update(); before the first engine frame, from audio.attach(game).
  _snap() { return snapshot(this._game || this.synth?._game || null, this.synth || audio); }

  // ---- the legacy transport calls this after playMusic(name) / stopMusic()
  request(name) {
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
      const { at, offset } = this._lockedStart(id, opts.legacy);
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
      const at = this._boundary(cur, now);
      deck.fadeOut?.(cur, { at: at - 0.25, fade: 0.25 });
      track = deck.start(id, { at, fadeIn: 0.02 });
    } else {
      track = deck.crossfade(id, { at: now, dur: 1.5 });
    }
    this.trackId = id;
    this.pending = null;
    this._wantSynth(false, opts.handover ? 1 : 0.05);
    return track;
  }

  // The old track's next bar if it is at most 2 s away, else its next beat. Searched from now + 0.25
  // so the old track always gets its full 0.25 s fade ending on the boundary.
  _boundary(cur, now) {
    const deck = this.deck, after = now + 0.25;
    let at = deck.nextBoundary?.(cur, 'bar', after);
    if (!(at >= after) || at - now > 2) at = deck.nextBoundary?.(cur, 'beat', after);
    return at >= after ? at : after;
  }

  // §6.2 clock-locked tracks: the transport is the clock. Started with the transport when it has not
  // begun yet, otherwise at now + 0.05 at the transport's musical position then (mod the loop).
  _lockedStart(id, legacy = 'level5') {
    const synth = this.synth || audio, now = this.now();
    const loop = trackMeta(id)?.loopSeconds || 60;
    const mt = synth.musicTime?.(legacy);
    const start = synth.song?.startTime;
    if (mt == null) return { at: now + 0.05, offset: 0 };
    if (Number.isFinite(start) && start > now + 0.005) return { at: start, offset: 0 };
    const at = now + 0.05, rate = synth.rate || 1;
    return { at, offset: (((mt + 0.05 * rate) % loop) + loop) % loop };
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
    this._applyTone(snap, 0.02);
  }

  _adoptBoss(b) {
    if (this.bossRef === b.ref) return;
    this.bossRef = b.ref; this.evolveRef = null; this.burstRef = null; this.mood = null;
    if (!b.defeated) this.seenAlive = b.ref;
  }

  _switchStage(stage, snap, how) {
    this.bossStage = stage;
    const step = planStep(this.bossKey, stage);
    this._log('boss_stage', 'boss_stage', `stage ${stage} ${step.id}${step.semitones ? ' +1st' : ''} (${how})`);
    if (how === 'hit') this._playTrack(step.id, { hit: true, restart: true });
    else {
      const deck = this.deck, cur = deck?.current;
      if (cur && this.trackId === cur.id && this.engine?.ready?.(step.id) !== false && this.engine?.has?.(step.id) !== false) {
        const at = this._boundary(cur, this.now());
        deck.fadeOut?.(cur, { at: at - 0.25, fade: 0.25 });
        deck.start(step.id, { at, fadeIn: 0.02 });
        this.trackId = step.id;
      } else this._playTrack(step.id, { restart: true });
    }
    this._applyTone(snap, how === 'hit' ? 0.02 : 0.3);
  }

  _tone(snap) {
    const step = planStep(this.bossKey, this.bossStage);
    const b = snap.boss, mood = MOODS[b?.musicMood] || {};
    const ultHold = !!(b && b.ultReady && b.active && !b.ulting);
    return {
      semitones: step.semitones + (mood.semitones || 0),
      highShelfDb: step.highShelfDb + (mood.highShelfDb || 0) + (ultHold ? -3 : 0),
      lowpassHz: mood.lowpassHz || 20000,
      gainDb: mood.gainDb || 0,
    };
  }

  _applyTone(snap, ramp = 0.3) {
    if (!this.deck) return;
    const tone = this._tone(snap);
    const key = JSON.stringify(tone);
    if (key === this.toneKey) return;
    this.toneKey = key;
    this.deck.setTone?.(tone, ramp);
  }

  _resetTone() {
    if (!this.deck || this.toneKey === '' || this.toneKey === 'flat') return;
    this.toneKey = 'flat';
    this.deck.setTone?.({ semitones: 0, lowpassHz: 20000, highShelfDb: 0, gainDb: 0 }, 0.3);
  }

  _defeat(snap) {
    const b = snap.boss, now = this.now();
    this.defeatRef = b.ref;
    const prev = this.state;
    this.state = 'boss_defeat';
    this._log(prev, 'boss_defeat', `final blow ${b.key}`);
    this._lowHealth(false);
    this._mod('evolve', false); this._mod('ult', false);
    this.engine?.hush?.(260, { keep: ['boss', 'boss_voice'] });
    this.hushUntil = now + 0.26;
    if (this.engine) this._fadeDeck(0.08);
    const pos = b.pos ? { x: b.pos.x, y: b.pos.y, z: b.pos.z } : undefined;
    const key = b.key || this.bossKey || 'bird';
    const ref = b.ref;
    this._at(now + 0.26, () => {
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
    if (on === this.low) return;
    this.low = on;
    this._mod('low_health', on);
    if (!on) this.engine?.stopLoop?.('low_health', 0.2);
  }

  _log(from, to, why) {
    this.log.push({ t: Math.round(this.now() * 1000) / 1000, from, to, why });
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX);
  }

  // ---- per frame
  update(dt, game) {
    if (game) this._game = game;
    if (!this.synth) this.synth = audio;
    devHook(this);
    const snap = this._snap();
    if (this._resolvedBlind && this._game && this.reqName !== undefined) {
      this._resolvedBlind = false;
      this._enter(resolveRequest(this.reqName, snap), snap, { why: 're-resolve' });
    }
    this.tick(dt, snap);
  }

  tick(dt, snap) {
    const engine = this.engine, now = this.now();
    // timers (final-blow follow-ups)
    if (this.timers.length) {
      const due = this.timers.filter((x) => x.t <= now);
      if (due.length) { this.timers = this.timers.filter((x) => x.t > now); for (const x of due) x.fn(); }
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
    const wantMuted = !this.synthOn && now >= this.muteAt;
    if (this.synth && this.synth.songMuted !== wantMuted) this.synth.songMuted = wantMuted;
    this._ambience(snap, dt);
    this._scopes(snap, now);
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
    if (!b || snap.sessionPhase !== 'boss') { this._lowHealth(false); this._mod('evolve', false); this._mod('ult', false); return; }
    if (this.bossRef !== b.ref) this._adoptBoss(b);
    if (!b.defeated) this.seenAlive = b.ref;
    else if (this.seenAlive === b.ref && this.defeatRef !== b.ref) this._defeat(snap);
    if (b.phase >= b.stages - 1) this._prefetch(`mus_boss_${b.key}_p2`);

    // low health (§6.4)
    const low = b.active && !b.defeated && !snap.dying && snap.mask === 0 && !(snap.guardCharges > 0) && !(snap.invincibleT > 0);
    if (low) {
      if (this.lowSince === null) this.lowSince = now;
      if (!this.low && now - this.lowSince >= LOW_HEALTH_ENTER - 1e-9) this._lowHealth(true);
    } else { this.lowSince = null; this._lowHealth(false); }
    if (this.low) this.engine?.loop?.(HEARTBEAT, { key: 'low_health', volume: 0.6 });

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
        this._mod('evolve', true, { db: EVOLVE.db, lowpassHz: hz, attack: 0.05, release: EVOLVE.release });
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
    this._applyTone(snap);
  }

  _prefetch(id) {
    if (!id || this.prefetched.has(id) || !this.deck?.prefetch) return;
    if (this.engine.has && !this.engine.has(id)) return;
    this.prefetched.add(id);
    this.deck.prefetch(id);
  }

  _ambience(snap, dt) {
    const engine = this.engine;
    const bed = bedFor(snap);
    if (bed !== undefined) {
      const key = `${bed.id}|${bed.gainDb || 0}|${bed.lowpassHz || 0}`;
      if (key !== this.bedKey) {
        this.bedKey = key;
        engine.setBed?.(bed.id, { fade: 1.5, gainDb: bed.gainDb || 0, lowpassHz: bed.lowpassHz ?? null });
      }
    }
    // spot sweeteners: one every 4–12 s, frozen while paused
    const spot = bed?.spot;
    const live = spot && !snap.held && (snap.state === 'play' || snap.state === 'map' || snap.state === 'kennel');
    if (!live) { if (!spot) this.spotT = null; return; }
    if (this.spotT === null) this.spotT = this._gap();
    this.spotT -= dt;
    if (this.spotT <= 0) {
      engine.spot?.(spot, { minDist: 10, maxDist: 30 });
      this.spotT = this._gap();
    }
  }

  _gap() { return SPOT_GAP[0] + this.random() * (SPOT_GAP[1] - SPOT_GAP[0]); }

  _scopes(snap, now) {
    if (snap.state === 'title') { if (this.titleSince === null) this.titleSince = now; if (now - this.titleSince >= TITLE_BOOT_DELAY) this.bootOk = true; }
    else if (snap.state && snap.state !== 'loading') this.bootOk = true;
    const list = scopesFor(snap, this.bootOk);
    if (!list) return;
    const key = list.join(',');
    if (key === this.scopesKey) return;
    this.scopesKey = key;
    const p = this.engine.useScopes?.(list);
    p?.catch?.(() => {});
  }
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
