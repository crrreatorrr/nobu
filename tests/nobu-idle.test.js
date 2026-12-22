import { afterEach, expect, it, vi } from 'vitest';
import { NobuAnimator } from '../src/player/nobuAnim.js';

afterEach(() => vi.restoreAllMocks());

// G-01: the next idle animation waited as long as the rest before it had lasted.
it('G-01: after a long rest and a short walk the next idle comes as soon as at the start of a level', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const a = new NobuAnimator(), dt = 1 / 60;
  let idleTime = 0;
  const frame = (speed) => { idleTime = speed ? 0 : idleTime + dt; a.update(dt, { mode: 'normal', speed, vy: 0, grounded: true, biteT: -1, flipT: -1, idleTime }); };
  const untilIdle = () => { let t = 0; while (!a.idleVariant && t < 100) { frame(0); t += dt; } return t; };
  const first = untilIdle();
  for (let t = 0; t < 70; t += dt) frame(0);
  for (let t = 0; t < 0.3; t += dt) frame(6);
  expect(a.idleVariant).toBeNull();
  expect(untilIdle()).toBeCloseTo(first, 1);
});
