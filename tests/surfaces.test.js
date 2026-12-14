// Footstep surfaces, run-cycle footfalls and rescued dogs' voices (SOUND_ARCHITECTURE.md §8).
import { describe, expect, it } from 'vitest';
import { SURFACES, THEME_SURFACES, surfaceFor, stepId } from '../src/audio/surfaces.js';
import { BARK_VARIANTS, CELEBRATE_VARIANTS, DOG_BREEDS, dogVoice, voiceSignature } from '../src/entities/dogVoice.js';
import { NobuAnimator } from '../src/player/nobuAnim.js';
import { LEVELS } from '../src/levels/registry.js';

const stage = (themeKey) => ({ themeKey });
const track = { kind: 'track' };

describe('surfaceFor', () => {
  it('maps every theme to known surfaces', () => {
    for (const [key, t] of Object.entries(THEME_SURFACES)) {
      expect(SURFACES, key).toContain(t.ground);
      expect(SURFACES, key).toContain(t.platform);
    }
  });

  it('uses the theme floor on the track and in the air', () => {
    expect(surfaceFor(stage(1), { ground: track })).toBe('grass');
    expect(surfaceFor(stage(2), { ground: track })).toBe('sand');
    expect(surfaceFor(stage('cave'), { ground: null })).toBe('rock');
    expect(surfaceFor(stage(4), { ground: track })).toBe('tile');
    expect(surfaceFor(stage('boss4'), { ground: track })).toBe('carpet');
  });

  it('reads authored span styles and conveyor spans', () => {
    expect(surfaceFor(stage(5), { ground: track, groundSpan: { style: 'grating' } })).toBe('grating');
    expect(surfaceFor(stage(4), { ground: track, groundSpan: { style: 'ceramic' } })).toBe('tile');
    expect(surfaceFor(stage(1), { ground: track, groundSpan: { style: 'inlay' } })).toBe('tile');
    expect(surfaceFor(stage(1), { ground: track, groundSpan: { conveyor: true } })).toBe('metal');
  });

  it('tells static ground blocks from platforms', () => {
    expect(surfaceFor(stage(1), { ground: { kind: 'static', style: 'ground' } })).toBe('grass');
    expect(surfaceFor(stage(1), { ground: { kind: 'static', style: 'platform' } })).toBe('wood');
    expect(surfaceFor(stage(1), { ground: { kind: 'moving' } })).toBe('wood');
    expect(surfaceFor(stage(2), { ground: { kind: 'static', conveyor: true } })).toBe('metal');
  });

  it('lets the standing entity name its own surface', () => {
    expect(surfaceFor(stage(1), { ground: { kind: 'breakable', ref: { surface: 'carpet' } } })).toBe('carpet');
    expect(surfaceFor(stage(1), { ground: { kind: 'static', ref: { surface: 'nonsense' } } })).toBe('wood');
  });

  it('falls back to the first theme and builds manifest ids', () => {
    expect(surfaceFor(stage('nowhere'), { ground: track })).toBe('grass');
    expect(surfaceFor(undefined, undefined)).toBe('grass');
    expect(stepId('metal')).toBe('sfx_nobu_step_metal');
    expect(stepId('lava')).toBe('sfx_nobu_step_grass');
  });
});

describe('run-cycle footfalls', () => {
  it('lands two paws per stride while running and none while standing', () => {
    const anim = new NobuAnimator();
    const run = { mode: 'normal', speed: 7.5, vy: 0, grounded: true, idleTime: 0 };
    for (let i = 0; i < 60; i++) anim.update(1 / 60, run); // blend into the run
    anim.footfall = 0;
    const phase0 = anim.phase;
    for (let i = 0; i < 600; i++) anim.update(1 / 60, run);
    const strides = (anim.phase - phase0) / (Math.PI * 2);
    expect(strides).toBeGreaterThan(2);
    expect(Math.abs(anim.footfall - strides * 2)).toBeLessThanOrEqual(1);

    const still = new NobuAnimator();
    for (let i = 0; i < 300; i++) still.update(1 / 60, { ...run, speed: 0 });
    expect(still.footfall || 0).toBe(0);
  });
});

describe('dog voices', () => {
  // the same keys progress.js counts: shipped levels, no gauntlets, main levels and bonus levels
  const keys = Object.values(LEVELS)
    .filter((e) => e.shipped && !e.gauntlet && (e.bonus || /^[1-6]$/.test(String(e.id))))
    .flatMap((e) => Object.keys(e.dogs || {}).map((id) => `${e.id}:${id}`));

  it('gives each of the 54 rescues its own voice', () => {
    expect(keys).toHaveLength(54);
    const signatures = keys.map((k) => voiceSignature(dogVoice(k)));
    expect(new Set(signatures).size).toBe(keys.length);
  });

  it('keeps breed families, variant ranges and a small pitch offset', () => {
    for (const k of keys) {
      const v = dogVoice(k);
      expect(DOG_BREEDS).toContain(v.breed);
      expect(k.split(':')[1].startsWith(v.breed)).toBe(true);
      expect(v.bark).toBe(`sfx_dog_${v.breed}_bark`);
      expect(v.whimper).toBe(`sfx_dog_${v.breed}_whimper`);
      expect(v.barks[0]).not.toBe(v.barks[1]);
      for (const b of v.barks) expect(b >= 0 && b < BARK_VARIANTS).toBe(true);
      expect(v.celebrate >= 0 && v.celebrate < CELEBRATE_VARIANTS).toBe(true);
      expect(v.pitch).toBeGreaterThanOrEqual(0.925);
      expect(v.pitch).toBeLessThanOrEqual(1.075);
    }
  });

  it('is stable for the same dog and honours an explicit breed', () => {
    expect(dogVoice('3:pug-b')).toEqual(dogVoice('3:pug-b'));
    expect(dogVoice('buddy:corgi', 'corgi').breed).toBe('corgi');
    expect(dogVoice('x', 'wolf').breed).toBe('shiba');
  });
});
