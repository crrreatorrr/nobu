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
// A context the browser stopped: 'suspended', or iOS 'interrupted' (a call, Siri, the lock screen).
const STOPPED = new Set(['suspended', 'interrupted']);
/** At most one resume() request per this many ms outside a visibility change: never a resume loop. */
const RESUME_GAP_MS = 250;
/** Tab hidden: fade out, then suspend; on return resume and fade in (AUDIO_SPEC §9). */
const HIDE_FADE_S = 0.05;
const SHOW_FADE_S = 0.15;
/** Slider position (linear 0..1, what the save stores) → gain: the v² curve of AUDIO_SPEC §9. */
const curve = (v) => v * v;
const wallMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
const warned = new Set();
const warnOnce = (msg) => {
  if (warned.has(msg)) return;
  warned.add(msg);
  try { if (import.meta.env?.DEV) console.warn('[audio] ' + msg); } catch { /* no env */ }
};
/** Audio failures by kind. Each kind is logged once (with its first error) and counted after that. */
const failures = new Map();
function report(kind, err) {
  const n = (failures.get(kind) || 0) + 1;
  failures.set(kind, n);
  if (n === 1) try { console.warn(`[audio] ${kind} failed; later ${kind} errors are only counted`, err); } catch { /* no console */ }
}
/** Ramp an AudioParam (or a plain test fake) to v. */
function rampTo(param, v, now, seconds) {
  if (!param) return;
  if (param.linearRampToValueAtTime) {
    param.cancelScheduledValues?.(now);
    param.setValueAtTime?.(param.value, now);
    param.linearRampToValueAtTime(v, now + seconds);
  } else param.value = v;
}

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterVol = 1;
    this.musicVol = 0.77; // slider positions on the v² curve (gain 0.6), as in save.js
    this.sfxVol = 0.89; // gain 0.8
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
    // Output stage, owned here: [engine limiter → engine mute] or [synth limiter → _mute] → _out (master
    // volume) → _fade (hidden-tab fade) → destination. Nothing else connects to ctx.destination.
    this._mute = null;
    this._out = null;
    this._fade = null;
    // Robustness state (see unlock and setHidden).
    this._hidden = false;          // the tab is hidden (setHidden)
    this._hiddenSuspend = false;   // setHidden(true) suspended the context (or will) and owes it a resume
    this._suspendTimer = null;     // the suspend that follows the hidden fade
    this._resumeAt = -Infinity;    // wall ms of the last resume() request
    this._unlockTarget = null;     // where the gesture listeners are (installUnlock)
    this._padDown = false;         // a gamepad button is held (button-poll unlock)
    this._needsGesture = false;    // a pad press could not start audio: the page shows a hint
    /** Called with true/false when the "press a key or click for sound" hint should show or hide. */
    this.onNeedsGesture = null;
    this._wallNow = wallMs;        // injectable for tests
  }

  /** The registered music director (dev log access). */
  get director() { return this._director; }

  /** True while a gamepad press could not start audio (the browser wants a key, click or tap). */
  get needsGesture() { return this._needsGesture; }

  /**
   * Call from a user gesture. Creates the context (and the sample engine) when the page has user
   * activation, rebuilds one the browser closed, and asks a stopped context to resume (at most once
   * per 250 ms). The gesture listeners call this; so does the rAF loop in game.js on any key or pad
   * button, and the engine tick's gamepad poll.
   */
  unlock() {
    if (this.ctx?.state === 'closed') this._dropContext();
    if (!this.ctx) this._create();
    const c = this.ctx;
    if (c && !this._hidden && c.state && c.state !== 'running') this._resume();
    this._gestureHint(false);
  }

  _create() {
    if (typeof window === 'undefined') return;
    // Transient activation, or sticky activation (a pad press after any earlier click or key:
    // Chrome lets that context start; Safari starts it suspended and the next gesture resumes it).
    const ua = typeof navigator !== 'undefined' ? navigator.userActivation : null;
    if (ua && ua.isActive === false && !ua.hasBeenActive) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    let c;
    try { c = new AC(); } catch (err) { report('AudioContext (running silent)', err); return; }
    this.ctx = c;
    // iOS: the ring/silent switch is respected. 'ambient' respects it and mixes with other apps;
    // 'playback' would ignore it, so it is never used.
    try { const s = navigator.audioSession; if (s && s.type === 'auto') s.type = 'ambient'; } catch { /* older Safari */ }
    try {
      this._fade = c.createGain();
      this._fade.connect(c.destination);
      this._out = c.createGain();
      this._out.gain.value = curve(this.masterVol);
      this._out.connect(this._fade);
    } catch (err) { report('output stage', err); this._fade = this._out = null; }
    try {
      // Builds the bus graph and sets this.master (the limiter), this.musicGain and this.sfxGain
      // (the synth trims, 0.5 and 1.0, feeding the music and sfx buses).
      this.x = new SampleEngine(c, this);
      this._routeEngineOutput(c);
    } catch (err) {
      report('sample engine (synth only)', err);
      this.x = null;
      try { this._synthGraph(c); } catch (e) { report('synth graph (running silent)', e); }
    }
    try {
      // white noise buffer
      const len = c.sampleRate;
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (err) { report('noise buffer', err); this.noise = null; }
    if (this.song) {
      const s = this.song;
      s.startTime = s.nextTime = s.transportAnchor = c.currentTime + 0.05;
      s.transportTime = 0; s.step = 0;
    }
    // The sequencer runs on a timer: an error there must not reach window.onerror (the crash guard).
    this._schedTimer = setInterval(() => { try { this._schedule(); } catch (err) { report('sequencer', err); } }, 25);
    this.setVolumes(this.musicVol, this.sfxVol, this.ambVol, this.masterVol);
    this.setMuted(this.muted);
    if (this.x && this._director) this._bindDirector();
  }

  /**
   * The engine's limiter and mute gain end at ctx.destination; send them through the output stage
   * instead. Uses engine.setOutput(node) when the engine has it, else re-points engine.masterGain.
   */
  _routeEngineOutput(c) {
    const x = this.x, out = this._out;
    if (!x || !out) return;
    if (typeof x.setOutput === 'function') { x.setOutput(out); return; }
    const m = x.masterGain;
    if (!m?.connect) return;
    try { m.disconnect(c.destination); } catch { try { m.disconnect(); } catch { /* not connected */ } }
    m.connect(out);
  }

  /** The graph without the sample engine: limiter → mute → the output stage, and the two synth trims. */
  _synthGraph(c) {
    this.master = c.createDynamicsCompressor();
    // AUDIO_SPEC §9 limiter, the same as the engine's: −6 dB, knee 0, ratio 8, 3 ms / 250 ms.
    this.master.threshold.value = -6;
    this.master.ratio.value = 8;
    for (const [k, v] of [['knee', 0], ['attack', 0.003], ['release', 0.25]]) if (this.master[k]) this.master[k].value = v;
    this._mute = c.createGain();
    this.master.connect(this._mute);
    this._mute.connect(this._out || c.destination);
    this.musicGain = c.createGain();
    this.musicGain.gain.value = curve(this.musicVol) * 0.5;
    this.musicGain.connect(this.master);
    this.sfxGain = c.createGain();
    this.sfxGain.gain.value = curve(this.sfxVol);
    this.sfxGain.connect(this.master);
  }

  /** Forgets a context the browser closed (e.g. handed back from the hub) so the next gesture builds a new one. */
  _dropContext() {
    clearInterval(this._schedTimer);
    clearTimeout(this._suspendTimer);
    this._schedTimer = this._suspendTimer = null;
    this.ctx = null; this.x = null; this._directorBound = false;
    this._mute = this._out = this._fade = null;
    this.master = this.musicGain = this.sfxGain = null;
    this._hiddenSuspend = false;
  }

  /** One resume() request; `force` (a visibility change) skips the rate limit. Rejections are swallowed. */
  _resume(force = false) {
    const c = this.ctx;
    if (!c?.resume || !STOPPED.has(c.state)) return;
    const now = this._wallNow();
    if (!force && now - this._resumeAt < RESUME_GAP_MS) return;
    this._resumeAt = now;
    let p;
    try { p = c.resume(); } catch (err) { report('resume', err); return; }
    p?.catch?.(() => {});
  }

  /**
   * Capture listeners that unlock inside the gesture itself. They stay for the life of the page:
   * after an iOS interruption or a lock screen, the next gesture resumes the context.
   */
  installUnlock(target = typeof window !== 'undefined' ? window : null) {
    if (!target?.addEventListener || this._unlockTarget) return;
    this._unlockTarget = target;
    this._unlockHandler ??= () => this.unlock();
    for (const type of UNLOCK_EVENTS) target.addEventListener(type, this._unlockHandler, true);
  }

  /**
   * Gamepad-only players: a pad button press tries to unlock (engine tick). Browsers that do not
   * count a pad press as activation leave audio off; then the hint asks for a key, click or tap.
   */
  _pollPads() {
    const c = this.ctx;
    if (this._hidden || (c && c.state === 'running')) { this._padDown = false; this._gestureHint(false); return; }
    let down = false;
    try {
      const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
      for (const pad of pads || []) if (pad?.buttons?.some((b) => b?.pressed)) { down = true; break; }
    } catch { /* no gamepad access */ }
    const pressed = down && !this._padDown;
    this._padDown = down;
    if (!pressed) return;
    this.unlock();
    const now = this.ctx;
    if (!now || now.state !== 'running') this._gestureHint(true);
  }

  _gestureHint(on) {
    if (this._needsGesture === on) return;
    this._needsGesture = on;
    try { this.onNeedsGesture?.(on); } catch (err) { report('gesture hint', err); }
  }

  // A hidden tab stops making sound: a 50 ms fade, then the context is suspended (music and its
  // clock freeze) and streamed music pauses. On return the context is resumed if this suspended it,
  // or if iOS stopped it ('interrupted'), and fades in over 150 ms. One never running is left alone.
  setHidden(hidden) {
    hidden = !!hidden;
    const c = this.ctx;
    if (hidden === this._hidden && !c) return;
    this._hidden = hidden;
    clearTimeout(this._suspendTimer);
    this._suspendTimer = null;
    if (hidden) {
      if (!c) return;
      const running = c.state === 'running';
      if (running) this._hiddenSuspend = true;
      const stop = () => {
        this._suspendTimer = null;
        if (running && this.ctx === c && this._hidden) c.suspend?.()?.catch?.(() => {});
        try { this.x?.setHidden(true); } catch (err) { report('engine setHidden', err); }
      };
      if (running && this._fade) {
        rampTo(this._fade.gain, 0, c.currentTime, HIDE_FADE_S);
        this._suspendTimer = setTimeout(() => { try { stop(); } catch (err) { report('setHidden', err); } }, HIDE_FADE_S * 1000 + 10);
      } else stop();
      return;
    }
    if (!c) return;
    if (this._hiddenSuspend) {
      this._hiddenSuspend = false;
      if (STOPPED.has(c.state)) this._resume(true);
    } else if (c.state === 'interrupted') this._resume(true);
    if (this._fade) {
      const g = this._fade.gain, now = c.currentTime;
      g.cancelScheduledValues?.(now);
      g.setValueAtTime?.(0, now);
      rampTo(g, 1, now, SHOW_FADE_S);
    }
    try { this.x?.setHidden(false); } catch (err) { report('engine setHidden', err); }
  }

  /**
   * Slider positions, linear 0..1 (as saved); the gains follow the v² curve. UI and voice follow the
   * sound-effects slider. Master is the output stage, separate from Mute all. Ramps, no click.
   */
  setVolumes(music, sfx, ambience = this.ambVol, master = this.masterVol) {
    const unit = (v, d) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
    this.musicVol = unit(music, this.musicVol); this.sfxVol = unit(sfx, this.sfxVol);
    this.ambVol = unit(ambience, this.ambVol); this.masterVol = unit(master, this.masterVol);
    const c = this.ctx;
    if (!c) return;
    const ramp = (param, v) => (param?.setTargetAtTime ? param.setTargetAtTime(v, c.currentTime, 0.03) : param && (param.value = v));
    ramp(this._out?.gain, curve(this.masterVol));
    if (this.x) { this.x.setVolumes(curve(this.musicVol), curve(this.sfxVol), curve(this.ambVol)); return; }
    if (!this.musicGain?.gain) return;
    ramp(this.musicGain.gain, curve(this.musicVol) * 0.5);
    ramp(this.sfxGain.gain, curve(this.sfxVol));
  }

  /** Mute all: silence (synth, samples and streamed music) and no new one-shots or loops. The master slider is kept. */
  setMuted(muted) {
    this.muted = !!muted;
    if (this.x) { this.x.setMuted(this.muted); return; }
    const g = this._mute?.gain, c = this.ctx;
    if (!g || !c) return;
    if (g.setTargetAtTime) g.setTargetAtTime(this.muted ? 0 : 1, c.currentTime, 0.03); else g.value = this.muted ? 0 : 1;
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
    const c = this.ctx;
    if (!c || this.muted) return;
    // A stopped context would queue every sound and fire them all at once on resume.
    if (c.state && c.state !== 'running') return;
    const x = this.x;
    if (x) {
      let synthRan = false;
      try {
        const r = resolve(name, { bossKey: x.context.bossKey, variant: typeof opts?.variant === 'string' ? opts.variant : undefined });
        if (!r) { warnOnce('unknown sound ' + name); return; }
        if (r.entry && x.ready(r.id)) { x.play(r, p, opts); return; }
        if (r.entry) x.want(r.id); // lazy decode: the next call gets the sample
        const recipe = RECIPES.has(name) ? name : r.synth;
        if (!recipe || !RECIPES.has(recipe)) return;
        x.synthVoice(r, opts, VOLUME_AWARE.has(recipe), () => { synthRan = true; this._synth(recipe, p, opts); });
        return;
      } catch (err) {
        report('engine play', err);
        if (synthRan) return; // the recipe itself failed: do not run it twice
        // otherwise the engine failed: the bare synth recipe below still sounds
      }
    }
    // No sample engine (tests, a browser without one, or an engine error): the synth, exactly as before.
    if (RECIPES.has(name)) { this._synth(name, p, opts); return; }
    const recipe = fallbackRecipe(MANIFEST.get(name));
    if (recipe) this._synth(recipe, p, opts);
    else if (!MANIFEST.has(name)) warnOnce('unknown sound ' + name);
  }

  /** Keep-alive for a looping emitter (call every frame). True while a sample loop is playing. */
  loop(id, opts = {}) {
    if (!this.x || this.muted) return false;
    return !!this.x.loop(id, opts);
  }

  stopLoop(key, fade = 0.2) {
    this.x?.stopLoop(key, fade);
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
      try { this.x?.music.synthFade(1, 0.05); } catch (err) { report('deck.synthFade', err); }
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
    try { this._director?.request(name); } catch (err) { report('director.request', err); }
  }

  // Musical seconds from the first bar, independent of the game's pause/update loop (legacy,
  // read-only: gameplay is moving off it, AUDIO_SPEC §2 rule 4).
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
    try { this.x?.music.setRate(r); } catch (err) { report('deck.setRate', err); }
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
    try { this.x?.attach(game); } catch (err) { report('engine attach', err); }
    if (save) {
      // Runs inside save's listener loop too: it must never throw there.
      const apply = () => {
        try {
          const d = save.data || {};
          this.setVolumes(d.musicVol, d.sfxVol, d.ambVol ?? this.ambVol, d.masterVol ?? this.masterVol);
          this.setMuted(d.muted === true);
        } catch (err) { report('settings', err); }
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

  /** One engine frame. Audio never throws into gameplay: errors are logged once per kind. */
  _tick(dt) {
    const game = this._game;
    try { this._pollPads(); } catch (err) { report('gamepad unlock', err); }
    if (!this.x) return;
    try { this.x.frame(dt, game); } catch (err) { report('engine frame', err); }
    try { if (this._directorBound) this._director?.update?.(dt, game); } catch (err) { report('director.update', err); }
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
    } catch (err) { report('director.bind', err); }
  }

  /** Voices, bytes, scopes and the deck (engine), plus `errors`: failures counted by kind. */
  stats() {
    let engine = null;
    try { engine = this.x?.stats() ?? null; } catch (err) { report('engine stats', err); }
    return { ...(engine || EMPTY_STATS()), errors: Object.fromEntries(failures) };
  }
}

const EMPTY_STATS = () => ({ voices: { sfx: 0, ui: 0, voice: 0, loops: 0, spots: 0 }, decodedBytes: 0, fetchedBytes: 0, scopes: [], deck: null });

// Audio never throws into gameplay. Every public method gameplay calls is wrapped: an error is
// counted, logged once per method (report) and the call returns the safe value below. setRate
// still throws for a rate that is not positive (the transport contract, §6.1).
const SAFE = {
  play: undefined, loop: false, stopLoop: undefined,
  playMusic: null, stopMusic: undefined, musicTime: null, setRate: undefined,
  setVolumes: undefined, setMuted: undefined,
  unlock: undefined, installUnlock: undefined, setHidden: undefined,
  attach: undefined, setDirector: undefined, stats: EMPTY_STATS,
};
for (const [name, safe] of Object.entries(SAFE)) {
  const method = AudioEngine.prototype[name];
  const guarded = {
    [name](...args) {
      if (name === 'setRate' && !(args[0] > 0)) return method.apply(this, args);
      try { return method.apply(this, args); } catch (err) {
        report(name, err);
        return typeof safe === 'function' ? safe() : safe;
      }
    },
  }[name];
  Object.defineProperty(AudioEngine.prototype, name, { value: guarded, writable: true, configurable: true });
}

export const audio = new AudioEngine();
