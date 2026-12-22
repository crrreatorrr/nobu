// The sample engine against a minimal fake AudioContext (docs/audio/SOUND_ARCHITECTURE.md §10).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { audio } from '../src/audio/audio.js';
import { SampleEngine, __resetWarnCapForTests, AUTO_DUCKS, BUS_CAPS, GLOBAL_CAP, GROUP_CAPS, HRTF_CAP, HRTF_CAP_TOTAL, HUSH, LIMITER, LOOP_FADE_IN, LOOP_FADE_OUT, LRU_CAP_BYTES, MAX_DISTANCE } from '../src/audio/engine.js';
import { BUSES, MANIFEST, defaultsFor, resolve } from '../src/audio/manifest.js';
import { configurePanner } from '../src/audio/spatial.js';
import { GAIN_JITTER_DB, NO_VICTIM, STEAL_FADE, SYNTH_VOICE_LIFE, VariantPicker, admit, gainJitterDbOf, pitchJitterOf } from '../src/audio/voices.js';
import { SONGS } from '../src/audio/songs.js';

class Param {
  constructor(v) { this.value = v; this.events = []; }
  setValueAtTime(v, t) { this.value = v; this.events.push(['set', v, t]); }
  setTargetAtTime(v, t, tc) { this.value = v; this.events.push(['target', v, t, tc]); }
  linearRampToValueAtTime(v, t) { this.value = v; this.events.push(['ramp', v, t]); }
  setValueCurveAtTime(c, t, d) { this.value = c[c.length - 1]; this.events.push(['curve', t, d]); }
  cancelScheduledValues() {}
}
class Node {
  constructor(extra) { Object.assign(this, extra); this.outs = []; }
  connect(n) { this.outs.push(n); return n; }
  disconnect() { this.outs = []; }
}
class FakeContext {
  constructor() {
    this.currentTime = 1;
    this.state = 'running';
    this.destination = new Node();
    this.listener = Object.fromEntries(['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ'].map((k) => [k, new Param(0)]));
    this.sources = [];
  }
  createGain() { return new Node({ gain: new Param(1) }); }
  createBiquadFilter() { return new Node({ frequency: new Param(350), gain: new Param(0), Q: new Param(1), type: 'lowpass' }); }
  createDynamicsCompressor() { return new Node(Object.fromEntries(['threshold', 'ratio', 'knee', 'attack', 'release'].map((k) => [k, new Param(0)]))); }
  createPanner() { return new Node({ positionX: new Param(0), positionY: new Param(0), positionZ: new Param(0) }); }
  createBufferSource() {
    const s = new Node({ buffer: null, loop: false, playbackRate: new Param(1), started: null, stopped: null, onended: null });
    s.start = (t, offset) => { s.started = [t, offset]; };
    s.stop = (t) => { s.stopped = t; };
    this.sources.push(s);
    return s;
  }
  decodeAudioData(bytes) { return Promise.resolve(fakeBuffer(0.5, bytes.byteLength)); }
}
const fakeBuffer = (duration = 0.5, tag = 0) => ({ duration, length: Math.round(duration * 48000), numberOfChannels: 1, tag });
/** Marks an id decoded with n variant buffers. */
function decoded(x, id, n = 1, duration = 0.5) {
  const buffers = Array.from({ length: n }, (_, i) => fakeBuffer(duration, i));
  x.store.set(id, { state: 'decoded', bytes: null, buffers, decodedBytes: buffers.reduce((s, b) => s + b.length * 4, 0), fetchedBytes: 0, lastUsed: 0, wanted: false });
  return buffers;
}
const live = (x, id) => [...x.voices].filter((v) => v.id === id);

let ctx, x;
const saved = {};
beforeEach(() => {
  for (const k of ['ctx', 'x', 'master', 'musicGain', 'sfxGain', 'muted', 'song', 'songName', 'rate', 'songMuted', '_director', '_directorBound']) saved[k] = audio[k];
  ctx = new FakeContext();
  x = new SampleEngine(ctx, audio, { fetch: vi.fn(async () => ({ ok: false })), ext: 'ogg' });
  audio.ctx = ctx; audio.x = x; audio.muted = false;
  vi.spyOn(Math, 'random').mockReturnValue(0.5); // no jitter
});
afterEach(() => {
  vi.restoreAllMocks();
  Object.assign(audio, saved);
});

describe('graph', () => {
  it('builds buses behind a −6 dB / 8:1 limiter and keeps the synth trims at 0.5 and 1', () => {
    expect(x.limiter.threshold.value).toBe(-6);
    expect(x.limiter.ratio.value).toBe(8);
    expect(audio.master).toBe(x.limiter);
    expect(audio.musicGain.gain.value).toBe(0.5);
    expect(audio.sfxGain.gain.value).toBe(1);
    expect(audio.musicGain.outs[0]).toBe(x.musicIn);
    expect(audio.sfxGain.outs[0]).toBe(x.buses.sfx.input);
  });

  it('ramps volumes on the v² slider curve (ui and voice follow sfx) and mutes through the master gain', () => {
    audio.setVolumes(0.5, 0.4, 0.3);
    expect(x.buses.music.gain.gain.events.at(-1)).toEqual(['target', 0.25, 1, 0.03]);
    for (const bus of ['sfx', 'ui', 'voice']) expect(x.buses[bus].gain.gain.value).toBeCloseTo(0.16);
    expect(x.buses.ambience.gain.gain.value).toBeCloseTo(0.09);
    audio.setMuted(true);
    expect(x.masterGain.gain.value).toBe(0);
    const synth = vi.spyOn(audio, '_synth');
    audio.play('sfx_nobu_jump');
    expect(synth).not.toHaveBeenCalled();
    expect(audio.loop('sfx_world_fan_loop')).toBe(false);
    audio.setMuted(false);
    expect(x.masterGain.gain.value).toBe(1);
  });
});

describe('play resolution', () => {
  it('runs the synth recipe through a per-call gain when the buffer is missing, and queues the decode', () => {
    const want = vi.spyOn(x, 'want');
    let dest = null;
    const synth = vi.spyOn(audio, '_synth').mockImplementation(() => { dest = audio.sfxGain; });
    const trim = audio.sfxGain;
    audio.play('sfx_nobu_jump', 1, { volume: 0.5 });
    expect(synth).toHaveBeenCalledWith('jump', 1, { volume: 0.5 });
    expect(want).toHaveBeenCalledWith('sfx_nobu_jump');
    expect(dest).not.toBe(trim);
    expect(dest.gain.value).toBe(0.5);
    expect(dest.outs[0]).toBe(x.groups.player.gain);
    expect(audio.sfxGain).toBe(trim);
    // A new id with no decoded buffer plays its fallback recipe.
    audio.play('sfx_nobu_respawn');
    expect(synth).toHaveBeenLastCalledWith('doubleJump', 1, expect.anything());
    // A new id with no fallback is silent.
    synth.mockClear();
    audio.play('sfx_nobu_land_soft');
    expect(synth).not.toHaveBeenCalled();
  });

  it('plays the decoded sample instead of the synth', () => {
    const [buf] = decoded(x, 'sfx_nobu_jump');
    const synth = vi.spyOn(audio, '_synth');
    audio.play('sfx_nobu_jump');
    expect(synth).not.toHaveBeenCalled();
    const v = live(x, 'sfx_nobu_jump')[0];
    expect(v.src.buffer).toBe(buf);
    expect(v.src.started).toEqual([1, undefined]);
  });

  it('without an engine, keeps the exact synth calls and runs fallbacks for new ids', () => {
    audio.x = null;
    const synth = vi.spyOn(audio, '_synth').mockImplementation(() => {});
    audio.play('sfx_break_backpack', 2);
    expect(synth).toHaveBeenLastCalledWith('break', 2, expect.anything());
    audio.play('sfx_boss_evolve_charge');
    expect(synth).toHaveBeenLastCalledWith('charge', 1, expect.anything());
  });

  it('resolves a legacy name (bossRoar) by the attached boss key', () => {
    decoded(x, 'vo_boss_titan_voice');
    x.frame(0, { state: 'map', session: { def: { bossKey: 'titan' } } });
    expect(x.context.bossKey).toBe('titan');
    audio.play('bossRoar');
    expect(live(x, 'vo_boss_titan_voice')).toHaveLength(1);
    // A voice line ducks the music.
    expect(x.ducks.get('voice')?.db).toBe(-6);
  });
});

describe('voices', () => {
  it('maps p to playbackRate with clamps and P_MODES, and {volume} to gain', () => {
    for (const id of ['sfx_nobu_jump', 'sfx_whoosh', 'sfx_chaser_cat_paw']) decoded(x, id, 3);
    const jump = MANIFEST.get('sfx_nobu_jump');
    x.play(resolve('sfx_nobu_jump'), 3, { volume: 0.5 });
    let v = live(x, 'sfx_nobu_jump')[0];
    expect(v.src.playbackRate.value).toBe(2.5);
    expect(v.gain.gain.value).toBeCloseTo(Math.pow(10, jump.gainDb / 20) * 0.5);
    x.play(resolve('sfx_whoosh'), 0.3);
    expect(live(x, 'sfx_whoosh')[0].src.playbackRate.value).toBe(0.7);
    x.play(resolve('sfx_chaser_cat_paw'), 0.5);
    v = live(x, 'sfx_chaser_cat_paw')[0];
    expect(v.src.playbackRate.value).toBe(1);
    expect(v.gain.gain.value).toBeCloseTo(Math.pow(10, MANIFEST.get('sfx_chaser_cat_paw').gainDb / 20) * 0.5);
  });

  it('never repeats a variant twice in a row, and honours a numeric variant', () => {
    Math.random.mockRestore();
    const bufs = decoded(x, 'sfx_nobu_bark', 4);
    let last = null;
    for (let i = 0; i < 60; i++) {
      ctx.currentTime += 0.05;
      x.play(resolve('sfx_nobu_bark'));
      const v = [...x.voices].filter((w) => w.id === 'sfx_nobu_bark').at(-1);
      expect(v.src.buffer).not.toBe(last);
      last = v.src.buffer;
    }
    ctx.currentTime += 0.05;
    const idx = bufs.indexOf(last);
    x.play(resolve('sfx_nobu_bark'), 1, { variant: idx + 4 }); // same index as the last: bumped by one
    expect([...x.voices].at(-1).src.buffer).toBe(bufs[(idx + 1) % 4]);
  });

  it('drops the same id inside minInterval, and allows it after', () => {
    decoded(x, 'sfx_explosion', 3);
    x.play('sfx_explosion');
    x.play('sfx_explosion');
    expect(live(x, 'sfx_explosion')).toHaveLength(1);
    ctx.currentTime += 0.1;
    x.play('sfx_explosion');
    expect(live(x, 'sfx_explosion')).toHaveLength(2);
    // It is an impact: the music ducks −4 dB, held, then released by the frame.
    expect(x.buses.music.duck.gain.value).toBeCloseTo(Math.pow(10, -4 / 20));
    ctx.currentTime += 1;
    x.frame(0.016, null);
    expect(x.buses.music.duck.gain.value).toBe(1);
  });

  it('steals the oldest of an id at maxInstances, and by priority on a full bus', () => {
    const id = 'sfx_nobu_jump', max = MANIFEST.get(id).maxInstances;
    decoded(x, id);
    for (let i = 0; i <= max; i++) { ctx.currentTime += 0.05; x.play(id); }
    expect(live(x, id)).toHaveLength(max);
    // Fill the sfx bus with low-priority sounds, spread so no group passes its own cap.
    x.voices.clear(); x.lastPlay.clear();
    const perGroup = {};
    const low = [...MANIFEST.values()].filter((e) => e.bus === 'sfx' && e.priority < 90 && !e.loop)
      .filter((e) => (perGroup[e.group] = (perGroup[e.group] || 0) + 1) <= (GROUP_CAPS[e.group] ?? Infinity))
      .sort((a, b) => a.priority - b.priority).slice(0, BUS_CAPS.sfx).map((e) => e.id);
    expect(low.length).toBe(BUS_CAPS.sfx);
    for (const lid of low) { decoded(x, lid); x.play(lid); }
    expect(x.stats().voices.sfx).toBe(BUS_CAPS.sfx);
    decoded(x, 'sfx_boss_hit');
    expect(x.play('sfx_boss_hit')).toBe(true);
    expect(x.stats().voices.sfx).toBe(BUS_CAPS.sfx);
    expect(live(x, low[0])).toHaveLength(0);
    // A bus full of higher-priority sounds drops a low-priority one.
    x.voices.clear(); x.lastPlay.clear();
    const seen = {};
    const high = [...MANIFEST.values()].filter((e) => e.bus === 'sfx' && e.priority >= 60 && !e.loop)
      .filter((e) => (seen[e.group] = (seen[e.group] || 0) + 1) <= (GROUP_CAPS[e.group] ?? Infinity)).slice(0, BUS_CAPS.sfx).map((e) => e.id);
    for (const hid of high) { decoded(x, hid); x.play(hid); }
    expect(x.stats().voices.sfx).toBe(BUS_CAPS.sfx);
    ctx.currentTime += 0.2;
    expect(x.play(low[1])).toBe(false);
  });

  it('culls a spatial one-shot beyond range and pans one inside it', () => {
    const e = [...MANIFEST.values()].find((s) => s.group === 'enemy' && s.spatial && !s.loop);
    decoded(x, e.id);
    x.setListener({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 });
    expect(x.play(e.id, 1, { pos: { x: 40, y: 0, z: 0 } })).toBe(false);
    expect(x.play(e.id, 1, { pos: { x: 5, y: 0, z: 0 } })).toBe(true);
    const v = live(x, e.id)[0];
    expect(v.panner.positionX.value).toBe(5);
    expect(v.panner.panningModel).toBe('HRTF'); // combat within 8 m
    // Nobu's own sounds stay 2D.
    decoded(x, 'sfx_nobu_jump');
    x.play('sfx_nobu_jump', 1, { pos: { x: 3, y: 0, z: 0 } });
    expect(live(x, 'sfx_nobu_jump')[0].panner).toBeNull();
  });

  it('places the listener at Nobu with the camera orientation, and the synth path culls too', () => {
    const game = { state: 'play', session: { stage: {}, def: {} }, player: { pos: { x: 1, y: 2, z: 3 } },
      camera: { cam: { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 9, 9, 9, 1] } } } };
    x.frame(0.016, game);
    expect(x.listener).toMatchObject({ active: true, pos: { x: 1, y: 3, z: 3 } });
    expect(ctx.listener.forwardZ.value).toBe(-1);
    const synth = vi.spyOn(audio, '_synth').mockImplementation(() => {});
    audio.play('sfx_impact_heavy', 1, { pos: { x: 200, y: 0, z: 0 } }); // enemy range 30
    expect(synth).not.toHaveBeenCalled();
    audio.play('sfx_impact_heavy', 1, { pos: { x: 5, y: 0, z: 0 } });
    expect(synth).toHaveBeenCalledOnce();
    x.frame(0.016, { state: 'title' });
    expect(x.listener.active).toBe(false);
  });
});

describe('loops', () => {
  it('is false without a buffer, keeps alive while refreshed, culls after 0.25 s, and freezes while paused', () => {
    const id = 'sfx_world_fan_loop';
    expect(audio.loop(id, { key: 'a' })).toBe(false);
    decoded(x, id, 1, 2);
    const play = { state: 'play' }, pause = { state: 'pause' };
    x.frame(0, play);
    expect(audio.loop(id, { key: 'a' })).toBe(true);
    expect(x.loops.get('a').src.loop).toBe(true);
    ctx.currentTime += 0.1; x.frame(0.1, play);
    expect(x.loops.has('a')).toBe(true);
    // Paused: the loop clock stops, so a long pause does not cull, and the loop goes silent.
    ctx.currentTime += 5; x.frame(5, pause);
    expect(x.loops.has('a')).toBe(true);
    expect(x.loops.get('a').gain.gain.value).toBe(0);
    ctx.currentTime += 0.1; x.frame(0.1, play);
    expect(x.loops.has('a')).toBe(true);
    ctx.currentTime += 0.2; x.frame(0.2, play);
    expect(x.loops.has('a')).toBe(false);
  });

  it('caps instances per id, keeping the nearest', () => {
    const id = 'sfx_world_fan_loop', max = MANIFEST.get(id).maxInstances;
    decoded(x, id, 1, 2);
    x.setListener({ x: 0, y: 0, z: 0 });
    for (let i = 0; i < max; i++) expect(x.loop(id, { key: 'k' + i, pos: { x: 5 + i, y: 0, z: 0 } })).toBe(true);
    expect(x.loop(id, { key: 'far', pos: { x: 20, y: 0, z: 0 } })).toBe(false);
    expect(x.loop(id, { key: 'near', pos: { x: 1, y: 0, z: 0 } })).toBe(true);
    expect(x.loops.has('k' + (max - 1))).toBe(false);
    x.stopLoops();
    expect(x.loops.size).toBe(0);
  });
});

// Pretends these entries were generated (the engine fetches only entries with a generation record).
const generatedIds = new Set();
function asGenerated(...ids) {
  for (const id of ids) { const e = MANIFEST.get(id); e._savedSource = e.source; e.source = { ...e.source, generation_id: 'test' }; generatedIds.add(id); }
}
// Pretends these entries were not generated yet, whatever the live manifest says, so the test
// does not depend on how far generation has got.
function asNotGenerated(...ids) {
  for (const id of ids) { const e = MANIFEST.get(id); e._savedSource = e.source; e.source = {}; generatedIds.add(id); }
}
afterEach(() => {
  for (const id of generatedIds) { const e = MANIFEST.get(id); e.source = e._savedSource; delete e._savedSource; }
  generatedIds.clear();
});

describe('loading', () => {
  it('never fetches an entry whose files are not generated yet', async () => {
    const fetch = vi.fn(async () => ({ ok: false }));
    const boot = [...MANIFEST.values()].filter((e) => e.status === 'new' && [e.scope, e.scopes].flat().includes('boot')).map((e) => e.id);
    expect(boot).toContain('sfx_nobu_jump');
    asNotGenerated(...boot);
    const y = new SampleEngine(ctx, audio, { fetch, ext: 'ogg' });
    await y.useScopes(['boot']); // every boot entry is marked not generated
    expect(fetch).not.toHaveBeenCalled();
    expect(y.has('sfx_nobu_jump')).toBe(false);
    y.want('sfx_nobu_jump');
    expect(fetch).not.toHaveBeenCalled();
    expect(y.has('stg_level_complete')).toBe(true); // generated: fetched with level and boss scopes
  });

  it('fetches only the active scopes (never streamed music), marks 404s missing, and decodes hot entries', async () => {
    asGenerated('sfx_nobu_jump', 'ui_move', 'ui_confirm');
    const fetch = vi.fn(async (url) => (url.includes('sfx_nobu_jump') ? { ok: true, arrayBuffer: async () => new ArrayBuffer(8) } : { ok: false }));
    const y = new SampleEngine(ctx, audio, { fetch, ext: 'ogg' });
    await y.useScopes(['boot']);
    const urls = fetch.mock.calls.map(([u]) => u);
    expect(urls.every((u) => !u.includes('/music/'))).toBe(true);
    expect(urls.some((u) => u.includes('ui_move.ogg'))).toBe(true);
    expect(urls.some((u) => u.endsWith('.m4a'))).toBe(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(y.ready('sfx_nobu_jump')).toBe(true);
    expect(y.has('ui_move')).toBe(false); // 404: the synth keeps playing it
    expect(y.stats().scopes).toEqual(['boot']);
    expect(y.stats().decodedBytes).toBeGreaterThan(0);
  });

  it('decodes a cold entry lazily on first use', async () => {
    const id = 'sfx_enemy_lid_clang';
    asGenerated(id);
    const fetch = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
    const y = new SampleEngine(ctx, audio, { fetch, ext: 'ogg' });
    await y.useScopes(['level:3']);
    expect(y.store.get(id).state).toBe('fetched');
    expect(y.play(id)).toBe(false); // first call: queued
    await new Promise((r) => setTimeout(r, 0));
    expect(y.play(id)).toBe(true);
  });

  it('evicts the least recently used PCM above the cap, never one in use', () => {
    const ids = ['sfx_enemy_knock', 'sfx_enemy_squash', 'sfx_impact_heavy'];
    ids.forEach((id, i) => { decoded(x, id); Object.assign(x.store.get(id), { decodedBytes: LRU_CAP_BYTES / 2, lastUsed: i, bytes: [new ArrayBuffer(1)] }); });
    x.play('sfx_enemy_knock'); // in use, and the oldest
    x._evict();
    expect(x.store.get('sfx_enemy_knock').state).toBe('decoded');
    expect(x.store.get('sfx_enemy_squash').state).toBe('fetched');
    expect(x.store.get('sfx_impact_heavy').state).toBe('decoded');
  });
});

describe('ducks, hush and the deck', () => {
  it('combines duck keys as the minimum dB and lowest cutoff, and releases with db 0', () => {
    x.duck('dialogue', -6);
    x.duck('pause', -8, { lowpassHz: 900 });
    expect(x.buses.music.duck.gain.value).toBeCloseTo(Math.pow(10, -8 / 20));
    expect(x.musicLow.frequency.value).toBe(900);
    x.duck('low_health', 0, { lowpassHz: 1200 });
    x.duck('pause', 0);
    expect(x.buses.music.duck.gain.value).toBeCloseTo(Math.pow(10, -6 / 20));
    expect(x.musicLow.frequency.value).toBe(1200);
    x.duck('pause', -80, { bus: 'ambience' });
    expect(x.buses.ambience.duck.gain.value).toBe(0);
  });

  it('hushes for the final blow: music and ambience −30 dB, non-player sfx −12 dB, 10 ms / 220 ms / 300 ms', () => {
    expect(HUSH).toEqual({ musicDb: -30, ambienceDb: -30, sfxDb: -12, attack: 0.01, holdMs: 220, release: 0.3 });
    x.hush();
    expect(x.groups.boss.gain.gain.events).toEqual([]);
    expect(x.groups.boss_voice.gain.gain.events).toEqual([]);
    expect(x.groups.player.gain.gain.events).toEqual([]);
    expect(x.groups.player_steps.gain.gain.events).toEqual([]);
    const enemy = x.groups.enemy.gain.gain.events;
    expect(enemy[0][0]).toBe('target'); expect(enemy[0][1]).toBeCloseTo(Math.pow(10, -12 / 20)); expect(enemy[0][3]).toBeCloseTo(0.01 / 3);
    expect(enemy[1][0]).toBe('target'); expect(enemy[1][1]).toBe(1); expect(enemy[1][2]).toBeCloseTo(1.23); expect(enemy[1][3]).toBeCloseTo(0.1);
    expect(x.ducks.get('hush')).toMatchObject({ db: -30, bus: 'music', release: 0.3 });
    expect(x.ducks.get('hush').expires).toBeCloseTo(1.23);
    expect(dbOf(x.buses.ambience.duck.gain.value)).toBeCloseTo(-30);
    // A deeper duck on the same bus still wins over the hush.
    x.duck('pause', -40);
    expect(dbOf(x.buses.music.duck.gain.value)).toBeCloseTo(-40);
    ctx.currentTime = 1.3; x.frame(0.016, null);
    expect(x.ducks.has('hush')).toBe(false);
    expect(dbOf(x.buses.music.duck.gain.value)).toBeCloseTo(-40);
  });

  it('starts the clock-locked track on its loop and follows the legacy rate', () => {
    decoded(x, 'mus_level5', 1, 58.125);
    const t = x.music.start('mus_level5', { at: 2 });
    expect(t.state).toBe('playing');
    expect(t.src.loopEnd).toBe(58.125);
    expect(t.src.started).toEqual([2, 0]);
    expect(t.meta).toMatchObject({ bpm: 128, bars: 31, loopSeconds: 58.125, clockLocked: true });
    ctx.currentTime = 2.5;
    expect(x.music.posAt(t)).toBeCloseTo(0.5);
    expect(x.music.nextBoundary).toBeUndefined(); // the director computes bar lines itself
    audio.ctx = ctx; audio.song = null; audio.songName = null; audio.rate = 1;
    audio.setRate(1.35);
    expect(t.src.playbackRate.value).toBe(1.35);
    expect(x.music.posAt(t, 2.5)).toBeCloseTo(0.5);
    x.music.setTone({ semitones: 1, highShelfDb: 2 });
    expect(t.src.playbackRate.value).toBeCloseTo(1.35 * Math.pow(2, 1 / 12));
    x.music.fadeOut(t, { fade: 0.3 });
    expect(x.music.current).toBeNull();
  });

  it('starts a late-decoded locked track at the transport position', () => {
    const t = x.music.start('mus_level5', { at: 1 });
    expect(t.state).toBe('pending');
    ctx.currentTime = 11;
    decoded(x, 'mus_level5', 1, 58.125);
    x.frame(0.016, null);
    expect(t.state).toBe('playing');
    expect(t.src.started[0]).toBe(11);
    expect(t.src.started[1]).toBeCloseTo(10);
  });
});

describe('synth transport and director hooks', () => {
  it('keeps time but plays no notes while songMuted, and notifies the director', () => {
    const director = { bind: vi.fn(), request: vi.fn(), update: vi.fn() };
    audio.setDirector(director);
    expect(director.bind).toHaveBeenCalledWith(x, audio);
    expect(audio.director).toBe(director);
    audio.songName = null; audio.song = null; audio.rate = 1;
    const start = audio.playMusic('level5');
    expect(director.request).toHaveBeenLastCalledWith('level5');
    const step = vi.spyOn(audio, '_playStep').mockImplementation(() => {});
    audio.songMuted = true;
    ctx.currentTime = start + 1;
    audio._schedule();
    expect(step).not.toHaveBeenCalled();
    expect(audio.musicTime('level5')).toBeCloseTo(1 - 0.05 + 0.05);
    audio.stopMusic();
    expect(director.request).toHaveBeenLastCalledWith(null);
    audio._tick(0.016);
    expect(director.update).toHaveBeenCalled();
  });

  it('runs the transport on the synth song of a manifest music id', () => {
    audio.songName = null; audio.song = null; audio.rate = 1;
    const start = audio.playMusic('mus_kennel');
    expect(audio.songName).toBe('mus_kennel');
    expect(audio.song.def.bpm).toBe(SONGS.map.bpm);
    ctx.currentTime = start + 2;
    expect(audio.musicTime('mus_kennel')).toBeCloseTo(2);
    expect(audio.musicTime('map')).toBeNull();
    audio.stopMusic();
  });

  it('installs gesture listeners that unlock on every gesture and are never removed (AUDIO_SPEC §9)', () => {
    const target = new EventTarget();
    const add = vi.spyOn(target, 'addEventListener'), remove = vi.spyOn(target, 'removeEventListener');
    const unlock = vi.spyOn(audio, 'unlock').mockImplementation(() => {});
    audio._unlockTarget = null;
    audio.installUnlock(target);
    expect(add.mock.calls.map((c) => c[0]).sort()).toEqual(['click', 'keydown', 'pointerdown', 'touchend']);
    target.dispatchEvent(new Event('keydown'));
    target.dispatchEvent(new Event('pointerdown'));
    expect(unlock).toHaveBeenCalledTimes(2);
    expect(remove).not.toHaveBeenCalled();
    audio._unlockTarget = null;
  });

  it('reports stats', () => {
    expect(audio.stats()).toMatchObject({ voices: { sfx: 0, ui: 0, voice: 0, loops: 0, spots: 0 }, decodedBytes: 0, scopes: [], deck: null });
  });
});

// ---------------------------------------------------------------- engine pass: mixer, voices, variants, spatial

const dbOf = (g) => 20 * Math.log10(g);
const lastEvent = (param) => param.events.at(-1);

describe('mixer numbers', () => {
  it('sets the limiter to −6 dB, 8:1, knee 0, attack 3 ms, release 250 ms, the only path to the destination', () => {
    expect(LIMITER).toEqual({ threshold: -6, ratio: 8, knee: 0, attack: 0.003, release: 0.25 });
    expect(x.masterGain.outs).toEqual([ctx.destination]);
    // audio.js may route the master into its output stage instead; never both.
    const out = ctx.createGain();
    x.setOutput(out);
    expect(x.masterGain.outs).toEqual([out]);
    for (const k of Object.keys(LIMITER)) expect(x.limiter[k].value).toBe(LIMITER[k]);
    expect(x.limiter.outs[0]).toBe(x.masterGain);
    for (const bus of ['music', 'sfx', 'ambience', 'ui', 'voice']) expect(x.buses[bus].gain.outs[0]).toBe(x.limiter);
  });

  it('ducks music under a voice line by buses.voice.ducksMusicDb, attack 30 ms, held for the line, release 300 ms', () => {
    expect(AUTO_DUCKS.voice).toEqual({ db: -6, attack: 0.03, release: 0.3 });
    decoded(x, 'vo_boss_titan_voice', 1, 1.2);
    x.play('vo_boss_titan_voice');
    const duck = x.buses.music.duck.gain;
    expect(lastEvent(duck)).toEqual(['target', Math.pow(10, -6 / 20), 1, 0.01]); // attack: tc 30 ms / 3
    expect(x.ducks.get('voice').expires).toBeCloseTo(1 + 0.03 + 1.2);
    // A second, shorter line does not cut the hold of the first.
    ctx.currentTime = 1.5;
    decoded(x, 'vo_boss_titan_hurt', 1, 0.2);
    x.play('vo_boss_titan_hurt');
    expect(x.ducks.get('voice').expires).toBeCloseTo(2.23);
    ctx.currentTime = 2.0; x.frame(0.016, null);
    expect(duck.value).toBeCloseTo(Math.pow(10, -6 / 20));
    ctx.currentTime = 2.3; x.frame(0.016, null);
    const [kind, v, t, tc] = lastEvent(duck);
    expect([kind, v, t]).toEqual(['target', 1, 2.3]);
    expect(tc).toBeCloseTo(0.1); // release: tc 300 ms / 3
  });

  it('honours the manifest voice.ducksMusicDb', () => {
    const saved = BUSES.voice.ducksMusicDb;
    try {
      BUSES.voice.ducksMusicDb = -9;
      decoded(x, 'vo_boss_cat_hiss');
      x.play('vo_boss_cat_hiss');
      expect(x.ducks.get('voice').db).toBe(-9);
      expect(dbOf(x.buses.music.duck.gain.value)).toBeCloseTo(-9);
    } finally { BUSES.voice.ducksMusicDb = saved; }
  });

  it('ducks music −8 dB under a stinger for its length (attack 50 ms, release 500 ms), stingers routed after the duck', () => {
    expect(AUTO_DUCKS.stinger).toEqual({ db: -8, attack: 0.05, release: 0.5 });
    expect(AUTO_DUCKS.impact).toEqual({ db: -4, attack: 0.03, hold: 0.25, release: 0.3 });
    decoded(x, 'stg_rescue', 1, 3);
    x.play('stg_rescue');
    expect(x.ducks.get('stinger')).toMatchObject({ db: -8, release: 0.5 });
    expect(x.ducks.get('stinger').expires).toBeCloseTo(1 + 0.05 + 3);
    expect(lastEvent(x.buses.music.duck.gain)[3]).toBeCloseTo(0.05 / 3);
    expect(live(x, 'stg_rescue')[0].gain.outs[0]).toBe(x.buses.music.gain);
    ctx.currentTime = 4.1; x.frame(0.016, null);
    expect(lastEvent(x.buses.music.duck.gain).slice(0, 3)).toEqual(['target', 1, 4.1]);
    expect(lastEvent(x.buses.music.duck.gain)[3]).toBeCloseTo(0.5 / 3);
  });

  it('never ducks or hushes the ui bus', () => {
    x.duck('x', -12, { bus: 'ui' });
    expect(x.buses.ui.duck.gain.value).toBe(1);
    x.hush(200);
    expect(x.buses.ui.duck.gain.events).toEqual([]);
    expect(x.buses.ambience.duck.gain.value).toBeCloseTo(Math.pow(10, -30 / 20));
  });
});

describe('voice limits', () => {
  it('fades a stolen voice to exactly 0 over 15 ms before stopping it', () => {
    expect(STEAL_FADE).toBe(0.015);
    const id = 'sfx_nobu_jump', max = MANIFEST.get(id).maxInstances;
    decoded(x, id);
    for (let i = 0; i < max; i++) { ctx.currentTime += 0.05; x.play(id); }
    const oldest = live(x, id)[0];
    ctx.currentTime += 0.05;
    x.play(id);
    expect(x.voices.has(oldest)).toBe(false);
    const now = ctx.currentTime;
    expect(oldest.gain.gain.events.slice(-2)).toEqual([['set', expect.any(Number), now], ['ramp', 0, now + STEAL_FADE]]);
    expect(oldest.src.stopped).toBeCloseTo(now + STEAL_FADE + 0.005);
  });

  it('keeps a kennel of 24 barking dogs bounded: ≤ 3 per bark id, ≤ 6 dogs in all, lowest priority dropped', () => {
    const breeds = ['shiba', 'corgi', 'pug', 'dalmatian'];
    for (const b of breeds) decoded(x, `sfx_dog_${b}_bark`, 5);
    decoded(x, 'sfx_kennel_bark', 4);
    x.setListener({ x: 0, y: 0, z: 0 });
    let started = 0;
    for (let i = 0; i < 24; i++) {
      ctx.currentTime += 0.01;
      if (x.play(`sfx_dog_${breeds[i % 4]}_bark`, 1, { pos: { x: (i % 6) - 3, y: 0, z: Math.floor(i / 6) - 2 }, variant: i })) started++;
      const dogs = [...x.voices].filter((v) => v.group === 'dogs');
      expect(dogs.length).toBeLessThanOrEqual(GROUP_CAPS.dogs);
      for (const b of breeds) expect(live(x, `sfx_dog_${b}_bark`).length).toBeLessThanOrEqual(3);
    }
    expect(started).toBe(24); // equal priority: each new bark steals the oldest
    expect([...x.voices].filter((v) => v.group === 'dogs')).toHaveLength(6);
    // The yard's ambient bark (priority 30) is dropped while six breed barks (65) sound.
    ctx.currentTime += 0.01;
    expect(x.play('sfx_kennel_bark', 1, { pos: { x: 1, y: 0, z: 1 } })).toBe(false);
    // Their summed gain stays bounded (≤ 6 × the loudest bark), and the limiter follows.
    const sum = [...x.voices].reduce((s, v) => s + v.gain.gain.value, 0);
    expect(sum).toBeLessThanOrEqual(6 * Math.pow(10, 1 / 20) + 1e-9);
  });

  it('counts synth fallback voices against the caps too, fading a stolen one', () => {
    vi.spyOn(audio, '_synth').mockImplementation(() => {});
    x.setListener({ x: 0, y: 0, z: 0 });
    const gains = [];
    for (let i = 0; i < 10; i++) {
      ctx.currentTime += 0.01;
      audio.play('sfx_dog_pug_bark', 1, { pos: { x: i * 0.1, y: 0, z: 1 } });
      gains.push([...x.voices].at(-1)?.gain);
    }
    expect(live(x, 'sfx_dog_pug_bark')).toHaveLength(MANIFEST.get('sfx_dog_pug_bark').maxInstances);
    expect(lastEvent(gains[0].gain)).toEqual(['ramp', 0, expect.any(Number)]);
    // After SYNTH_VOICE_LIFE they no longer count.
    ctx.currentTime += SYNTH_VOICE_LIFE + 0.01;
    x.frame(0.016, null);
    expect(live(x, 'sfx_dog_pug_bark')).toHaveLength(0);
  });

  it('caps all one-shots at 32 (lowest priority, then oldest, stolen) and stops a victim only once the new sound is accepted', () => {
    expect(GLOBAL_CAP).toBe(32);
    expect(x.voiceCap).toBe(32);
    const v = (id, priority, startedAt, busKey, group) => ({ id, priority, startedAt, group, busKey, synth: false });
    const set = new Set();
    for (let i = 0; i < 20; i++) set.add(v('s' + i, 60, i, 'sfx', ['enemy', 'world', 'prop'][i % 3]));
    for (let i = 0; i < 4; i++) set.add(v('v' + i, 92, i, 'voice', 'boss_voice'));
    for (let i = 0; i < 4; i++) set.add(v('m' + i, 100, i, 'music', 'stinger'));
    for (let i = 0; i < 4; i++) set.add(v('a' + i, 15, 10 - i, 'spots', 'ambience_spot'));
    expect(set.size).toBe(32);
    // A ui sound (bus not full) still needs a global slot: the oldest of the lowest priority goes.
    expect(admit(set, 99, 'ui_move', 'ui', 'ui', 30, 2).id).toBe('a3');
    expect(admit(set, 99, 'ui_move', 'ui', 'ui', 10, 2)).toBeNull();
    expect(new SampleEngine(ctx, audio, { fetch: vi.fn(), ext: 'ogg', voiceCap: 24 }).voiceCap).toBe(24);
    // A sound dropped by the repeat gap steals nothing.
    const id = 'sfx_nobu_jump', max = MANIFEST.get(id).maxInstances;
    decoded(x, id);
    for (let i = 0; i < max; i++) { ctx.currentTime += 0.05; x.play(id); }
    const before = [...x.voices];
    expect(x.play(id)).toBe(false); // same instant: inside the 25 ms gap
    expect([...x.voices]).toEqual(before);
    expect(before.every((w) => !w.stopped)).toBe(true);
  });

  it('reads the repeat gap from minGapMs, 25 ms by default', () => {
    const e = MANIFEST.get('sfx_enemy_knock');
    decoded(x, e.id, 3);
    expect(x.play(e.id)).toBe(true);
    ctx.currentTime += 0.02;
    expect(x.play(e.id)).toBe(false);
    ctx.currentTime += 0.006;
    expect(x.play(e.id)).toBe(true);
    e.minGapMs = 200;
    try {
      ctx.currentTime += 0.1;
      expect(x.play(e.id)).toBe(false);
      ctx.currentTime += 0.11;
      expect(x.play(e.id)).toBe(true);
    } finally { delete e.minGapMs; }
  });

  it('steals by priority across groups on a full bus: lowest priority first, then the oldest', () => {
    const v = (id, priority, startedAt, group = 'world') => ({ id, priority, startedAt, group, busKey: 'sfx', synth: false });
    const set = new Set([v('a', 50, 1), v('b', 40, 3), v('c', 40, 2), v('d', 60, 0)]);
    for (let i = 0; i < BUS_CAPS.sfx - 4; i++) set.add(v('z' + i, 70, 5, 'boss'));
    expect(admit(set, 10, 'new', 'enemy', 'sfx', 45, 4).id).toBe('c');
    expect(admit(set, 10, 'new', 'enemy', 'sfx', 30, 4)).toBeNull();
    expect(admit(new Set(), 10, 'new', 'enemy', 'sfx', 30, 4)).toBe(NO_VICTIM);
  });
});

describe('keyed ducks', () => {
  it('merges a repeated held key: deepest dB and latest expiry win, never a shallower overwrite', () => {
    x.duck('impact', -8, { attack: 0.03, hold: 1 });
    x.duck('impact', -4, { attack: 0.03, hold: 0.25 });
    expect(x.ducks.get('impact')).toMatchObject({ db: -8 });
    expect(x.ducks.get('impact').expires).toBeCloseTo(2.03);
    expect(dbOf(x.buses.music.duck.gain.value)).toBeCloseTo(-8);
    // Other keys never multiply with it: the deepest wins.
    x.duck('dialogue', -6);
    expect(dbOf(x.buses.music.duck.gain.value)).toBeCloseTo(-8);
  });
});

describe('variants and jitter', () => {
  it('takes a numeric variant as a seed (mod n), bumped off an immediate repeat', () => {
    const bufs = decoded(x, 'sfx_dog_corgi_bark', 5);
    x.play('sfx_dog_corgi_bark', 1, { variant: 7 });
    expect([...x.voices].at(-1).src.buffer).toBe(bufs[2]);
    ctx.currentTime += 0.1;
    x.play('sfx_dog_corgi_bark', 1, { variant: 2 });
    expect([...x.voices].at(-1).src.buffer).toBe(bufs[3]);
    ctx.currentTime += 0.1;
    x.play('sfx_dog_corgi_bark', 1, { variant: -1 });
    expect([...x.voices].at(-1).src.buffer).toBe(bufs[4]);
  });

  it('never repeats across bag refills, with a seeded pick in between', () => {
    const p = new VariantPicker();
    let last = null;
    for (let i = 0; i < 500; i++) {
      const k = i % 7 === 3 ? p.pick('a', 3, i) : p.pick('a', 3);
      expect(k).not.toBe(last);
      expect(k).toBeGreaterThanOrEqual(0); expect(k).toBeLessThan(3);
      last = k;
    }
  });

  it('keeps pitch jitter inside ±pitchJitter and gain jitter inside ±1 dB, composed with p', () => {
    Math.random.mockRestore();
    const id = 'sfx_impact_heavy', e = MANIFEST.get(id), j = e.pitchJitter;
    decoded(x, id, 1);
    const base = Math.pow(10, e.gainDb / 20);
    for (let i = 0; i < 200; i++) {
      ctx.currentTime += 0.05;
      x.voices.clear();
      x.play(resolve(id), 1.2, { volume: 0.5 });
      const v = [...x.voices][0];
      const rate = v.src.playbackRate.value, g = v.gain.gain.value;
      expect(rate).toBeGreaterThanOrEqual(1.2 * (1 - j) - 1e-9);
      expect(rate).toBeLessThanOrEqual(1.2 * (1 + j) + 1e-9);
      expect(Math.abs(dbOf(g / (base * 0.5)))).toBeLessThanOrEqual(GAIN_JITTER_DB + 1e-9);
    }
  });

  it("applies jitter in 'volume' p-mode too: rate 1 ± jitter, gain × clamp(p, 0, 1.5)", () => {
    Math.random.mockRestore();
    const r = resolve('sfx_chaser_cat_paw'), j = r.entry.pitchJitter;
    decoded(x, r.id, 1);
    for (let i = 0; i < 100; i++) {
      ctx.currentTime += 0.05;
      x.voices.clear();
      x.play(r, 3);
      const v = [...x.voices][0];
      expect(Math.abs(v.src.playbackRate.value - 1)).toBeLessThanOrEqual(j + 1e-9);
      expect(Math.abs(dbOf(v.gain.gain.value / (Math.pow(10, r.entry.gainDb / 20) * 1.5)))).toBeLessThanOrEqual(GAIN_JITTER_DB + 1e-9);
    }
    // p 0 in volume mode is silent: no voice is taken.
    ctx.currentTime += 0.05;
    expect(x.play(r, 0)).toBe(false);
  });

  it('uses no gain jitter on ui or stingers, and an entry gainJitterDb overrides the ±1.5 dB', () => {
    expect(gainJitterDbOf(MANIFEST.get('ui_move'))).toBe(0);
    expect(gainJitterDbOf(MANIFEST.get('stg_rescue'))).toBe(0);
    expect(gainJitterDbOf(MANIFEST.get('sfx_impact_heavy'))).toBe(1.5);
    expect(gainJitterDbOf({ bus: 'sfx', group: 'enemy', gainJitterDb: 3 })).toBe(3);
    expect(pitchJitterOf({})).toBe(0.03);
  });
});

describe('spatial', () => {
  const enemy = () => [...MANIFEST.values()].find((s) => s.group === 'enemy' && s.spatial && !s.loop);
  const boss = () => [...MANIFEST.values()].find((s) => s.group === 'boss' && s.spatial && !s.loop);

  it('configures inverse panners from the group defaults, HRTF for bosses and near combat only', () => {
    const e = enemy(), b = boss();
    decoded(x, e.id); decoded(x, b.id);
    x.setListener({ x: 0, y: 0, z: 0 });
    x.play(e.id, 1, { pos: { x: 12, y: 0, z: 0 } });
    const far = live(x, e.id)[0].panner;
    expect(far).toMatchObject({ panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 3, rolloffFactor: 1.4, maxDistance: MAX_DISTANCE });
    x.play(b.id, 1, { pos: { x: 25, y: 0, z: 0 } });
    expect(live(x, b.id)[0].panner).toMatchObject({ panningModel: 'HRTF', refDistance: 6, rolloffFactor: 1 });
    expect(x.stats().hrtf).toBe(1);
    // An entry's own refDistance / maxDistance win over the group defaults.
    const p = x.ctx.createPanner();
    configurePanner(p, { refDistance: 2, maxDistance: 40 }, { ref: 3, rolloff: 1.4 }, false);
    expect(p).toMatchObject({ refDistance: 2, maxDistance: 40, rolloffFactor: 1.4 });
  });

  it('caps combat HRTF voices and falls back to equalpower when HRTF is off', () => {
    const ids = [...MANIFEST.values()].filter((s) => s.group === 'enemy' && s.spatial && !s.loop).slice(0, 8).map((s) => s.id);
    x.setListener({ x: 0, y: 0, z: 0 });
    for (const id of ids) { decoded(x, id); x.play(id, 1, { pos: { x: 2, y: 0, z: 0 } }); }
    expect([...x.voices].filter((v) => v.panner?.panningModel === 'HRTF')).toHaveLength(HRTF_CAP);
    // Bosses use the rest of the budget: never more than 8 HRTF panners at once.
    const bosses = [...MANIFEST.values()].filter((s) => s.group === 'boss' && s.spatial && !s.loop).slice(0, 6).map((s) => s.id);
    for (const id of bosses) { decoded(x, id); x.play(id, 1, { pos: { x: 2, y: 0, z: 0 } }); }
    expect(HRTF_CAP_TOTAL).toBe(8);
    expect([...x.voices].filter((v) => v.panner?.panningModel === 'HRTF')).toHaveLength(HRTF_CAP_TOTAL);
    const y = new SampleEngine(ctx, audio, { fetch: vi.fn(), ext: 'ogg', hrtf: false });
    decoded(y, boss().id);
    y.setListener({ x: 0, y: 0, z: 0 });
    y.play(boss().id, 1, { pos: { x: 2, y: 0, z: 0 } });
    expect([...y.voices][0].panner.panningModel).toBe('equalpower');
  });

  it('does not start a one-shot beyond maxDistance, even with an unlimited range', () => {
    const b = boss();
    decoded(x, b.id);
    x.setListener({ x: 0, y: 0, z: 0 });
    expect(x.play(b.id, 1, { pos: { x: MAX_DISTANCE + 1, y: 0, z: 0 } })).toBe(false);
    expect(x.play(b.id, 1, { pos: { x: MAX_DISTANCE - 1, y: 0, z: 0 } })).toBe(true);
  });

  it('snaps a new voice to its position, then follows entity.pos each frame', () => {
    const e = enemy();
    decoded(x, e.id);
    x.setListener({ x: 0, y: 0, z: 0 });
    const ent = { pos: { x: 4, y: 0, z: 0 } };
    x.play(e.id, 1, { entity: ent });
    const p = live(x, e.id)[0].panner;
    expect(lastEvent(p.positionX)).toEqual(['set', 4, 1]);
    ent.pos.x = 6;
    ctx.currentTime += 0.016;
    x.frame(0.016, null);
    expect(lastEvent(p.positionX)).toEqual(['target', 6, ctx.currentTime, 0.02]);
  });

  it('orients the listener with setTargetAtTime, skips unchanged frames, and falls back to setPosition/setOrientation', () => {
    x.setListener({ x: 1, y: 2, z: 3 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
    expect(lastEvent(ctx.listener.positionX)).toEqual(['target', 1, 1, 0.02]);
    expect(ctx.listener.forwardX.value).toBe(1);
    const n = ctx.listener.positionX.events.length;
    x.setListener({ x: 1, y: 2, z: 3 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
    expect(ctx.listener.positionX.events).toHaveLength(n);
    ctx.listener = { setPosition: vi.fn(), setOrientation: vi.fn() };
    x.setListener({ x: 5, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 });
    expect(ctx.listener.setPosition).toHaveBeenCalledWith(5, 0, 0);
    expect(ctx.listener.setOrientation).toHaveBeenCalledWith(0, 0, -1, 0, 1, 0);
  });

  it('uses the yard camera as the listener in the kennel', () => {
    x.frame(0.016, { state: 'kennel', kennel: { yard: { camera: { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 7, 8, 9, 1] } } } } });
    expect(x.listener).toMatchObject({ active: true, pos: { x: 7, y: 8, z: 9 }, fwd: { x: -0, y: -0, z: -1 } });
  });

  it('starts loops only inside the cull distance, stops them past it + 4 m, with linear fades', () => {
    const id = 'sfx_enemy_drone_loop', d = defaultsFor(MANIFEST.get(id));
    decoded(x, id, 1, 2);
    x.frame(0, { state: 'play' });
    x.setListener({ x: 0, y: 0, z: 0 });
    expect(x.loop(id, { key: 'd', pos: { x: d.range + 1, y: 0, z: 0 } })).toBe(false);
    expect(x.loop(id, { key: 'd', pos: { x: d.range - 1, y: 0, z: 0 } })).toBe(true);
    const L = x.loops.get('d');
    expect(L.gain.gain.events.slice(-2)).toEqual([['set', 0, 1], ['ramp', expect.any(Number), 1 + LOOP_FADE_IN]]);
    expect(L.panner.panningModel).toBe('equalpower');
    expect(lastEvent(L.panner.positionX)[1]).toBe(d.range - 1);
    expect(x.loop(id, { key: 'd', pos: { x: d.range + 3, y: 0, z: 0 } })).toBe(true); // hysteresis
    expect(x.loop(id, { key: 'd', pos: { x: d.range + 5, y: 0, z: 0 } })).toBe(false);
    expect(x.loops.has('d')).toBe(false);
    expect(lastEvent(L.gain.gain)).toEqual(['ramp', 0, 1 + LOOP_FADE_OUT]);
    expect(L.src.stopped).toBeCloseTo(1 + LOOP_FADE_OUT + 0.01);
  });
});

describe('pools and caches', () => {
  it('reuses the gain, panner and voice record of an ended voice, snapping the panner to the new spot', () => {
    const e = [...MANIFEST.values()].find((s) => s.group === 'enemy' && s.spatial && !s.loop);
    decoded(x, e.id);
    x.setListener({ x: 0, y: 0, z: 0 });
    x.play(e.id, 1, { pos: { x: 3, y: 0, z: 0 } });
    const v1 = live(x, e.id)[0], { gain, panner } = v1;
    v1.src.onended.call(v1.src);
    expect(x.voices.size).toBe(0);
    expect(x.pool.gains).toContain(gain);
    expect(x.pool.panners).toContain(panner);
    ctx.currentTime += 0.1;
    x.play(e.id, 1, { pos: { x: -7, y: 0, z: 2 } });
    const v2 = live(x, e.id)[0];
    expect(v2).toBe(v1);
    expect(v2.gain).toBe(gain);
    expect(v2.panner).toBe(panner);
    expect(lastEvent(panner.positionX)).toEqual(['set', -7, ctx.currentTime]);
    // A late onended from the first source does not release the reused record.
    v2.src.onended.call({ _nobuVoice: v2 });
    expect(x.voices.has(v2)).toBe(true);
  });

  it('releases a voice whose onended never came, and memoises id resolution', () => {
    decoded(x, 'sfx_nobu_jump');
    x.play('sfx_nobu_jump');
    ctx.currentTime += 2;
    x.frame(0.016, null);
    expect(x.voices.size).toBe(0);
    expect(x._resolve('sfx_nobu_jump')).toBe(x._resolve('sfx_nobu_jump'));
  });
});

describe('missing files and failures', () => {
  // logOnce keeps one module-level set with a 12-warning cap, so warnings from earlier tests
  // in this file would otherwise use it up before these tests check what gets logged.
  beforeEach(() => __resetWarnCapForTests());

  it('marks a failed decode missing once: logged once, never refetched, and the synth fallback plays', async () => {
    const id = 'sfx_nobu_jump';
    asGenerated(id);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetch = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
    const bad = new FakeContext();
    bad.decodeAudioData = () => Promise.reject(new Error('bad data'));
    const y = new SampleEngine(bad, audio, { fetch, ext: 'ogg' });
    audio.ctx = bad; audio.x = y;
    y.want(id);
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(y.store.get(id).state).toBe('missing');
    expect(y.has(id)).toBe(false);
    const calls = fetch.mock.calls.length;
    for (let i = 0; i < 5; i++) { y.want(id); y.play(id); y.loop(id); }
    await new Promise((r) => setTimeout(r, 0));
    expect(fetch.mock.calls.length).toBe(calls);
    expect(warn.mock.calls.filter(([m]) => String(m).includes(id))).toHaveLength(1);
    const synth = vi.spyOn(audio, '_synth').mockImplementation(() => {});
    audio.play('sfx_nobu_jump');
    expect(synth).toHaveBeenCalledWith('jump', 1, expect.anything());
  });

  it('a 404 marks the entry missing and ends a deck track waiting on it', async () => {
    asGenerated('sfx_world_fan_loop');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    x.want('sfx_world_fan_loop');
    await new Promise((r) => setTimeout(r, 0));
    expect(x.has('sfx_world_fan_loop')).toBe(false);
    const t = x.music.start('mus_level5', { at: 1 }); // decoded music, not decoded yet: pending
    expect(t.state).toBe('pending');
    x._missing('mus_level5', 'test');
    x.frame(0.016, null);
    expect(t.state).toBe('stopped');
    expect(x.music.current).toBeNull();
  });

  it('never throws out of public methods when Web Audio fails', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    decoded(x, 'sfx_nobu_jump');
    decoded(x, 'sfx_world_fan_loop', 1, 2);
    ctx.createBufferSource = () => { throw new Error('context closed'); };
    expect(x.play('sfx_nobu_jump')).toBe(false);
    expect(x.loop('sfx_world_fan_loop', { key: 'f' })).toBe(false);
    expect(() => x.frame(0.016, { state: 'play', session: { stage: {} }, player: { pos: { x: NaN } } })).not.toThrow();
    ctx.createGain = () => { throw new Error('closed'); };
    expect(x.music.start('mus_level5')).toBeNull();
    expect(() => x.duck('dialogue', -6)).not.toThrow();
    expect(() => x.hush(220)).not.toThrow();
    expect(x.stats()).toMatchObject({ decodedBytes: expect.any(Number) });
  });
});

describe('hush options from the director', () => {
  it("takes the director's levels and times, which match the defaults", () => {
    x.hush(220, { keep: ['boss'], musicDb: -30, ambienceDb: -30, sfxDb: -12, attack: 0.01, release: 0.3 });
    expect(x.groups.boss_voice.gain.gain.events[0][1]).toBeCloseTo(Math.pow(10, -12 / 20));
    expect(x.ducks.get('hush')).toMatchObject({ db: -30, release: 0.3 });
    x.hush(100, { musicDb: -20, sfxDb: -6 });
    expect(x.ducks.get('hush').db).toBe(-30); // still inside the first: the deeper one wins
  });
});

describe('streamed music failures', () => {
  class FakeAudio extends EventTarget {
    constructor() { super(); this.readyState = 0; this.currentTime = 0; FakeAudio.last = this; }
    play() { return FakeAudio.result(); }
    pause() {}
    load() {}
  }
  const streamedId = () => [...MANIFEST.values()].find((e) => e.bus === 'music' && e.loop && !e.clockLocked && e.stream !== false && x.has(e.id))?.id;

  it('fails the track (and marks the id missing) when play() rejects, so the director can fall back', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('Audio', FakeAudio);
    ctx.createMediaElementSource = () => ctx.createGain();
    try {
      const id = streamedId();
      expect(id).toBeTruthy();
      FakeAudio.result = () => Promise.reject(Object.assign(new Error('bad'), { name: 'NotSupportedError' }));
      const t = x.music.start(id);
      expect(t.state).toBe('playing');
      await new Promise((r) => setTimeout(r, 0));
      expect(t.state).toBe('failed');
      expect(x.music.current).toBe(t);
      expect(x.has(id)).toBe(false);
      x.music.fadeOut(t);
      expect(x.music.current).toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });

  it('an autoplay refusal fails the track but keeps the file, and an element error marks it missing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('Audio', FakeAudio);
    ctx.createMediaElementSource = () => ctx.createGain();
    try {
      const id = streamedId();
      FakeAudio.result = () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
      const t = x.music.start(id);
      await new Promise((r) => setTimeout(r, 0));
      expect(t.state).toBe('failed');
      expect(x.has(id)).toBe(true);
      FakeAudio.result = () => new Promise(() => {});
      const t2 = x.music.start(id);
      await new Promise((r) => setTimeout(r, 0));
      expect(t2.state).toBe('playing');
      FakeAudio.last.dispatchEvent(new Event('error'));
      expect(t2.state).toBe('failed');
      expect(x.has(id)).toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });

  it('gives a track its own element while the earlier track of the id is still fading, and re-anchors from the element clock', async () => {
    vi.stubGlobal('Audio', FakeAudio);
    ctx.createMediaElementSource = () => ctx.createGain();
    try {
      const id = streamedId();
      FakeAudio.result = () => new Promise(() => {});
      const a = x.music.start(id);
      const elA = a.el;
      x.music.fadeOut(a, { fade: 0.3 });
      const b = x.music.start(id, { offset: 0 });
      expect(b.el).not.toBe(elA);
      x.music._end(a); // the old track's end pauses only its own element
      const paused = vi.spyOn(b.el, 'pause');
      expect(paused).not.toHaveBeenCalled();
      // The element plays a 40 s file: positions come from its clock, unwrapped across the wrap.
      b.el.duration = 40; b.el.paused = false; b.el.currentTime = 0;
      b.el.dispatchEvent(new Event('playing'));
      ctx.currentTime += 39; b.el.currentTime = 39.5; x.music.frame();
      expect(x.music.posAt(b)).toBeCloseTo(39.5);
      ctx.currentTime += 1; b.el.currentTime = 0.6; x.music.frame();
      expect(x.music.posAt(b)).toBeCloseTo(40.6);
      expect(b.meta.loopSeconds).toBe(40);
    } finally { vi.unstubAllGlobals(); }
  });

  it('B-07: 50 starts leave no listener on the shared element and no gain node connected', async () => {
    vi.stubGlobal('Audio', FakeAudio);
    vi.useFakeTimers();
    const counts = { playing: 0, stalled: 0 };
    const add = vi.spyOn(FakeAudio.prototype, 'addEventListener').mockImplementation(function (t, f, o) { if (t in counts) counts[t]++; EventTarget.prototype.addEventListener.call(this, t, f, o); });
    const drop = vi.spyOn(FakeAudio.prototype, 'removeEventListener').mockImplementation(function (t, f, o) { if (t in counts) counts[t]--; EventTarget.prototype.removeEventListener.call(this, t, f, o); });
    const gains = [];
    const make = ctx.createGain.bind(ctx);
    ctx.createGain = () => { const g = make(); gains.push(g); return g; };
    ctx.createMediaElementSource = () => make();
    try {
      const id = streamedId();
      FakeAudio.result = () => new Promise(() => {}); // neither 'playing' nor 'stalled' ever fires
      for (let i = 0; i < 50; i++) { x.music.fadeOut(x.music.start(id), { fade: 0.1 }); vi.advanceTimersByTime(1000); }
      expect(add).toHaveBeenCalled(); expect(drop).toHaveBeenCalled();
      expect(counts).toEqual({ playing: 0, stalled: 0 });
      expect(gains).toHaveLength(50);
      expect(gains.filter((g) => g.outs.length)).toHaveLength(0);
      expect(x.music.tracks.size).toBe(0);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
  });
});

describe('leaving a level while its sounds decode', () => {
  it('G-02: the sound is not marked missing and is loaded again next time', async () => {
    const id = [...MANIFEST.values()].find((e) => e.scope === 'level:1' && e.bus === 'sfx' && x.has(e.id)).id;
    x.fetchFn = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
    let finish = [];
    ctx.decodeAudioData = () => new Promise((res) => finish.push(() => res(fakeBuffer())));
    await x.useScopes(['level:1']);
    x._decode(id);
    expect(x.store.get(id).state).toBe('decoding');
    x.useScopes(['menu']);
    for (const f of finish.splice(0)) f();
    await new Promise((r) => setTimeout(r, 0));
    expect(x.has(id)).toBe(true);
    expect(x.store.get(id).state).toBe('decoded');
    x._evict(0); // no bytes kept: the next visit fetches it again
    expect(x.store.get(id).state).toBe('idle');
    await x.useScopes(['level:1']);
    expect(['fetched', 'decoding', 'decoded']).toContain(x.store.get(id).state);
  });
});
