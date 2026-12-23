// The time trial ghost's recordings: the fastest finished run per trial variant, on this device only.
// One localStorage key per variant, apart from the progress save, so a new game keeps them.
//
//   { v: 1, variant, ms,          the finish time on the trial clock
//     n,                          samples, one every GHOST_STEP seconds of running time
//     o: [x, y, z], q,            position = o + q * uint16
//     holds: [[ms, ms], ...],     where Freeze Packs held the clock: clock time, length
//     cuts: [[ms, x, y, z, x, y, z], ...],  respawns and warps: running time, from where to where in cm
//     d }                         base64: n * uint16 xyz, then n yaw, n pose and n event bytes
//
// Running time is the clock plus every hold so far. Reading is defensive: anything damaged is no ghost.
import { trialMsInBounds, trialVariantInfo } from '../config/trials.js';

export const GHOST_PREFIX = 'nobu-saviour-dog-ghost-v1:';
/** Characters of storage left free after a ghost is written: several times the whole save, which must always fit. */
export const GHOST_ROOM = 65_536;
const ROOM_KEY = `${GHOST_PREFIX}room`; // only while save() measures
export const GHOST_VERSION = 1;
export const GHOST_STEP = 0.1;
/** A run longer than this (running time, seconds) has no ghost, which bounds memory and storage. */
export const GHOST_MAX_SECS = 300;
export const GHOST_MAX_SAMPLES = Math.round(GHOST_MAX_SECS / GHOST_STEP) + 1;
export const GHOST_MAX_HOLDS = 64;
export const GHOST_MAX_CUTS = 64;
/** How far the samples may disagree with the clock: rounding to ms, once per hold. */
export const GHOST_SLACK_SECS = 0.05;

const SAMPLE_BYTES = 9;
const MAX_TEXT = Math.ceil(GHOST_MAX_SAMPLES * SAMPLE_BYTES / 3) * 4 + 8192;
const MAX_ORIGIN = 10_000, MIN_QUANTUM = 0.01, MAX_QUANTUM = 0.1;
const TAU = Math.PI * 2;

/** Seconds of running time in the run: the clock and every hold. */
export function ghostDuration(run) {
  let secs = run.ms / 1000;
  for (let i = 0; i < run.holdSecs.length; i++) secs += run.holdSecs[i];
  return secs;
}

function toBase64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 4096));
  return btoa(text);
}

/** The text to store, or null for a run that cannot be stored faithfully. */
export function encodeGhost(run) {
  const { variant, ms, n, pos } = run;
  const o = [0, 0, 0];
  let range = 0;
  for (let axis = 0; axis < 3; axis++) {
    let lo = Infinity, hi = -Infinity;
    for (let i = axis; i < n * 3; i += 3) {
      const v = pos[i];
      if (!Number.isFinite(v)) return null;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    o[axis] = Math.floor(lo * 100) / 100;
    range = Math.max(range, hi - o[axis]);
  }
  // 1 cm covers 655 m; a longer level gets a coarser step rather than a wrapped position.
  const q = Math.max(MIN_QUANTUM, Math.ceil(range / 65535 * 1e4) / 1e4);
  const bytes = new Uint8Array(n * SAMPLE_BYTES);
  for (let i = 0; i < n * 3; i++) {
    const u = Math.min(65535, Math.max(0, Math.round((pos[i] - o[i % 3]) / q)));
    bytes[i * 2] = u & 255;
    bytes[i * 2 + 1] = u >> 8;
  }
  for (let i = 0; i < n; i++) bytes[n * 6 + i] = Math.round(run.yaw[i] / TAU * 256) & 255;
  bytes.set(run.pose.subarray(0, n), n * 7);
  bytes.set(run.events.subarray(0, n), n * 8);
  const holds = [];
  for (let i = 0; i < run.holdSecs.length; i++) holds.push([Math.round(run.holdAt[i] * 1000), Math.round(run.holdSecs[i] * 1000)]);
  const cuts = run.cuts.map((c) => [Math.round(c.at * 1000), ...[...c.from, ...c.to].map((v) => Math.round(v * 100))]);
  const text = JSON.stringify({ v: GHOST_VERSION, variant, ms, n, o, q, holds, cuts, d: toBase64(bytes) });
  return decodeGhost(text, variant) ? text : null; // never store what could not be read back
}

/** The stored run as typed arrays, or null for anything damaged, foreign or out of bounds. Never throws. */
export function decodeGhost(text, variant) {
  try {
    if (typeof text !== 'string' || text.length > MAX_TEXT) return null;
    const raw = JSON.parse(text);
    if (raw?.v !== GHOST_VERSION || raw.variant !== variant || !trialVariantInfo(variant) || !trialMsInBounds(variant, raw.ms)) return null;
    const { ms, n, o, q, holds, cuts: rawCuts, d } = raw;
    if (!Number.isInteger(n) || n < 2 || n > GHOST_MAX_SAMPLES) return null;
    if (!Array.isArray(o) || o.length !== 3 || !o.every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_ORIGIN)) return null;
    if (!Number.isFinite(q) || q <= 0 || q > MAX_QUANTUM || !Array.isArray(holds) || holds.length > GHOST_MAX_HOLDS) return null;
    const holdAt = [], holdSecs = [];
    let last = 0;
    for (const hold of holds) {
      if (!Array.isArray(hold) || !Number.isInteger(hold[0]) || !Number.isInteger(hold[1])) return null;
      if (hold[0] < last || hold[0] > ms || hold[1] < 0) return null;
      last = hold[0];
      holdAt.push(hold[0] / 1000);
      holdSecs.push(hold[1] / 1000);
    }
    // The samples must cover the clock and its holds, no more and no less.
    const spare = (n - 1) * GHOST_STEP - ghostDuration({ ms, holdSecs });
    if (spare < -GHOST_SLACK_SECS || spare > GHOST_STEP + GHOST_SLACK_SECS) return null;
    if (!Array.isArray(rawCuts) || rawCuts.length > GHOST_MAX_CUTS) return null;
    const cuts = [];
    for (const cut of rawCuts) {
      if (!Array.isArray(cut) || cut.length !== 7 || !cut.every((v) => Number.isInteger(v) && Math.abs(v) <= MAX_ORIGIN * 100)) return null;
      const at = cut[0] / 1000;
      if (at < (cuts.at(-1)?.at ?? 0) || at > (n - 1) * GHOST_STEP + GHOST_SLACK_SECS) return null;
      cuts.push({ at, from: cut.slice(1, 4).map((v) => v / 100), to: cut.slice(4).map((v) => v / 100) });
    }
    if (typeof d !== 'string') return null;
    const bytes = atob(d);
    if (bytes.length !== n * SAMPLE_BYTES) return null;
    const pos = new Float32Array(n * 3), yaw = new Float32Array(n), pose = new Uint8Array(n), events = new Uint8Array(n);
    for (let i = 0; i < n * 3; i++) pos[i] = o[i % 3] + q * (bytes.charCodeAt(i * 2) | bytes.charCodeAt(i * 2 + 1) << 8);
    for (let i = 0; i < n; i++) {
      yaw[i] = bytes.charCodeAt(n * 6 + i) / 256 * TAU;
      pose[i] = bytes.charCodeAt(n * 7 + i);
      events[i] = bytes.charCodeAt(n * 8 + i);
    }
    return { variant, ms, n, pos, yaw, pose, events, holdAt, holdSecs, cuts };
  } catch {
    return null;
  }
}

/** Deletes every stored ghost, to make room for something that matters more. True when there was one. */
export function dropGhosts() {
  try {
    const storage = globalThis.localStorage;
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key) => key?.startsWith(GHOST_PREFIX));
    for (const key of keys) storage.removeItem(key);
    return keys.length > 0;
  } catch {
    return false; // blocked
  }
}

export class GhostStore {
  // The getter is called on every use: a browser that blocks site data throws on `localStorage` itself.
  constructor(storage = () => globalThis.localStorage) {
    this.storage = storage;
    this.unsaved = new Map(); // variant -> a run storage refused, kept for this visit
  }

  /** The fastest run kept for this variant, or null. */
  load(variant) {
    let stored = null;
    try { stored = decodeGhost(this.storage().getItem(GHOST_PREFIX + variant), variant); } catch { /* blocked */ }
    const kept = this.unsaved.get(variant) || null;
    return kept && (!stored || kept.ms < stored.ms) ? kept : stored;
  }

  /** Keeps the run if it is faster than the one already here. True when it was kept. */
  save(run) {
    const text = encodeGhost(run);
    if (!text) return false;
    const best = this.load(run.variant);
    if (best && best.ms <= run.ms) return false;
    try {
      const storage = this.storage();
      storage.setItem(ROOM_KEY, ' '.repeat(text.length + GHOST_ROOM)); // too little room throws and leaves the old one
      storage.removeItem(ROOM_KEY);
      storage.setItem(GHOST_PREFIX + run.variant, text);
      this.unsaved.delete(run.variant);
    } catch {
      this.unsaved.set(run.variant, decodeGhost(text, run.variant));
    }
    return true;
  }
}

export const ghosts = new GhostStore();
