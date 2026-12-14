// Spatial helpers for the sample engine (docs/audio/SOUND_ARCHITECTURE.md §5, AUDIO_SPEC §4 "Spatial").
// Pure functions over plain {x,y,z} objects and AudioParams. Nothing here allocates on the per-frame
// path: positions are copied into caller-owned scratch vectors, and failures return false.

/** Panners clamp distance at this many metres (inverse model), and one-shots beyond it never start. */
export const MAX_DISTANCE = 60;
/** Combat sounds this close to the listener at start may use HRTF (§5.2). */
export const HRTF_RANGE = 8;
/** At most this many HRTF panners for combat sounds; the boss may use up to HRTF_CAP_TOTAL. */
export const HRTF_CAP = 6;
export const HRTF_CAP_TOTAL = 8;
/** Listener and moving-emitter smoothing (setTargetAtTime time constant, seconds). */
export const FOLLOW_TC = 0.02;
const COMBAT_GROUPS = new Set(['enemy', 'prop', 'dogs', 'pickup']);
const BOSS_GROUPS = new Set(['boss', 'boss_voice']);

export const newVec = () => ({ x: 0, y: 0, z: 0 });

/** Copies a finite {x,y,z} into `out`. False (and `out` untouched) for a missing or non-finite one. */
export function readVec(v, out) {
  if (!v) return false;
  const x = +v.x, y = +v.y, z = +v.z;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
  out.x = x; out.y = y; out.z = z;
  return true;
}

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Reads `opts.entity.pos`, else `opts.pos`, into `out` (§4.2). */
export const readPos = (opts, out) => readVec(opts?.entity?.pos, out) || readVec(opts?.pos, out);

/**
 * Panner settings of an entry: its own `refDistance` / `rolloff` / `maxDistance` if the manifest
 * carries them, else the group defaults `d` (manifest.js GROUP_DEFAULTS: ref, rolloff, range).
 */
export const refOf = (e, d) => (e?.refDistance > 0 ? e.refDistance : d.ref);
export const rolloffOf = (e, d) => (e?.rolloff >= 0 ? e.rolloff : d.rolloff);
export const maxDistanceOf = (e) => (e?.maxDistance > 0 ? e.maxDistance : MAX_DISTANCE);
/** Beyond this distance a one-shot is not started and a loop does not start: min(range, maxDistance). */
export const cullDistanceOf = (e, d) => Math.min(e?.range > 0 ? e.range : d.range, maxDistanceOf(e));

/**
 * HRTF (expensive, convincing) or equalpower: bosses always while the total HRTF budget lasts,
 * combat sounds within HRTF_RANGE at start while the combat budget lasts, nothing else, and never
 * when `enabled` is false (mobile / low-power). Loops are always equalpower (§5.2).
 */
export function wantsHrtf(entry, distance, loop, inUse, enabled) {
  if (!enabled || loop) return false;
  if (BOSS_GROUPS.has(entry?.group)) return inUse < HRTF_CAP_TOTAL;
  return distance <= HRTF_RANGE && COMBAT_GROUPS.has(entry?.group) && inUse < HRTF_CAP;
}

/** HRTF by default on desktop; equalpower only on phones and tablets, where the CPU cost matters. */
export function detectHrtf() {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    if (!nav) return true;
    const ua = String(nav.userAgent || '');
    if (/Android|iPhone|iPad|iPod|Mobi/i.test(ua)) return false;
    if (/Macintosh/.test(ua) && nav.maxTouchPoints > 1) return false; // iPadOS reports a Mac
    return true;
  } catch { return true; }
}

/** Sets a panner's model and distance settings (inverse rolloff). */
export function configurePanner(p, entry, d, hrtf) {
  p.panningModel = hrtf ? 'HRTF' : 'equalpower';
  p.distanceModel = 'inverse';
  p.refDistance = refOf(entry, d);
  p.rolloffFactor = rolloffOf(entry, d);
  p.maxDistance = maxDistanceOf(entry);
}

/**
 * Moves a panner to (x,y,z). `snap` jumps there (a voice that is just starting: a pooled panner
 * must not glide over from where its last voice was); otherwise it glides (FOLLOW_TC).
 */
export function placePanner(p, pos, t, snap) {
  if (!p || !pos) return;
  if (p.positionX) {
    setOrGlide(p.positionX, pos.x, t, snap); setOrGlide(p.positionY, pos.y, t, snap); setOrGlide(p.positionZ, pos.z, t, snap);
  } else p.setPosition?.(pos.x, pos.y, pos.z);
}

function setOrGlide(param, v, t, snap) {
  param.cancelScheduledValues?.(t);
  if (snap || !param.setTargetAtTime) {
    if (param.setValueAtTime) param.setValueAtTime(v, t); else param.value = v;
  } else param.setTargetAtTime(v, t, FOLLOW_TC);
}

/**
 * Places the AudioListener with the AudioParam API (positionX…upZ, glided), or the legacy
 * setPosition/setOrientation where the params are missing (older Safari and Firefox).
 */
export function placeListener(L, pos, fwd, up, t) {
  if (!L) return;
  if (L.positionX) {
    setOrGlide(L.positionX, pos.x, t, false); setOrGlide(L.positionY, pos.y, t, false); setOrGlide(L.positionZ, pos.z, t, false);
    setOrGlide(L.forwardX, fwd.x, t, false); setOrGlide(L.forwardY, fwd.y, t, false); setOrGlide(L.forwardZ, fwd.z, t, false);
    setOrGlide(L.upX, up.x, t, false); setOrGlide(L.upY, up.y, t, false); setOrGlide(L.upZ, up.z, t, false);
  } else {
    L.setPosition?.(pos.x, pos.y, pos.z);
    L.setOrientation?.(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
  }
}

/**
 * A camera's world position, forward (−Z) and up (+Y) axes from its matrixWorld, written into the
 * three outs. Without a matrix: its position and up, forward −Z. False when nothing usable.
 */
export function cameraAxes(cam, pos, fwd, up) {
  if (!cam) return false;
  const m = cam.matrixWorld?.elements;
  if (m && m.length >= 16) {
    pos.x = m[12]; pos.y = m[13]; pos.z = m[14];
    fwd.x = -m[8]; fwd.y = -m[9]; fwd.z = -m[10];
    up.x = m[4]; up.y = m[5]; up.z = m[6];
    return Number.isFinite(pos.x + pos.y + pos.z + fwd.x + fwd.y + fwd.z + up.x + up.y + up.z);
  }
  if (!readVec(cam.position, pos)) return false;
  fwd.x = 0; fwd.y = 0; fwd.z = -1;
  if (!readVec(cam.up, up)) { up.x = 0; up.y = 1; up.z = 0; }
  return true;
}
