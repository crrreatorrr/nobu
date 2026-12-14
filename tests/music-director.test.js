import { describe, it, expect, vi, beforeEach } from 'vitest';
// The director is tested against fakes only, independent of the engine behind audio.js (P1).
const registered = vi.hoisted(() => []);
vi.mock('../src/audio/audio.js', () => ({ audio: { setDirector: (d) => registered.push(d), songMuted: false, rate: 1, play: () => {} } }));
import { MusicDirector, director, resolveRequest, snapshot, bedFor, scopesFor, planStep, trackMeta, nextLine, MUSIC_META, LEGACY_SONG, BOSS_PLANS, ARENA_BOSS } from '../src/audio/director.js';
import { MANIFEST } from '../src/audio/manifest.js';
import { BOSS } from '../src/config/difficulty.js';
import { LEVELS } from '../src/levels/registry.js';
import { THEMES } from '../src/world/stage.js';

// A fake SampleEngine + MusicDeck (SOUND_ARCHITECTURE.md §13.1) on a fake clock.
function rig({ ready = () => true, has = () => true } = {}) {
  const clock = { t: 10 };
  // Tracks carry their playback rate (legacy rate × semitone factor) and the deck re-anchors them on
  // a rate change, as MusicDeck does; posAt is the unwrapped song position.
  const deck = {
    current: null,
    tracks: [],
    legacyRate: 1, semitones: 0,
    get factor() { return deck.legacyRate * Math.pow(2, deck.semitones / 12); },
    prefetch: vi.fn(),
    start: vi.fn((id, o = {}) => { const tr = { id, startAt: o.at ?? clock.t, offset: o.offset ?? 0, rate: deck.factor, meta: MUSIC_META[id] }; deck.current = tr; deck.tracks.push(tr); return tr; }),
    crossfade: vi.fn((id, o = {}) => deck.start(id, o)),
    fadeOut: vi.fn((tr = deck.current) => { if (tr === deck.current) deck.current = null; }),
    posAt: (tr, t) => tr.offset + (t - tr.startAt) * tr.rate,
    reanchor() { for (const tr of deck.tracks) { tr.offset = deck.posAt(tr, clock.t); tr.startAt = clock.t; tr.rate = deck.factor; } },
    setRate: vi.fn((r) => { deck.legacyRate = r; deck.reanchor(); }),
    setTone: vi.fn((t) => { if (t.semitones !== deck.semitones) { deck.semitones = t.semitones; deck.reanchor(); } }),
    tapeStop: vi.fn(), synthFade: vi.fn(),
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
const HUSH_CALL = [220, { keep: ['boss', 'boss_voice'], musicDb: -30, ambienceDb: -30, sfxDb: -12, attack: 0.01, release: 0.3 }];
const HEARTBEAT_VOL = 1; // −8 dB comes from the manifest's gainDb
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
    // the same track keeps playing (offset carried); the key change lands on the burst
    expect(deck.start).toHaveBeenCalledTimes(2);
    expect(deck.setTone).toHaveBeenLastCalledWith(expect.objectContaining({ semitones: 1, highShelfDb: 2 }), 0.02);
    expect(lastDuck(engine, 'evolve')).toEqual(['evolve', 0, { release: 0.3 }]);
    b.evolving = null; b.active = true; step();

    // Stage 3: p2 on p1's next bar, 0.4 s equal-power crossfade carrying the play offset (§9)
    const p1 = deck.current;
    b.phase = 3; b.active = false; b.evolving = { n: 3, t: 1.9, burst: true }; step();
    const [xid, xo] = deck.crossfade.mock.calls.at(-1);
    expect(xid).toBe('mus_boss_bird_p2');
    expect(xo.dur).toBe(0.4);
    const barLen = 240 / 146, pAt = deck.posAt(p1, xo.at);
    expect(xo.at - clock.t).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(pAt / barLen).toBeCloseTo(Math.round(pAt / barLen), 6); // on a bar line of p1
    expect(xo.offset).toBeCloseTo((pAt % trackMeta('mus_boss_bird_p1').loopSeconds) % trackMeta('mus_boss_bird_p2').loopSeconds, 9);
    expect(deck.setTone.mock.calls.at(-1)[0].semitones).toBe(1); // p1 keeps its key up to the line
    while (clock.t < xo.at) step();
    expect(deck.current.id).toBe('mus_boss_bird_p2');
    expect(deck.setTone).toHaveBeenLastCalledWith(expect.objectContaining({ semitones: 0, highShelfDb: 0 }), 0.02);
    b.evolving = null; b.active = true; step();

    // Final blow: stopMusic() from inside the hit → the §9 hush, then defeat cue, voice, stinger
    b.defeated = true; b.active = false;
    const t0 = clock.t;
    playMusic(null);
    expect(d.state).toBe('boss_defeat');
    expect(engine.hush).toHaveBeenCalledWith(...HUSH_CALL);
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
    expect(engine.hush).toHaveBeenCalledWith(...HUSH_CALL);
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
    const next = cur.startAt + Math.ceil((clock.t + 0.1 - cur.startAt) / bar) * bar;
    const [id, o] = deck.crossfade.mock.calls.at(-1);
    expect(id).toBe('mus_boss_cat_p1');
    expect(o.at).toBeCloseTo(next, 9);
    expect(o.dur).toBe(0.4);
    expect(o.offset).toBeCloseTo(((next - cur.startAt) % 49.6) % 51.2, 9);
  });

  it('quantises a change between two tracks with a bpm to the old track’s next bar', () => {
    const { deck, game, playMusic, step, clock } = r;
    game.state = 'map'; game.session = null;
    playMusic('map'); step(0.5);
    const map = deck.current;
    game.state = 'kennel';
    playMusic('mus_kennel');
    const bar = 240 / 100, at = map.startAt + Math.ceil((clock.t + 0.1 - map.startAt) / bar) * bar;
    expect(deck.start.mock.calls.at(-1)[0]).toBe('mus_kennel');
    expect(deck.start.mock.calls.at(-1)[1].at).toBeCloseTo(at, 9);
    expect(deck.fadeOut.mock.calls.at(-1)[0]).toBe(map);
    const fade = Math.min(0.25, at - clock.t);
    expect(deck.fadeOut.mock.calls.at(-1)[1].at).toBeCloseTo(at - fade, 9);
    expect(deck.fadeOut.mock.calls.at(-1)[1].fade).toBeCloseTo(fade, 9);
  });

  it('uses the next beat when the next bar is more than 2.5 s away, and crossfades after silence', () => {
    const { deck, game, playMusic, step, clock } = r;
    game.state = 'kennel'; game.session = null;
    playMusic('mus_kennel'); step(0.005); // 92 BPM: a bar is 2.609 s, so the next one is 2.6 s away
    const kennel = deck.current;
    game.state = 'map'; playMusic('map');
    const beat = 60 / 92, at = kennel.startAt + Math.ceil((clock.t + 0.1 - kennel.startAt) / beat - 1e-9) * beat;
    expect(deck.start.mock.calls.at(-1)[1].at).toBeCloseTo(at, 9);
    playMusic(null); step();
    expect(deck.fadeOut).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'mus_map' }), { at: clock.t, fade: 0.3 });
    playMusic('map');
    expect(deck.crossfade).toHaveBeenLastCalledWith('mus_map', { at: clock.t, dur: 1.5 });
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

  it('Level 5 follows the MarketClock: offset = clock.t mod the loop (58.125 s)', () => {
    const { deck, synth, game, playMusic, step, clock } = r;
    game.session.stage = { themeKey: 5, theme: { music: 'level5' }, marketClock: { t: 130.2, rate: 1 } };
    step(); // the game is attached first (audio.attach)
    synth.musicTime.mockReturnValue(999); // never read: the clock is the game's
    playMusic('level5');
    const [id, o] = deck.start.mock.calls.at(-1);
    expect(id).toBe('mus_level5');
    expect(o.at).toBeCloseTo(clock.t + 0.05, 9);
    expect(o.offset).toBeCloseTo((130.2 + 0.05) % 58.125, 9);
    expect(synth.musicTime).not.toHaveBeenCalled();
  });

  it('Level 5 at the clock’s tempo (invincible ×1.35), and from bar 1 with no clock (jukebox)', () => {
    const { deck, game, playMusic, step, clock } = r;
    game.session.stage = { themeKey: 5, theme: { music: 'level5' }, marketClock: { t: 58, rate: 1.35 } };
    step();
    playMusic('level5');
    expect(deck.start.mock.calls.at(-1)[1].offset).toBeCloseTo((58 + 0.05 * 1.35) % 58.125, 9);
    game.state = 'kennel'; game.session = null; playMusic('mus_kennel'); playMusic('level5');
    expect(deck.start).toHaveBeenLastCalledWith('mus_level5', { at: clock.t + 0.05, offset: 0, fadeIn: 0.02 });
  });

  it('Level 5 re-locks after a pause on the next bar with a short crossfade, never a hard jump', () => {
    const { d, deck, game, playMusic, step, clock } = r;
    const mc = { t: 10, rate: 1 };
    game.session.stage = { themeKey: 5, theme: { music: 'level5' }, marketClock: mc };
    const run = (dt, n = 1) => { for (let i = 0; i < n; i++) { if (game.state === 'play') mc.t += dt * mc.rate; step(dt); } };
    run(1 / 60);
    playMusic('level5'); run(1 / 60, 60);
    expect(deck.crossfade).not.toHaveBeenCalled();
    // frame jitter under 30 ms, and a one-frame spike, never re-lock
    mc.t += 0.02; run(1 / 60, 10); mc.t -= 0.02;
    mc.t -= 0.05; run(1 / 60); mc.t += 0.05; run(1 / 60, 10);
    expect(deck.crossfade).not.toHaveBeenCalled();
    // paused 3.3 s: the clock stands still, the music plays on; nothing happens until play resumes
    game.state = 'pause'; run(0.1, 33);
    expect(deck.crossfade).not.toHaveBeenCalled();
    game.state = 'play'; run(1 / 60, 3);
    expect(deck.crossfade).toHaveBeenCalledTimes(1);
    const [id, o] = deck.crossfade.mock.calls[0];
    const old = deck.tracks.at(-2), bar = 240 / 128;
    expect(id).toBe('mus_level5');
    expect(o.dur).toBeLessThanOrEqual(0.15);
    expect(o.at - clock.t).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(deck.posAt(old, o.at) / bar).toBeCloseTo(Math.round(deck.posAt(old, o.at) / bar), 6);
    expect(o.offset).toBeCloseTo((mc.t + (o.at - clock.t)) % 58.125, 9);
    // after the seam the music is on the clock again and stays put
    run(1 / 60, 240);
    expect(deck.crossfade).toHaveBeenCalledTimes(1);
    expect(d.log.some((x) => /relock mus_level5/.test(x.why))).toBe(true);
  });

  it('pause, dialogue and dying ducks', () => {
    const { engine, game, playMusic, step } = r;
    playMusic('level1');
    game.state = 'pause'; step();
    expect(lastDuck(engine, 'pause')).toEqual(['pause', -8, { attack: 0.15, release: 0.3, lowpassHz: 900 }]);
    expect(lastDuck(engine, 'pause_ambience')).toEqual(['pause_ambience', -10, expect.objectContaining({ bus: 'ambience' })]);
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
    expect(engine.loop).toHaveBeenLastCalledWith('sfx_boss_heartbeat_loop', { key: 'low_health', volume: HEARTBEAT_VOL });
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

describe('music metadata comes from the manifest (no drift)', () => {
  const music = [...MANIFEST.values()].filter((e) => e.bus === 'music' && e.loop);
  it('MUSIC_META is exactly the manifest’s music blocks (§9 `music: {bpm, beatsPerBar, bars, loopSeconds}`)', () => {
    expect(Object.keys(MUSIC_META).sort()).toEqual(music.map((e) => e.id).sort());
    for (const e of music) {
      const m = e.music;
      expect(MUSIC_META[e.id], e.id).toEqual({ bpm: m.bpm, bars: m.bars, beatsPerBar: m.beatsPerBar, loopSeconds: m.loopSeconds, clockLocked: !!e.clockLocked });
      // loopSeconds is the whole measured bars at the bpm, so the bar grid survives the loop seam
      expect(m.loopSeconds, e.id).toBeCloseTo(m.bars * 60 * m.beatsPerBar / m.bpm, 5);
      expect(trackMeta(e.id).loopSeconds).toBe(m.loopSeconds);
    }
  });
  it('measured lengths, not an assumed 32 bars', () => {
    const bars = (id) => MUSIC_META[id].bars;
    expect([bars('mus_title'), bars('mus_boss_titan_p2'), bars('mus_map'), bars('mus_victory'), bars('mus_kennel')]).toEqual([31, 29, 24, 23, 20]);
    expect(trackMeta('mus_level5')).toMatchObject({ bpm: 128, bars: 31, loopSeconds: 58.125, clockLocked: true });
  });
  it('every track the director can request has metadata, and LEGACY_SONG agrees with legacySong', () => {
    const reachable = new Set(['mus_ride', 'mus_cave']);
    for (const def of Object.values(LEGACY_SONG)) {
      if (!def.startsWith('boss:')) reachable.add(def);
      else for (let n = 1; n <= BOSS_PLANS[def.slice(5)].stages.length; n++) reachable.add(planStep(def.slice(5), n).id);
    }
    for (const id of reachable) expect(MUSIC_META[id], id).toBeTruthy();
    for (const e of music) {
      for (const name of e.legacySong || []) {
        const def = LEGACY_SONG[name];
        const id = def.startsWith('boss:') ? planStep(def.slice(5), 1).id : def;
        // `boss` defaults to the bird; the cat's arena reaches mus_boss_cat_p1 by context (§6.2)
        if (e.id === 'mus_boss_cat_p1') expect(resolveRequest(name, { state: 'play', themeKey: 'boss2', def: {} }).boss).toBe('cat');
        else expect(id, `${name} → ${e.id}`).toBe(e.id);
      }
    }
  });
});

describe('bar lines: loop wrap and playback rate', () => {
  const m = trackMeta('mus_level5'); // 128 BPM, bar 1.875 s, 31 bars = 58.125 s
  it('rate scales the wait: a line d song-seconds away is d / rate seconds away', () => {
    expect(nextLine(m, 1.0, 1, 'bar', 100)).toBeCloseTo(100 + 0.875, 9);
    expect(nextLine(m, 1.0, 1.35, 'bar', 100)).toBeCloseTo(100 + 0.875 / 1.35, 9);
    expect(nextLine(m, 1.0, 1.08, 'beat', 100)).toBeCloseTo(100 + (0.46875 * 3 - 1) / 1.08, 9);
    const semi = Math.pow(2, 1 / 12);
    expect(nextLine(m, 1.0, semi, 'bar', 100)).toBeCloseTo(100 + 0.875 / semi, 9);
  });
  it('wraps the position at the real loop length, and the seam is bar 1', () => {
    // 3 loops + 57.5 s in: the next line is the seam at 58.125, not bar 32 of an assumed 32-bar loop
    expect(nextLine(m, 3 * 58.125 + 57.5, 1, 'bar', 0)).toBeCloseTo(0.625, 9);
    // a loop with a trailing part bar: the seam comes before the next whole bar
    const odd = { bpm: 120, beatsPerBar: 4, loopSeconds: 9 }; // bars of 2 s, seam at 9 s
    expect(nextLine(odd, 8.5, 1, 'bar', 0)).toBeCloseTo(0.5, 9);
    expect(nextLine(odd, 9.5, 1, 'bar', 0)).toBeCloseTo(1.5, 9); // wrapped to 0.5 s: bar 2 at 2.0 s
  });
  it('a track that has not started yet has its first line at its start', () => {
    expect(nextLine(m, -0.3, 1, 'bar', 5)).toBeCloseTo(5.3, 9);
  });
  it('the director quantises with the track’s rate (invincible ×1.35)', () => {
    const { deck, synth, game, playMusic, step, clock } = rig();
    game.state = 'map'; game.session = null;
    playMusic('map'); step();
    synth.rate = 1.35; step(0.4);
    const map = deck.current;
    expect(map.rate).toBe(1.35);
    game.state = 'kennel'; playMusic('mus_kennel');
    const after = clock.t + 0.25, pos = deck.posAt(map, after), bar = 2.4;
    const at = after + (Math.ceil(pos / bar) * bar - pos) / 1.35;
    expect(deck.start.mock.calls.at(-1)[1].at).toBeCloseTo(at, 9);
  });
});

// The real fights: each story boss's arena, music key and stage count, from the level registry,
// the stage themes and the boss difficulty table (Boss.stages = BOSS[key].stages).
const FIGHTS = Object.values(LEVELS).filter((d) => d.bossKey).map((d) => ({
  key: d.bossKey, arena: d.bossTheme, music: THEMES[d.bossTheme].music, stages: BOSS[d.bossKey].stages, hp: BOSS[d.bossKey].hp, perStage: BOSS[d.bossKey].perStage,
}));
const PLAN = {
  bird: [['p1', 0], ['p1', 1], ['p2', 0]],
  cat: [['p1', 0], ['p1', 1], ['p2', 0]],
  cone: [['p1', 0], ['p1', 1], ['p2', 0]],
  titan: [['p1', 0], ['p1', 1], ['p2', 0]],
  queen: [['p1', 0], ['p1', 1], ['p2', 0], ['p2', 1]],
};

function enterArena(r, f, over = {}) {
  const b = boss({ key: f.key, stages: f.stages, hp: f.hp, vulnerable: false, ...over });
  Object.assign(r.game.session, { phase: 'boss', boss: b, def: { bossKey: f.key }, stage: { themeKey: f.arena, theme: { music: f.music } } });
  return b;
}
// One stage change as Session.onBossPhase + Boss.evolve run it: the hit, the charge, the burst.
function evolveTo(r, b, n) {
  b.phase = n; b.active = false; r.step(0.6);
  b.evolving = { n, t: 0, burst: false }; r.step();
  b.evolving.t = 1.9; r.step();
  b.evolving.burst = true; r.step();
  b.evolving = null; b.active = true; r.step(0.1, 30); // a track change lands on the next bar (≤ 2.5 s)
}

describe('boss stage plans, all five bosses', () => {
  it('the registry’s five fights, with their real stage counts', () => {
    expect(FIGHTS.map((f) => [f.key, f.arena, f.stages])).toEqual([
      ['bird', 'boss1', 3], ['cat', 'boss2', 3], ['cone', 'boss3', 3], ['titan', 'boss4', 3], ['queen', 'boss5', 4],
    ]);
    for (const f of FIGHTS) {
      expect(ARENA_BOSS[f.arena]).toBe(f.key);
      expect(resolveRequest(f.music, { state: 'play', themeKey: f.arena, def: { bossKey: f.key } })).toMatchObject({ state: 'boss_stage', boss: f.key });
      expect(BOSS_PLANS[f.key].stages).toHaveLength(f.stages);
    }
  });

  for (const f of FIGHTS) {
    it(`${f.key}: ${PLAN[f.key].map(([p, st]) => p + (st ? ' +1st' : '')).join(' → ')}, then the final blow`, () => {
      const r = rig();
      const { d, deck, engine, playMusic, step, clock } = r;
      const b = enterArena(r, f);
      step(); // the game is attached before the session asks for music
      playMusic('cutscene'); step();
      expect(d.state).toBe('boss_intro');
      expect(deck.prefetch).toHaveBeenCalledWith(`mus_boss_${f.key}_p1`);
      b.active = true; playMusic(f.music);
      expect(deck.start).toHaveBeenLastCalledWith(`mus_boss_${f.key}_p1`, { at: clock.t + 0.05, fadeIn: 0.02 });
      step(0.1);
      const seen = [[deck.current.id, deck.semitones]];
      for (let n = 2; n <= f.stages; n++) {
        // the next stage's stream is prefetched a stage ahead
        expect(deck.prefetch).toHaveBeenCalledWith(planStep(f.key, n).id);
        evolveTo(r, b, n);
        expect(d.bossStage).toBe(n);
        expect(deck.setTone.mock.calls.at(-1)[1]).toBe(0.02); // on the burst, or on the p2 bar line
        seen.push([deck.current.id, deck.semitones]);
      }
      expect(seen).toEqual(PLAN[f.key].map(([p, st]) => [`mus_boss_${f.key}_${p}`, st]));
      // one start for the fight and one for p1 → p2 (a 0.4 s crossfade); a key change starts nothing
      expect(deck.start).toHaveBeenCalledTimes(2);
      expect(deck.crossfade.mock.calls.filter((c) => c[0] === `mus_boss_${f.key}_p2`).map((c) => c[1].dur)).toEqual([0.4]);
      // the last hit: near-silence builds, then the blow
      b.hp = 1; b.vulnerable = true; step(0.1);
      expect(lastDuck(engine, 'last_hit')).toEqual(['last_hit', -6, expect.objectContaining({ attack: 1.5, lowpassHz: 5000 })]);
      b.hp = 0; b.vulnerable = false; b.defeated = true; b.active = false;
      playMusic(null);
      expect(d.state).toBe('boss_defeat');
      expect(engine.hush).toHaveBeenCalledWith(...HUSH_CALL);
      expect(lastDuck(engine, 'last_hit')[1]).toBe(0);
      step(0.3);
      expect(engine.play.mock.calls.map((c) => c[0])).toEqual(['bossRoar', 'stg_boss_defeated']);
      expect(d.log.length).toBeLessThanOrEqual(50);
    });
  }

  it('a streamed track is never started twice: p1 → p1 +1st and p2 → p2 +1st keep the stream', () => {
    const r = rig();
    const { deck, playMusic, step } = r;
    const f = FIGHTS.find((x) => x.key === 'queen');
    const b = enterArena(r, f, { active: true });
    playMusic(f.music); step();
    const p1 = deck.current;
    evolveTo(r, b, 2);
    expect(deck.current).toBe(p1);
    expect(deck.setTone).toHaveBeenLastCalledWith(expect.objectContaining({ semitones: 1, highShelfDb: 2 }), 0.02);
    evolveTo(r, b, 3);
    const p2 = deck.current;
    expect(p2.id).toBe('mus_boss_queen_p2');
    evolveTo(r, b, 4);
    expect(deck.current).toBe(p2);
    expect(deck.semitones).toBe(1);
    expect(deck.start).toHaveBeenCalledTimes(2);
  });
});

describe('respawn mid-boss and Boss Rush', () => {
  it('resetToPhase to the same stage (phase checkpoints) changes nothing but the cleared mood', () => {
    const r = rig();
    const { deck, game, playMusic, step } = r;
    const f = FIGHTS.find((x) => x.key === 'titan');
    const b = enterArena(r, f, { active: true });
    playMusic(f.music); step();
    evolveTo(r, b, 2);
    b.musicMood = 'dark'; step();
    expect(deck.setTone).toHaveBeenLastCalledWith({ semitones: 1, highShelfDb: 2, lowpassHz: 700, gainDb: -4 }, 0.3);
    const starts = deck.start.mock.calls.length;
    // death: the dying duck, then Session respawn → resetToPhase(2), active again
    game.session.dying = true; b.active = false; step(0.5, 4);
    game.session.dying = false; b.musicMood = null; b.active = true; step();
    expect(deck.start).toHaveBeenCalledTimes(starts);
    expect(deck.setTone).toHaveBeenLastCalledWith({ semitones: 1, highShelfDb: 2, lowpassHz: 20000, gainDb: 0 }, 0.3);
  });

  it('death during the evolve charge: resetToPhase(new stage) moves the key at the next bar without restarting p1', () => {
    const r = rig();
    const { d, deck, engine, game, playMusic, step, clock } = r;
    const f = FIGHTS.find((x) => x.key === 'bird');
    const b = enterArena(r, f, { active: true });
    playMusic(f.music); step(1);
    const p1 = deck.current;
    b.phase = 2; b.active = false; step();
    b.evolving = { n: 2, t: 0.5, burst: false }; step();
    expect(lastDuck(engine, 'evolve')[1]).toBe(-10);
    game.session.dying = true; step(1);
    // respawn: the evolve is cancelled, the boss is at stage 2
    game.session.dying = false; b.evolving = null; b.active = true;
    const tones = deck.setTone.mock.calls.length;
    step();
    expect(lastDuck(engine, 'evolve')[1]).toBe(0);
    expect(deck.start).toHaveBeenCalledTimes(1);
    expect(deck.current).toBe(p1);
    expect(d.bossStage).toBe(2);
    expect(deck.setTone).toHaveBeenCalledTimes(tones); // held until the bar line
    const bar = 240 / 146, after = clock.t + 0.25;
    const line = p1.startAt + Math.ceil((after - p1.startAt) / bar) * bar;
    while (clock.t < line - 1e-9) step(1 / 60);
    expect(deck.setTone).toHaveBeenLastCalledWith(expect.objectContaining({ semitones: 1, highShelfDb: 2 }), 0.02);
  });

  it('a stage drop to a different track waits for the bar and keeps the old key until then', () => {
    const r = rig();
    const { deck, playMusic, step, clock } = r;
    const f = FIGHTS.find((x) => x.key === 'cone');
    const b = enterArena(r, f, { active: true, phase: 3 });
    playMusic(f.music); step(1);
    expect(deck.current.id).toBe('mus_boss_cone_p2');
    deck.setTone.mockClear();
    b.phase = 2; step();
    const [id, o] = deck.start.mock.calls.at(-1);
    expect(id).toBe('mus_boss_cone_p1');
    expect(o.at).toBeGreaterThan(clock.t);
    expect(deck.setTone).not.toHaveBeenCalled();
    while (clock.t < o.at - 1e-9) step(1 / 60);
    expect(deck.setTone).toHaveBeenLastCalledWith(expect.objectContaining({ semitones: 1 }), 0.02);
  });

  it('Boss Rush: each attempt is a new boss; one start per fight, the tone back to stage 1, then the next boss', () => {
    const r = rig();
    const { d, deck, engine, game, playMusic, step } = r;
    game.session.rush = true;
    const cat = FIGHTS.find((x) => x.key === 'cat');
    let b = enterArena(r, cat);
    playMusic('cutscene'); step(); b.active = true; playMusic(cat.music); step();
    evolveTo(r, b, 2);
    expect(deck.semitones).toBe(1);
    // Rush death: dying, setRate(1), then _enterBoss builds a new boss at stage 1
    game.session.dying = true; step(1);
    game.session.dying = false;
    b = enterArena(r, cat);
    playMusic('cutscene'); step();
    expect(d.state).toBe('boss_intro');
    const starts = deck.start.mock.calls.length;
    b.active = true; playMusic(cat.music); step();
    expect(deck.start).toHaveBeenCalledTimes(starts + 1);
    expect(deck.current.id).toBe('mus_boss_cat_p1');
    expect(deck.semitones).toBe(0);
    expect(d.bossStage).toBe(1);
    // win, and the next boss in the run
    b.defeated = true; b.active = false; playMusic(null); step(0.7);
    expect(engine.hush).toHaveBeenCalledTimes(1);
    const queen = FIGHTS.find((x) => x.key === 'queen');
    b = enterArena(r, queen);
    playMusic('cutscene'); step(); b.active = true; playMusic(queen.music); step();
    expect(deck.current.id).toBe('mus_boss_queen_p1');
    b.defeated = true; b.active = false; step();
    expect(engine.hush).toHaveBeenCalledTimes(2);
  });
});

describe('low health and the last hit', () => {
  let r, b;
  const f = { key: 'bird', arena: 'boss1', music: 'boss', stages: 3, hp: 6 };
  beforeEach(() => {
    r = rig();
    b = enterArena(r, f, { active: true });
    r.game.session.mask = 0;
    r.playMusic('boss'); r.step();
  });
  const heartbeatOn = () => r.step(0.1, 5);

  it('the heartbeat keep-alive reuses one options object and stops on pause; re-entry waits 0.4 s again', () => {
    const { engine, game, step } = r;
    heartbeatOn();
    expect(engine.loop).toHaveBeenLastCalledWith('sfx_boss_heartbeat_loop', { key: 'low_health', volume: HEARTBEAT_VOL });
    const opts = engine.loop.mock.calls.map((c) => c[1]);
    expect(new Set(opts).size).toBe(1);
    game.state = 'pause'; step();
    expect(engine.stopLoop).toHaveBeenLastCalledWith('low_health', 0.2);
    expect(lastDuck(engine, 'low_health')[1]).toBe(0);
    const n = engine.loop.mock.calls.length;
    step(0.5, 4); expect(engine.loop).toHaveBeenCalledTimes(n);
    game.state = 'play'; step(0.1, 3);
    expect(engine.loop).toHaveBeenCalledTimes(n);
    step(0.1, 2);
    expect(engine.loop.mock.calls.length).toBeGreaterThan(n);
  });

  it('cleared on death, on defeat and on leaving the arena, and never kept alive after', () => {
    const { engine, game, step, playMusic } = r;
    heartbeatOn();
    game.session.dying = true; step();
    expect(engine.stopLoop).toHaveBeenCalledTimes(1);
    game.session.dying = false; heartbeatOn();
    b.defeated = true; b.active = false; playMusic(null);
    expect(engine.stopLoop).toHaveBeenCalledTimes(2);
    const n = engine.loop.mock.calls.length;
    step(0.5, 6);
    expect(engine.loop).toHaveBeenCalledTimes(n);
    // a fresh fight, then quitting to the map with the session still around
    const r2 = rig(); enterArena(r2, f, { active: true }); r2.game.session.mask = 0; r2.playMusic('boss'); r2.step(0.1, 6);
    r2.game.state = 'map'; r2.step();
    expect(r2.engine.stopLoop).toHaveBeenCalledWith('low_health', 0.2);
    r2.game.session = null; r2.step(0.5, 4);
    expect(lastDuck(r2.engine, 'low_health')[1]).toBe(0);
  });

  it('the last hit thins the music only in the final stage with hp 1 while vulnerable, and releases cleanly', () => {
    const { engine, game, step } = r;
    game.session.mask = 1;
    // not the final stage: nothing
    b.hp = 1; b.vulnerable = true; step(0.1);
    expect(lastDuck(engine, 'last_hit')).toBeUndefined();
    b.phase = 3; b.hp = 2; step(0.1);
    expect(lastDuck(engine, 'last_hit')).toBeUndefined();
    b.hp = 1; step(0.1);
    expect(lastDuck(engine, 'last_hit')).toEqual(['last_hit', -6, { attack: 1.5, release: 0.5, lowpassHz: 5000 }]);
    step(0.1, 5); expect(engine.duck.mock.calls.filter((c) => c[0] === 'last_hit')).toHaveLength(1);
    // the window closes without the blow
    b.vulnerable = false; step();
    expect(lastDuck(engine, 'last_hit')).toEqual(['last_hit', 0, { release: 0.5 }]);
    // open again, then Nobu dies
    b.vulnerable = true; step();
    expect(lastDuck(engine, 'last_hit')[1]).toBe(-6);
    game.session.dying = true; step();
    expect(lastDuck(engine, 'last_hit')[1]).toBe(0);
    // and pause releases it too
    game.session.dying = false; step();
    game.state = 'pause'; step();
    expect(lastDuck(engine, 'last_hit')[1]).toBe(0);
  });
});

describe('robustness', () => {
  it('nothing throws out of update(), request() or bind(); the first fault is logged once', () => {
    const r = rig();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    r.engine.duck.mockImplementation(() => { throw new Error('boom'); });
    r.engine.setBed.mockImplementation(() => { throw new Error('bed'); });
    expect(() => { r.game.state = 'pause'; r.step(1 / 60, 10); }).not.toThrow();
    r.deck.start.mockImplementation(() => { throw new Error('start'); });
    expect(() => r.playMusic('level2')).not.toThrow();
    expect(() => r.d.bind({ get music() { throw new Error('deck'); } }, r.synth)).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(r.d.faults).toBeGreaterThan(1);
    expect(r.d.log.filter((x) => /fault in/.test(x.why))).toHaveLength(1);
    warn.mockRestore();
  });

  it('steady frames reuse the snapshot and call the engine for nothing but the heartbeat', () => {
    const r = rig();
    const f = FIGHTS.find((x) => x.key === 'cat');
    enterArena(r, f, { active: true });
    r.game.session.mask = 0;
    r.playMusic(f.music); r.step(0.1, 6);
    const snap = r.d._snap();
    const counts = () => ['duck', 'setBed', 'useScopes', 'spot', 'stopLoop', 'play'].map((k) => r.engine[k].mock.calls.length)
      .concat(['setTone', 'start', 'prefetch', 'setRate'].map((k) => r.deck[k].mock.calls.length));
    const before = counts();
    r.step(1 / 60, 30);
    expect(r.d._snap()).toBe(snap);
    expect(r.d._snap().boss).toBe(snap.boss);
    expect(counts()).toEqual(before);
  });
});

describe('a dead stream never leaves silence', () => {
  it('a failed or vanished track brings the synth back at once', () => {
    const r = rig();
    const { d, deck, synth, playMusic, step } = r;
    step(); playMusic('level2'); step(0.1);
    expect(synth.songMuted).toBe(true);
    deck.current.state = 'failed';
    step();
    expect(synth.songMuted).toBe(false);
    expect(deck.synthFade).toHaveBeenLastCalledWith(1, 0.05);
    expect(d.trackId).toBeNull();
    expect(d.log.some((x) => /dead stream mus_level2 \(failed\)/.test(x.why))).toBe(true);
    // the next request tries the samples again
    playMusic('level3'); step(0.1);
    expect(deck.current.id).toBe('mus_level3');
    expect(synth.songMuted).toBe(true);
    // the engine dropped the track from the deck altogether
    deck.current = null; step();
    expect(synth.songMuted).toBe(false);
  });
});
