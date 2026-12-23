// Picture quality for this device: how many pixels are drawn, shadows and effects. The player's choice is
// device.get('graphics') ('auto', 'high', 'medium' or 'low'). It only changes what is drawn, never the simulation.
import { device, touchOnly } from './device.js';

/**
 * What each quality draws. `ratio` and `pixels` cap the canvas, `shadow` is the sun's shadow map size
 * (0: none; the round shadow under a character always stays, players judge landings by it), and
 * `fewer` thins the decorative particles (src/entities/fx.js). High is the full picture.
 */
export const TIERS = Object.freeze({
  high: Object.freeze({ ratio: 1.5, pixels: Infinity, shadow: 2048, fewer: false }),
  medium: Object.freeze({ ratio: 1.5, pixels: 900_000, shadow: 1024, fewer: false }),
  low: Object.freeze({ ratio: 1, pixels: 500_000, shadow: 0, fewer: true }),
});
const LOWER = Object.freeze({ high: 'medium', medium: 'low' });

export const SLOW_MS = 28;      // slower than this (about 36 fps) is worth a lower quality
export const WINDOW_MS = 4000;  // play measured before each decision
export const SETTLE_MS = 3000;  // play not measured after a start, a pause or a change
export const STALL_MS = 250;    // a frame this long is a hitch (a hidden tab, a load), not a slow picture
export const MIN_GAIN = 0.1;    // a lower quality has to shorten the frame by this share to stay

/** The quality 'auto' starts with on this device. */
export function automaticTier() {
  if (!touchOnly()) return 'high';
  // Only Chromium tells the memory. Without it the core count says nothing either: Safari reports 4 or
  // fewer on every iPhone, however fast. Such a phone starts at medium and steps down if play is slow.
  const { deviceMemory: memory, hardwareConcurrency: cores } = globalThis.navigator ?? {};
  return memory > 0 && (memory <= 3 || cores <= 4) ? 'low' : 'medium';
}

const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];

export class Graphics {
  constructor() {
    this.listeners = new Set();
    this.auto = null;     // the quality 'auto' uses this visit, once something asked for it
    this.phone = null;    // whether this is a phone or tablet, once asked
    this.fixed = false;   // 'auto' has stopped adapting for this visit
    this.trial = null;    // { from, before, live }: a step down that has not proved itself yet
    /** True while onChange listeners hear about a step 'auto' made itself: only the pixel ratio may follow at once. */
    this.stepping = false;
    this.view = null;
    this._restart();
    device.onChange((key) => { if (key === 'graphics') { this._restart(); this._tell(false); } });
  }

  /** The quality in use right now: 'high', 'medium' or 'low'. */
  tier() {
    const choice = device.get('graphics');
    return choice === 'auto' ? (this.auto ??= automaticTier()) : choice;
  }

  /** Renderer pixel ratio for a window `w` by `h` CSS pixels. */
  pixelRatio(w, h, { pixelated = false, dpr = 1 } = {}) {
    this.view = { w, h, pixelated, dpr };
    return this._ratio(this.tier());
  }

  _ratio(tier) {
    const { w, h, pixelated, dpr } = this.view, { ratio, pixels } = TIERS[tier];
    // "PS1 pixels" is the player's own choice: about 900 pixels across in every quality.
    const wanted = pixelated ? Math.min(1, 900 / w) : Math.min(dpr, ratio);
    return Math.min(wanted, Math.sqrt(pixels / Math.max(1, w * h)));
  }

  /** The quality for a stage being built now. It keeps this one, until the player changes the setting. */
  forStage() {
    this._restart();
    if (this.trial) this.trial.live = true; // its shadows and particles are in the picture from here on
    return this.tier();
  }

  /** Called once per frame with its real length in ms, and whether a level was running. */
  frame(ms, playing) {
    // A computer keeps the full picture, however slow: there a lower quality is the player's own choice.
    if (this.fixed || device.get('graphics') !== 'auto' || !(this.phone ??= touchOnly())) return;
    if (!playing) { if (this.played) this._restart(); return; }
    if (!(ms > 0) || ms > STALL_MS) return;
    this.played += ms;
    if (this.played <= SETTLE_MS || (this.trial && !this.trial.live)) return;
    this.frames.push(ms);
    if (this.played >= SETTLE_MS + WINDOW_MS) this._judge(median(this.frames));
  }

  _judge(ms) {
    this._restart();
    const { trial } = this;
    this.trial = null;
    // A phone in low power mode draws 30 frames a second whatever the quality: go back and leave it there.
    if (trial && ms > trial.before * (1 - MIN_GAIN)) { this.fixed = true; this._step(trial.from); return; }
    const from = this.tier(), next = LOWER[from];
    if (!next || ms <= SLOW_MS) return;
    // With the same number of pixels nothing changes until the next stage, so nothing is judged before it.
    this.trial = { from, before: ms, live: !this.view || this._ratio(next) < this._ratio(from) };
    this._step(next);
  }

  _step(tier) { this.auto = tier; this._tell(true); }

  _restart() { this.played = 0; this.frames = []; }

  _tell(stepping) {
    this.stepping = stepping;
    try { for (const fn of [...this.listeners]) fn(); } finally { this.stepping = false; }
  }

  /** fn() when the quality in use changes. Returns an unsubscribe function. */
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}

export const graphics = new Graphics();
