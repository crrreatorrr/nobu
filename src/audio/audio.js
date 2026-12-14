// Sound for the whole game. Two layers under one API (docs/audio/SOUND_ARCHITECTURE.md):
// - the synth: 70 Web Audio recipes and a step sequencer for music. It owns the music transport
//   (playMusic / musicTime / setRate) that gameplay is locked to, and it is the fallback for any
//   sound whose file is missing or not decoded yet;
// - the sample engine (engine.js, `audio.x`): manifest files, buses, ducking, spatial voices,
//   loops, beds and the music deck. It exists only after unlock() inside a user gesture.
// Importing this module fetches nothing, creates no AudioContext and does not touch the DOM.
import { SONGS } from './songs.js';
import { MANIFEST, fallbackRecipe, resolve } from './manifest.js';
import { SampleEngine } from './engine.js';

const DEFAULT_SOUND = Object.freeze({ volume: 1 });
const NOTE_INDEX = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
function noteFreq(name) {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(name);
  if (!m) return 0;
  const midi = (parseInt(m[2], 10) + 1) * 12 + NOTE_INDEX[m[1]];
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Parse "C5 . E5 - G5+B5 ." into steps: [{freqs:[...], len}, null, ...]
function parsePattern(str) {
  const toks = str.trim().split(/\s+/);
  const steps = new Array(toks.length).fill(null);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t === '.' || t === '-') continue;
    let len = 1;
    while (toks[i + len] === '-') len++;
    steps[i] = { freqs: t.split('+').map(noteFreq), len };
  }
  return steps;
}

/** The 70 synth recipe names (test-only export; manifest `fallback: "synth:<recipe>"` names one). */
export const SYNTH_RECIPES = Object.freeze(['splash', 'gurgle', 'paddle', 'sizzle', 'jump', 'doubleJump', 'land', 'bite', 'chompHit',
  'break', 'ticket', 'hiss', 'beep', 'pounce', 'explosion', 'rugDeath', 'sphereBreak', 'mask', 'maskLost', 'conePop', 'bark', 'bossHit',
  'bossRoar', 'squash', 'knock', 'hurt', 'death', 'oneUp', 'stamp', 'checkpoint', 'boing', 'slide', 'flopStart', 'flop', 'invincible',
  'dizzy', 'shoot', 'whoosh', 'cageRattle', 'peck', 'crashSiren', 'charge', 'catnip', 'laser', 'gust', 'missile', 'tick', 'yowl', 'slash',
  'suck', 'stomp', 'paw', 'clang', 'zip', 'bonk', 'whirr', 'chime', 'flipOver', 'fade', 'menu', 'select', 'sniff', 'kennel', 'chainUp',
  'blip', 'blipLow', 'switch', 'roll', 'meow', 'laugh']);
const RECIPES = new Set(SYNTH_RECIPES);
// Recipes that already scale by `volume` themselves: the engine's per-call gain adds only distance.
const VOLUME_AWARE = new Set(['splash', 'gurgle', 'paddle', 'sizzle', 'explosion', 'cageRattle', 'peck', 'crashSiren', 'catnip',
  'whirr', 'roll', 'tick', 'fade', 'paw']);
/** The SONGS key that plays for a music request: the name itself, or a manifest id's synth song. */
function synthSong(name) {
  if (name in SONGS) return name;
  const e = MANIFEST.get(name);
  if (!e || e.bus !== 'music') return null;
  const f = e.fallback?.startsWith('synth:') ? e.fallback.slice(6) : null;
  if (f && f in SONGS) return f;
  return (e.legacySong || []).find((k) => k in SONGS) || null;
}
const UNLOCK_EVENTS = ['pointerdown', 'keydown', 'touchend', 'click'];
const warned = new Set();
const warnOnce = (msg) => {
  if (warned.has(msg)) return;
  warned.add(msg);
  try { if (import.meta.env?.DEV) console.warn('[audio] ' + msg); } catch { /* no env */ }
};

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicVol = 0.6;
    this.sfxVol = 0.8;
    this.ambVol = 0.7;
    this.song = null;
    this.songName = null;
    this.rate = 1;
    this.muted = false;
    /** Director-owned: while true the sequencer keeps time but plays no notes (a sample track is audible). */
    this.songMuted = false;
    /** The SampleEngine, or null until unlock() with a real AudioContext. */
    this.x = null;
    this._director = null;
    this._game = null;
  }

  /** The registered music director (dev log access). */
  get director() { return this._director; }
  set director(d) { this.setDirector(d); }

  // Must be called from a user gesture: the context is created only while the page has transient
  // user activation (installUnlock calls this inside the gesture). Otherwise it only resumes.
  unlock() {
    if (!this.ctx) {
      if (typeof window === 'undefined') return;
      if (typeof navigator !== 'undefined' && navigator.userActivation && navigator.userActivation.isActive === false) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const c = this.ctx;
      try {
        // Builds the bus graph and sets this.master (the limiter), this.musicGain and this.sfxGain
        // (the synth trims, 0.5 and 1.0, feeding the music and sfx buses).
        this.x = new SampleEngine(c, this);
      } catch (err) {
        console.warn('[audio] sample engine unavailable, synth only', err);
        this.x = null;
        this.master = c.createDynamicsCompressor();
        this.master.threshold.value = -6;
        this.master.ratio.value = 8;
        this.master.connect(c.destination);
        this.musicGain = c.createGain();
        this.musicGain.gain.value = this.musicVol * 0.5;
        this.musicGain.connect(this.master);
        this.sfxGain = c.createGain();
        this.sfxGain.gain.value = this.sfxVol;
        this.sfxGain.connect(this.master);
      }
      // white noise buffer
      const len = c.sampleRate;
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      if (this.song) {
        const s = this.song;
        s.startTime = s.nextTime = s.transportAnchor = c.currentTime + 0.05;
        s.transportTime = 0; s.step = 0;
      }
      this._schedTimer = setInterval(() => this._schedule(), 25);
      this.setVolumes(this.musicVol, this.sfxVol, this.ambVol);
      this.setMuted(this.muted);
      if (this.x && this._director) this._bindDirector();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume?.()?.catch?.(() => {});
  }

  /** Capture listeners that unlock inside the gesture itself; they remove themselves once audio runs. */
  installUnlock(target = typeof window !== 'undefined' ? window : null) {
    if (!target?.addEventListener || this._unlockTarget) return;
    const handler = () => {
      this.unlock();
      if (this.ctx?.state === 'running') {
        for (const type of UNLOCK_EVENTS) target.removeEventListener(type, handler, true);
        this._unlockTarget = null;
      }
    };
    this._unlockTarget = target;
    for (const type of UNLOCK_EVENTS) target.addEventListener(type, handler, true);
  }

  // A hidden tab stops making sound: the context is suspended (music and its clock freeze) and
  // resumed when the tab is shown again, only if it was this call that suspended it.
  setHidden(hidden) {
    const c = this.ctx;
    if (!c) return;
    if (hidden) {
      if (c.state !== 'running') return;
      this._hiddenSuspend = true;
      c.suspend?.()?.catch?.(() => {});
    } else if (this._hiddenSuspend) {
      this._hiddenSuspend = false;
      if (c.state === 'suspended') c.resume?.()?.catch?.(() => {});
    }
    try { this.x?.setHidden(hidden); } catch (err) { warnOnce('setHidden: ' + err); }
  }

  /** Slider values, linear 0..1. UI and voice follow the sound-effects slider. Ramps, no click. */
  setVolumes(music, sfx, ambience = this.ambVol) {
    const unit = (v, d) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
    this.musicVol = unit(music, this.musicVol); this.sfxVol = unit(sfx, this.sfxVol); this.ambVol = unit(ambience, this.ambVol);
    if (this.x) { this.x.setVolumes(this.musicVol, this.sfxVol, this.ambVol); return; }
    const c = this.ctx;
    if (!c || !this.musicGain?.gain) return;
    const ramp = (param, v) => (param.setTargetAtTime ? param.setTargetAtTime(v, c.currentTime, 0.03) : (param.value = v));
    ramp(this.musicGain.gain, this.musicVol * 0.5);
    ramp(this.sfxGain.gain, this.sfxVol);
  }

  /** Mute all: master to 0 and no new one-shots. */
  setMuted(muted) {
    this.muted = !!muted;
    this.x?.setMuted(this.muted);
  }

  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  // ---------- primitive voices ----------
  _osc(type, f0, f1, dur, vol, when = 0, dest = this.sfxGain, opts = {}) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + when;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(1, f0), t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    if (opts.vibrato) {
      const lfo = c.createOscillator(); const lg = c.createGain();
      lfo.frequency.value = opts.vibrato; lg.gain.value = opts.vibDepth || 20;
      lfo.connect(lg); lg.connect(o.frequency); lfo.start(t); lfo.stop(t + dur + 0.05);
    }
    const a = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (opts.filter) {
      const f = c.createBiquadFilter();
      f.type = opts.filter; f.frequency.value = opts.freq || 1000; f.Q.value = opts.q || 1;
      o.connect(f); node = f;
    }
    node.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }

  _noise(dur, vol, when = 0, filter = 'lowpass', f0 = 2000, f1 = null, q = 1, dest = this.sfxGain) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + when;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }

  // ---------- sound effects ----------
  /**
   * play(name, p = 1, {volume, pos, entity, variant, key, delay}). `name` is a legacy recipe name
   * or a manifest id. With a decoded sample the engine plays it; otherwise the synth recipe (the
   * legacy name itself, or the entry's `fallback`) plays, or nothing. Never throws, never awaits.
   */
  play(name, p = 1, opts = DEFAULT_SOUND) {
    if (!this.ctx || this.muted) return;
    const x = this.x;
    if (!x) {
      // No sample engine (tests, or a browser without one): the synth, exactly as before.
      if (RECIPES.has(name)) { this._synth(name, p, opts); return; }
      const recipe = fallbackRecipe(MANIFEST.get(name));
      if (recipe) this._synth(recipe, p, opts);
      else if (!MANIFEST.has(name)) warnOnce('unknown sound ' + name);
      return;
    }
    try {
      const r = resolve(name, { bossKey: x.context.bossKey, variant: typeof opts?.variant === 'string' ? opts.variant : undefined });
      if (!r) { warnOnce('unknown sound ' + name); return; }
      if (r.entry && x.ready(r.id)) { x.play(r, p, opts); return; }
      if (r.entry) x.want(r.id); // lazy decode: the next call gets the sample
      const recipe = RECIPES.has(name) ? name : r.synth;
      if (!recipe || !RECIPES.has(recipe)) return;
      x.synthVoice(r, opts, VOLUME_AWARE.has(recipe), () => this._synth(recipe, p, opts));
    } catch (err) {
      warnOnce('play ' + name + ': ' + err);
    }
  }

  /** Keep-alive for a looping emitter (call every frame). True while a sample loop is playing. */
  loop(id, opts = {}) {
    if (!this.x || this.muted) return false;
    try { return this.x.loop(id, opts); } catch (err) { warnOnce('loop ' + id + ': ' + err); return false; }
  }

  stopLoop(key, fade = 0.2) {
    try { this.x?.stopLoop(key, fade); } catch (err) { warnOnce('stopLoop: ' + err); }
  }

  // The 70 recipes. The prop effects explosion/whirr/roll accept local volume without touching shared gain.
  _synth(name, p = 1, { volume = 1 } = DEFAULT_SOUND) {
    const r = (a, b) => a + Math.random() * (b - a);
    switch (name) {
      case 'splash': this._noise(.45, .22 * volume, 0, 'lowpass', 1600, 180); this._osc('sine', 140 * p, 45 * p, .25, .1 * volume); break;
      case 'gurgle': this._noise(.3, .14 * volume, 0, 'lowpass', 400 * p, 90 * p); this._osc('sine', 130 * p, 65 * p, .18, .1 * volume, .12); break;
      case 'paddle': this._noise(.1, .1 * volume, 0, 'bandpass', 550, 200); this._osc('sine', 150 * p, 70 * p, .08, .06 * volume); break;
      case 'sizzle': this._noise(.22, .12 * volume, 0, 'highpass', 4500); break;
      case 'jump': this._osc('square', 260, 640, 0.14, 0.12); break;
      case 'doubleJump': this._osc('triangle', 520, 1250, 0.16, 0.2); this._osc('sine', 1600, 2400, 0.12, 0.06, 0.04); break;
      case 'land': this._osc('sine', 140, 60, 0.09, 0.25); break;
      case 'bite':
        this._noise(0.05, 0.35, 0, 'bandpass', 1600, 900, 2);
        this._noise(0.05, 0.4, 0.07, 'bandpass', 1400, 700, 2);
        this._osc('square', 180, 90, 0.08, 0.12, 0.07);
        break;
      case 'chompHit': this._osc('triangle', 700, 260, 0.12, 0.3); this._noise(0.1, 0.25, 0, 'highpass', 2500); break;
      case 'break':
        this._noise(0.28, 0.55, 0, 'lowpass', 3500, 250, 1);
        this._osc('sine', 110 * p, 50 * p, 0.18, 0.4);
        this._noise(0.06, 0.3, 0.05, 'bandpass', 2500, 2500, 3);
        break;
      case 'ticket': {
        const f = r(0.98, 1.04);
        this._osc('sine', 1320 * f, 1320 * f, 0.07, 0.18);
        this._osc('sine', 1975 * f, 1975 * f, 0.12, 0.16, 0.05);
        break;
      }
      case 'hiss':
        this._noise(0.75, 0.45, 0, 'highpass', 2600, 4200, 0.7);
        this._noise(0.7, 0.2, 0.02, 'bandpass', 5000, 3000, 4);
        break;
      case 'beep': this._osc('square', 880 * p, 880 * p, 0.12, 0.12); break;
      case 'pounce':
        this._osc('sawtooth', 220, 70, 0.4, 0.3, 0, this.sfxGain, { filter: 'lowpass', freq: 1200 });
        this._noise(0.4, 0.5, 0, 'lowpass', 2500, 200);
        this._osc('sawtooth', 600, 300, 0.25, 0.18, 0.02, this.sfxGain, { vibrato: 30, vibDepth: 80 });
        break;
      case 'explosion':
        this._noise(0.6, 0.8 * volume, 0, 'lowpass', 2200, 80, 0.8);
        this._osc('sine', 90, 30, 0.5, 0.6 * volume);
        break;
      case 'rugDeath':
        this._osc('sawtooth', 900, 90, 0.55, 0.25, 0, this.sfxGain, { filter: 'lowpass', freq: 2400 });
        this._noise(0.5, 0.35, 0.05, 'bandpass', 800, 3000, 1.5);
        this._osc('square', 300, 150, 0.2, 0.15, 0.55);
        this._osc('square', 220, 110, 0.35, 0.15, 0.75);
        break;
      case 'sphereBreak':
        for (const [f, d] of [[1800, 0.5], [2420, 0.4], [3150, 0.35], [4100, 0.25]]) this._osc('sine', f, f * 0.98, d, 0.12);
        this._noise(0.25, 0.25, 0, 'highpass', 4000);
        break;
      case 'mask':
        ['C6', 'E6', 'G6', 'C7', 'E7'].forEach((n, i) => this._osc('triangle', noteFreq(n), noteFreq(n), 0.18, 0.18, i * 0.055));
        this._osc('sine', 600, 2400, 0.4, 0.06);
        break;
      case 'maskLost': this._osc('square', 700, 200, 0.35, 0.16); this._osc('triangle', 1400, 500, 0.3, 0.1, 0.05); break;
      case 'conePop':
        this._osc('sine', 700, 140, 0.1, 0.4);
        this._noise(0.03, 0.4, 0, 'highpass', 3000);
        this._osc('triangle', 900, 1800, 0.14, 0.15, 0.08);
        break;
      case 'bark': {
        const base = p * r(0.95, 1.08);
        for (const [w, vol] of [[0, 1], [0.2, 0.85]]) {
          this._osc('sawtooth', 520 * base, 260 * base, 0.13, 0.28 * vol, w, this.sfxGain, { filter: 'bandpass', freq: 900, q: 2.5, attack: 0.01 });
          this._noise(0.08, 0.12 * vol, w, 'bandpass', 1200, 600, 2);
        }
        break;
      }
      case 'bossHit':
        this._osc('sine', 120, 40, 0.35, 0.7);
        this._noise(0.3, 0.6, 0, 'lowpass', 3000, 300);
        this._osc('square', 300, 120, 0.2, 0.2, 0.02);
        break;
      case 'bossRoar':
        this._osc('sawtooth', 160, 90, 1.0, 0.3, 0, this.sfxGain, { vibrato: 9, vibDepth: 25, filter: 'lowpass', freq: 900 });
        this._noise(0.9, 0.25, 0, 'bandpass', 600, 300, 1);
        break;
      case 'squash': this._osc('square', 420 * p, 110 * p, 0.12, 0.2); this._osc('sine', 200 * p, 60 * p, 0.12, 0.3); break;
      case 'knock': this._osc('triangle', 800, 280, 0.12, 0.3); this._noise(0.25, 0.15, 0.03, 'bandpass', 1200, 4000, 1); break;
      case 'hurt': this._osc('square', 500, 180, 0.3, 0.2); break;
      case 'death':
        ['G4', 'F#4', 'F4', 'E4'].forEach((n, i) => this._osc('square', noteFreq(n), noteFreq(n) * (i === 3 ? 0.7 : 1), i === 3 ? 0.6 : 0.16, 0.12, i * 0.18));
        break;
      case 'oneUp':
        ['E6', 'G6', 'E7', 'C7', 'D7', 'G7'].forEach((n, i) => this._osc('square', noteFreq(n), noteFreq(n), 0.1, 0.09, i * 0.08));
        break;
      case 'stamp':
        this._osc('sine', 90, 40, 0.22, 0.6);
        this._noise(0.12, 0.35, 0, 'lowpass', 1200, 200);
        break;
      case 'checkpoint':
        ['G5', 'C6', 'E6', 'G6'].forEach((n, i) => this._osc('triangle', noteFreq(n), noteFreq(n), 0.2, 0.2, i * 0.07));
        this._noise(0.2, 0.15, 0, 'lowpass', 2000, 400);
        break;
      case 'boing': this._osc('sine', 180, 720, 0.32, 0.35, 0, this.sfxGain, { vibrato: 18, vibDepth: 40 }); break;
      case 'slide': this._noise(0.35, 0.22, 0, 'lowpass', 1800, 400, 1); break;
      case 'flopStart': this._osc('sine', 1400, 500, 0.25, 0.12); break;
      case 'flop': this._osc('sine', 100, 35, 0.35, 0.7); this._noise(0.35, 0.5, 0, 'lowpass', 1500, 100); break;
      case 'invincible': ['C5', 'G5', 'C6', 'G6', 'C7'].forEach((n, i) => this._osc('sawtooth', noteFreq(n), noteFreq(n), 0.2, 0.07, i * 0.06)); break;
      case 'dizzy': this._osc('sine', 900, 500, 0.6, 0.12, 0, this.sfxGain, { vibrato: 10, vibDepth: 120 }); break;
      case 'shoot': this._osc('square', 300, 900, 0.1, 0.1); this._noise(0.08, 0.15, 0, 'highpass', 2000); break;
      case 'whoosh': this._noise(0.35, 0.3, 0, 'bandpass', 400, 2400, 1.5); break;
      // boss specials
      case 'cageRattle':
        for (let i = 0; i < 4; i++) {
          this._osc('square', 1240 * p, 1190 * p, 0.09, 0.07 * volume, i * 0.055);
          this._noise(0.045, 0.1 * volume, i * 0.055, 'highpass', 3200);
        }
        this._osc('triangle', 1860 * p, 1820 * p, 0.3, 0.08 * volume);
        break;
      case 'peck':
        this._osc('square', 1300 * p, 900 * p, 0.025, 0.09 * volume);
        this._osc('triangle', 420 * p, 140 * p, 0.12, 0.25 * volume, 0.025);
        this._noise(0.055, 0.16 * volume, 0.025, 'bandpass', 1200, 4000, 1);
        break;
      case 'crashSiren':
        for (let i = 0; i < 4; i++) this._osc('sawtooth', i % 2 ? 440 : 880, i % 2 ? 880 : 440, .22, .09 * volume, i * .22, this.sfxGain, { filter: 'lowpass', freq: 1800 });
        break;
      case 'charge': this._osc('sawtooth', 120 * p, 900 * p, 0.7, 0.12, 0, this.sfxGain, { filter: 'lowpass', freq: 1800 }); this._osc('sine', 240 * p, 1800 * p, 0.7, 0.08); break;
      case 'catnip':
        ['C6', 'E6', 'G6', 'C7'].forEach((n, i) => this._osc('triangle', noteFreq(n) * p, noteFreq(n) * p, 0.18, 0.12 * volume, i * 0.045));
        break;
      case 'laser':
        this._osc('sawtooth', 1400, 700, 0.5, 0.12, 0, this.sfxGain, { filter: 'bandpass', freq: 1600, q: 3, vibrato: 30, vibDepth: 120 });
        this._noise(0.5, 0.15, 0, 'highpass', 3000);
        break;
      case 'gust': this._noise(1.1, 0.45, 0, 'bandpass', 300, 900, 0.7); this._noise(0.9, 0.25, 0.2, 'bandpass', 900, 400, 1.2); break;
      case 'missile': this._noise(0.5, 0.35, 0, 'bandpass', 1200, 300, 1); this._osc('square', 200, 520, 0.25, 0.08); break;
      case 'tick': this._osc('square', 1300, 1300, 0.04, 0.12 * volume); break;
      case 'yowl': this._osc('sawtooth', 520, 260, 0.6, 0.18, 0, this.sfxGain, { vibrato: 9, vibDepth: 60, filter: 'lowpass', freq: 2200 }); this._osc('sawtooth', 780, 330, 0.5, 0.1, 0.05); break;
      case 'slash': this._noise(0.18, 0.4, 0, 'highpass', 2500, 6000, 1); this._osc('sawtooth', 900, 300, 0.15, 0.08); break;
      case 'suck': this._noise(1.4, 0.35, 0, 'bandpass', 1800 * p, 250 * p, 2); this._osc('sine', 300 * p, 90 * p, 1.4, 0.1); break;
      case 'stomp': this._osc('sine', 80, 30, 0.5, 0.8); this._noise(0.4, 0.5, 0, 'lowpass', 900, 60); break;
      case 'paw': this._osc('sine', 72, 36, 0.14, 0.3 * p * volume); this._noise(0.1, 0.16 * p * volume, 0, 'lowpass', 520, 110); break;
      case 'clang': this._osc('square', 1240, 1190, 0.22, 0.1); this._osc('triangle', 1860, 1820, 0.32, 0.09, 0.004); this._noise(0.05, 0.22, 0, 'highpass', 3200); break;
      case 'zip': this._noise(0.17, 0.3, 0, 'bandpass', 2200, 5600, 3); this._osc('square', 900, 1500, 0.12, 0.03); break;
      case 'bonk': this._osc('sine', 560, 170, 0.13, 0.32); this._noise(0.06, 0.22, 0, 'lowpass', 1500, 300); break;
      case 'whirr': this._noise(0.55, 0.2 * volume, 0, 'bandpass', 260, 1900, 2); this._osc('sawtooth', 85, 170, 0.55, 0.05 * volume); break;
      case 'chime': this._osc('sine', 1318, 1318, 0.5, 0.13); this._osc('sine', 1760, 1760, 0.6, 0.09, 0.08); this._osc('sine', 2637, 2637, 0.7, 0.05, 0.16); break;
      case 'flipOver': this._osc('triangle', 280, 720, 0.18, 0.18); this._noise(0.08, 0.2, 0, 'lowpass', 900); break;
      case 'fade': this._osc('sine', 880, 330, 0.6, 0.1 * volume); this._osc('sine', 660, 250, 0.7, 0.07 * volume, 0.1); break;
      case 'menu': this._osc('square', 660, 660, 0.05, 0.08); break;
      case 'select': this._osc('square', 880, 1320, 0.12, 0.12); this._osc('triangle', 1320, 1760, 0.1, 0.1, 0.06); break;
      case 'sniff': this._noise(0.12, 0.2, 0, 'bandpass', 1800, 3200, 4); this._noise(0.12, 0.2, 0.15, 'bandpass', 1800, 3200, 4); break;
      case 'kennel': ['C5', 'G5', 'C6', 'G6', 'C7'].forEach((n, i) => this._osc('sawtooth', noteFreq(n), noteFreq(n), 0.2, 0.035, i * 0.06)); break;
      case 'chainUp': this._osc('square', 660 * p, 1320 * p, 0.08, 0.1); this._osc('triangle', 1320 * p, 1980 * p, 0.1, 0.06, 0.04); break;
      case 'blip': this._osc('square', (520 + Math.random() * 120) * p, 520 * p, 0.03, 0.04); break;
      case 'blipLow': this._osc('sawtooth', 160 + Math.random() * 40, 140, 0.05, 0.06, 0, this.sfxGain, { filter: 'lowpass', freq: 900 }); break;
      case 'switch': this._osc('square', 400, 400, 0.08, 0.15); this._osc('square', 800, 800, 0.15, 0.15, 0.09); break;
      case 'roll': this._noise(0.6, 0.3 * volume, 0, 'bandpass', 300, 1500, 2); break;
      case 'meow': this._osc('sawtooth', 700, 1100, 0.18, 0.15, 0, this.sfxGain, { filter: 'bandpass', freq: 1400, q: 3 }); this._osc('sawtooth', 1100, 600, 0.3, 0.15, 0.18, this.sfxGain, { filter: 'bandpass', freq: 1200, q: 3 }); break;
      case 'laugh':
        for (let i = 0; i < 5; i++) this._osc('sawtooth', 240 - i * 12, 200 - i * 12, 0.11, 0.15, i * 0.13, this.sfxGain, { filter: 'lowpass', freq: 1100 });
        break;
      default: break;
    }
  }

  // ---------- music ----------
  // The transport contract is unchanged (§6.1); the director hears every request afterwards.
  playMusic(name) {
    const start = this._playMusic(name);
    this._notifyDirector(name);
    return start;
  }

  _playMusic(name) {
    if (this.songName === name) return this.song?.startTime ?? null;
    this.songName = name;
    if (this.songMuted) {
      // A new song: the sequencer is audible again until the director hands over to a sample track.
      this.songMuted = false;
      try { this.x?.music.synthFade(1, 0.05); } catch { /* the synth still plays */ }
    }
    // A manifest music id (e.g. 'mus_kennel') runs the transport on its synth song: its
    // `fallback: "synth:<song>"` or its first `legacySong`. songName stays the requested name.
    const def = SONGS[synthSong(name)];
    if (!def) { this.song = null; return null; }
    const startTime = this.now + (this.ctx ? 0.05 : 0);
    this.song = {
      def,
      tracks: def.tracks.map((t) => ({ ...t, steps: parsePattern(t.notes) })),
      drums: def.drums || null,
      step: 0,
      nextTime: startTime,
      startTime, transportAnchor: startTime, transportTime: 0,
      loop: def.loop !== false,
    };
    return startTime;
  }

  stopMusic() {
    this.song = null; this.songName = null;
    this._notifyDirector(null);
  }

  _notifyDirector(name) {
    try { this._director?.request(name); } catch (err) { warnOnce('director.request: ' + err); }
  }

  // Musical seconds from the first bar, independent of the game's pause/update loop.
  musicTime(name = this.songName) {
    const s = this.song;
    if (!this.ctx || !s || name !== this.songName) return null;
    return s.transportTime + Math.max(0, this.now - s.transportAnchor) * this.rate;
  }

  setRate(r) {
    if (!(r > 0)) throw new Error('Music rate must be positive');
    if (r === this.rate) return;
    const time = this.musicTime();
    const scheduledThrough = this.song ? this.song.nextTime - 60 / this.song.def.bpm / this.rate / 4 : this.now;
    if (time !== null) {
      const s = this.song;
      s.transportTime = time; s.transportAnchor = Math.max(this.now, s.startTime);
    }
    this.rate = r;
    if (time !== null) this._alignMusicStep(scheduledThrough + 1e-6);
    try { this.x?.music.setRate(r); } catch (err) { warnOnce('deck.setRate: ' + err); }
  }

  _alignMusicStep(notBefore = this.now) {
    const s = this.song, position = this.musicTime();
    if (!s || position === null) return;
    const duration = 60 / s.def.bpm / 4;
    const length = s.tracks[0].steps.length;
    if (!s.loop && position >= length * duration) { this.stopMusic(); return; }
    // A rate change leaves the already scheduled lookahead intact. Schedule the
    // next grid point after that tail, never replaying a queued note.
    const future = Math.max(0, notBefore - Math.max(this.now, s.startTime)) * this.rate;
    const index = Math.ceil((position + future) / duration - 1e-9);
    if (!s.loop && index >= length) { this.stopMusic(); return; }
    s.step = index % length;
    s.nextTime = Math.max(this.now, s.startTime) + (index * duration - position) / this.rate;
  }

  _schedule() {
    const c = this.ctx;
    if (!c || !this.song) return;
    const s = this.song;
    if (s.nextTime < c.currentTime - 0.2) this._alignMusicStep();
    if (!this.song) return;
    const stepDur = 60 / (s.def.bpm * this.rate) / 4;
    while (s.nextTime < c.currentTime + 0.12) {
      if (!this.songMuted) this._playStep(s, s.step, s.nextTime, stepDur);
      s.step++;
      const len = s.tracks[0].steps.length;
      if (s.step >= len) {
        if (!s.loop) { this.song = null; this.songName = null; return; }
        s.step = 0;
      }
      s.nextTime += stepDur;
    }
  }

  _playStep(s, i, when, stepDur) {
    const c = this.ctx;
    const w = when - c.currentTime;
    for (const tr of s.tracks) {
      const st = tr.steps[i % tr.steps.length];
      if (!st) continue;
      const dur = Math.max(0.05, st.len * stepDur * (tr.gate ?? 0.9));
      for (const f of st.freqs) {
        if (!f) continue;
        const v = (tr.vol ?? 0.15) / Math.sqrt(st.freqs.length);
        if (tr.pluck) this._osc(tr.wave, f, f, Math.min(dur, tr.pluck), v, w, this.musicGain, { attack: 0.003 });
        else this._osc(tr.wave, f, f * (tr.slide || 1), dur, v, w, this.musicGain, { attack: tr.attack ?? 0.01, filter: tr.filter, freq: tr.cutoff, vibrato: tr.vibrato, vibDepth: tr.vibDepth });
      }
    }
    if (s.drums) {
      const d = s.drums;
      const at = (pat) => pat && pat[i % pat.length] === 'x';
      const ac = (pat) => pat && pat[i % pat.length] === 'X';
      if (at(d.kick) || ac(d.kick)) this._osc('sine', 150, 45, 0.16, ac(d.kick) ? 0.75 : 0.55, w, this.musicGain);
      if (at(d.snare)) { this._noise(0.12, 0.28, w, 'highpass', 1500, null, 0.7, this.musicGain); this._osc('triangle', 220, 160, 0.08, 0.12, w, this.musicGain); }
      if (at(d.tom)) this._osc('sine', 160, 65, .13, .2, w, this.musicGain);
      if (at(d.hat)) this._noise(0.03, 0.09, w, 'highpass', 7000, null, 1, this.musicGain);
      if (ac(d.hat)) this._noise(0.12, 0.1, w, 'highpass', 6000, null, 1, this.musicGain);
      if (at(d.clank)) { this._osc('square', 1800, 1700, 0.05, 0.05, w, this.musicGain); this._noise(0.05, 0.12, w, 'bandpass', 3500, null, 6, this.musicGain); }
      if (at(d.shaker)) this._noise(0.05, 0.05, w, 'bandpass', 9000, null, 2, this.musicGain);
    }
  }

  // ---------- engine wiring ----------
  /**
   * Starts the engine tick (listener, loop culling, ducks, director.update) on its own rAF, and
   * applies the save's volumes and mute now and whenever the save changes.
   */
  attach(game, save) {
    this._game = game;
    this.x?.attach(game);
    if (save) {
      const apply = () => {
        const d = save.data || {};
        this.setVolumes(d.musicVol, d.sfxVol, d.ambVol ?? this.ambVol);
        this.setMuted(d.muted === true);
      };
      apply();
      this._saveUnsub?.();
      this._saveUnsub = save.subscribe?.(apply) || null;
    }
    if (this._raf || typeof requestAnimationFrame !== 'function') return;
    let last = null;
    const tick = (now) => {
      this._raf = requestAnimationFrame(tick);
      const dt = last === null ? 0 : Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      this._tick(dt);
    };
    this._raf = requestAnimationFrame(tick);
  }

  /** One engine frame. Audio never throws into gameplay: errors are logged once. */
  _tick(dt) {
    const game = this._game;
    if (!this.x) return;
    try { this.x.frame(dt, game); } catch (err) { warnOnce('engine frame: ' + (err?.stack || err)); }
    try { if (this._directorBound) this._director?.update?.(dt, game); } catch (err) { warnOnce('director.update: ' + (err?.stack || err)); }
  }

  /** Registers the music director. It is bound to the engine once the engine exists. */
  setDirector(director) {
    this._director = director || null;
    this._directorBound = false;
    if (this.x && this._director) this._bindDirector();
  }

  _bindDirector() {
    try {
      this._director.bind?.(this.x, this);
      this._directorBound = true;
    } catch (err) { warnOnce('director.bind: ' + err); }
  }

  stats() {
    if (this.x) return this.x.stats();
    return { voices: { sfx: 0, ui: 0, voice: 0, loops: 0, spots: 0 }, decodedBytes: 0, fetchedBytes: 0, scopes: [], deck: null };
  }
}

export const audio = new AudioEngine();
