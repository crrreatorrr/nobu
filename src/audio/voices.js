// Voice limits, variation and click-free fades for the sample engine
// (docs/audio/SOUND_ARCHITECTURE.md §4.3–4.5, AUDIO_SPEC §4 "Voice management" and "Variation").
// Allocation-free on the play path: one pass over the live voices picks the victim, variant bags
// are refilled in place, and jitter is two numbers.

/**
 * Simultaneous voices per bus key (§4.3). `spots` are the ambience one-shots (sfx_amb_*), `music`
 * the stingers. Spatial and 2D loops have their own cap, LOOP_CAP.
 */
export const BUS_CAPS = Object.freeze({ sfx: 28, ui: 8, voice: 4, spots: 4, music: 4 });
export const LOOP_CAP = 16;
/**
 * Simultaneous voices per manifest group (the sfx and voice bus subgroups). These keep one busy
 * group from taking the whole sfx bus: 20+ kennel dogs or a rescue celebration stay at 6 dog
 * voices (each breed bark id is also capped at its manifest maxInstances, 3), so barks never
 * stack into the limiter. Groups not listed are bounded by their bus only.
 */
export const GROUP_CAPS = Object.freeze({
  player: 8,
  player_steps: 4,
  dogs: 6,
  pickup: 6,
  prop: 8,
  enemy: 10,
  world: 8,
  boss: 12,
  boss_voice: 3,
  ambience_spot: 4,
});
/** maxInstances when an entry has none (AUDIO_SPEC §4). */
export const DEFAULT_MAX_INSTANCES = 4;
/** A stolen voice fades over this long (linear, to exactly 0) before it stops: no click (AUDIO_SPEC §9: 15 ms). */
export const STEAL_FADE = 0.015;
/**
 * All one-shot voices across buses (AUDIO_SPEC §9: 32 on desktop). Phones and tablets get 24.
 * Loops have their own cap (LOOP_CAP).
 */
export const GLOBAL_CAP = 32;
export const GLOBAL_CAP_LOW_POWER = 24;
/** Same-sound repeat gap when an entry has no `minGapMs` (AUDIO_SPEC §9: 25 ms). */
export const MIN_GAP_MS = 25;
/** A voice replaced by a new one with the same `key` fades over this long (§4.2). */
export const KEY_FADE = 0.04;
/**
 * A synth fallback voice counts against the caps for this long (recipes run 0.05–0.6 s). A synth
 * voice stolen inside that window fades out through its per-call gain.
 */
export const SYNTH_VOICE_LIFE = 0.4;
/** Default gain jitter, ± dB, for every play outside ui / music / stingers; an entry's `gainJitterDb` overrides. */
export const GAIN_JITTER_DB = 1.5; // AUDIO_SPEC §4
/** Default pitch jitter (fraction of the rate) when an entry has no `pitchJitter`. */
export const PITCH_JITTER = 0.03;
/** playbackRate bounds after `p` and jitter compose. */
export const RATE_MIN = 0.25, RATE_MAX = 4;

const NO_GAIN_JITTER_GROUPS = new Set(['ui', 'stinger', 'music']);

/** Pitch jitter fraction of an entry (its `pitchJitter`, default 0.03). */
export const pitchJitterOf = (e) => (Number.isFinite(e?.pitchJitter) ? Math.max(0, e.pitchJitter) : PITCH_JITTER);

/** Gain jitter (± dB) of an entry: its `gainJitterDb`, else 0 for ui / music / stingers, else ±1.5 dB. */
export function gainJitterDbOf(e) {
  if (Number.isFinite(e?.gainJitterDb)) return Math.max(0, e.gainJitterDb);
  if (e?.bus === 'ui' || e?.bus === 'music' || NO_GAIN_JITTER_GROUPS.has(e?.group)) return 0;
  return GAIN_JITTER_DB;
}

/** `a` is the better steal candidate than `b`: lower priority, then older. */
const worse = (a, b) => a.priority < b.priority || (a.priority === b.priority && a.startedAt < b.startedAt);

/** admit() result: start without stealing. */
export const NO_VICTIM = Object.freeze({ none: true });

/** The repeat gap of an entry in seconds: its `minGapMs`, else `fallbackS`, else 25 ms. */
export function minGapOf(e, fallbackS) {
  if (Number.isFinite(e?.minGapMs)) return Math.max(0, e.minGapMs) / 1000;
  return Number.isFinite(fallbackS) ? fallbackS : MIN_GAP_MS / 1000;
}
/**
 * Admission control for a new voice (AUDIO_SPEC §9: pick the victim first, stop it only once the
 * new sound is accepted, which the caller does). One pass over `voices` (expired synth voices are
 * pruned on the way), then the tightest full limit decides, from the inside out:
 * - per id at `maxI`: the oldest voice of that id is the victim (same id, same priority);
 * - per group at its GROUP_CAPS entry, per bus at BUS_CAPS, or across all voices at `globalCap`:
 *   the lowest-priority, then oldest, voice of that group / bus / everything is the victim, unless
 *   it outranks the new sound, which is then dropped.
 * The limits nest (id ⊂ group ⊂ bus ⊂ all), so one victim frees a slot in every outer limit too.
 * Returns `null` to drop, `NO_VICTIM` to start without stealing, or the voice to steal.
 */
export function admit(voices, now, id, group, busKey, prio, maxI, globalCap = GLOBAL_CAP) {
  let nId = 0, nGroup = 0, nBus = 0, nAll = 0, vId = null, vGroup = null, vBus = null, vAll = null;
  for (const v of voices) {
    if (v.synth && now >= v.endsAt) { voices.delete(v); continue; }
    nAll++;
    if (!vAll || worse(v, vAll)) vAll = v;
    if (v.busKey !== busKey) continue;
    nBus++;
    if (!vBus || worse(v, vBus)) vBus = v;
    if (v.group === group) { nGroup++; if (!vGroup || worse(v, vGroup)) vGroup = v; }
    if (v.id === id) { nId++; if (!vId || v.startedAt < vId.startedAt) vId = v; }
  }
  if (nId >= maxI && vId) return vId;
  if (nGroup >= (GROUP_CAPS[group] ?? Infinity) && vGroup) return vGroup.priority > prio ? null : vGroup;
  if (nBus >= (BUS_CAPS[busKey] ?? BUS_CAPS.sfx) && vBus) return vBus.priority > prio ? null : vBus;
  if (nAll >= globalCap && vAll) return vAll.priority > prio ? null : vAll;
  return NO_VICTIM;
}

/**
 * Variant choice per id (§4.4): round-robin from a shuffled bag, never the same variant twice in a
 * row. A numeric `want` is a seed (e.g. hash(dog.id)): that index mod n, bumped by one if it equals
 * the last one played. Bags are refilled in place.
 */
export class VariantPicker {
  constructor(random = Math.random) {
    this.random = random;
    this.last = new Map();
    this.bags = new Map();
  }

  pick(id, n, want) {
    if (!(n > 1)) { this.last.set(id, 0); return 0; }
    const last = this.last.get(id);
    let i;
    if (Number.isFinite(want)) {
      i = ((Math.floor(want) % n) + n) % n;
      if (i === last) i = (i + 1) % n;
    } else {
      let bag = this.bags.get(id);
      if (!bag) { bag = []; this.bags.set(id, bag); }
      if (!bag.length) {
        for (let k = 0; k < n; k++) bag.push(k);
        for (let k = n - 1; k > 0; k--) { const j = Math.floor(this.random() * (k + 1)); const t = bag[k]; bag[k] = bag[j]; bag[j] = t; }
        // A fresh bag must not start with the variant that ended the previous one.
        if (bag[n - 1] === last) { bag[n - 1] = bag[0]; bag[0] = last; }
      }
      i = bag.pop();
      // A seeded pick in between can leave `last` in the bag: take the next one instead.
      if (i === last && bag.length) { const j = bag.pop(); bag.push(i); i = j; }
      if (i >= n) i %= n; // the variant count shrank (a variant failed to decode)
      if (i === last) i = (i + 1) % n;
    }
    this.last.set(id, i);
    return i;
  }
}

/**
 * Fades an AudioParam to exactly 0 over `fade` seconds (linear), starting from wherever its
 * automation is now: cancelAndHoldAtTime where supported, else cancel + hold the current value.
 * Then a source stopped at `now + fade` ends silent instead of clicking.
 */
export function fadeToZero(param, now, fade) {
  if (!param) return;
  const end = now + Math.max(0.002, fade);
  try {
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
    else { param.cancelScheduledValues?.(now); param.setValueAtTime?.(param.value, now); }
    if (param.linearRampToValueAtTime) param.linearRampToValueAtTime(0, end);
    else param.value = 0;
  } catch { param.value = 0; }
}
