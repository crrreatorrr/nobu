import { describe, it, expect, vi, beforeEach } from 'vitest';
// The director is tested against fakes only, independent of the engine behind audio.js (P1).
const registered = vi.hoisted(() => []);
vi.mock('../src/audio/audio.js', () => ({ audio: { setDirector: (d) => registered.push(d), songMuted: false, rate: 1, play: () => {} } }));
import { MusicDirector, director, resolveRequest, snapshot, bedFor, scopesFor, planStep, trackMeta, MUSIC_META } from '../src/audio/director.js';

// A fake SampleEngine + MusicDeck (SOUND_ARCHITECTURE.md §13.1) on a fake clock.
function rig({ ready = () => true, has = () => true } = {}) {
  const clock = { t: 10 };
  const deck = {
    current: null,
    tracks: [],
    prefetch: vi.fn(),
    start: vi.fn((id, o = {}) => { const tr = { id, startAt: o.at ?? clock.t, offset: o.offset ?? 0, meta: MUSIC_META[id] }; deck.current = tr; deck.tracks.push(tr); return tr; }),
    crossfade: vi.fn((id, o = {}) => deck.start(id, o)),
    fadeOut: vi.fn((tr = deck.current) => { if (tr === deck.current) deck.current = null; }),
    nextBoundary: vi.fn((tr, unit, after = clock.t) => {
      const m = trackMeta(tr.id, tr); if (!m) return null;
      const len = 60 / m.bpm * (unit === 'bar' ? m.beatsPerBar : 1);
      return tr.startAt + Math.ceil((after - tr.startAt) / len - 1e-9) * len;
    }),
    setRate: vi.fn(), setTone: vi.fn(), tapeStop: vi.fn(), synthFade: vi.fn(),
  };
  const engine = {
    get now() { return clock.t; },
    music: deck,
    has: vi.fn(has), ready: vi.fn(ready),
    play: vi.fn(), loop: vi.fn(() => true), stopLoop: vi.fn(), stopLoops: vi.fn(),
    duck: vi.fn(), hush: vi.fn(), setBed: vi.fn(), spot: vi.fn(), useScopes: vi.fn(() => Promise.resolve()),
  };
  const synth = {
    songName: null, song: null, rate: 1, songMuted: false, now: 0,
    musicTime: vi.fn(() => null), play: vi.fn(),
  };
  const d = new MusicDirector({ now: () => clock.t, random: () => 0 });
  d.bind(engine, synth);
  const game = {
    state: 'play', held: false, ui: { talking: false }, player: { guardCharges: 0, body: { s: 0 } },
    session: { phase: 'level', def: {}, mask: 1, invincibleT: 0, dying: false, boss: null, stage: { themeKey: 1, theme: { music: 'level1' } } },
  };
  // playMusic as P1 wires it: the legacy transport, then director.request(name)
  const playMusic = (name) => { if (synth.songName !== name) synth.songMuted = false; synth.songName = name; d.request(name); };
  const step = (dt = 1 / 60, n = 1) => { for (let i = 0; i < n; i++) { clock.t += dt; d.update(dt, game); } };
  return { clock, deck, engine, synth, d, game, playMusic, step };
}

const lastDuck = (engine, key) => engine.duck.mock.calls.filter((c) => c[0] === key).at(-1);
const boss = (over = {}) => ({ key: 'bird', phase: 1, stages: 3, active: false, defeated: false, evolving: null, ultReady: false, ulting: false, musicMood: null, pos: { x: 1, y: 2, z: 3 }, ...over });

describe('request → track (§6.2)', () => {
  const snap = (o = {}) => ({ state: 'play', themeKey: '1', sessionPhase: 'level', def: {}, boss: null, ...o });
  it('maps legacy keys by context, first match wins', () => {
    expect(resolveRequest('level1', snap({ themeKey: 'house' })).track).toBe('mus_ride');
    expect(resolveRequest('level3', snap({ themeKey: 'cave' })).track).toBe('mus_cave');
    expect(resolveRequest('level1', snap()).track).toBe('mus_level1');
    expect(resolveRequest('level1', snap()).state).toBe('explore');
    expect(resolveRequest('level3', snap({ themeKey: '3', def: { gauntlet: true } }))).toMatchObject({ state: 'gauntlet', track: 'mus_level3' });
    expect(resolveRequest('level1', snap({ themeKey: 'house', def: { gauntlet: true } })).track).toBe('mus_level1');
    expect(resolveRequest('boss', snap({ themeKey: 'boss2' }))).toMatchObject({ state: 'boss_stage', boss: 'cat' });
    expect(resolveRequest('boss', snap({ themeKey: 'boss1' }))).toMatchObject({ state: 'boss_stage', boss: 'bird' });
    expect(resolveRequest('finalBoss', snap()).boss).toBe('cone');
    expect(resolveRequest('boss4', snap()).boss).toBe('titan');
    expect(resolveRequest('boss5', snap()).boss).toBe('queen');
    expect(resolveRequest('complete', snap())).toMatchObject({ state: 'stinger_end', stinger: 'stg_level_complete' });
    expect(resolveRequest('gameOver', snap())).toMatchObject({ state: 'stinger_end', stinger: 'stg_game_over' });
    expect(resolveRequest('title', snap()).track).toBe('mus_title');
    expect(resolveRequest('mus_kennel', snap({ state: 'kennel' }))).toMatchObject({ state: 'kennel', track: 'mus_kennel' });
    expect(resolveRequest(null).state).toBe('silent');
    expect(resolveRequest('noSuchSong', snap()).state).toBe('synth');
  });
  it('cutscene with an inactive boss is the boss intro, otherwise the cutscene track', () => {
    expect(resolveRequest('cutscene', snap({ sessionPhase: 'boss', boss: boss() })).state).toBe('boss_intro');
    expect(resolveRequest('cutscene', snap({ sessionPhase: 'boss', boss: boss({ defeated: true }) })).track).toBe('mus_cutscene');
    expect(resolveRequest('cutscene', snap()).track).toBe('mus_cutscene');
  });
  it('the jukebox plays the default track with no context and p1 only', () => {
    const k = snap({ state: 'kennel', themeKey: 'boss2' });
    expect(resolveRequest('boss', k)).toMatchObject({ state: 'jukebox', track: 'mus_boss_bird_p1' });
    expect(resolveRequest('level1', k)).toMatchObject({ state: 'jukebox', track: 'mus_level1' });
    expect(resolveRequest('finalBoss', k).track).toBe('mus_boss_cone_p1');
  });
  it('uses measured bars, not an assumed 32', () => {
    expect(trackMeta('mus_level2').bars).toBe(31);
    expect(trackMeta('mus_boss_titan_p2').loopSeconds).toBeCloseTo(29 * 240 / 140, 6);
    expect(trackMeta('mus_level5')).toMatchObject({ loopSeconds: 58.125, clockLocked: true });
  });
  it('stage plans', () => {
    expect(planStep('bird', 1)).toEqual({ id: 'mus_boss_bird_p1', semitones: 0, highShelfDb: 0 });
    expect(planStep('bird', 2)).toEqual({ id: 'mus_boss_bird_p1', semitones: 1, highShelfDb: 2 });
    expect(planStep('bird', 3)).toEqual({ id: 'mus_boss_bird_p2', semitones: 0, highShelfDb: 0 });
    expect(planStep('queen', 4)).toEqual({ id: 'mus_boss_queen_p2', semitones: 1, highShelfDb: 2 });
  });
});

it('registers itself with the audio engine on import', () => {
  expect(registered).toEqual([director]);
  expect(director).toBeInstanceOf(MusicDirector);
});

describe('snapshot', () => {
  it('reads the game into plain values', () => {
    const game = { state: 'pause', held: false, ui: { talking: true }, player: { guardCharges: 2, body: { s: 50 } },
      session: { phase: 'level', def: { gauntlet: true }, mask: 0, invincibleT: 3, stage: { themeKey: 1, theme: { music: 'level1' }, bedZones: [{ s0: 40, s1: 60, bed: 'amb_jungle_hollow' }] } } };
    const s = snapshot(game, { songName: 'level1', rate: 1.08 });
    expect(s).toMatchObject({ state: 'pause', talking: true, themeKey: '1', bedZone: 'amb_jungle_hollow', def: { gauntlet: true }, guardCharges: 2, invincibleT: 3, legacy: { name: 'level1', rate: 1.08 } });
    expect(snapshot(null).state).toBeNull();
  });
});

describe('MusicDirector', () => {
  let r;
  beforeEach(() => { r = rig(); });

  it('explore → boss intro → FIGHT → evolve → stages 2, 3 → final blow', () => {
    const { d, deck, engine, synth, game, playMusic, step, clock } = r;
    playMusic('level1'); step();
    expect(d.state).toBe('explore');
    expect(deck.current.id).toBe('mus_level1');
    step(0.1); expect(synth.songMuted).toBe(true);

    // Boss arena: intro
    const b = { key: 'bird', phase: 1, stages: 3, active: false, defeated: false, evolving: null, pos: { x: 0, y: 0, z: -6 } };
    game.session.phase = 'boss'; game.session.boss = b; game.session.stage = { themeKey: 'boss1', theme: { music: 'boss' } };
    const levelTrack = deck.current;
    playMusic('cutscene');
    expect(d.state).toBe('boss_intro');
    expect(lastDuck(engine, 'boss_intro')).toEqual(['boss_intro', -18, expect.objectContaining({ attack: 0.4 })]);
    expect(deck.fadeOut).toHaveBeenCalledWith(levelTrack, { at: clock.t + 0.4, fade: 1.5 });
    step();
    expect(engine.setBed).toHaveBeenLastCalledWith('amb_arena_cliff', expect.objectContaining({ fade: 1.5 }));
    expect(engine.useScopes).toHaveBeenLastCalledWith(['boot', 'boss:bird']);

    // FIGHT: p1 at bar 1 at now + 0.05
    b.active = true; playMusic('boss');
    expect(d.state).toBe('boss_stage');
    expect(deck.start).toHaveBeenLastCalledWith('mus_boss_bird_p1', { at: clock.t + 0.05, fadeIn: 0.02 });
    expect(lastDuck(engine, 'boss_intro')[1]).toBe(0);
    step();

    // Stage 2: the hit increments phase and deactivates; evolve charges, then bursts
    b.phase = 2; b.active = false; step();
    expect(deck.start).toHaveBeenCalledTimes(2); // nothing switches before the burst
    b.evolving = { n: 2, t: 0, burst: false }; step();
    expect(lastDuck(engine, 'evolve')).toEqual(['evolve', -10, expect.objectContaining({ lowpassHz: 8000 })]);
    b.evolving.t = 0.95; step();
    expect(lastDuck(engine, 'evolve')[2].lowpassHz).toBe(2000);
    b.evolving.t = 1.9; b.evolving.burst = true; step();
    expect(deck.start).toHaveBeenLastCalledWith('mus_boss_bird_p1', { at: clock.t, fadeIn: 0.02 });
    expect(deck.setTone).toHaveBeenLastCalledWith(expect.objectContaining({ semitones: 1, highShelfDb: 2 }), 0.02);
    expect(lastDuck(engine, 'evolve')).toEqual(['evolve', 0, { release: 0.3 }]);
    b.evolving = null; b.active = true; step();

    // Stage 3: p2
    b.phase = 3; b.active = false; b.evolving = { n: 3, t: 1.9, burst: true }; step();
    expect(deck.current.id).toBe('mus_boss_bird_p2');
    expect(deck.setTone).toHaveBeenLastCalledWith(expect.objectContaining({ semitones: 0, highShelfDb: 0 }), 0.02);
    b.evolving = null; b.active = true; step();

    // Final blow: stopMusic() from inside the hit → hush 260 ms, then defeat cue, voice, stinger
    b.defeated = true; b.active = false;
    const t0 = clock.t;
    playMusic(null);
    expect(d.state).toBe('boss_defeat');
    expect(engine.hush).toHaveBeenCalledWith(260, { keep: ['boss', 'boss_voice'] });
    expect(deck.fadeOut).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'mus_boss_bird_p2' }), { at: t0, fade: 0.08 });
    step(0.1);
    expect(engine.play).not.toHaveBeenCalledWith('stg_boss_defeated', 1, {});
    step(0.2);
    expect(engine.play.mock.calls.map((c) => c[0])).toEqual(['bossRoar', 'stg_boss_defeated']);
    expect(engine.play.mock.calls[0][2]).toEqual({ pos: { x: 0, y: 0, z: -6 } });
    // a boss that never cued its own defeat sound (boss.defeatCued) gets the director's
    step(0.35);
    expect(engine.play.mock.calls.map((c) => c[0])).toEqual(['bossRoar', 'stg_boss_defeated', 'sfx_boss_bird_defeat']);
    expect(engine.play.mock.calls[2][2]).toEqual({ pos: { x: 0, y: 0, z: -6 } });
    step(); expect(engine.hush).toHaveBeenCalledTimes(1); // the poll does not fire it twice

    // complete at +2.6 s: the stinger, and the deck stays out
    playMusic('complete');
    expect(d.state).toBe('stinger_end');
    expect(engine.play).toHaveBeenLastCalledWith('stg_level_complete', 1, {});
    expect(d.log.map((x) => x.to)).toEqual(expect.arrayContaining(['explore', 'boss_intro', 'boss_stage', 'boss_defeat', 'stinger_end']));
  });

  it('a boss that cues its own defeat sound (defeatCued) is not doubled; the poll catches the blow too', () => {
    const { engine, game, playMusic, step } = r;
    const b = { key: 'cat', phase: 3, stages: 3, active: true, defeated: false, evolving: null, pos: { x: 0, y: 0, z: 0 } };
    Object.assign(game.session, { phase: 'boss', boss: b, stage: { themeKey: 'boss2', theme: { music: 'boss' } } });
    playMusic('boss'); step();
    b.defeated = true; b.active = false; step();
    expect(engine.hush).toHaveBeenCalledWith(260, { keep: ['boss', 'boss_voice'] });
    step(0.3); b.defeatCued = true; step(0.5);
    expect(engine.play.mock.calls.map((c) => c[0])).toEqual(['bossRoar', 'stg_boss_defeated']);
  });

  it('queen: stage 4 is p2 +1st with a slower sweep', () => {
    const { d, deck, engine, game, playMusic, step } = r;
    const b = { key: 'queen', phase: 3, stages: 4, active: true, defeated: false, evolving: null };
    Object.assign(game.session, { phase: 'boss', boss: b, stage: { themeKey: 'boss5', theme: { music: 'boss5' } } });
    playMusic('boss5'); step();
    expect(deck.current.id).toBe('mus_boss_queen_p2');
    b.phase = 4; b.active = false; b.evolving = { n: 4, t: 1.25, burst: false }; step();
    expect(lastDuck(engine, 'evolve')[2].lowpassHz).toBe(Math.round(8000 * Math.pow(500 / 8000, 0.5)));
    b.evolving.burst = true; step();
    expect(deck.current.id).toBe('mus_boss_queen_p2');
    expect(deck.setTone).toHaveBeenLastCalledWith(expect.objectContaining({ semitones: 1, highShelfDb: 2 }), 0.02);
    expect(d.bossStage).toBe(4);
  });

  it('a respawn that drops the stage switches at the next bar', () => {
    const { deck, game, playMusic, step, clock } = r;
    const b = { key: 'cat', phase: 3, stages: 3, active: true, defeated: false, evolving: null };
    Object.assign(game.session, { phase: 'boss', boss: b, stage: { themeKey: 'boss2', theme: { music: 'boss' } } });
    playMusic('boss'); step(1);
    const cur = deck.current;
    expect(cur.id).toBe('mus_boss_cat_p2');
    b.phase = 1; step();
    const bar = 240 / 150;
    const next = cur.startAt + Math.ceil((clock.t + 0.25 - cur.startAt) / bar) * bar;
    expect(deck.start).toHaveBeenLastCalledWith('mus_boss_cat_p1', { at: next, fadeIn: 0.02 });
    expect(deck.fadeOut).toHaveBeenLastCalledWith(cur, { at: next - 0.25, fade: 0.25 });
  });

  it('quantises a change between two tracks with a bpm to the old track’s next bar', () => {
    const { deck, game, playMusic, step, clock } = r;
    game.state = 'map'; game.session = null;
    playMusic('map'); step(0.5);
    const map = deck.current;
    game.state = 'kennel';
    playMusic('mus_kennel');
    const bar = 240 / 100, at = map.startAt + Math.ceil((clock.t + 0.25 - map.startAt) / bar) * bar;
    expect(deck.nextBoundary).toHaveBeenCalledWith(map, 'bar', clock.t + 0.25);
    expect(deck.start).toHaveBeenLastCalledWith('mus_kennel', { at, fadeIn: 0.02 });
    expect(deck.fadeOut).toHaveBeenLastCalledWith(map, { at: at - 0.25, fade: 0.25 });
  });

  it('uses the next beat when the next bar is more than 2 s away, and crossfades after silence', () => {
    const { deck, game, playMusic, step, clock } = r;
    game.state = 'map'; game.session = null;
    playMusic('map'); step(0.1); // bar = 2.4 s, so the next bar is 2.3 s away
    const map = deck.current;
    game.state = 'kennel'; playMusic('mus_kennel');
    const beat = 0.6, at = map.startAt + Math.ceil((clock.t + 0.25 - map.startAt) / beat - 1e-9) * beat;
    expect(deck.start.mock.calls.at(-1)[1].at).toBeCloseTo(at, 9);
    playMusic(null); step();
    expect(deck.fadeOut).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'mus_kennel' }), { at: clock.t, fade: 0.3 });
    playMusic('mus_kennel');
    expect(deck.crossfade).toHaveBeenLastCalledWith('mus_kennel', { at: clock.t, dur: 1.5 });
  });

  it('the jukebox closing back to mus_kennel in one frame does not restart it', () => {
    const { deck, game, playMusic, step } = r;
    game.state = 'kennel'; game.session = null;
    playMusic('mus_kennel'); step();
    const n = deck.start.mock.calls.length;
    playMusic(null); playMusic('mus_kennel'); step();
    expect(deck.start).toHaveBeenCalledTimes(n);
    expect(deck.fadeOut).not.toHaveBeenCalled();
  });

  it('Level 5 is locked to the transport: offset = musicTime mod the loop (58.125 s)', () => {
    const { deck, synth, game, playMusic, clock } = r;
    game.session.stage = { themeKey: 5, theme: { music: 'level5' } };
    // the track arrives late: the transport is 130.2 s in, at rate 1
    synth.song = { startTime: clock.t - 130.2 }; synth.musicTime.mockImplementation((n) => (n === 'level5' ? 130.2 : null));
    playMusic('level5');
    const [id, o] = deck.start.mock.calls.at(-1);
    expect(id).toBe('mus_level5');
    expect(o.at).toBeCloseTo(clock.t + 0.05, 9);
    expect(o.offset).toBeCloseTo((130.2 + 0.05) % 58.125, 9);
  });

  it('Level 5 started with the transport begins at its start time with offset 0', () => {
    const { deck, synth, game, playMusic, clock } = r;
    game.session.stage = { themeKey: 5, theme: { music: 'level5' } };
    synth.song = { startTime: clock.t + 0.05 }; synth.musicTime.mockReturnValue(0);
    playMusic('level5');
    expect(deck.start).toHaveBeenLastCalledWith('mus_level5', { at: clock.t + 0.05, offset: 0, fadeIn: 0.02 });
  });

  it('pause, dialogue and dying ducks', () => {
    const { engine, game, playMusic, step } = r;
    playMusic('level1');
    game.state = 'pause'; step();
    expect(lastDuck(engine, 'pause')).toEqual(['pause', -8, { attack: 0.15, release: 0.3, lowpassHz: 900 }]);
    expect(lastDuck(engine, 'pause_ambience')).toEqual(['pause_ambience', -60, expect.objectContaining({ bus: 'ambience' })]);
    step(); expect(engine.duck.mock.calls.filter((c) => c[0] === 'pause')).toHaveLength(1);
    game.state = 'play'; step();
    expect(lastDuck(engine, 'pause')).toEqual(['pause', 0, { release: 0.3 }]);
    game.held = true; step(); expect(lastDuck(engine, 'pause')[1]).toBe(-8); game.held = false; step();
    game.ui.talking = true; step();
    expect(lastDuck(engine, 'dialogue')).toEqual(['dialogue', -6, expect.objectContaining({ attack: 0.03, release: 0.3 })]);
    game.ui.talking = false; game.session.dying = true; step();
    expect(lastDuck(engine, 'dialogue')[1]).toBe(0);
    expect(lastDuck(engine, 'dying')).toEqual(['dying', -10, expect.objectContaining({ lowpassHz: 2000 })]);
  });

  it('low health: 0.4 s to enter, leaves at once, heartbeat loop kept alive', () => {
    const { engine, game, playMusic, step } = r;
    const b = { key: 'bird', phase: 1, stages: 3, active: true, defeated: false, evolving: null };
    Object.assign(game.session, { phase: 'boss', boss: b, mask: 0, stage: { themeKey: 'boss1', theme: { music: 'boss' } } });
    playMusic('boss');
    step(0.1, 3);
    expect(lastDuck(engine, 'low_health')).toBeUndefined();
    expect(engine.loop).not.toHaveBeenCalled();
    step(0.1, 2);
    expect(lastDuck(engine, 'low_health')).toEqual(['low_health', expect.any(Number), expect.objectContaining({ lowpassHz: 4000, attack: 0.5, release: 0.4 })]);
    expect(lastDuck(engine, 'low_health')[1]).toBeLessThan(0);
    expect(engine.loop).toHaveBeenLastCalledWith('sfx_boss_heartbeat_loop', { key: 'low_health', volume: 0.6 });
    game.player.guardCharges = 1; step();
    expect(lastDuck(engine, 'low_health')[1]).toBe(0);
    expect(engine.stopLoop).toHaveBeenCalledWith('low_health', 0.2);
    // a blip of low health shorter than 0.4 s never enters
    game.player.guardCharges = 0; step(0.1, 2); game.session.invincibleT = 5; step(); game.session.invincibleT = 0; step(0.1, 2);
    expect(engine.duck.mock.calls.filter((c) => c[0] === 'low_health' && c[1] < 0)).toHaveLength(1);
  });

  it('levels get no low-health layer', () => {
    const { engine, game, playMusic, step } = r;
    game.session.mask = 0; playMusic('level1'); step(0.1, 10);
    expect(lastDuck(engine, 'low_health')).toBeUndefined();
  });

  it('ultimate hold and moods', () => {
    const { engine, deck, game, playMusic, step } = r;
    const b = { key: 'titan', phase: 1, stages: 3, active: true, defeated: false, evolving: null, ultReady: false, ulting: false, musicMood: null };
    Object.assign(game.session, { phase: 'boss', boss: b, stage: { themeKey: 'boss4', theme: { music: 'boss4' } } });
    playMusic('boss4'); step();
    b.ultReady = true; step();
    expect(lastDuck(engine, 'ult')[1]).toBe(-3);
    expect(deck.setTone).toHaveBeenLastCalledWith(expect.objectContaining({ highShelfDb: -3 }), 0.3);
    b.ulting = true; b.ultReady = false; step();
    expect(lastDuck(engine, 'ult')[1]).toBe(0);
    b.musicMood = 'dark'; step();
    expect(deck.setTone).toHaveBeenLastCalledWith({ semitones: 0, highShelfDb: 0, lowpassHz: 700, gainDb: -4 }, 0.3);
    b.musicMood = 'crash'; step();
    expect(deck.tapeStop).toHaveBeenCalledWith(0.6, 0.8, 0.2);
  });

  it('the legacy rate (invincible 1.35, gauntlet 1.08) reaches the deck', () => {
    const { deck, synth, playMusic, step, d } = r;
    playMusic('level1'); step();
    synth.rate = 1.35; step();
    expect(deck.setRate).toHaveBeenLastCalledWith(1.35);
    synth.rate = 1.08; step();
    expect(deck.setRate).toHaveBeenLastCalledWith(1.08);
    expect(d.log.some((x) => /invincible/.test(x.why))).toBe(true);
  });

  it('request(null) fades the deck out over 0.3 s', () => {
    const { deck, playMusic, step, clock, d } = r;
    playMusic('level1'); step();
    const tr = deck.current;
    playMusic(null); step();
    expect(d.state).toBe('silent');
    expect(deck.fadeOut).toHaveBeenLastCalledWith(tr, { at: clock.t, fade: 0.3 });
  });

  it('a stream that is not ready yet keeps the synth, then hands over', () => {
    let ok = false;
    const { deck, synth, playMusic, step, d } = r = rig({ ready: () => ok });
    synth.song = { startTime: 0 };
    playMusic('level2'); step();
    expect(deck.prefetch).toHaveBeenCalledWith('mus_level2');
    expect(deck.start).not.toHaveBeenCalled();
    expect(synth.songMuted).toBe(false);
    ok = true; step();
    expect(deck.crossfade).toHaveBeenLastCalledWith('mus_level2', expect.objectContaining({ dur: 1 }));
    expect(deck.synthFade).toHaveBeenLastCalledWith(0, 1);
    step(0.5); expect(synth.songMuted).toBe(false);
    playMusic('level2'); // the idempotent playMusic path still notifies; the handover continues
    step(0.6); expect(synth.songMuted).toBe(true);
    expect(d.log.some((x) => /handover/.test(x.why))).toBe(true);
  });

  it('a track the engine has no files for leaves the synth playing', () => {
    const { deck, synth, playMusic, step } = r = rig({ has: (id) => id !== 'mus_level4' });
    playMusic('level4'); step(0.2);
    expect(deck.start).not.toHaveBeenCalled();
    expect(synth.songMuted).toBe(false);
  });

  it('without an engine it never mutes the synth', () => {
    const d = new MusicDirector({ now: () => 1 });
    const synth = { songMuted: false, rate: 1, play: vi.fn() };
    d.bind(null, synth);
    d.request('level1'); d.update(0.016, { state: 'play', session: { stage: { themeKey: 1 } } });
    expect(synth.songMuted).toBe(false);
    expect(d.state).toBe('explore');
  });

  it('starts the remembered request when the engine arrives (unlock)', () => {
    const d = new MusicDirector({ now: () => 5 });
    const synth = { songMuted: false, rate: 1 };
    d.bind(null, synth);
    d.request('title');
    const { engine, deck } = rig();
    d.bind(engine, synth);
    expect(deck.crossfade).toHaveBeenLastCalledWith('mus_title', expect.anything());
  });

  it('beds, zones, remix and spots (§7)', () => {
    const { engine, game, playMusic, step } = r;
    playMusic('level1'); step();
    expect(engine.setBed).toHaveBeenLastCalledWith('amb_jungle', { fade: 1.5, gainDb: 0, lowpassHz: null });
    game.session.stage.bedZones = [{ s0: 10, s1: 20, bed: 'amb_jungle_hollow' }];
    game.player.body.s = 15; step();
    expect(engine.setBed).toHaveBeenLastCalledWith('amb_jungle_hollow', expect.anything());
    // a height band (Waterfall Hollow): above it, the level bed
    game.session.stage.bedZones[0] = { s0: 10, s1: 20, bed: 'amb_jungle_hollow', y0: -2, y1: 14 };
    game.player.pos = { x: 0, y: 30, z: 0 }; step();
    expect(engine.setBed).toHaveBeenLastCalledWith('amb_jungle', expect.anything());
    game.player.pos.y = 5; step();
    expect(engine.setBed).toHaveBeenLastCalledWith('amb_jungle_hollow', { fade: 1.5, gainDb: 0, lowpassHz: null });
    // no body.s yet: the position is projected onto the track
    delete game.player.body.s; game.session.stage.track = { project: () => ({ s: 12 }) }; step();
    expect(engine.setBed).toHaveBeenLastCalledWith('amb_jungle_hollow', expect.anything());
    game.player.body.s = 30; game.session.stage.remix = true; step();
    expect(engine.setBed).toHaveBeenLastCalledWith('amb_jungle', { fade: 1.5, gainDb: -3, lowpassHz: 3000 });
    // spots: random() = 0, so one every 4 s of unpaused play
    engine.spot.mockClear();
    step(1, 4);
    expect(engine.spot).toHaveBeenCalledTimes(1);
    expect(engine.spot).toHaveBeenCalledWith('sfx_amb_jungle_bird', { minDist: 10, maxDist: 30 });
    game.held = true; step(1, 8); expect(engine.spot).toHaveBeenCalledTimes(1); game.held = false;
    game.state = 'complete'; step();
    expect(engine.setBed).toHaveBeenLastCalledWith('amb_jungle', expect.objectContaining({ gainDb: -11 }));
    game.state = 'title'; step();
    expect(engine.setBed).toHaveBeenLastCalledWith(null, expect.anything());
  });

  it('bed and scope tables', () => {
    expect(bedFor({ state: 'map' })).toMatchObject({ id: 'amb_map', spot: 'sfx_amb_map_gull' });
    expect(bedFor({ state: 'kennel' })).toMatchObject({ id: 'amb_kennel', spot: 'sfx_amb_kennel_chime' });
    expect(bedFor({ state: 'play', themeKey: 'boss3' })).toMatchObject({ id: 'amb_arena_throne' });
    expect(bedFor({ state: 'play', themeKey: 'river' }).id).toBe('amb_river');
    expect(bedFor({ state: 'cutscene', themeKey: '1' }).id).toBeNull();
    expect(bedFor({ state: 'loading', themeKey: '1' })).toBeUndefined();
    expect(scopesFor({ state: 'title' }, false)).toEqual([]);
    expect(scopesFor({ state: 'title' }, true)).toEqual(['boot']);
    expect(scopesFor({ state: 'map' })).toEqual(['boot', 'menu']);
    expect(scopesFor({ state: 'kennel' })).toEqual(['boot', 'kennel']);
    expect(scopesFor({ state: 'play', themeKey: 'house' })).toEqual(['boot', 'level:house']);
    expect(scopesFor({ state: 'play', themeKey: 'boss4', boss: { key: 'titan' } })).toEqual(['boot', 'boss:titan']);
    expect(scopesFor({ state: 'gameover' })).toBeNull();
  });

  it('title loads boot only after 3 s; a theme change stops world loops and prefetches the next stream', () => {
    const { engine, deck, game, step } = r;
    const s = game.session; game.session = null; game.state = 'title';
    step(1, 3); // first title frame at +1 s, so 2 s on the title so far
    expect(engine.useScopes).toHaveBeenLastCalledWith([]);
    step(1, 1);
    expect(engine.useScopes).toHaveBeenLastCalledWith(['boot']);
    game.session = s; game.state = 'play'; s.stage = { themeKey: 3, theme: { music: 'level3' } }; step();
    expect(deck.prefetch).toHaveBeenCalledWith('mus_level3');
    s.stage = { themeKey: 'boss3', theme: { music: 'finalBoss' } }; step();
    expect(engine.stopLoops).toHaveBeenCalled();
    expect(deck.prefetch).toHaveBeenCalledWith('mus_boss_cone_p1');
  });

  it('keeps the last 50 transitions', () => {
    const { playMusic, d } = r;
    for (let i = 0; i < 40; i++) { playMusic('level1'); playMusic('level2'); }
    expect(d.log.length).toBe(50);
    expect(d.log.at(-1)).toMatchObject({ to: 'explore', t: expect.any(Number) });
  });
});
