// The sample engine against a minimal fake AudioContext (docs/audio/SOUND_ARCHITECTURE.md §10).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { audio } from '../src/audio/audio.js';
import { SampleEngine, BUS_CAPS, LRU_CAP_BYTES } from '../src/audio/engine.js';
import { MANIFEST, resolve } from '../src/audio/manifest.js';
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

  it('ramps volumes (ui and voice follow sfx) and mutes through the master gain', () => {
    audio.setVolumes(0.5, 0.4, 0.3);
    expect(x.buses.music.gain.gain.events.at(-1)).toEqual(['target', 0.5, 1, 0.03]);
    for (const bus of ['sfx', 'ui', 'voice']) expect(x.buses[bus].gain.gain.value).toBe(0.4);
    expect(x.buses.ambience.gain.gain.value).toBe(0.3);
    audio.setMuted(true);
    expect(x.masterGain.gain.value).toBe(0);
    const synth = vi.spyOn(audio, '_synth');
    audio.play('jump');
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
    audio.play('jump', 1, { volume: 0.5 });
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
    audio.play('jump');
    expect(synth).not.toHaveBeenCalled();
    const v = live(x, 'sfx_nobu_jump')[0];
    expect(v.src.buffer).toBe(buf);
    expect(v.src.started).toEqual([1, undefined]);
  });

  it('without an engine, keeps the exact synth calls and runs fallbacks for new ids', () => {
    audio.x = null;
    const synth = vi.spyOn(audio, '_synth').mockImplementation(() => {});
    audio.play('break', 2);
    expect(synth).toHaveBeenLastCalledWith('break', 2, expect.anything());
    audio.play('sfx_boss_evolve_charge');
    expect(synth).toHaveBeenLastCalledWith('charge', 1, expect.anything());
  });

  it('resolves bossRoar by the attached boss key', () => {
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
    x.play(resolve('jump'), 3, { volume: 0.5 });
    let v = live(x, 'sfx_nobu_jump')[0];
    expect(v.src.playbackRate.value).toBe(2.5);
    expect(v.gain.gain.value).toBeCloseTo(Math.pow(10, jump.gainDb / 20) * 0.5);
    x.play(resolve('whoosh'), 0.3);
    expect(live(x, 'sfx_whoosh')[0].src.playbackRate.value).toBe(0.7);
    x.play(resolve('paw'), 0.5);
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
      x.play(resolve('bark'));
      const v = [...x.voices].filter((w) => w.id === 'sfx_nobu_bark').at(-1);
      expect(v.src.buffer).not.toBe(last);
      last = v.src.buffer;
    }
    ctx.currentTime += 0.05;
    const idx = bufs.indexOf(last);
    x.play(resolve('bark'), 1, { variant: idx + 4 }); // same index as the last: bumped by one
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
    // Fill the sfx bus with low-priority world sounds.
    x.voices.clear(); x.lastPlay.clear();
    const low = [...MANIFEST.values()].filter((e) => e.bus === 'sfx' && e.priority < 90 && !e.loop).slice(0, BUS_CAPS.sfx).map((e) => e.id);
    expect(low.length).toBe(BUS_CAPS.sfx);
    for (const lid of low) { decoded(x, lid); x.play(lid); }
    expect(x.stats().voices.sfx).toBe(BUS_CAPS.sfx);
    decoded(x, 'sfx_boss_hit');
    expect(x.play('sfx_boss_hit')).toBe(true);
    expect(x.stats().voices.sfx).toBe(BUS_CAPS.sfx);
    expect(live(x, low[0])).toHaveLength(0);
    // A bus full of boss sounds drops a world sound.
    x.voices.clear(); x.lastPlay.clear();
    const boss = [...MANIFEST.values()].filter((e) => e.group === 'boss' && !e.loop).slice(0, BUS_CAPS.sfx).map((e) => e.id);
    for (const bid of boss) { decoded(x, bid); x.play(bid); }
    ctx.currentTime += 1;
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
    audio.play('stomp', 1, { pos: { x: 200, y: 0, z: 0 } }); // sfx_impact_heavy, enemy range 30
    expect(synth).not.toHaveBeenCalled();
    audio.play('stomp', 1, { pos: { x: 5, y: 0, z: 0 } });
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
afterEach(() => {
  for (const id of generatedIds) { const e = MANIFEST.get(id); e.source = e._savedSource; delete e._savedSource; }
  generatedIds.clear();
});

describe('loading', () => {
  it('never fetches an entry whose files are not generated yet', async () => {
    const fetch = vi.fn(async () => ({ ok: false }));
    const y = new SampleEngine(ctx, audio, { fetch, ext: 'ogg' });
    await y.useScopes(['boot']); // boot holds no generated files yet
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

  it('hushes every group but the kept ones', () => {
    x.hush(260);
    expect(x.groups.boss.gain.gain.events).toEqual([]);
    expect(x.groups.player.gain.gain.events[0]).toEqual(['target', Math.pow(10, -30 / 20), 1, 0.005]);
    expect(x.ducks.get('hush').db).toBe(-80);
  });

  it('starts the clock-locked track on its loop, quantises to bars and follows the legacy rate', () => {
    decoded(x, 'mus_level5', 1, 58.125);
    const t = x.music.start('mus_level5', { at: 2 });
    expect(t.state).toBe('playing');
    expect(t.src.loopEnd).toBe(58.125);
    expect(t.src.started).toEqual([2, 0]);
    expect(t.meta).toMatchObject({ bpm: 128, bars: 31, loopSeconds: 58.125, clockLocked: true });
    ctx.currentTime = 2.5; // bar = 1.875 s
    expect(x.music.nextBoundary(t, 'bar')).toBeCloseTo(3.875);
    expect(x.music.nextBoundary(t, 'beat')).toBeCloseTo(2 + 0.46875 * 2);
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

  it('installs gesture listeners that unlock and remove themselves once audio runs', () => {
    const target = new EventTarget();
    const add = vi.spyOn(target, 'addEventListener'), remove = vi.spyOn(target, 'removeEventListener');
    const unlock = vi.spyOn(audio, 'unlock').mockImplementation(() => {});
    audio._unlockTarget = null;
    audio.installUnlock(target);
    expect(add.mock.calls.map((c) => c[0]).sort()).toEqual(['click', 'keydown', 'pointerdown', 'touchend']);
    target.dispatchEvent(new Event('keydown'));
    expect(unlock).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledTimes(4);
    audio._unlockTarget = null;
  });

  it('reports stats', () => {
    expect(audio.stats()).toMatchObject({ voices: { sfx: 0, ui: 0, voice: 0, loops: 0, spots: 0 }, decodedBytes: 0, scopes: [], deck: null });
  });
});
