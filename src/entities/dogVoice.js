// Each rescued dog's voice (SOUND_ARCHITECTURE.md §8.4, manifest `variantPick`): the breed picks the
// bark family, and a hash of the dog's id picks the bark variants, the celebration variant and a small
// pitch offset. The same dog always sounds the same; no two of the 54 rescues share a combination
// (tests/surfaces.test.js checks the shipped registry). Pure: no audio, no DOM.

export const DOG_BREEDS = Object.freeze(['shiba', 'corgi', 'pug', 'dalmatian']);
export const BARK_VARIANTS = 5;
export const CELEBRATE_VARIANTS = 6;
// 11 pitch steps of 1.5%: 0.925 .. 1.075. Small enough to stay the same dog, large enough to hear.
const PITCH_STEPS = 11, PITCH_STEP = 0.015;

/** FNV-1a 32-bit hash with a final avalanche, so ids that differ by one letter spread apart. */
export function hashDogId(id) {
  let h = 0x811c9dc5;
  const s = String(id ?? '');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

export const breedOf = (breed, id) => DOG_BREEDS.includes(breed) ? breed
  : DOG_BREEDS.find((b) => String(id ?? '').split(':').pop().startsWith(b)) || 'shiba';

/**
 * The voice of one dog. `barks` are the two rescue barks (first and second), `celebrate` the
 * `sfx_dog_celebrate` variant, `pitch` the playback rate applied to all of them.
 */
export function dogVoice(id, breed) {
  const h = hashDogId(id), b = breedOf(breed, id);
  const first = h % BARK_VARIANTS;
  // the second bark is always a different take from the first
  const second = (first + 1 + ((h >>> 3) % (BARK_VARIANTS - 1))) % BARK_VARIANTS;
  const celebrate = (h >>> 7) % CELEBRATE_VARIANTS;
  const step = (h >>> 11) % PITCH_STEPS;
  const pitch = Math.round((1 + (step - (PITCH_STEPS - 1) / 2) * PITCH_STEP) * 1000) / 1000;
  return { breed: b, bark: `sfx_dog_${b}_bark`, whimper: `sfx_dog_${b}_whimper`, barks: [first, second], celebrate, pitch, hash: h };
}

/** A stable signature of everything a rescue sounds like, for uniqueness checks. */
export const voiceSignature = (v) => `${v.breed}|${v.barks.join(',')}|${v.celebrate}|${v.pitch}`;
