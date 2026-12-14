// Audio robustness (docs/audio/SOUND_ARCHITECTURE.md §3, §6.1, §12; AUDIO_SPEC §1, §4): audio never
// throws into gameplay, unlocks inside a gesture, survives a stopped (iOS 'interrupted') context,
// pauses in a hidden tab, falls back to the synth, and applies the saved settings.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { audio } from '../src/audio/audio.js';
import { SampleEngine } from '../src/audio/engine.js';
import { MANIFEST } from '../src/audio/manifest.js';
import { SONGS } from '../src/audio/songs.js';

const FIELDS = ['ctx', 'x', 'muted', 'song', 'songName', 'rate', 'songMuted', '_director', '_directorBound', '_game', '_saveUnsub', '_raf',
  '_hidden', '_hiddenSuspend', '_suspendTimer', '_resumeAt', '_unlockTarget', '_wallNow', '_out', '_fade', '_mute', '_padDown', '_needsGesture',
  'onNeedsGesture', 'master', 'musicGain', 'sfxGain', 'musicVol', 'sfxVol', 'ambVol', 'masterVol'];
const saved = {};
let wall = 0;
beforeEach(() => {
  for (const k of FIELDS) saved[k] = audio[k];
  wall = 1000;
  audio._wallNow = () => wall;
  audio._raf = 1; // no engine rAF loop in tests
  Object.assign(audio, { ctx: null, x: null, muted: false, song: null, songName: null, rate: 1, songMuted: false, _director: null,
    _hidden: false, _hiddenSuspend: false, _suspendTimer: null, _resumeAt: -Infinity, _unlockTarget: null, _out: null, _fade: null, _mute: null,
    _padDown: false, _needsGesture: false, onNeedsGesture: null });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  Object.assign(audio, saved);
});

/** A context whose state the test drives. resume() leaves it stopped unless `resumes` is set. */
function fakeCtx(state = 'running', { resumes = false } = {}) {
  const ctx = {
    state, currentTime: 5,
    suspend: vi.fn(() => { ctx.state = 'suspended'; return Promise.resolve(); }),
    resume: vi.fn(() => { if (resumes) ctx.state = 'running'; return Promise.resolve(); }),
  };
  return ctx;
}
/** An engine where touching anything throws. */
const explodingEngine = () => new Proxy({}, { get: (_, k) => { if (k === 'then') return undefined; throw new Error('engine broke: ' + String(k)); } });
const flush = () => new Promise((r) => setTimeout(r, 0));
const songName = Object.keys(SONGS).find((k) => SONGS[k].loop !== false);

describe('audio never throws into gameplay', () => {
  it('survives an engine that throws from every method and logs each kind once', () => {
    audio.ctx = fakeCtx('running', { resumes: true });
    audio.x = explodingEngine();
    const synth = vi.spyOn(audio, '_synth').mockImplementation(() => {});
    const save = { data: { musicVol: 0.5, sfxVol: 0.5, ambVol: 0.5, muted: false }, subscribe: () => () => {} };
    const calls = [
      () => audio.play('jump'), () => audio.play('sfx_nobu_jump', 1, { pos: { x: 0, y: 0, z: 0 } }), () => audio.play('not_a_sound'),
      () => audio.loop('sfx_world_fan_loop', { key: 'k' }), () => audio.stopLoop('k'),
      () => audio.playMusic(songName), () => audio.musicTime(songName), () => audio.setRate(0.5), () => audio.setRate(1),
      () => audio.stopMusic(), () => audio.setVolumes(0.2, 0.3, 0.4), () => audio.setMuted(true), () => audio.setMuted(false),
      () => audio.setHidden(true), () => audio.setHidden(false), () => audio.attach({}, save), () => audio.stats(),
      () => audio.setDirector({ bind() { throw new Error('bind'); }, request() { throw new Error('request'); } }),
      () => audio.playMusic('map'), () => audio.unlock(),
    ];
    for (let round = 0; round < 3; round++) for (const call of calls) expect(call).not.toThrow();
    // The engine failed, so the synth recipe still sounds.
    expect(synth).toHaveBeenCalledWith('jump', 1, expect.anything());
    expect(audio.loop('sfx_world_fan_loop')).toBe(false);
    // Rate-limited: one warning per kind, however often it fails.
    const kinds = console.warn.mock.calls.map((c) => String(c[0]));
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(audio.stats().errors['engine play']).toBeGreaterThanOrEqual(6);
    // The transport contract still throws for a rate that is not positive.
    expect(() => audio.setRate(0)).toThrow(/positive/);
  });

  it('survives a synth recipe that throws and a director whose update throws', () => {
    audio.ctx = fakeCtx();
    vi.spyOn(audio, '_osc').mockImplementation(() => { throw new Error('osc'); });
    expect(() => audio.play('jump')).not.toThrow();
    audio.x = { frame: () => { throw new Error('frame'); }, stats: () => ({}) };
    audio._director = { update: () => { throw new Error('update'); } };
    audio._directorBound = true;
    expect(() => audio._tick(0.016)).not.toThrow();
  });

  it('runs the synth when the engine has no buffer, and once only when play itself fails', () => {
    audio.ctx = fakeCtx();
    const synth = vi.spyOn(audio, '_synth').mockImplementation(() => {});
    const want = vi.fn();
    audio.x = { context: { bossKey: null }, ready: () => false, want, synthVoice: (r, opts, volumeAware, run) => { run(); return true; } };
    audio.play('jump', 1, { volume: 0.5 });
    expect(synth).toHaveBeenCalledTimes(1);
    expect(synth).toHaveBeenLastCalledWith('jump', 1, { volume: 0.5 });
    expect(want).toHaveBeenCalledWith('sfx_nobu_jump');
    // A decoded sample whose voice throws: the synth recipe plays instead.
    audio.x = { context: { bossKey: null }, ready: () => true, play: () => { throw new Error('voice'); } };
    audio.play('jump');
    expect(synth).toHaveBeenCalledTimes(2);
    // The recipe itself failing inside the engine's synth voice is not run a second time.
    synth.mockImplementation(() => { throw new Error('recipe'); });
    audio.x = { context: { bossKey: null }, ready: () => false, want() {}, synthVoice: (r, o, v, run) => run() };
    expect(() => audio.play('jump')).not.toThrow();
    expect(synth).toHaveBeenCalledTimes(3);
  });

  it('keeps the synth transport when a music file is missing: playMusic and musicTime run without the engine', () => {
    audio.ctx = fakeCtx();
    audio.x = explodingEngine();
    const start = audio.playMusic('mus_kennel');
    expect(start).toBeCloseTo(5.05);
    expect(audio.song.def.bpm).toBe(SONGS.map.bpm);
    audio.ctx.currentTime = start + 1;
    expect(audio.musicTime('mus_kennel')).toBeCloseTo(1);
  });

  it('treats a rejected or throwing resume as a no-op', async () => {
    const ctx = fakeCtx('interrupted');
    ctx.resume = vi.fn(() => Promise.reject(new Error('NotAllowedError')));
    audio.ctx = ctx;
    expect(() => audio.unlock()).not.toThrow();
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    await flush(); // a rejection here would fail the run as unhandled
    ctx.resume = vi.fn(() => { throw new Error('InvalidStateError'); });
    wall += 1000;
    expect(() => audio.unlock()).not.toThrow();
    expect(() => audio.setHidden(true)).not.toThrow();
    expect(() => audio.setHidden(false)).not.toThrow();
  });

  it('marks an id whose decode fails, and play then uses the fallback without touching the engine voice', async () => {
    const graph = () => ({ connect() {}, disconnect() {}, gain: param(), frequency: param(), Q: param(), threshold: param(), ratio: param(), knee: param(), attack: param(), release: param() });
    const ctx = {
      currentTime: 1, state: 'running', destination: {}, listener: {},
      createGain: graph, createBiquadFilter: graph, createDynamicsCompressor: graph, createPanner: graph,
      createBufferSource: () => ({ ...graph(), playbackRate: param(), start() {}, stop() {} }),
      decodeAudioData: () => Promise.reject(new Error('EncodingError')),
    };
    const fetch = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
    const x = new SampleEngine(ctx, audio, { fetch, ext: 'ogg' });
    const id = [...MANIFEST.keys()].find((k) => k.startsWith('stg_') && x.has(k));
    expect(id).toBeTruthy();
    audio.ctx = ctx; audio.x = x;
    x.want(id);
    for (let i = 0; i < 5; i++) await flush();
    expect(x.has(id)).toBe(false);
    const voice = vi.spyOn(x, 'play');
    expect(() => audio.play(id)).not.toThrow();
    expect(voice).not.toHaveBeenCalled();
  });
});

function param(v = 1) {
  return { value: v, setValueAtTime(x) { this.value = x; }, setTargetAtTime(x) { this.value = x; }, linearRampToValueAtTime(x) { this.value = x; },
    exponentialRampToValueAtTime(x) { this.value = x; }, setValueCurveAtTime() {}, cancelScheduledValues() {} };
}

describe('gesture unlock, a stopped context and the output stage', () => {
  /** A fresh audio module whose sample engine cannot be built (the synth-only graph). */
  async function synthOnlyAudio() {
    vi.resetModules();
    vi.doMock('../src/audio/engine.js', () => ({ SampleEngine: class { constructor() { throw new Error('no engine here'); } } }));
    const mod = await import('../src/audio/audio.js');
    vi.doUnmock('../src/audio/engine.js');
    return mod.audio;
  }
  const node = (extra = {}) => ({ outs: [], connect(n) { this.outs.push(n); return n; }, disconnect() { this.outs = []; }, ...extra });
  class FakeAC {
    constructor() {
      FakeAC.made.push(this);
      this.state = 'running'; this.currentTime = 2; this.sampleRate = 8; this.destination = node();
      this.resume = vi.fn(() => Promise.resolve());
      this.suspend = vi.fn(() => { this.state = 'suspended'; return Promise.resolve(); });
    }
    createGain() { return node({ gain: param() }); }
    createDynamicsCompressor() { return node({ threshold: param(), ratio: param() }); }
    createBuffer(_, n) { return { getChannelData: () => new Float32Array(n) }; }
  }
  let a;
  beforeEach(async () => {
    FakeAC.made = [];
    window.AudioContext = FakeAC;
    a = await synthOnlyAudio();
    a._wallNow = () => wall;
  });
  afterEach(() => {
    clearInterval(a._schedTimer);
    clearTimeout(a._suspendTimer);
    delete window.AudioContext;
    delete navigator.userActivation;
    delete navigator.getGamepads;
    vi.useRealTimers();
  });
  const gesture = (target, type = 'pointerdown') => target.dispatchEvent(new Event(type));

  it('creates the context inside the first gesture and keeps its capture listeners for later resumes', () => {
    const target = new EventTarget();
    const add = vi.spyOn(target, 'addEventListener'), remove = vi.spyOn(target, 'removeEventListener');
    a.installUnlock(target);
    a.installUnlock(target); // once only
    expect(a.ctx).toBeNull();
    expect(add.mock.calls.map((c) => c[0]).sort()).toEqual(['click', 'keydown', 'pointerdown', 'touchend']);
    expect(add.mock.calls.every((c) => c[2] === true)).toBe(true); // capture: inside the gesture, before the game sees it
    gesture(target);
    expect(FakeAC.made).toHaveLength(1);
    expect(a.ctx).toBe(FakeAC.made[0]);
    expect(a.x).toBeNull();
    gesture(target, 'keydown');
    expect(FakeAC.made).toHaveLength(1);
    expect(remove).not.toHaveBeenCalled();
  });

  it('runs silent when the AudioContext cannot be built, and tries again on a later gesture', () => {
    window.AudioContext = class { constructor() { throw new Error('NotSupportedError'); } };
    expect(() => a.unlock()).not.toThrow();
    expect(a.ctx).toBeNull();
    expect(() => a.play('jump')).not.toThrow();
    window.AudioContext = FakeAC;
    a.unlock();
    expect(a.ctx).toBeInstanceOf(FakeAC);
  });

  it('creates nothing without user activation, but accepts sticky activation (a pad press after an earlier click)', () => {
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: false, hasBeenActive: false }, configurable: true });
    a.unlock();
    expect(a.ctx).toBeNull();
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: false, hasBeenActive: true }, configurable: true });
    a.unlock();
    expect(a.ctx).toBeInstanceOf(FakeAC);
  });

  it('resumes an interrupted or suspended context on the next gesture, at most once per 250 ms, never in a loop', () => {
    const target = new EventTarget();
    a.installUnlock(target);
    gesture(target, 'touchend');
    const ctx = a.ctx;
    ctx.state = 'interrupted'; // a phone call while the page is visible
    for (let i = 0; i < 20; i++) a._tick(0.016); // frames never resume by themselves
    expect(ctx.resume).not.toHaveBeenCalled();
    gesture(target, 'pointerdown');
    gesture(target, 'click'); // the same tap
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    wall += 300;
    gesture(target, 'keydown');
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    ctx.state = 'suspended';
    wall += 300;
    gesture(target, 'touchend');
    expect(ctx.resume).toHaveBeenCalledTimes(3);
    ctx.state = 'running';
    wall += 300;
    gesture(target);
    expect(ctx.resume).toHaveBeenCalledTimes(3);
  });

  it('rebuilds a context the browser closed on the next gesture', () => {
    const target = new EventTarget();
    a.installUnlock(target);
    gesture(target);
    const first = a.ctx;
    first.state = 'closed';
    gesture(target);
    expect(FakeAC.made).toHaveLength(2);
    expect(a.ctx).not.toBe(first);
    expect(first.resume).not.toHaveBeenCalled();
  });

  it('fades out for 50 ms before suspending a hidden tab, and resumes with a 150 ms fade in', () => {
    vi.useFakeTimers();
    a.unlock();
    const ctx = a.ctx, fade = a._fade.gain;
    expect(a._fade.outs).toEqual([ctx.destination]);
    a.setHidden(true);
    expect(fade.value).toBe(0);
    expect(ctx.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(70);
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    a.setHidden(false);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(fade.value).toBe(1);
    // Shown again before the fade ends: no suspend at all.
    ctx.state = 'running';
    a.setHidden(true);
    a.setHidden(false);
    vi.advanceTimersByTime(200);
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    // iOS interrupted it while hidden: resumed on return.
    a.setHidden(true);
    vi.advanceTimersByTime(70);
    ctx.state = 'interrupted';
    a.setHidden(false);
    expect(ctx.resume).toHaveBeenCalledTimes(2);
  });

  it('sends the synth through limiter, mute and master to one output; sliders follow v², mute is separate from master', () => {
    a.setVolumes(0.5, 0.5, 0.5, 0.5);
    a.unlock();
    const ctx = a.ctx;
    // Every synth sound ends at the limiter; only the output stage touches the destination.
    expect(a.musicGain.outs).toEqual([a.master]);
    expect(a.sfxGain.outs).toEqual([a.master]);
    expect(a.master.outs).toEqual([a._mute]);
    expect(a._mute.outs).toEqual([a._out]);
    expect(a._out.outs).toEqual([a._fade]);
    expect(a._fade.outs).toEqual([ctx.destination]);
    expect(a._out.gain.value).toBeCloseTo(0.25);
    expect(a.musicGain.gain.value).toBeCloseTo(0.125);
    expect(a.sfxGain.gain.value).toBeCloseTo(0.25);
    a.setMuted(true);
    expect(a._mute.gain.value).toBe(0);
    expect(a._out.gain.value).toBeCloseTo(0.25); // the master level is kept
    a.setMuted(false);
    expect(a._mute.gain.value).toBe(1);
    a.setVolumes(1, 1, 1, 0);
    expect(a._out.gain.value).toBe(0);
    expect(a.masterVol).toBe(0);
  });

  it('routes the sample engine output through the output stage', async () => {
    vi.resetModules();
    const engineNodes = [];
    vi.doMock('../src/audio/engine.js', () => ({
      SampleEngine: class {
        constructor(c) { this.masterGain = c.createGain(); this.masterGain.connect(c.destination); engineNodes.push(this.masterGain); }
        setVolumes() {} setMuted() {} setHidden() {}
      },
    }));
    const b = (await import('../src/audio/audio.js')).audio;
    vi.doUnmock('../src/audio/engine.js');
    b.unlock();
    expect(engineNodes[0].outs).toEqual([b._out]);
    clearInterval(b._schedTimer);
  });

  it('polls pad buttons to unlock, and asks for a key or tap when a pad press is not enough', () => {
    let pressed = false;
    navigator.getGamepads = () => [{ buttons: [{ pressed }] }];
    const hint = vi.fn();
    a.onNeedsGesture = hint;
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: false, hasBeenActive: false }, configurable: true });
    a._tick(0.016);
    expect(hint).not.toHaveBeenCalled();
    pressed = true;
    a._tick(0.016); a._tick(0.016); // held: one attempt
    expect(a.ctx).toBeNull();
    expect(a.needsGesture).toBe(true);
    expect(hint).toHaveBeenCalledTimes(1);
    expect(hint).toHaveBeenLastCalledWith(true);
    // The player presses a key: audio starts and the hint goes.
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: true, hasBeenActive: true }, configurable: true });
    a.unlock();
    expect(a.ctx).toBeInstanceOf(FakeAC);
    expect(hint).toHaveBeenLastCalledWith(false);
    // Where a pad press does count, it starts audio by itself.
    a._dropContext();
    pressed = false; a._tick(0.016);
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: false, hasBeenActive: true }, configurable: true });
    pressed = true; a._tick(0.016);
    expect(a.ctx).toBeInstanceOf(FakeAC);
    expect(a.needsGesture).toBe(false);
  });

  it('never claims the playback audio session (the iOS silent switch is respected)', () => {
    const session = { type: 'auto' };
    Object.defineProperty(navigator, 'audioSession', { value: session, configurable: true });
    try {
      a.unlock();
      expect(session.type).toBe('ambient');
      session.type = 'playback';
      a._dropContext(); a.unlock();
      expect(session.type).toBe('playback'); // left as the page set it
    } finally { delete navigator.audioSession; }
  });
});

describe('hidden tab', () => {
  it('pauses streamed music while hidden even when the context was not running, and freezes music time', () => {
    const ctx = fakeCtx('running', { resumes: true });
    const setHidden = vi.fn();
    audio.ctx = ctx; audio.x = { setHidden };
    const start = audio.playMusic('level5');
    ctx.currentTime = start + 2;
    audio.setHidden(true);
    expect(setHidden).toHaveBeenLastCalledWith(true);
    const frozen = audio.musicTime('level5');
    expect(audio.musicTime('level5')).toBe(frozen);
    audio.setHidden(false);
    expect(setHidden).toHaveBeenLastCalledWith(false);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    ctx.state = 'suspended';
    audio.setHidden(true);
    expect(setHidden).toHaveBeenLastCalledWith(true);
  });

  it('does not queue sounds in a stopped context, and keeps the music clock when muted or with no context', () => {
    const ctx = fakeCtx('interrupted');
    audio.ctx = ctx;
    const synth = vi.spyOn(audio, '_synth');
    audio.play('jump');
    expect(synth).not.toHaveBeenCalled();
    audio.ctx = null;
    audio.playMusic('level5');
    expect(audio.musicTime('level5')).toBeNull(); // no context: callers use their own time
    audio.ctx = fakeCtx(); audio.songName = null;
    const start = audio.playMusic('level5');
    audio.setMuted(true);
    audio.ctx.currentTime = start + 3;
    expect(audio.musicTime('level5')).toBeCloseTo(3);
  });
});

describe('settings', () => {
  it('applies the saved volumes (v²), master and mute on attach, and again when the save changes', () => {
    audio.ctx = fakeCtx();
    const x = { attach: vi.fn(), setVolumes: vi.fn(), setMuted: vi.fn(), setHidden() {} };
    audio.x = x;
    audio._out = { gain: param() };
    let listener = null;
    const save = { data: { masterVol: 0.5, musicVol: 0.3, sfxVol: 0.4, ambVol: 0.5, muted: true }, subscribe: (fn) => { listener = fn; return () => { listener = null; }; } };
    audio.attach({ state: 'title' }, save);
    expect(x.attach).toHaveBeenCalled();
    const last = () => x.setVolumes.mock.calls.at(-1);
    expect(last()[0]).toBeCloseTo(0.09); expect(last()[1]).toBeCloseTo(0.16); expect(last()[2]).toBeCloseTo(0.25);
    expect(audio._out.gain.value).toBeCloseTo(0.25);
    expect(x.setMuted).toHaveBeenLastCalledWith(true);
    expect(audio.muted).toBe(true);
    save.data = { ...save.data, musicVol: 0.9, muted: false };
    listener();
    expect(last()[0]).toBeCloseTo(0.81);
    expect(x.setMuted).toHaveBeenLastCalledWith(false);
    // An old save without masterVol, ambVol or muted: the defaults stay, mute is off.
    save.data = { musicVol: 0.6, sfxVol: 0.8 };
    listener();
    expect(last()[2]).toBeCloseTo(0.25);
    expect(audio.masterVol).toBe(0.5);
    expect(x.setMuted).toHaveBeenLastCalledWith(false);
    // A broken save value never reaches gameplay through the save's listener loop.
    Object.defineProperty(save, 'data', { get() { throw new Error('corrupt'); } });
    expect(() => listener()).not.toThrow();
    audio._saveUnsub?.();
  });

  it('stores settings before the context exists', () => {
    audio.setVolumes(0.25, 0.35, 0.45, 0.55);
    audio.setMuted(true);
    expect([audio.musicVol, audio.sfxVol, audio.ambVol, audio.masterVol, audio.muted]).toEqual([0.25, 0.35, 0.45, 0.55, true]);
    audio.setVolumes('loud', NaN, -1, 7);
    expect([audio.musicVol, audio.sfxVol, audio.ambVol, audio.masterVol]).toEqual([0.25, 0.35, 0, 1]);
    const synth = vi.spyOn(audio, '_synth');
    audio.ctx = fakeCtx();
    audio.play('jump');
    expect(synth).not.toHaveBeenCalled(); // muted: no new one-shots
  });
});
