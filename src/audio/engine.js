// SampleEngine: the sample layer under `audio` (docs/audio/SOUND_ARCHITECTURE.md §3–5, §9, §13.1).
// Bus graph and limiter, scope loader (fetch, lazy decode, LRU), voice manager, variation,
// spatial voices and listener, keyed loops, ducking and hush, ambience beds and spots, and the
// MusicDeck. It is created only inside audio.unlock() with a live AudioContext; importing this
// module does nothing. Nothing here is ever awaited by gameplay, and missing files are normal:
// they simply leave the synth fallback in charge. No public method throws (see guard() at the end):
// a failing Web Audio call degrades to silence and is logged once.
//
// Voice limits and variation live in voices.js, panner and listener helpers in spatial.js.
import { BUSES, GROUP_DEFAULTS, MANIFEST, defaultsFor, entriesInScopes, pickExt, resolve, scopesOf, urlsFor } from './manifest.js';
import {
  HRTF_CAP, HRTF_CAP_TOTAL, MAX_DISTANCE, cameraAxes, configurePanner, cullDistanceOf, detectHrtf, dist, newVec,
  placeListener, placePanner, readPos, readVec, wantsHrtf,
} from './spatial.js';
import {
  BUS_CAPS, DEFAULT_MAX_INSTANCES, GLOBAL_CAP, GLOBAL_CAP_LOW_POWER, GROUP_CAPS, KEY_FADE, LOOP_CAP, NO_VICTIM, RATE_MAX, RATE_MIN,
  STEAL_FADE, SYNTH_VOICE_LIFE, VariantPicker, admit, fadeToZero, gainJitterDbOf, minGapOf, pitchJitterOf,
} from './voices.js';

export { BUS_CAPS, GROUP_CAPS, GLOBAL_CAP, LOOP_CAP, HRTF_CAP, HRTF_CAP_TOTAL, MAX_DISTANCE, STEAL_FADE };

const dB = (db) => (db <= -80 ? 0 : Math.pow(10, db / 20));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rand = (a, b) => a + Math.random() * (b - a);
const MiB = 1024 * 1024;
const EMPTY = Object.freeze({});

export const POOL_CAP = 48;
export const LRU_CAP_BYTES = 40 * MiB;
export const FETCH_CONCURRENCY = 6;
/** A loop that was not kept alive for this long (loop clock, frozen while paused) is culled. */
export const LOOP_KEEPALIVE = 0.25;
/** Loop fades (§5.4): in 0.12 s linear from 0, out 0.15 s linear to 0, then stop. */
export const LOOP_FADE_IN = 0.12;
export const LOOP_FADE_OUT = 0.15;
/** A loop that started stops only past its cull distance + this many metres (hysteresis). */
export const LOOP_HYSTERESIS = 4;
/** A one-shot with a linear gain below this is not started (it would only take a voice). */
const SILENT = 1e-4;

/**
 * The master limiter (AUDIO_SPEC §9): a DynamicsCompressorNode at threshold −6 dB, knee 0 (hard),
 * ratio 8:1, attack 3 ms, release 250 ms, in front of the master (mute) gain. Every bus, the synth
 * trims and the deck feed it; only the master gain connects to ctx.destination.
 */
export const LIMITER = Object.freeze({ threshold: -6, ratio: 8, knee: 0, attack: 0.003, release: 0.25 });

/**
 * Music ducks the engine applies by itself (SOUND_ARCHITECTURE §3 table, AUDIO_SPEC §3). Times
 * are seconds; the duck gain moves with setTargetAtTime (time constant = time / 3, so it is ~95%
 * there after `attack` / `release`).
 * - voice: any voice-bus line (vo_boss_*, group boss_voice): music −6 dB, taken from the manifest's
 *   `buses.voice.ducksMusicDb` when it is a number; attack 30 ms; held for the line's length
 *   (overlapping lines extend the hold); release 300 ms.
 * - impact: the one-shots in GROUP_DEFAULTS.duckIds (heavy hits, boss slams): −4 dB, attack 30 ms,
 *   held 250 ms, release 300 ms.
 * - stinger: any stg_* one-shot: −8 dB, attack 50 ms, held for the stinger's length, then a
 *   500 ms release (AUDIO_SPEC §9). Stingers route after the duck, so they are not ducked by
 *   themselves. stg_level_complete and stg_game_over fade the deck out over 0.3 s instead.
 * Director-owned ducks (dialogue, pause, boss_intro, evolve, low_health, dying) come through duck().
 * Ducks are keyed and the deepest active key wins per bus: they never multiply and one key never
 * overwrites another.
 */
export const AUTO_DUCKS = Object.freeze({
  voice: Object.freeze({ db: -6, attack: 0.03, release: 0.3 }),
  impact: Object.freeze({ db: -4, attack: 0.03, hold: 0.25, release: 0.3 }),
  stinger: Object.freeze({ db: -8, attack: 0.05, release: 0.5 }),
});
/** The voice-line music duck in dB: the manifest's `buses.voice.ducksMusicDb`, else −6. */
export const voiceDuckDb = () => (Number.isFinite(BUSES?.voice?.ducksMusicDb) ? BUSES.voice.ducksMusicDb : AUTO_DUCKS.voice.db);
/**
 * The final-blow near-silence, hush() (AUDIO_SPEC §9): music and ambience −30 dB, sfx groups other
 * than Nobu's own (player, player_steps) and the `keep` groups −12 dB; attack 10 ms, held 220 ms
 * (or the `ms` given), release 300 ms. The ui bus is never ducked.
 */
export const HUSH = Object.freeze({ musicDb: -30, ambienceDb: -30, sfxDb: -12, attack: 0.01, holdMs: 220, release: 0.3 });
const HUSH_SPARED = new Set(['player', 'player_steps']);
const STINGER_FADES_DECK = new Set(['stg_level_complete', 'stg_game_over']);
const HOT_GROUPS = new Set(['ui', 'player', 'player_steps', 'pickup']);

// ---------------------------------------------------------------- logging

const MAX_WARNINGS = 12;
const warned = new Set();
/** Logs a message once (and at most MAX_WARNINGS distinct ones per page). */
export function logOnce(msg) {
  if (warned.has(msg) || warned.size > MAX_WARNINGS) return;
  warned.add(msg);
  try {
    console.warn('[audio] ' + (warned.size > MAX_WARNINGS ? 'further audio warnings are not logged' : msg));
  } catch { /* no console */ }
}
/**
 * Test-only: forgets the messages logOnce has logged, so the per-page cap starts again. Tests in
 * one file share this module, and earlier tests can otherwise use up the cap. Nothing in the game
 * calls it.
 */
export function __resetWarnCapForTests() { warned.clear(); }

/** Files exist for this entry: kept files, or generated ones with their generation record. */
export const generated = (e) => e.status === 'existing' || (e.status === 'new' && !!e.source?.generation_id);

/** Smoothly move an AudioParam (or a plain {value} in fakes) to v. */
function glide(param, v, t, tc) {
  if (!param) return;
  if (param.setTargetAtTime) {
    param.cancelScheduledValues?.(t);
    param.setTargetAtTime(v, t, Math.max(0.001, tc));
  } else param.value = v;
}
function setAt(param, v, t) {
  if (!param) return;
  if (param.setValueAtTime) param.setValueAtTime(v, t);
  else param.value = v;
}

const CURVE_N = 32;
/** A stream that stalls before its first 'playing' event fails after this long (ms). */
export const STREAM_STALL_MS = 4000;

/** Music streams (and a decoded clock-locked track) in two or more slots, with tone and rate. */
export class MusicDeck {
  constructor(engine) {
    this.x = engine;
    this.tracks = new Set();
    this.current = null;
    this.legacyRate = 1;
    this.semitones = 0;
    this.elements = new Map(); // prefetched <audio> per id
    this.hidden = false;
    // Crossfade curves, reused (setValueCurveAtTime copies them).
    this._inC = new Float32Array(CURVE_N);
    this._outC = new Float32Array(CURVE_N);
  }

  get now() { return this.x.now; }
  get factor() { return this.legacyRate * Math.pow(2, this.semitones / 12); }

  static meta(entry) {
    const bpm = entry?.bpm || null, beatsPerBar = entry?.beatsPerBar || 4, bars = entry?.bars || null;
    const loopSeconds = entry?.loopSeconds ?? (bpm && bars ? (bars * 60 * beatsPerBar) / bpm : null);
    return { bpm, beatsPerBar, bars, loopSeconds, clockLocked: !!entry?.clockLocked };
  }

  /** Decoded music: the clock-locked track and any entry with `stream: false`. Others stream. */
  static decoded(entry) { return !!entry && (entry.clockLocked || entry.stream === false || !entry.loop); }

  ready(id) {
    const e = MANIFEST.get(id);
    if (!e) return false;
    if (MusicDeck.decoded(e)) return this.x._decoded(id);
    const el = this.elements.get(id);
    return !!el && el.readyState >= 3 && this.x.has(id);
  }

  prefetch(id) {
    const e = MANIFEST.get(id);
    if (!e || !this.x.has(id)) return;
    if (MusicDeck.decoded(e)) { this.x.want(id); return; }
    const el = this._element(id);
    if (el && el.preload !== 'auto') { el.preload = 'auto'; try { el.load?.(); } catch { /* retried on start */ } }
  }

  /** The prefetched (shared) element of an id, created on first use. */
  _element(id) {
    let el = this.elements.get(id);
    if (el) return el;
    el = this._newElement(id);
    if (el) this.elements.set(id, el);
    return el;
  }

  /**
   * An element for a new track: the id's shared one when no live track holds it, else a fresh one
   * of its own, so a track fading out never pauses (or seeks) the track that replaces it.
   */
  _trackElement(id) {
    const shared = this._element(id);
    if (!shared) return null;
    for (const t of this.tracks) if (t.el === shared && t.state !== 'stopped' && t.state !== 'failed') return this._newElement(id);
    return shared;
  }

  _newElement(id) {
    const url = this.x._urls(id)[0];
    if (!url || typeof Audio !== 'function') return null;
    const el = new Audio();
    el.preload = 'none';
    el.loop = true;
    el.preservesPitch = false; el.mozPreservesPitch = false; el.webkitPreservesPitch = false;
    el.src = url;
    // A stream that fails to load is marked missing once (never retried); its tracks fail
    // (state 'failed'), so the director falls back to the synth song and has() stays false.
    el.addEventListener?.('error', () => {
      this.x._missing(id, 'stream error');
      for (const t of this.tracks) if (t.el === el) this._fail(t, 'stream error');
    });
    return el;
  }

  /** Starts `id` at context time `at` (bar 1 plus `offset` song seconds). Returns the Track. */
  start(id, { at = this.now, offset = 0, fadeIn = 0.02, gainDb = 0 } = {}) {
    const entry = MANIFEST.get(id);
    if (!entry) return null;
    const ctx = this.x.ctx;
    const gain = ctx.createGain();
    setAt(gain.gain, 0, this.now);
    gain.connect(this.x.musicIn);
    const track = { id, entry, meta: MusicDeck.meta(entry), startAt: at, offset, fadeIn, gainDb, gain, state: 'pending',
      anchorTime: at, anchorPos: offset, rate: this.factor, src: null, el: null, node: null };
    this.tracks.add(track);
    this.current = track;
    this._begin(track);
    return track;
  }

  /**
   * Song position (seconds from bar 1, not wrapped) of a track at context time t, extrapolated from
   * its last anchor. Streamed tracks are re-anchored from el.currentTime each frame (reanchor()).
   */
  posAt(track, t = this.now) { return track.anchorPos + (t - track.anchorTime) * track.rate; }

  /** The loop length a streamed element really wraps at: its file duration once known, else loopSeconds. */
  static wrapOf(track) {
    const d = track.el?.duration;
    return Number.isFinite(d) && d > 0 ? d : track.meta.loopSeconds || Infinity;
  }

  /**
   * Re-anchors a playing stream from its element clock (unwrapped: `base` grows by the file length
   * at every wrap), so a file whose real length differs from loopSeconds never drifts. The real
   * length also becomes meta.loopSeconds (the bar grid's source of truth, AUDIO_SPEC §9).
   */
  _reanchor(track, now) {
    const el = track.el;
    if (!track.started || el.paused || this.hidden || now < track.anchorTime) return;
    const ct = el.currentTime;
    if (!Number.isFinite(ct)) return;
    const wrap = MusicDeck.wrapOf(track);
    if (Number.isFinite(wrap) && wrap !== track.meta.loopSeconds && Number.isFinite(el.duration)) track.meta.loopSeconds = wrap;
    if (ct + 0.5 < track.lastElTime && Number.isFinite(wrap)) track.base += wrap;
    track.lastElTime = ct;
    const pos = track.base + ct;
    if (Math.abs(pos - this.posAt(track, now)) > 0.05) { track.anchorPos = pos; track.anchorTime = now; }
  }

  _begin(track) {
    if (track.state !== 'pending') return;
    const x = this.x, now = this.now, e = track.entry;
    // A track whose file is missing (404, decode error) never starts: end it rather than retry each frame.
    if (!x.has(track.id)) { if (this.current === track) this.current = null; this._end(track); return; }
    const at = Math.max(track.startAt, now);
    if (MusicDeck.decoded(e)) {
      const buf = x._buffer(track.id);
      if (!buf) { x.want(track.id); return; } // frame() retries; a late start keeps the song position
      const src = x.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = !!e.loop;
      const loopLen = track.meta.loopSeconds && track.meta.loopSeconds <= buf.duration + 1e-3 ? track.meta.loopSeconds : buf.duration;
      if (e.loop) { src.loopStart = 0; src.loopEnd = loopLen; track.meta.loopSeconds = loopLen; }
      setAt(src.playbackRate, track.rate, now);
      src.connect(track.gain);
      const pos = this.posAt(track, at);
      const offset = e.loop ? ((pos % loopLen) + loopLen) % loopLen : Math.max(0, pos);
      src.start(at, offset);
      track.src = src;
    } else {
      const el = this._trackElement(track.id);
      if (!el) { track.state = 'stopped'; this.tracks.delete(track); return; }
      el.preload = 'auto';
      if (!el._nobuNode) el._nobuNode = x.ctx.createMediaElementSource(el);
      el._nobuNode.connect(track.gain);
      track.el = el; track.node = el._nobuNode;
      try { el.playbackRate = track.rate; } catch { /* rate unsupported */ }
      const want = Math.max(0, this.posAt(track, at)), wrap = MusicDeck.wrapOf({ el, meta: track.meta });
      const inFile = Number.isFinite(wrap) ? want % wrap : want;
      track.base = want - inFile; track.lastElTime = inFile;
      try { el.currentTime = inFile; } catch { /* before metadata */ }
      const go = () => {
        if (track.state !== 'playing' || this.hidden) return;
        let p;
        try { p = el.play?.(); } catch (err) { this._playRefused(track, err); return; }
        p?.catch?.((err) => this._playRefused(track, err));
      };
      const playing = () => {
        // The element clock is not sample-locked to the context: re-anchor on the real start.
        track.started = true;
        track.lastElTime = el.currentTime || 0;
        track.anchorTime = this.now; track.anchorPos = track.base + track.lastElTime;
      };
      // A stream that stalls before it ever plays, and is still not playing STREAM_STALL_MS later, fails.
      const stalled = () => {
        if (track.started || track.stallTimer) return;
        track.stallTimer = setTimeout(() => {
          track.stallTimer = null;
          if (!track.started && track.state === 'playing' && !this.hidden) this._fail(track, 'stream stalled');
        }, STREAM_STALL_MS);
      };
      el.addEventListener?.('playing', playing, { once: true });
      el.addEventListener?.('stalled', stalled, { once: true });
      // The element outlives the track: a listener whose event never came would keep the track and its gain.
      track.unlisten = () => { el.removeEventListener?.('playing', playing); el.removeEventListener?.('stalled', stalled); };
      const delay = at - now;
      if (delay > 0.01) setTimeout(go, delay * 1000); else Promise.resolve().then(go);
    }
    track.state = 'playing';
    const g = track.gain.gain, level = dB(track.gainDb);
    setAt(g, 0, at);
    if (g.linearRampToValueAtTime) g.linearRampToValueAtTime(level, at + Math.max(0.005, track.fadeIn)); else g.value = level;
  }

  fadeOut(track = this.current, { at = this.now, fade = 0.3 } = {}) {
    if (!track) return;
    if (track.state === 'stopped' || track.state === 'failed') { if (this.current === track) this.current = null; return; }
    const g = track.gain.gain;
    g.cancelScheduledValues?.(at);
    if (g.setTargetAtTime) g.setTargetAtTime(0, at, Math.max(0.005, fade / 3)); else g.value = 0;
    if (this.current === track) this.current = null;
    if (track.state === 'pending') { this._end(track); return; }
    track.state = 'stopping';
    const end = at + fade * 1.5 + 0.05;
    try { track.src?.stop(end); } catch { /* already stopped */ }
    setTimeout(() => this._end(track), Math.max(0, (end - this.now) * 1000) + 50);
  }

  /** el.play() rejected: autoplay refusal fails the track only; any other error also marks the id missing. */
  _playRefused(track, err) {
    if (track.state !== 'playing') return;
    const name = err?.name || '';
    if (name === 'AbortError') return; // a pause() interrupted it: not a failure
    if (name !== 'NotAllowedError') this.x._missing(track.id, 'play: ' + (name || err));
    this._fail(track, 'play refused: ' + (name || err));
  }

  /**
   * A streamed track that cannot play: state 'failed' (it stays deck.current, so the director can
   * see it and fall back to the synth song), its nodes released, logged once.
   */
  _fail(track, why) {
    if (track.state === 'stopped' || track.state === 'failed') return;
    logOnce(`music ${track.id} failed (${why}): synth song instead`);
    this._end(track);
    track.state = 'failed';
  }

  _end(track) {
    if (track.state === 'stopped' || track.state === 'failed') return;
    if (track.stallTimer) { clearTimeout(track.stallTimer); track.stallTimer = null; }
    track.state = 'stopped';
    this.tracks.delete(track);
    try { track.src?.disconnect(); } catch { /* fine */ }
    if (track.el) {
      track.unlisten?.();
      try { track.el.pause(); } catch { /* fine */ }
      try { track.node?.disconnect(); } catch { /* fine */ }
      // A track's own (non-shared) element is dropped: release its connection and buffer.
      if (this.elements.get(track.id) !== track.el) { try { track.el.removeAttribute?.('src'); track.el.load?.(); } catch { /* fine */ } }
    }
    try { track.gain.disconnect(); } catch { /* fine */ }
  }

  /** Equal-power crossfade from the current track to `id`. */
  crossfade(id, { at = this.now, dur = 1.5, offset = 0 } = {}) {
    const old = this.current;
    const track = this.start(id, { at, offset, fadeIn: 0.005 });
    if (!track) return null;
    const inC = this._inC, outC = this._outC, n = CURVE_N;
    const level = dB(track.gainDb), oldLevel = old ? (old.gain.gain.value || dB(old.gainDb)) : 0;
    for (let i = 0; i < n; i++) {
      const k = (i / (n - 1)) * Math.PI / 2;
      inC[i] = Math.sin(k) * level; outC[i] = Math.cos(k) * oldLevel;
    }
    const d = Math.max(0.01, dur);
    const g = track.gain.gain;
    if (g.setValueCurveAtTime) { g.cancelScheduledValues?.(at); g.setValueCurveAtTime(inC, at, d); }
    if (old && old.state !== 'stopped' && old.state !== 'failed') {
      const og = old.gain.gain;
      if (og.setValueCurveAtTime) { og.cancelScheduledValues?.(at); og.setValueCurveAtTime(outC, at, d); }
      old.state = old.state === 'pending' ? 'pending' : 'stopping';
      if (old.state === 'pending') this._end(old);
      else {
        try { old.src?.stop(at + d + 0.05); } catch { /* fine */ }
        setTimeout(() => this._end(old), Math.max(0, (at + d - this.now) * 1000) + 100);
      }
    }
    this.current = track.state === 'stopped' ? null : track;
    return track;
  }

  setRate(r) {
    if (r > 0) { this.legacyRate = r; this._applyRate(); }
  }

  _applyRate() {
    const f = this.factor, now = this.now;
    for (const t of this.tracks) {
      if (t.state === 'playing' || t.state === 'pending') { t.anchorPos = this.posAt(t, Math.max(now, t.anchorTime)); t.anchorTime = Math.max(now, t.anchorTime); }
      t.rate = f;
      if (t.src) setAt(t.src.playbackRate, f, now);
      if (t.el) { try { t.el.playbackRate = f; } catch { /* fine */ } }
    }
  }

  setTone({ semitones = 0, lowpassHz = 20000, highShelfDb = 0, gainDb = 0 } = {}, ramp = 0.3) {
    if (semitones !== this.semitones) { this.semitones = semitones; this._applyRate(); }
    const x = this.x, now = this.now, tc = Math.max(0.005, ramp / 3);
    x.toneLowpass = lowpassHz;
    x._applyMusicFilter(ramp);
    glide(x.musicShelf.gain, highShelfDb, now, tc);
    glide(x.musicToneGain.gain, dB(gainDb), now, tc);
  }

  /** Slows the deck to `to` × rate over `dur`, then snaps back over `back` (a tape stop). */
  tapeStop(dur = 0.6, to = 0.8, back = 0.2) {
    const f = this.factor, now = this.now;
    for (const t of this.tracks) {
      if (t.state !== 'playing') continue;
      const p0 = this.posAt(t, now);
      if (t.src?.playbackRate?.linearRampToValueAtTime) {
        const pr = t.src.playbackRate;
        pr.cancelScheduledValues?.(now);
        pr.setValueAtTime(f, now);
        pr.linearRampToValueAtTime(f * to, now + dur);
        pr.linearRampToValueAtTime(f, now + dur + back);
      } else if (t.el) {
        const el = t.el, t0 = performance?.now?.() ?? Date.now();
        const id = setInterval(() => {
          const s = ((performance?.now?.() ?? Date.now()) - t0) / 1000;
          const k = s < dur ? 1 - (1 - to) * (s / dur) : s < dur + back ? to + (1 - to) * ((s - dur) / back) : 1;
          try { el.playbackRate = f * k; } catch { /* fine */ }
          if (s >= dur + back) clearInterval(id);
        }, 30);
      }
      t.anchorTime = now + dur + back;
      t.anchorPos = p0 + f * (((1 + to) / 2) * dur + ((to + 1) / 2) * back);
    }
  }

  /** Ramps the synth sequencer trim (`musicGain`, nominal 0.5) to `target` × nominal over `ramp` s. */
  synthFade(target, ramp) {
    const g = this.x.synth.musicGain?.gain;
    if (!g) return;
    const now = this.now, v = 0.5 * Math.max(0, target);
    if (g.linearRampToValueAtTime) {
      g.cancelScheduledValues?.(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(v, now + Math.max(0.005, ramp));
    } else g.value = v;
  }

  setHidden(hidden) {
    this.hidden = !!hidden;
    for (const t of this.tracks) {
      if (!t.el) continue;
      if (hidden) { try { t.el.pause(); } catch { /* fine */ } } else if (t.state === 'playing') { try { t.el.play?.()?.catch?.(() => {}); } catch { /* fine */ } }
    }
  }

  frame() {
    const now = this.now;
    for (const t of this.tracks) {
      if (t.state === 'pending') this._begin(t);
      else if (t.state === 'playing' && t.el) this._reanchor(t, now);
    }
  }
}

/** onended of a one-shot source (shared, so no closure per play). `this` is the source node. */
function onVoiceEnded() {
  const v = this._nobuVoice;
  this._nobuVoice = null;
  if (v && v.src === this) v.engine._ended(v);
}

export class SampleEngine {
  /**
   * @param ctx a live AudioContext (or a test fake)
   * @param synth the AudioEngine: its master, musicGain and sfxGain are (re)created here
   * @param options.fetch injectable fetch; options.ext 'ogg' | 'm4a';
   *   options.hrtf false forces equalpower panning everywhere (default: on, except phones/tablets);
   *   options.voiceCap the global one-shot cap (default 32, 24 on phones/tablets)
   */
  constructor(ctx, synth, { fetch: fetchFn, ext, hrtf, voiceCap } = {}) {
    this.ctx = ctx;
    this.synth = synth;
    this.fetchFn = fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.ext = ext || pickExt();
    const lowPower = !detectHrtf();
    this.hrtfEnabled = typeof hrtf === 'boolean' ? hrtf : !lowPower;
    this.voiceCap = voiceCap > 0 ? voiceCap : lowPower ? GLOBAL_CAP_LOW_POWER : GLOBAL_CAP;
    this.context = { bossKey: null };
    this.muted = false;
    this.paused = false;
    this.onMissing = null; // optional (id) => void, e.g. for the director

    // Graph: buses (duck → slider gain) → limiter → master (mute) → destination.
    const c = ctx;
    this.masterGain = c.createGain();
    this.masterGain.connect(c.destination);
    const lim = c.createDynamicsCompressor();
    for (const k of ['threshold', 'ratio', 'knee', 'attack', 'release']) setAt(lim[k], LIMITER[k], 0);
    lim.connect(this.masterGain);
    this.limiter = lim;
    synth.master = lim;

    this.buses = {};
    for (const name of ['music', 'sfx', 'ambience', 'ui', 'voice']) {
      const duck = c.createGain(), gain = c.createGain();
      duck.connect(gain); gain.connect(lim);
      this.buses[name] = { duck, gain, input: duck };
    }
    // Music tone: lowpass → high shelf → tone gain → music duck.
    this.musicLow = c.createBiquadFilter(); this.musicLow.type = 'lowpass'; setAt(this.musicLow.frequency, 20000, 0);
    this.musicShelf = c.createBiquadFilter(); this.musicShelf.type = 'highshelf'; setAt(this.musicShelf.frequency, 3000, 0);
    this.musicToneGain = c.createGain();
    this.musicLow.connect(this.musicShelf); this.musicShelf.connect(this.musicToneGain); this.musicToneGain.connect(this.buses.music.input);
    this.musicIn = this.musicLow;
    this.toneLowpass = 20000;
    this.duckCut = { music: 20000, ambience: 20000 };
    // Groups of the sfx and voice buses (hush and routing).
    this.groups = {};
    for (const bus of ['sfx', 'voice']) {
      for (const g of BUSES?.[bus]?.subgroups || []) {
        const gain = c.createGain(); gain.connect(this.buses[bus].input);
        this.groups[g] = { gain, bus };
      }
    }
    // Ambience beds: two slots → bed filter → ambience bus.
    this.bedFilter = c.createBiquadFilter(); this.bedFilter.type = 'lowpass'; setAt(this.bedFilter.frequency, 20000, 0);
    this.bedFilter.connect(this.buses.ambience.input);
    this.bed = { current: null, old: [], lowpassHz: 20000, pending: null };
    // The synth layer's trims feed the buses: level-identical to the old graph at default volumes.
    synth.musicGain = c.createGain(); setAt(synth.musicGain.gain, 0.5, 0); synth.musicGain.connect(this.musicIn);
    synth.sfxGain = c.createGain(); setAt(synth.sfxGain.gain, 1, 0); synth.sfxGain.connect(this.buses.sfx.input);

    this.voices = new Set();
    this.loops = new Map();
    this.loopClock = 0;
    this._lastFrame = null;
    this.lastPlay = new Map(); // id → {t, has, x, y, z} (reused)
    this.variants = new VariantPicker(() => Math.random());
    this.ducks = new Map(); // key → {key, db, lowpassHz, bus, release, expires} (reused per key)
    this.listener = { active: false, pos: newVec(), fwd: { x: 0, y: 0, z: -1 }, up: { x: 0, y: 1, z: 0 } };
    this.store = new Map(); // id → {state, bytes[], buffers[], decodedBytes, fetchedBytes, lastUsed, wanted}
    this.scopes = [];
    this._queue = [];
    this._inflight = 0;
    this._waiters = [];
    this.pool = { gains: [], panners: [], voices: [] };
    this.hrtf = 0;
    this.music = new MusicDeck(this);
    // Caches and scratch vectors: the per-frame and per-play paths allocate nothing.
    this._rcache = new Map();
    this._dcache = new Map();
    this._ucache = new Map();
    this._pos = newVec(); this._fpos = newVec();
    this._lp = newVec(); this._lf = newVec(); this._lu = newVec(); this._cp = newVec();
  }

  get now() { return this.ctx.currentTime; }

  attach(game) { this.game = game; }

  // ---------------------------------------------------------------- caches

  /**
   * resolve() memoised for manifest ids (they resolve to themselves). Legacy names can depend on
   * the boss key or a variant key (`bossRoar`, `laugh`), so they resolve fresh each time.
   */
  _resolve(name, variant) {
    if (!MANIFEST.has(name)) return resolve(name, { bossKey: this.context.bossKey, variant });
    let r = this._rcache.get(name);
    if (!r) { r = resolve(name); this._rcache.set(name, r); }
    return r;
  }

  /** defaultsFor() memoised per entry. */
  _defaults(e) {
    let d = this._dcache.get(e);
    if (!d) { d = defaultsFor(e); this._dcache.set(e, d); }
    return d;
  }

  /** urlsFor() in this engine's format, memoised per id. */
  _urls(id) {
    let u = this._ucache.get(id);
    if (!u) { u = urlsFor(MANIFEST.get(id), this.ext); this._ucache.set(id, u); }
    return u;
  }

  // ---------------------------------------------------------------- loading

  _rec(id) {
    let r = this.store.get(id);
    if (!r) { r = { state: 'idle', bytes: null, buffers: null, decodedBytes: 0, fetchedBytes: 0, lastUsed: 0, wanted: false }; this.store.set(id, r); }
    return r;
  }

  /**
   * The manifest has files for this id in this browser's format (and none failed to load).
   * A `new` entry counts only once its generation is recorded (`source.generation_id`): entries
   * whose files are not generated yet are never fetched, so they cause no 404s.
   */
  has(id) {
    const e = MANIFEST.get(id);
    if (!e || !generated(e) || !this._urls(id).length) return false;
    return this.store.get(id)?.state !== 'missing';
  }

  /** Decoded (sfx, ambience, stingers, locked music) or able to play through (streamed music). */
  ready(id) {
    const e = MANIFEST.get(id);
    if (!e) return false;
    if (e.bus === 'music' && !MusicDeck.decoded(e)) return this.music.ready(id);
    return this._decoded(id);
  }

  _decoded(id) { return this.store.get(id)?.state === 'decoded'; }

  /**
   * A fetch or decode failed: the id is marked missing for this page (has() is false, so it is
   * never queued again and audio.play keeps its synth fallback, or silence). Logged once.
   */
  _missing(id, why = '') {
    const r = this._rec(id);
    const was = r.state;
    r.state = 'missing'; r.bytes = null; r.buffers = null; r.decodedBytes = 0; r.fetchedBytes = 0; r.wanted = false;
    if (was === 'missing') return;
    logOnce(`missing ${id}${why ? ' (' + why + ')' : ''}: synth fallback or silence`);
    try { this.onMissing?.(id); } catch { /* a listener's problem */ }
  }

  _buffer(id, i = 0) {
    const r = this.store.get(id);
    if (r?.state !== 'decoded') return null;
    r.lastUsed = this.now;
    return r.buffers[i % r.buffers.length] || r.buffers[0];
  }

  static streamed(e) { return e.bus === 'music' && !MusicDeck.decoded(e); }

  /** Lazy decode: fetch (if needed) and decode this id so a later call can play the sample. */
  want(id) {
    if (!this.has(id)) return;
    const r = this._rec(id);
    r.wanted = true;
    if (r.state === 'idle') this._enqueue(id, true);
    else if (r.state === 'fetched') this._decode(id);
  }

  /**
   * Declarative: the scopes that are active now. Fetches the compressed bytes of their entries
   * (boot first, concurrency 6), decodes the hot ones, and drops the bytes of entries no active
   * scope needs. Streamed music is never fetched here. Nobody awaits the returned promise.
   */
  useScopes(names) {
    this.scopes = [...new Set(names || [])];
    const wanted = new Set();
    for (const e of entriesInScopes(this.scopes)) if (!SampleEngine.streamed(e) && this.has(e.id)) wanted.add(e.id);
    for (const [id, r] of this.store) {
      if (wanted.has(id) || r.wanted) continue;
      if (r.bytes) { r.bytes = null; r.fetchedBytes = 0; if (r.state === 'fetched') r.state = 'idle'; }
      if (r.state === 'queued') { r.state = 'idle'; this._queue = this._queue.filter((q) => q.id !== id); }
    }
    const ids = [...wanted].sort((a, b) => Number(!scopesOf(MANIFEST.get(a)).includes('boot')) - Number(!scopesOf(MANIFEST.get(b)).includes('boot')));
    for (const id of ids) if (this._rec(id).state === 'idle') this._enqueue(id, false);
    return this._drained();
  }

  _drained() {
    if (!this._queue.length && !this._inflight) return Promise.resolve();
    return new Promise((res) => this._waiters.push(res));
  }

  _enqueue(id, front) {
    const r = this._rec(id);
    if (r.state !== 'idle') return;
    r.state = 'queued';
    if (front) this._queue.unshift({ id }); else this._queue.push({ id });
    this._pump();
  }

  _pump() {
    while (this._inflight < FETCH_CONCURRENCY && this._queue.length) {
      const { id } = this._queue.shift();
      this._inflight++;
      this._fetch(id).catch((err) => this._missing(id, 'fetch: ' + (err?.message || err))).finally(() => {
        this._inflight--;
        this._pump();
        if (!this._queue.length && !this._inflight) { const w = this._waiters; this._waiters = []; for (const f of w) f(); }
      });
    }
  }

  async _fetch(id) {
    const r = this._rec(id), e = MANIFEST.get(id);
    if (r.state !== 'queued') return;
    r.state = 'fetching';
    const urls = this._urls(id);
    if (!this.fetchFn || !urls.length) { this._missing(id, 'no fetch'); return; }
    const bytes = await Promise.all(urls.map(async (u) => {
      try {
        const res = await this.fetchFn(u);
        if (!res?.ok) return null;
        return await res.arrayBuffer();
      } catch { return null; }
    }));
    if (r.state !== 'fetching') return; // dropped meanwhile
    const got = bytes.filter(Boolean).length;
    if (!got) { this._missing(id, 'fetch failed'); return; }
    if (got < bytes.length) logOnce(`${id}: ${bytes.length - got} of ${bytes.length} variant files failed to load`);
    r.bytes = bytes;
    r.fetchedBytes = bytes.reduce((s, b) => s + (b?.byteLength || 0), 0);
    r.state = 'fetched';
    if (r.wanted || this._hot(e)) this._decode(id);
  }

  _hot(e) {
    if (HOT_GROUPS.has(e.group) || e.id.startsWith('stg_') || e.clockLocked) return true;
    return e.bus === 'ambience' && e.loop && this.bed.pending?.id === e.id;
  }

  _decodeOne(buf) {
    return new Promise((res, rej) => {
      try {
        const p = this.ctx.decodeAudioData(buf.slice(0), res, rej);
        p?.then?.(res, rej);
      } catch (err) { rej(err); }
    });
  }

  /** Decodes the fetched bytes; never rejects (a failure marks the id missing). */
  async _decode(id) {
    const r = this._rec(id);
    if (r.state !== 'fetched' || !r.bytes) return;
    r.state = 'decoding';
    const bytes = r.bytes; // useScopes may drop r.bytes while this waits
    try {
      const buffers = await Promise.all(bytes.map((b) => (b ? this._decodeOne(b).catch(() => null) : null)));
      if (r.state !== 'decoding') return;
      const ok = buffers.filter(Boolean);
      if (!ok.length) { this._missing(id, 'decode failed'); return; }
      if (ok.length < bytes.filter(Boolean).length) logOnce(`${id}: some variants failed to decode`);
      r.buffers = ok;
      r.decodedBytes = ok.reduce((s, b) => s + b.length * b.numberOfChannels * 4, 0);
      r.lastUsed = this.now;
      r.state = 'decoded';
      this._evict();
    } catch (err) {
      this._missing(id, 'decode: ' + (err?.message || err));
    }
  }

  _pinned(id) {
    const e = MANIFEST.get(id);
    return !!e && ((e.bus === 'ambience' && e.loop) || e.clockLocked);
  }

  _inUse(id) {
    for (const v of this.voices) if (v.id === id) return true;
    for (const l of this.loops.values()) if (l.id === id) return true;
    if (this.bed.current?.id === id) return true;
    for (const t of this.music.tracks) if (t.id === id) return true;
    return false;
  }

  /** Least recently used decoded PCM beyond LRU_CAP_BYTES is released (beds and locked music aside). */
  _evict(cap = LRU_CAP_BYTES) {
    let total = 0;
    const cands = [];
    for (const [id, r] of this.store) {
      if (r.state !== 'decoded' || this._pinned(id)) continue;
      total += r.decodedBytes;
      cands.push([id, r]);
    }
    if (total <= cap) return;
    cands.sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [id, r] of cands) {
      if (total <= cap) break;
      if (this._inUse(id)) continue;
      total -= r.decodedBytes;
      r.buffers = null; r.decodedBytes = 0;
      r.state = r.bytes ? 'fetched' : 'idle';
    }
  }

  // ---------------------------------------------------------------- routing and node pools

  _dest(entry, opts) {
    if (opts?.bus && this.buses[opts.bus]) return opts.bus === 'music' ? this.musicIn : this.buses[opts.bus].input;
    if (!entry) return this.buses.sfx.input;
    if (entry.bus === 'music') return entry.group === 'stinger' || entry.id.startsWith('stg_') ? this.buses.music.gain : this.musicIn;
    if (entry.bus === 'ambience') return entry.loop ? this.bedFilter : this.buses.ambience.input;
    return this.groups[entry.group]?.gain || this.buses[entry.bus]?.input || this.buses.sfx.input;
  }

  _busKey(entry) {
    if (entry.bus === 'ambience') return 'spots';
    return entry.bus in BUS_CAPS ? entry.bus : 'sfx';
  }

  /** A gain node from the pool (or new), its automation cleared. */
  _gain() {
    const g = this.pool.gains.pop() || this.ctx.createGain();
    g.gain.cancelScheduledValues?.(0);
    return g;
  }

  /** A panner from the pool (or new), configured for this entry (§5.2). `allowHrtf` false: equalpower. */
  _panner(entry, d, distance, allowHrtf) {
    const p = this.pool.panners.pop() || this.ctx.createPanner();
    const hrtf = allowHrtf && wantsHrtf(entry, distance, false, this.hrtf, this.hrtfEnabled);
    configurePanner(p, entry, d, hrtf);
    p._hrtf = hrtf;
    if (hrtf) this.hrtf++;
    return p;
  }

  _releasePanner(p) {
    if (!p) return;
    if (p._hrtf) { this.hrtf = Math.max(0, this.hrtf - 1); p._hrtf = false; }
    try { p.disconnect(); } catch { /* fine */ }
    if (this.pool.panners.length < POOL_CAP) this.pool.panners.push(p);
  }

  /** Returns a voice's (or loop's) gain and panner to the pools; the source is single-use. */
  _releaseNodes(v) {
    try { v.src?.disconnect(); } catch { /* fine */ }
    if (v.gain) { try { v.gain.disconnect(); } catch { /* fine */ } if (this.pool.gains.length < POOL_CAP) this.pool.gains.push(v.gain); v.gain = null; }
    if (v.panner) { this._releasePanner(v.panner); v.panner = null; }
  }

  /** A voice record from the pool (or new). */
  _voice() {
    const v = this.pool.voices.pop() || { engine: this };
    v.engine = this;
    return v;
  }

  /** A one-shot source ended (or was found long finished by frame()): release it to the pools. */
  _ended(v) {
    if (v.released) return;
    this.voices.delete(v);
    this._releaseNodes(v);
    if (v.src) v.src._nobuVoice = null;
    v.src = null; v.entry = null; v.entity = null; v.key = null; v.released = true;
    if (this.pool.voices.length < POOL_CAP) this.pool.voices.push(v);
  }

  /** Stops a live voice: a linear fade to exactly 0 over `fade` s, then the source stops. No click. */
  _stopVoice(v, fade = KEY_FADE) {
    if (!this.voices.delete(v)) return;
    const now = this.now;
    if (v.gain) fadeToZero(v.gain.gain, now, fade);
    if (v.src) { try { v.src.stop(now + fade + 0.005); } catch { /* not started or already stopped */ } }
    v.stopped = true;
  }

  /**
   * Same-id repeat gap (AUDIO_SPEC §9 `minGapMs`, default 25 ms; GROUP_DEFAULTS.byId keeps its
   * longer gaps for explosions and tally ticks until the manifest carries them) within 4 m.
   * Records the play when it passes.
   */
  _dedupe(id, e, pos, now) {
    const gap = minGapOf(e, GROUP_DEFAULTS.byId?.[id]?.minInterval);
    let last = this.lastPlay.get(id);
    if (last && now - last.t < gap && (!pos || !last.has || dist(pos, last) < 4)) return false;
    if (!last) { last = { t: 0, has: false, x: 0, y: 0, z: 0 }; this.lastPlay.set(id, last); }
    last.t = now;
    last.has = !!pos;
    if (pos) { last.x = pos.x; last.y = pos.y; last.z = pos.z; }
    return true;
  }

  /** Round-robin from a shuffled bag; never the same variant twice in a row (voices.js). */
  _pickVariant(id, n, want) { return this.variants.pick(id, n, want); }

  _spatial(entry, opts) {
    return this.listener.active && (entry.spatial === true || !!opts?._spot);
  }

  _stopKeyed(key, fade) {
    for (const v of this.voices) if (v.key === key) this._stopVoice(v, fade);
  }

  /**
   * Plays a decoded one-shot. `r` is a resolve() result or a name. Returns true if it started.
   * opts: {volume, pos, entity, variant, key, delay, bus}.
   *
   * Gain  = dB(entry.gainDb) × volume × (p in 'volume' mode: clamp(p, 0, 1.5)) × dB(±gainJitter).
   * Rate  = (p in 'pitch' mode: clamp(p, P_MODES clamp or [0.5, 2.5]); 'volume' mode: 1)
   *         × (1 ± pitchJitter), bounded to [0.25, 4]. Jitter applies in both modes.
   * Distance attenuation comes from the panner, not the gain.
   */
  play(r, p = 1, opts = EMPTY) {
    if (!opts) opts = EMPTY;
    if (typeof r === 'string') r = this._resolve(r, typeof opts.variant === 'string' ? opts.variant : undefined);
    const e = r?.entry;
    if (!e || this.muted) return false;
    const rec = this.store.get(r.id);
    if (rec?.state !== 'decoded' || !rec.buffers?.length) { this.want(r.id); return false; }
    const d = this._defaults(e), now = this.now;
    const pos = this._pos, hasPos = readPos(opts, pos);
    const spatial = hasPos && this._spatial(e, opts);
    const distance = spatial ? dist(pos, this.listener.pos) : 0;
    if (spatial && !opts._spot && distance > cullDistanceOf(e, d)) return false;

    let rate = 1, gain = dB(e.gainDb || 0) * (Number.isFinite(opts.volume) ? Math.max(0, opts.volume) : 1);
    const pv = Number.isFinite(p) ? p : 1;
    if (r.pMode === 'volume') gain *= clamp(pv, 0, 1.5);
    else { const c = r.clamp; rate = clamp(pv, c ? c[0] : 0.5, c ? c[1] : 2.5); }
    if (!(gain > SILENT)) return false;
    const jit = pitchJitterOf(e);
    if (jit) rate *= 1 + rand(-jit, jit);
    rate = clamp(rate, RATE_MIN, RATE_MAX);
    const gj = gainJitterDbOf(e);
    if (gj) gain *= dB(rand(-gj, gj));

    // Caps before the dedupe record, so a dropped sound does not block the next one.
    const prio = e.priority ?? 50, busKey = this._busKey(e);
    const maxI = d.maxInstances ?? e.maxInstances ?? DEFAULT_MAX_INSTANCES;
    const victim = admit(this.voices, now, r.id, e.group, busKey, prio, maxI, this.voiceCap);
    if (!victim) return false;
    if (!this._dedupe(r.id, e, hasPos ? pos : null, now)) return false;
    if (victim !== NO_VICTIM) this._stopVoice(victim, STEAL_FADE);
    if (opts.key != null) this._stopKeyed(opts.key, KEY_FADE);

    const idx = this._pickVariant(r.id, rec.buffers.length, typeof opts.variant === 'number' ? opts.variant : undefined);
    const buf = rec.buffers[idx];
    rec.lastUsed = now;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    setAt(src.playbackRate, rate, now);
    const g = this._gain();
    setAt(g.gain, gain, now);
    src.connect(g);
    let panner = null;
    if (spatial) {
      panner = this._panner(e, d, distance, true);
      placePanner(panner, pos, now, true);
      g.connect(panner);
      panner.connect(this._dest(e, opts));
    } else g.connect(this._dest(e, opts));
    const delay = Math.max(0, +opts.delay || 0);
    const dur = buf.duration / rate;
    const v = this._voice();
    v.id = r.id; v.entry = e; v.busKey = busKey; v.group = e.group; v.priority = prio; v.src = src; v.gain = g; v.panner = panner;
    v.key = opts.key ?? null; v.entity = spatial ? opts.entity || null : null; v.startedAt = now + delay; v.endsAt = now + delay + dur;
    v.stopped = false; v.synth = false; v.released = false;
    src._nobuVoice = v;
    src.onended = onVoiceEnded;
    this.voices.add(v);
    src.start(now + delay);
    this._autoDuck(r.id, e, dur, delay);
    return true;
  }

  /** The engine's own music ducks (AUTO_DUCKS): impacts, stingers and voice lines. */
  _autoDuck(id, e, duration, delay = 0) {
    if (GROUP_DEFAULTS.duckIds.includes(id)) {
      const k = AUTO_DUCKS.impact;
      this.duck('impact', k.db, { attack: k.attack, hold: k.hold + delay, release: k.release });
    }
    if (id.startsWith('stg_')) {
      if (STINGER_FADES_DECK.has(id)) this.music.fadeOut(this.music.current, { fade: 0.3 });
      else { const k = AUTO_DUCKS.stinger; this.duck('stinger', k.db, { attack: k.attack, hold: duration + delay, release: k.release }); }
    }
    if (e.bus === 'voice') {
      const k = AUTO_DUCKS.voice;
      this.duck('voice', voiceDuckDb(), { attack: k.attack, hold: duration + delay, release: k.release });
    }
  }

  /**
   * The synth fallback with engine routing: range cull, voice caps (a synth voice counts for
   * SYNTH_VOICE_LIFE and is stolen by fading its gain), dedupe, distance/pan and {volume} through a
   * per-call gain swapped in for `synth.sfxGain` while the recipe runs, into the entry's group.
   */
  synthVoice(r, opts = EMPTY, volumeAware = false, run) {
    if (!opts) opts = EMPTY;
    const e = r?.entry, now = this.now;
    const d = e ? this._defaults(e) : GROUP_DEFAULTS.default;
    const pos = this._pos, hasPos = readPos(opts, pos);
    const spatial = !!e && hasPos && this._spatial(e, opts);
    const distance = spatial ? dist(pos, this.listener.pos) : 0;
    if (spatial && distance > cullDistanceOf(e, d)) return false;
    let victim = NO_VICTIM;
    const prio = e?.priority ?? 50, busKey = e ? this._busKey(e) : 'sfx';
    if (e) {
      victim = admit(this.voices, now, r.id, e.group, busKey, prio, d.maxInstances ?? e.maxInstances ?? DEFAULT_MAX_INSTANCES, this.voiceCap);
      if (!victim) return false;
    }
    if (!this._dedupe(r.id, e, hasPos ? pos : null, now)) return false;
    if (victim !== NO_VICTIM) this._stopVoice(victim, STEAL_FADE);
    if (opts.key != null) this._stopKeyed(opts.key, KEY_FADE);
    const c = this.ctx, g = c.createGain();
    setAt(g.gain, volumeAware ? 1 : (Number.isFinite(opts.volume) ? Math.max(0, opts.volume) : 1), now);
    let panner = null;
    const dest = this._dest(e, opts);
    if (spatial) {
      panner = this._panner(e, d, distance, false); // synth recipes: equalpower is enough
      placePanner(panner, pos, now, true);
      g.connect(panner); panner.connect(dest);
    } else g.connect(dest);
    const prev = this.synth.sfxGain;
    this.synth.sfxGain = g;
    try { run(); } finally { this.synth.sfxGain = prev; }
    let v = null;
    if (e) {
      v = this._voice();
      v.id = r.id; v.entry = e; v.busKey = busKey; v.group = e.group; v.priority = prio; v.src = null; v.gain = g; v.panner = panner;
      v.key = opts.key ?? null; v.entity = null; v.startedAt = now; v.endsAt = now + SYNTH_VOICE_LIFE;
      v.stopped = false; v.synth = true; v.released = false;
      this.voices.add(v);
    }
    // Recipes end within ~2 s: then the per-call gain is dropped and the panner pooled. (The gain
    // is not pooled: a lingering recipe node could still feed it.)
    setTimeout(() => {
      try { g.disconnect(); } catch { /* fine */ }
      if (v) { this.voices.delete(v); v.gain = null; v.panner = null; v.entry = null; v.released = true; if (this.pool.voices.length < POOL_CAP) this.pool.voices.push(v); }
      this._releasePanner(panner);
    }, 4000);
    if (e) this._autoDuck(r.id, e, 0.3);
    return true;
  }

  // ---------------------------------------------------------------- loops

  /**
   * Keep-alive loop (call each frame). True while a sample loop is playing for this key.
   * Starts within the cull distance (fade-in 0.12 s), stops beyond cull + 4 m or when not
   * refreshed for LOOP_KEEPALIVE of loop clock (fade-out 0.15 s). Allocation-free once running.
   */
  loop(id, opts = EMPTY) {
    if (!opts) opts = EMPTY;
    const r = this._resolve(id);
    const e = r?.entry;
    if (!e || this.muted) return false;
    const key = opts.key ?? opts.entity ?? r.id;
    let L = this.loops.get(key);
    if (!this._decoded(r.id)) { this.want(r.id); return false; }
    const d = this._defaults(e), pos = this._pos, hasPos = readPos(opts, pos);
    const spatial = hasPos && this._spatial(e, opts);
    const distance = spatial ? dist(pos, this.listener.pos) : 0;
    if (spatial) {
      const cull = cullDistanceOf(e, d);
      if (!L && distance > cull) return false;
      if (L && distance > cull + LOOP_HYSTERESIS) { this._stopLoop(L, LOOP_FADE_OUT); return false; }
    }
    if (L && L.id !== r.id) { this._stopLoop(L, 0.1); L = null; }
    if (!L) {
      const maxI = e.maxInstances ?? DEFAULT_MAX_INSTANCES;
      let n = 0, far = null, farAll = null;
      for (const l of this.loops.values()) {
        if (!farAll || l.dist > farAll.dist) farAll = l;
        if (l.id !== r.id) continue;
        n++;
        if (!far || l.dist > far.dist) far = l;
      }
      if (n >= maxI && far) {
        if (far.dist <= distance) return false;
        if (farAll === far) farAll = null;
        this._stopLoop(far, LOOP_FADE_OUT);
      }
      if (this.loops.size >= LOOP_CAP) {
        if (!farAll) for (const l of this.loops.values()) if (!farAll || l.dist > farAll.dist) farAll = l;
        if (!farAll || farAll.dist <= distance) return false;
        this._stopLoop(farAll, LOOP_FADE_OUT);
      }
      L = this._startLoop(r, key, spatial, distance, d, opts);
      if (!L) return false;
    }
    L.seen = this.loopClock;
    L.dist = distance;
    L.entity = opts.entity || null;
    const level = dB(e.gainDb || 0) * (Number.isFinite(opts.volume) ? Math.max(0, opts.volume) : 1);
    if (Math.abs(level - L.level) > 1e-3) { L.level = level; if (!this.paused) glide(L.gain.gain, level, this.now, 0.05); }
    const rate = Number.isFinite(opts.rate) && opts.rate > 0 ? opts.rate : 1;
    if (rate !== L.rate) { L.rate = rate; setAt(L.src.playbackRate, rate, this.now); }
    if (spatial && L.panner) placePanner(L.panner, pos, this.now, false);
    return true;
  }

  _startLoop(r, key, spatial, distance, d, opts) {
    const e = r.entry, rec = this.store.get(r.id);
    // `variant`: a number picks that variant (mod n); otherwise round-robin without a repeat.
    const buf = rec.buffers[this._pickVariant(r.id, rec.buffers.length, typeof opts.variant === 'number' ? opts.variant : undefined)];
    if (!buf) return null;
    rec.lastUsed = this.now;
    const now = this.now;
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const g = this._gain();
    const level = dB(e.gainDb || 0) * (Number.isFinite(opts.volume) ? Math.max(0, opts.volume) : 1);
    setAt(g.gain, 0, now);
    if (!this.paused) g.gain.linearRampToValueAtTime ? g.gain.linearRampToValueAtTime(level, now + LOOP_FADE_IN) : (g.gain.value = level);
    src.connect(g);
    let panner = null;
    if (spatial) {
      panner = this._panner(e, d, distance, false); // loops: equalpower (§5.2)
      placePanner(panner, this._pos, now, true);
      g.connect(panner); panner.connect(this._dest(e, opts));
    } else g.connect(this._dest(e, opts));
    src.start(now, Math.random() * buf.duration);
    const L = { id: r.id, key, src, gain: g, panner, level, rate: 1, seen: this.loopClock, dist: distance, entity: null };
    this.loops.set(key, L);
    return L;
  }

  _stopLoop(L, fade = LOOP_FADE_OUT) {
    if (this.loops.get(L.key) !== L) return;
    this.loops.delete(L.key);
    const now = this.now;
    fadeToZero(L.gain.gain, now, fade);
    try { L.src.stop(now + fade + 0.01); } catch { /* fine */ }
    L.src.onended = () => this._releaseNodes(L);
  }

  stopLoop(key, fade = 0.2) {
    const L = this.loops.get(key);
    if (L) this._stopLoop(L, fade);
  }

  stopLoops(filter) {
    for (const L of this.loops.values()) if (!filter || filter(L.id)) this._stopLoop(L, LOOP_FADE_OUT);
  }

  // ---------------------------------------------------------------- ducks

  /**
   * A keyed duck request; the bus takes the minimum dB and the lowest cutoff of its keys. db 0 (and
   * no low-pass) releases. A held request (`hold` > 0) expires `attack + hold` from now. Repeating
   * a held key that is still active merges the two: the deeper dB and the later expiry win
   * (overlapping voice lines, back-to-back impacts), never a shallower overwrite. An unheld request
   * (the director's own modifiers) replaces its key. The ui bus is never ducked
   * (manifest `buses.ui.ducked: false`).
   */
  duck(key, db, { attack = 0.03, hold = 0, release = 0.3, lowpassHz = null, bus = 'music' } = {}) {
    if (!this.buses[bus] || (bus === 'ui' && BUSES?.ui?.ducked === false)) return;
    const prev = this.ducks.get(key);
    if (db === 0 && !lowpassHz) {
      if (!prev) return;
      this.ducks.delete(key);
      this._recompute(prev.bus, release);
      if (prev.bus !== bus) this._recompute(bus, release);
      return;
    }
    const now = this.now, prevBus = prev?.bus;
    let expires = hold > 0 ? now + attack + hold : null;
    if (expires !== null && prev && prev.expires !== null && prev.bus === bus && prev.expires > now) {
      expires = Math.max(expires, prev.expires);
      db = Math.min(db, prev.db);
      if (prev.lowpassHz) lowpassHz = lowpassHz ? Math.min(lowpassHz, prev.lowpassHz) : prev.lowpassHz;
    }
    const d = prev || { key };
    d.db = db; d.lowpassHz = lowpassHz; d.bus = bus; d.release = release; d.expires = expires;
    if (!prev) this.ducks.set(key, d);
    if (prev && prevBus !== bus) this._recompute(prevBus, release);
    this._recompute(bus, attack);
  }

  _recompute(bus, time) {
    let db = 0, cut = 20000;
    for (const d of this.ducks.values()) {
      if (d.bus !== bus) continue;
      db = Math.min(db, d.db);
      if (d.lowpassHz) cut = Math.min(cut, d.lowpassHz);
    }
    const tc = Math.max(0.003, time / 3);
    glide(this.buses[bus].duck.gain, dB(db), this.now, tc);
    if (bus === 'music' || bus === 'ambience') { this.duckCut[bus] = cut; if (bus === 'music') this._applyMusicFilter(time); else this._applyBedFilter(time); }
  }

  _applyMusicFilter(time = 0.3) {
    glide(this.musicLow.frequency, Math.min(this.toneLowpass, this.duckCut.music), this.now, Math.max(0.003, time / 3));
  }

  _applyBedFilter(time = 0.3) {
    glide(this.bedFilter.frequency, Math.min(this.bed.lowpassHz, this.duckCut.ambience), this.now, Math.max(0.003, time / 3));
  }

  /**
   * The final-blow near-silence (HUSH, AUDIO_SPEC §9): music and ambience −30 dB and every sfx /
   * voice group except Nobu's own and the `keep` groups −12 dB, for `ms` (default 220) after a
   * 10 ms attack, then a 300 ms release. Music and ambience go through keyed ducks (`hush`,
   * `hush_ambience`), so a deeper duck still wins. The ui bus is never touched.
   */
  hush(ms = HUSH.holdMs, {
    keep = ['boss', 'boss_voice'], musicDb = HUSH.musicDb, ambienceDb = HUSH.ambienceDb, sfxDb = HUSH.sfxDb,
    attack = HUSH.attack, release = HUSH.release,
  } = {}) {
    const hold = Math.max(0, Number.isFinite(ms) ? ms : HUSH.holdMs) / 1000;
    const now = this.now, back = now + attack + hold, keepSet = new Set(keep || []);
    for (const [name, g] of Object.entries(this.groups)) {
      if (keepSet.has(name) || HUSH_SPARED.has(name)) continue;
      const param = g.gain.gain;
      param.cancelScheduledValues?.(now);
      if (param.setTargetAtTime) {
        param.setTargetAtTime(dB(sfxDb), now, attack / 3);
        param.setTargetAtTime(1, back, release / 3);
      } else param.value = dB(sfxDb);
    }
    const opts = { attack, hold, release };
    if (!keepSet.has('music')) this.duck('hush', musicDb, opts);
    if (!keepSet.has('ambience')) this.duck('hush_ambience', ambienceDb, { ...opts, bus: 'ambience' });
  }

  // ---------------------------------------------------------------- ambience

  /** Crossfades the ambience bed (null fades it out). Retried each frame until the bed is decoded. */
  setBed(id, { fade = 1.5, gainDb = 0, lowpassHz = null } = {}) {
    const now = this.now, cur = this.bed.current;
    this.bed.lowpassHz = lowpassHz || 20000;
    this._applyBedFilter(fade);
    if (!id) {
      this.bed.pending = null;
      if (cur) { this._fadeBed(cur, fade); this.bed.current = null; }
      return;
    }
    if (cur?.id === id) { glide(cur.gain.gain, dB(gainDb), now, Math.max(0.01, fade / 3)); cur.gainDb = gainDb; this.bed.pending = null; return; }
    if (!this.has(id)) { this.bed.pending = null; if (cur) { this._fadeBed(cur, fade); this.bed.current = null; } return; }
    const r = this._rec(id);
    if (r.state !== 'decoded') { this.bed.pending = { id, fade, gainDb, lowpassHz }; this.want(id); return; }
    this.bed.pending = null;
    const buf = this._buffer(id, Math.floor(Math.random() * r.buffers.length));
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const g = this.ctx.createGain();
    setAt(g.gain, 0, now);
    if (g.gain.linearRampToValueAtTime) g.gain.linearRampToValueAtTime(dB(gainDb), now + Math.max(0.01, fade)); else g.gain.value = dB(gainDb);
    src.connect(g); g.connect(this.bedFilter);
    src.start(now, Math.random() * buf.duration);
    if (cur) this._fadeBed(cur, fade);
    this.bed.current = { id, src, gain: g, gainDb };
  }

  _fadeBed(slot, fade) {
    const now = this.now;
    glide(slot.gain.gain, 0, now, Math.max(0.01, fade / 3));
    try { slot.src.stop(now + fade * 1.5 + 0.1); } catch { /* fine */ }
    slot.src.onended = () => { try { slot.gain.disconnect(); } catch { /* fine */ } };
  }

  /** A one-shot at a random point minDist..maxDist from the listener (2D outside play). */
  spot(id, { minDist = 10, maxDist = 30 } = {}) {
    const r = this._resolve(id);
    if (!r?.entry) return false;
    if (!this._decoded(r.id)) { this.want(r.id); return false; }
    let pos;
    if (this.listener.active) {
      const a = Math.random() * Math.PI * 2, dd = rand(minDist, maxDist), L = this.listener.pos;
      pos = { x: L.x + Math.cos(a) * dd, y: L.y + rand(-1, 4), z: L.z + Math.sin(a) * dd };
    }
    return this.play(r, 1, { pos, _spot: true });
  }

  // ---------------------------------------------------------------- listener, volumes, frame

  /** Places the listener (exposed for tests). forward defaults to −Z and up to +Y. */
  setListener(pos, forward, up) {
    const P = this._lp, F = this._lf, U = this._lu;
    if (!readVec(pos, P)) return;
    if (!readVec(forward, F)) { F.x = 0; F.y = 0; F.z = -1; }
    if (!readVec(up, U)) { U.x = 0; U.y = 1; U.z = 0; }
    this._setListener(P, F, U);
  }

  /** Copies into the listener state and moves the AudioListener when anything changed. */
  _setListener(P, F, U) {
    const L = this.listener;
    const same = L.active && near(L.pos, P) && near(L.fwd, F) && near(L.up, U);
    L.pos.x = P.x; L.pos.y = P.y; L.pos.z = P.z;
    L.fwd.x = F.x; L.fwd.y = F.y; L.fwd.z = F.z;
    L.up.x = U.x; L.up.y = U.y; L.up.z = U.z;
    L.active = true;
    if (!same) placeListener(this.ctx.listener, L.pos, L.fwd, L.up, this.now);
  }

  /** Listener at Nobu (+1 m), oriented like the camera; the yard camera in the kennel; else 2D. */
  _placeListener(game) {
    const st = game?.state, P = this._lp, F = this._lf, U = this._lu;
    if ((st === 'play' || st === 'pause') && game.session?.stage && readVec(game.player?.pos, P)) {
      P.y += 1;
      if (!cameraAxes(game.camera?.cam, this._cp, F, U)) { F.x = 0; F.y = 0; F.z = -1; U.x = 0; U.y = 1; U.z = 0; }
      this._setListener(P, F, U);
      return;
    }
    if (st === 'kennel' && cameraAxes(game.kennel?.yard?.camera, P, F, U)) { this._setListener(P, F, U); return; }
    this.listener.active = false;
  }

  setVolumes(music, sfx, ambience) {
    const now = this.now, tc = 0.03;
    glide(this.buses.music.gain.gain, music, now, tc);
    glide(this.buses.sfx.gain.gain, sfx, now, tc);
    glide(this.buses.ui.gain.gain, sfx, now, tc);
    glide(this.buses.voice.gain.gain, sfx, now, tc);
    glide(this.buses.ambience.gain.gain, ambience, now, tc);
  }

  /**
   * Routes the master (mute) gain into `node` instead of ctx.destination: audio.js's output stage
   * (master slider and hidden-tab fade). The limiter stays the only way out of the mixer.
   */
  setOutput(node) {
    if (!node?.connect || node === this._output) return;
    const m = this.masterGain;
    try { m.disconnect(); } catch { /* not connected */ }
    m.connect(node);
    this._output = node;
  }

  setMuted(muted) {
    this.muted = !!muted;
    glide(this.masterGain.gain, muted ? 0 : 1, this.now, 0.03);
  }

  setHidden(hidden) { this.music.setHidden(hidden); }

  /**
   * One engine frame (audio.attach's rAF): context, listener, loop clock and culling, moving
   * emitters, finished voices, ducks, deck. Allocation-free.
   */
  frame(dt, game = this.game) {
    const now = this.now;
    this.context.bossKey = game?.session?.def?.bossKey ?? null;
    this._placeListener(game);
    const paused = !!game && (game.state === 'pause' || !!game.held);
    const step = this._lastFrame === null ? 0 : Math.max(0, now - this._lastFrame);
    this._lastFrame = now;
    if (!paused) this.loopClock += step;
    if (paused !== this.paused) {
      this.paused = paused;
      for (const L of this.loops.values()) glide(L.gain.gain, paused ? 0 : L.level, now, paused ? 0.05 : 0.1);
    }
    const fp = this._fpos;
    for (const L of this.loops.values()) {
      if (this.loopClock - L.seen > LOOP_KEEPALIVE) { this._stopLoop(L, LOOP_FADE_OUT); continue; }
      if (L.entity && L.panner && readVec(L.entity.pos, fp)) placePanner(L.panner, fp, now, false);
    }
    for (const v of this.voices) {
      if (v.synth) { if (now >= v.endsAt) this.voices.delete(v); continue; }
      if (now > v.endsAt + 1) { this._ended(v); continue; } // its onended never came: release it anyway
      if (v.entity && v.panner && readVec(v.entity.pos, fp)) placePanner(v.panner, fp, now, false);
    }
    for (const d of this.ducks.values()) if (d.expires !== null && now >= d.expires) { this.ducks.delete(d.key); this._recompute(d.bus, d.release); }
    const bp = this.bed.pending;
    if (bp) {
      if (!this.has(bp.id)) this.bed.pending = null;
      else if (this._decoded(bp.id)) this.setBed(bp.id, bp);
    }
    this.music.frame(now);
  }

  stats() {
    const voices = { sfx: 0, ui: 0, voice: 0, loops: this.loops.size, spots: 0, music: 0 };
    for (const v of this.voices) voices[v.busKey] = (voices[v.busKey] || 0) + 1;
    let decodedBytes = 0, fetchedBytes = 0;
    for (const r of this.store.values()) { decodedBytes += r.decodedBytes || 0; fetchedBytes += r.fetchedBytes || 0; }
    const cur = this.music.current;
    return { voices, decodedBytes, fetchedBytes, scopes: [...this.scopes], deck: cur ? { id: cur.id, state: cur.state } : null, hrtf: this.hrtf };
  }
}

const near = (a, b) => Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4 && Math.abs(a.z - b.z) < 1e-4;

/**
 * Wraps public methods so nothing throws out of the engine: an exception (a Web Audio call on a
 * closed context, a bad argument) is logged once per method and the fallback value is returned.
 * Wrapped once at module load: no closure per call, and up to four arguments without a rest array.
 */
function guard(proto, label, methods) {
  for (const [name, fallback] of Object.entries(methods)) {
    const fn = proto[name];
    proto[name] = function guarded(a, b, c, d) {
      try { return fn.call(this, a, b, c, d); } catch (err) {
        logOnce(`${label}.${name} failed: ${err?.message || err}`);
        return typeof fallback === 'function' ? fallback() : fallback;
      }
    };
  }
}

const emptyStats = () => ({ voices: { sfx: 0, ui: 0, voice: 0, loops: 0, spots: 0, music: 0 }, decodedBytes: 0, fetchedBytes: 0, scopes: [], deck: null, hrtf: 0 });
guard(SampleEngine.prototype, 'engine', {
  attach: undefined, has: false, ready: false, want: undefined, useScopes: () => Promise.resolve(),
  play: false, synthVoice: false, loop: false, stopLoop: undefined, stopLoops: undefined,
  duck: undefined, hush: undefined, setBed: undefined, spot: false,
  setListener: undefined, setOutput: undefined, setVolumes: undefined, setMuted: undefined, setHidden: undefined, frame: undefined, stats: emptyStats,
});
guard(MusicDeck.prototype, 'deck', {
  ready: false, prefetch: undefined, start: null, posAt: 0, fadeOut: undefined, crossfade: null,
  setRate: undefined, setTone: undefined, tapeStop: undefined, synthFade: undefined, setHidden: undefined, frame: undefined,
});
