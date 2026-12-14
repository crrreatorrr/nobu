// SampleEngine: the sample layer under `audio` (docs/audio/SOUND_ARCHITECTURE.md §3–5, §9, §13.1).
// Bus graph and limiter, scope loader (fetch, lazy decode, LRU), voice manager, variation,
// spatial voices and listener, keyed loops, ducking and hush, ambience beds and spots, and the
// MusicDeck. It is created only inside audio.unlock() with a live AudioContext; importing this
// module does nothing. Nothing here is ever awaited by gameplay, and missing files are normal:
// they simply leave the synth fallback in charge.
import { BUSES, GROUP_DEFAULTS, MANIFEST, defaultsFor, entriesInScopes, pickExt, resolve, scopesOf, urlsFor } from './manifest.js';

const dB = (db) => (db <= -80 ? 0 : Math.pow(10, db / 20));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rand = (a, b) => a + Math.random() * (b - a);
const MiB = 1024 * 1024;

/** Voice caps per bus key (§4.3). `spots` are ambience one-shots, `music` the stingers. */
export const BUS_CAPS = Object.freeze({ sfx: 28, ui: 8, voice: 4, spots: 4, music: 4 });
export const LOOP_CAP = 16;
export const HRTF_CAP = 6;
export const POOL_CAP = 48;
export const LRU_CAP_BYTES = 40 * MiB;
export const FETCH_CONCURRENCY = 6;
/** A loop that was not kept alive for this long (loop clock, frozen while paused) is culled. */
export const LOOP_KEEPALIVE = 0.25;
const HOT_GROUPS = new Set(['ui', 'player', 'player_steps', 'pickup']);
const COMBAT_GROUPS = new Set(['enemy', 'prop', 'dogs', 'pickup']);
const STINGER_FADES_DECK = new Set(['stg_level_complete', 'stg_game_over']);

function vec(v) {
  if (!v) return null;
  const x = +v.x, y = +v.y, z = +v.z;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) ? { x, y, z } : null;
}
/** Files exist for this entry: kept files, or generated ones with their generation record. */
export const generated = (e) => e.status === 'existing' || (e.status === 'new' && !!e.source?.generation_id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const posOf = (opts) => vec(opts?.entity?.pos) || vec(opts?.pos);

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
    return !!el && el.readyState >= 3;
  }

  prefetch(id) {
    const e = MANIFEST.get(id);
    if (!e || !this.x.has(id)) return;
    if (MusicDeck.decoded(e)) { this.x.want(id); return; }
    const el = this._element(id);
    if (el && el.preload !== 'auto') { el.preload = 'auto'; try { el.load?.(); } catch { /* retried on start */ } }
  }

  _element(id) {
    let el = this.elements.get(id);
    if (el) return el;
    const url = urlsFor(MANIFEST.get(id), this.x.ext)[0];
    if (!url || typeof Audio !== 'function') return null;
    el = new Audio();
    el.preload = 'none';
    el.loop = true;
    el.preservesPitch = false; el.mozPreservesPitch = false; el.webkitPreservesPitch = false;
    el.src = url;
    el.addEventListener?.('error', () => { this.x._missing(id); });
    this.elements.set(id, el);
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

  /** Song position (seconds from bar 1, not wrapped) of a track at context time t. */
  posAt(track, t = this.now) { return track.anchorPos + (t - track.anchorTime) * track.rate; }

  _begin(track) {
    if (track.state !== 'pending') return;
    const x = this.x, now = this.now, e = track.entry;
    const at = Math.max(track.startAt, now);
    if (MusicDeck.decoded(e)) {
      const buf = x._buffer(track.id);
      if (!buf) { x.want(track.id); return; } // frame() retries; a late start keeps the song position
      const src = x.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = !!e.loop;
      const loopLen = track.meta.loopSeconds && track.meta.loopSeconds <= buf.duration + 1e-3 ? track.meta.loopSeconds : buf.duration;
      if (e.loop) { src.loopStart = 0; src.loopEnd = loopLen; }
      setAt(src.playbackRate, track.rate, now);
      src.connect(track.gain);
      const pos = this.posAt(track, at);
      const offset = e.loop ? ((pos % loopLen) + loopLen) % loopLen : Math.max(0, pos);
      src.start(at, offset);
      track.src = src;
    } else {
      const el = this._element(track.id);
      if (!el) { track.state = 'stopped'; this.tracks.delete(track); return; }
      el.preload = 'auto';
      if (!el._nobuNode) el._nobuNode = x.ctx.createMediaElementSource(el);
      el._nobuNode.connect(track.gain);
      track.el = el; track.node = el._nobuNode;
      try { el.playbackRate = track.rate; } catch { /* rate unsupported */ }
      try { el.currentTime = Math.max(0, this.posAt(track, at)) % (track.meta.loopSeconds || Infinity); } catch { /* before metadata */ }
      const go = () => {
        if (track.state !== 'playing' || this.hidden) return;
        el.play?.()?.catch?.(() => {});
      };
      el.addEventListener?.('playing', () => {
        // The element clock is not sample-locked to the context: re-anchor on the real start.
        track.anchorTime = this.now; track.anchorPos = el.currentTime || 0;
      }, { once: true });
      const delay = at - now;
      if (delay > 0.01) setTimeout(go, delay * 1000); else Promise.resolve().then(go);
    }
    track.state = 'playing';
    const g = track.gain.gain, level = dB(track.gainDb);
    setAt(g, 0, at);
    if (g.linearRampToValueAtTime) g.linearRampToValueAtTime(level, at + Math.max(0.005, track.fadeIn)); else g.value = level;
  }

  fadeOut(track = this.current, { at = this.now, fade = 0.3 } = {}) {
    if (!track || track.state === 'stopped') return;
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

  _end(track) {
    if (track.state === 'stopped') return;
    track.state = 'stopped';
    this.tracks.delete(track);
    try { track.src?.disconnect(); } catch { /* fine */ }
    if (track.el) {
      try { track.el.pause(); } catch { /* fine */ }
      try { track.node?.disconnect(); } catch { /* fine */ }
    }
    try { track.gain.disconnect(); } catch { /* fine */ }
  }

  /** Equal-power crossfade from the current track to `id`. */
  crossfade(id, { at = this.now, dur = 1.5, offset = 0 } = {}) {
    const old = this.current;
    const track = this.start(id, { at, offset, fadeIn: 0.005 });
    if (!track) return null;
    const n = 32, inC = new Float32Array(n), outC = new Float32Array(n);
    const level = dB(track.gainDb), oldLevel = old ? (old.gain.gain.value || dB(old.gainDb)) : 0;
    for (let i = 0; i < n; i++) {
      const k = (i / (n - 1)) * Math.PI / 2;
      inC[i] = Math.sin(k) * level; outC[i] = Math.cos(k) * oldLevel;
    }
    const d = Math.max(0.01, dur);
    const g = track.gain.gain;
    if (g.setValueCurveAtTime) { g.cancelScheduledValues?.(at); g.setValueCurveAtTime(inC, at, d); }
    if (old && old.state !== 'stopped') {
      const og = old.gain.gain;
      if (og.setValueCurveAtTime) { og.cancelScheduledValues?.(at); og.setValueCurveAtTime(outC, at, d); }
      old.state = old.state === 'pending' ? 'pending' : 'stopping';
      if (old.state === 'pending') this._end(old);
      else {
        try { old.src?.stop(at + d + 0.05); } catch { /* fine */ }
        setTimeout(() => this._end(old), Math.max(0, (at + d - this.now) * 1000) + 100);
      }
    }
    this.current = track;
    return track;
  }

  /** The next bar or beat line of `track` after `after`, in context time; null without a bpm. */
  nextBoundary(track = this.current, unit = 'bar', after = this.now) {
    const bpm = track?.meta?.bpm;
    if (!bpm || !(track.rate > 0)) return null;
    const len = (60 / bpm) * (unit === 'bar' ? track.meta.beatsPerBar : 1);
    const pos = this.posAt(track, after);
    const n = Math.ceil(pos / len - 1e-9);
    return after + (n * len - pos) / track.rate;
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
      if (hidden) { try { t.el.pause(); } catch { /* fine */ } } else if (t.state === 'playing') t.el.play?.()?.catch?.(() => {});
    }
  }

  frame() {
    for (const t of this.tracks) if (t.state === 'pending') this._begin(t);
  }
}

export class SampleEngine {
  /**
   * @param ctx a live AudioContext (or a test fake)
   * @param synth the AudioEngine: its master, musicGain and sfxGain are (re)created here
   * @param options.fetch injectable fetch; options.ext 'ogg' | 'm4a'
   */
  constructor(ctx, synth, { fetch: fetchFn, ext } = {}) {
    this.ctx = ctx;
    this.synth = synth;
    this.fetchFn = fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.ext = ext || pickExt();
    this.context = { bossKey: null };
    this.muted = false;
    this.paused = false;

    const c = ctx;
    this.masterGain = c.createGain();
    this.masterGain.connect(c.destination);
    const lim = c.createDynamicsCompressor();
    setAt(lim.threshold, -6, 0); setAt(lim.ratio, 8, 0); setAt(lim.knee, 3, 0); setAt(lim.attack, 0.003, 0); setAt(lim.release, 0.25, 0);
    lim.connect(this.masterGain);
    this.limiter = lim;
    synth.master = lim;

    // Buses: input (the duck) → gain (the slider) → limiter.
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
    this.lastPlay = new Map();
    this.lastVariant = new Map();
    this.bags = new Map();
    this.ducks = new Map();
    this.listener = { active: false, pos: { x: 0, y: 0, z: 0 } };
    this.store = new Map(); // id → {state, bytes[], buffers[], decodedBytes, fetchedBytes, lastUsed, wanted}
    this.scopes = [];
    this._queue = [];
    this._inflight = 0;
    this._waiters = [];
    this.pool = { gains: [], panners: [] };
    this.hrtf = 0;
    this.music = new MusicDeck(this);
  }

  get now() { return this.ctx.currentTime; }

  attach(game) { this.game = game; }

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
    if (!e || !generated(e) || !urlsFor(e, this.ext).length) return false;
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

  _missing(id) { const r = this._rec(id); r.state = 'missing'; r.bytes = null; r.buffers = null; }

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
      this._fetch(id).finally(() => {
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
    const urls = urlsFor(e, this.ext);
    if (!this.fetchFn || !urls.length) { this._missing(id); return; }
    const bytes = await Promise.all(urls.map(async (u) => {
      try {
        const res = await this.fetchFn(u);
        if (!res?.ok) return null;
        return await res.arrayBuffer();
      } catch { return null; }
    }));
    if (r.state !== 'fetching') return; // dropped meanwhile
    if (!bytes.some(Boolean)) { this._missing(id); return; }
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

  async _decode(id) {
    const r = this._rec(id);
    if (r.state !== 'fetched' || !r.bytes) return;
    r.state = 'decoding';
    const buffers = await Promise.all(r.bytes.map((b) => (b ? this._decodeOne(b).catch(() => null) : null)));
    if (r.state !== 'decoding') return;
    const ok = buffers.filter(Boolean);
    if (!ok.length) { this._missing(id); return; }
    r.buffers = ok;
    r.decodedBytes = ok.reduce((s, b) => s + b.length * b.numberOfChannels * 4, 0);
    r.lastUsed = this.now;
    r.state = 'decoded';
    this._evict();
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

  // ---------------------------------------------------------------- routing and voices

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

  _gain() {
    const g = this.pool.gains.pop() || this.ctx.createGain();
    g.gain.cancelScheduledValues?.(0);
    return g;
  }

  _panner(entry, d, distance, loop) {
    const p = this.pool.panners.pop() || this.ctx.createPanner();
    let hrtf = false;
    if (entry.group === 'boss' || entry.group === 'boss_voice') hrtf = true;
    else if (!loop && distance <= 8 && COMBAT_GROUPS.has(entry.group) && this.hrtf < HRTF_CAP) hrtf = true;
    p.panningModel = hrtf ? 'HRTF' : 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = d.ref;
    p.rolloffFactor = d.rolloff;
    p.maxDistance = 60;
    p._hrtf = hrtf;
    if (hrtf) this.hrtf++;
    return p;
  }

  _placePanner(p, pos) {
    if (!p || !pos) return;
    if (p.positionX) {
      const t = this.now;
      glide(p.positionX, pos.x, t, 0.02); glide(p.positionY, pos.y, t, 0.02); glide(p.positionZ, pos.z, t, 0.02);
    } else p.setPosition?.(pos.x, pos.y, pos.z);
  }

  _releaseNodes(v) {
    try { v.src?.disconnect(); } catch { /* fine */ }
    if (v.gain) { try { v.gain.disconnect(); } catch { /* fine */ } if (this.pool.gains.length < POOL_CAP) this.pool.gains.push(v.gain); v.gain = null; }
    if (v.panner) {
      if (v.panner._hrtf) this.hrtf = Math.max(0, this.hrtf - 1);
      try { v.panner.disconnect(); } catch { /* fine */ }
      if (this.pool.panners.length < POOL_CAP) this.pool.panners.push(v.panner);
      v.panner = null;
    }
  }

  _stopVoice(v, fade = 0.04) {
    if (!this.voices.delete(v)) return;
    const now = this.now;
    if (v.gain) glide(v.gain.gain, 0, now, fade / 3);
    try { v.src.stop(now + fade + 0.02); } catch { /* not started or already stopped */ }
    v.stopped = true;
  }

  /** Same-id dedupe within minInterval and 4 m (§4.3). Records the play when it passes. */
  _dedupe(id, d, pos) {
    const now = this.now, last = this.lastPlay.get(id);
    if (last && now - last.t < d.minInterval && (!pos || !last.pos || dist(pos, last.pos) < 4)) return false;
    this.lastPlay.set(id, { t: now, pos });
    return true;
  }

  /** Round-robin from a shuffled bag; never the same variant twice in a row. */
  _pickVariant(id, n, want) {
    if (n <= 1) { this.lastVariant.set(id, 0); return 0; }
    const last = this.lastVariant.get(id);
    let i;
    if (Number.isFinite(want)) {
      i = ((Math.floor(want) % n) + n) % n;
      if (i === last) i = (i + 1) % n;
    } else {
      let bag = this.bags.get(id);
      if (!bag || !bag.length) {
        bag = [...Array(n).keys()];
        for (let k = n - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [bag[k], bag[j]] = [bag[j], bag[k]]; }
        if (bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
        this.bags.set(id, bag);
      }
      i = bag.pop();
      if (i === last) { bag.unshift(i); i = bag.pop() ?? (i + 1) % n; }
    }
    this.lastVariant.set(id, i);
    return i;
  }

  _spatial(entry, pos, opts) {
    return !!pos && this.listener.active && (entry.spatial === true || !!opts?._spot);
  }

  /**
   * Plays a decoded one-shot. `r` is a resolve() result or a name. Returns true if it started.
   * opts: {volume, pos, entity, variant, key, delay, bus}.
   */
  play(r, p = 1, opts = {}) {
    if (typeof r === 'string') r = resolve(r, { bossKey: this.context.bossKey, variant: typeof opts.variant === 'string' ? opts.variant : undefined });
    const e = r?.entry;
    if (!e || this.muted) return false;
    const rec = this.store.get(r.id);
    if (rec?.state !== 'decoded') { this.want(r.id); return false; }
    const d = defaultsFor(e), now = this.now;
    const pos = posOf(opts);
    const spatial = this._spatial(e, pos, opts);
    const distance = spatial ? dist(pos, this.listener.pos) : 0;
    if (spatial && !opts._spot && distance > d.range) return false;
    // Caps before the dedupe record, so a dropped sound does not block the next one.
    const prio = e.priority ?? 50;
    const busKey = this._busKey(e);
    const onBus = [...this.voices].filter((v) => v.busKey === busKey);
    const cap = BUS_CAPS[busKey] ?? 28;
    let busVictim = null;
    if (onBus.length >= cap) {
      busVictim = onBus.reduce((a, b) => (b.priority < a.priority || (b.priority === a.priority && b.startedAt < a.startedAt) ? b : a));
      if (busVictim.priority > prio) return false;
    }
    if (!this._dedupe(r.id, d, pos)) return false;
    const maxI = d.maxInstances ?? e.maxInstances ?? 4;
    const same = [...this.voices].filter((v) => v.id === r.id);
    if (same.length >= maxI) this._stopVoice(same.reduce((a, b) => (b.startedAt < a.startedAt ? b : a)));
    if (busVictim && this.voices.has(busVictim)) this._stopVoice(busVictim);
    if (opts.key != null) for (const v of this.voices) if (v.key === opts.key) this._stopVoice(v);

    const idx = this._pickVariant(r.id, rec.buffers.length, typeof opts.variant === 'number' ? opts.variant : undefined);
    const buf = rec.buffers[idx];
    rec.lastUsed = now;
    let rate = 1, gain = dB(e.gainDb || 0) * (Number.isFinite(opts.volume) ? Math.max(0, opts.volume) : 1);
    const pv = Number.isFinite(p) ? p : 1;
    if (r.pMode === 'volume') gain *= clamp(pv, 0, 1.5);
    else { const [lo, hi] = r.clamp || [0.5, 2.5]; rate = clamp(pv, lo, hi); }
    const jit = e.pitchJitter ?? 0.03;
    if (jit) rate *= 1 + rand(-jit, jit);
    if (e.bus !== 'ui' && e.bus !== 'music' && e.group !== 'ui') gain *= dB(rand(-1.5, 1.5));

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    setAt(src.playbackRate, rate, now);
    const g = this._gain();
    setAt(g.gain, gain, now);
    src.connect(g);
    let panner = null;
    if (spatial) {
      panner = this._panner(e, d, distance, false);
      this._placePanner(panner, pos);
      g.connect(panner);
      panner.connect(this._dest(e, opts));
    } else g.connect(this._dest(e, opts));
    const delay = Math.max(0, +opts.delay || 0);
    const v = { id: r.id, entry: e, busKey, priority: prio, src, gain: g, panner, key: opts.key ?? null, entity: spatial ? opts.entity || null : null,
      startedAt: now + delay, endsAt: now + delay + buf.duration / rate, stopped: false };
    src.onended = () => { this.voices.delete(v); this._releaseNodes(v); };
    this.voices.add(v);
    src.start(now + delay);
    this._autoDuck(r.id, e, buf.duration / rate);
    return true;
  }

  _autoDuck(id, e, duration) {
    if (GROUP_DEFAULTS.duckIds.includes(id)) this.duck('impact', -4, { attack: 0.03, hold: 0.25, release: 0.3 });
    if (id.startsWith('stg_')) {
      if (STINGER_FADES_DECK.has(id)) this.music.fadeOut(this.music.current, { fade: 0.3 });
      else this.duck('stinger', -8, { attack: 0.05, hold: duration, release: 0.5 });
    }
    if (e.bus === 'voice') this.duck('voice', BUSES?.voice?.ducksMusicDb ?? -6, { attack: 0.03, hold: duration, release: 0.3 });
  }

  /**
   * The synth fallback with engine routing: range cull, dedupe, distance/pan and {volume} through a
   * per-call gain swapped in for `synth.sfxGain` while the recipe runs, into the entry's group.
   */
  synthVoice(r, opts = {}, volumeAware = false, run) {
    const e = r?.entry;
    const d = defaultsFor(e), pos = posOf(opts);
    const spatial = !!e && this._spatial(e, pos, opts);
    const distance = spatial ? dist(pos, this.listener.pos) : 0;
    if (spatial && distance > d.range) return false;
    if (!this._dedupe(r.id, d, pos)) return false;
    const c = this.ctx, g = c.createGain();
    setAt(g.gain, volumeAware ? 1 : (Number.isFinite(opts.volume) ? Math.max(0, opts.volume) : 1), this.now);
    let panner = null;
    const dest = this._dest(e, opts);
    if (spatial) {
      panner = c.createPanner();
      panner.panningModel = 'equalpower'; panner.distanceModel = 'inverse';
      panner.refDistance = d.ref; panner.rolloffFactor = d.rolloff; panner.maxDistance = 60;
      this._placePanner(panner, pos);
      g.connect(panner); panner.connect(dest);
    } else g.connect(dest);
    const prev = this.synth.sfxGain;
    this.synth.sfxGain = g;
    try { run(); } finally { this.synth.sfxGain = prev; }
    setTimeout(() => { try { g.disconnect(); panner?.disconnect(); } catch { /* fine */ } }, 4000);
    if (e) this._autoDuck(r.id, e, 0.3);
    return true;
  }

  // ---------------------------------------------------------------- loops

  /** Keep-alive loop (call each frame). True while a sample loop is playing for this key. */
  loop(id, opts = {}) {
    const r = resolve(id, { bossKey: this.context.bossKey });
    const e = r?.entry;
    if (!e || this.muted) return false;
    const key = opts.key ?? opts.entity ?? r.id;
    let L = this.loops.get(key);
    if (!this._decoded(r.id)) { this.want(r.id); return false; }
    const d = defaultsFor(e), pos = posOf(opts);
    const spatial = this._spatial(e, pos, opts);
    const distance = spatial ? dist(pos, this.listener.pos) : 0;
    if (spatial) {
      if (!L && distance > d.range) return false;
      if (L && distance > d.range + 4) { this._stopLoop(L, 0.15); return false; }
    }
    if (L && L.id !== r.id) { this._stopLoop(L, 0.1); L = null; }
    if (!L) {
      const maxI = e.maxInstances ?? 4;
      const same = [...this.loops.values()].filter((l) => l.id === r.id);
      if (same.length >= maxI) {
        const far = same.reduce((a, b) => (b.dist > a.dist ? b : a));
        if (far.dist <= distance) return false;
        this._stopLoop(far, 0.15);
      }
      if (this.loops.size >= LOOP_CAP) {
        const far = [...this.loops.values()].reduce((a, b) => (b.dist > a.dist ? b : a));
        if (far.dist <= distance) return false;
        this._stopLoop(far, 0.15);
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
    if (spatial && L.panner) this._placePanner(L.panner, pos);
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
    if (!this.paused) g.gain.linearRampToValueAtTime ? g.gain.linearRampToValueAtTime(level, now + 0.12) : (g.gain.value = level);
    src.connect(g);
    let panner = null;
    if (spatial) {
      panner = this._panner(e, d, distance, true);
      g.connect(panner); panner.connect(this._dest(e, opts));
    } else g.connect(this._dest(e, opts));
    src.start(now, Math.random() * buf.duration);
    const L = { id: r.id, key, src, gain: g, panner, level, rate: 1, seen: this.loopClock, dist: distance, entity: null };
    this.loops.set(key, L);
    return L;
  }

  _stopLoop(L, fade = 0.15) {
    if (this.loops.get(L.key) !== L) return;
    this.loops.delete(L.key);
    const now = this.now;
    glide(L.gain.gain, 0, now, Math.max(0.005, fade / 3));
    try { L.src.stop(now + fade + 0.05); } catch { /* fine */ }
    L.src.onended = () => this._releaseNodes(L);
  }

  stopLoop(key, fade = 0.2) {
    const L = this.loops.get(key);
    if (L) this._stopLoop(L, fade);
  }

  stopLoops(filter) {
    for (const L of [...this.loops.values()]) if (!filter || filter(L.id)) this._stopLoop(L, 0.15);
  }

  // ---------------------------------------------------------------- ducks

  /** A keyed duck request; the bus takes the minimum dB and the lowest cutoff of its keys. db 0 (and no low-pass) releases. */
  duck(key, db, { attack = 0.03, hold = 0, release = 0.3, lowpassHz = null, bus = 'music' } = {}) {
    if (!this.buses[bus]) return;
    const prev = this.ducks.get(key);
    if (db === 0 && !lowpassHz) {
      if (!prev) return;
      this.ducks.delete(key);
      this._recompute(prev.bus, release);
      if (prev.bus !== bus) this._recompute(bus, release);
      return;
    }
    const now = this.now;
    this.ducks.set(key, { db, lowpassHz, bus, release, expires: hold > 0 ? now + attack + hold : null });
    if (prev && prev.bus !== bus) this._recompute(prev.bus, release);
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

  /** Near-silence for `ms` on everything but the `keep` groups (the final blow). */
  hush(ms, { keep = ['boss', 'boss_voice'] } = {}) {
    const now = this.now, end = now + ms / 1000, keepSet = new Set(keep);
    const dip = (param, back = 1) => {
      param.cancelScheduledValues?.(now);
      if (param.setTargetAtTime) { param.setTargetAtTime(dB(-30), now, 0.005); if (back !== null) param.setTargetAtTime(back, end, 0.4 / 3); }
    };
    for (const [name, g] of Object.entries(this.groups)) if (!keepSet.has(name)) dip(g.gain.gain);
    for (const bus of ['ambience', 'ui']) {
      if (keepSet.has(bus)) continue;
      dip(this.buses[bus].duck.gain, null);
      setTimeout(() => this._recompute(bus, 0.4), ms); // back to whatever its own ducks say
    }
    this.duck('hush', -80, { attack: 0.015, hold: ms / 1000, release: 0.4 });
    this.music.fadeOut(this.music.current, { fade: 0.08 });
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
    const r = resolve(id);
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

  setListener(pos, forward, up) {
    const L = this.ctx.listener, p = vec(pos), f = vec(forward) || { x: 0, y: 0, z: -1 }, u = vec(up) || { x: 0, y: 1, z: 0 };
    if (!p) return;
    this.listener.pos = p;
    this.listener.active = true;
    if (!L) return;
    if (L.positionX) {
      const t = this.now;
      glide(L.positionX, p.x, t, 0.02); glide(L.positionY, p.y, t, 0.02); glide(L.positionZ, p.z, t, 0.02);
      glide(L.forwardX, f.x, t, 0.02); glide(L.forwardY, f.y, t, 0.02); glide(L.forwardZ, f.z, t, 0.02);
      glide(L.upX, u.x, t, 0.02); glide(L.upY, u.y, t, 0.02); glide(L.upZ, u.z, t, 0.02);
    } else {
      L.setPosition?.(p.x, p.y, p.z);
      L.setOrientation?.(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  }

  /** Listener at Nobu (+1 m), oriented like the camera; the yard camera in the kennel; else 2D. */
  _placeListener(game) {
    const cameraAxes = (cam) => {
      const m = cam?.matrixWorld?.elements;
      if (m) return { pos: { x: m[12], y: m[13], z: m[14] }, fwd: { x: -m[8], y: -m[9], z: -m[10] }, up: { x: m[4], y: m[5], z: m[6] } };
      return cam ? { pos: vec(cam.position), fwd: null, up: vec(cam.up) } : null;
    };
    const st = game?.state;
    if ((st === 'play' || st === 'pause') && game.session?.stage && vec(game.player?.pos)) {
      const p = game.player.pos, axes = cameraAxes(game.camera?.cam);
      this.setListener({ x: p.x, y: p.y + 1, z: p.z }, axes?.fwd, axes?.up);
      return;
    }
    if (st === 'kennel' && game.kennel?.yard?.camera) {
      const axes = cameraAxes(game.kennel.yard.camera);
      if (axes?.pos) { this.setListener(axes.pos, axes.fwd, axes.up); return; }
    }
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

  setMuted(muted) {
    this.muted = !!muted;
    glide(this.masterGain.gain, muted ? 0 : 1, this.now, 0.03);
  }

  setHidden(hidden) { this.music.setHidden(hidden); }

  /** One engine frame (audio.attach's rAF): context, listener, loop clock and culling, ducks, deck. */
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
    for (const L of [...this.loops.values()]) if (this.loopClock - L.seen > LOOP_KEEPALIVE) this._stopLoop(L, 0.15);
    for (const v of this.voices) if (v.entity && v.panner) this._placePanner(v.panner, vec(v.entity.pos));
    for (const L of this.loops.values()) if (L.entity && L.panner) this._placePanner(L.panner, vec(L.entity.pos));
    for (const [key, d] of [...this.ducks]) if (d.expires !== null && now >= d.expires) { this.ducks.delete(key); this._recompute(d.bus, d.release); }
    if (this.bed.pending && this._decoded(this.bed.pending.id)) { const b = this.bed.pending; this.setBed(b.id, b); }
    this.music.frame(now);
  }

  stats() {
    const voices = { sfx: 0, ui: 0, voice: 0, loops: this.loops.size, spots: 0, music: 0 };
    for (const v of this.voices) voices[v.busKey] = (voices[v.busKey] || 0) + 1;
    let decodedBytes = 0, fetchedBytes = 0;
    for (const r of this.store.values()) { decodedBytes += r.decodedBytes || 0; fetchedBytes += r.fetchedBytes || 0; }
    const cur = this.music.current;
    return { voices, decodedBytes, fetchedBytes, scopes: [...this.scopes], deck: cur ? { id: cur.id, state: cur.state } : null };
  }
}
