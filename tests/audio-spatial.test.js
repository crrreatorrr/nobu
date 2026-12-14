// Pure spatial and voice helpers of the sample engine (src/audio/spatial.js, src/audio/voices.js).
import { describe, expect, it, vi } from 'vitest';
import { HRTF_CAP, HRTF_CAP_TOTAL, MAX_DISTANCE, cameraAxes, cullDistanceOf, detectHrtf, newVec, readPos, readVec, wantsHrtf } from '../src/audio/spatial.js';
import { MIN_GAP_MS, fadeToZero, minGapOf } from '../src/audio/voices.js';

describe('spatial helpers', () => {
  it('copies only finite vectors, entity.pos first', () => {
    const out = newVec();
    expect(readVec({ x: 1, y: NaN, z: 0 }, out)).toBe(false);
    expect(out).toEqual({ x: 0, y: 0, z: 0 });
    expect(readPos({ pos: { x: 1, y: 2, z: 3 }, entity: { pos: { x: 4, y: 5, z: 6 } } }, out)).toBe(true);
    expect(out).toEqual({ x: 4, y: 5, z: 6 });
    expect(readPos({ pos: { x: 1, y: 2, z: 3 }, entity: {} }, out)).toBe(true);
    expect(out).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('culls at min(range, maxDistance)', () => {
    expect(cullDistanceOf({}, { range: 30 })).toBe(30);
    expect(cullDistanceOf({}, { range: Infinity })).toBe(MAX_DISTANCE);
    expect(cullDistanceOf({ maxDistance: 40 }, { range: Infinity })).toBe(40);
    expect(cullDistanceOf({ range: 10 }, { range: 30 })).toBe(10);
  });

  it('chooses HRTF for bosses and near combat within the budgets, never for loops or when disabled', () => {
    expect(wantsHrtf({ group: 'boss' }, 50, false, HRTF_CAP, true)).toBe(true);
    expect(wantsHrtf({ group: 'boss' }, 5, false, HRTF_CAP_TOTAL, true)).toBe(false);
    expect(wantsHrtf({ group: 'enemy' }, 5, false, HRTF_CAP - 1, true)).toBe(true);
    expect(wantsHrtf({ group: 'enemy' }, 5, false, HRTF_CAP, true)).toBe(false);
    expect(wantsHrtf({ group: 'enemy' }, 9, false, 0, true)).toBe(false);
    expect(wantsHrtf({ group: 'world' }, 1, false, 0, true)).toBe(false);
    expect(wantsHrtf({ group: 'boss' }, 1, true, 0, true)).toBe(false);
    expect(wantsHrtf({ group: 'boss' }, 1, false, 0, false)).toBe(false);
  });

  it('reads camera axes from matrixWorld, or position and up', () => {
    const p = newVec(), f = newVec(), u = newVec();
    // Camera turned to look down +X: its −Z axis is world +X.
    expect(cameraAxes({ matrixWorld: { elements: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 2, 3, 1] } }, p, f, u)).toBe(true);
    expect(p).toEqual({ x: 1, y: 2, z: 3 });
    expect(f).toEqual({ x: 1, y: -0, z: -0 });
    expect(u).toEqual({ x: 0, y: 1, z: 0 });
    expect(cameraAxes({ position: { x: 5, y: 0, z: 0 } }, p, f, u)).toBe(true);
    expect(f).toEqual({ x: 0, y: 0, z: -1 });
    expect(cameraAxes(null, p, f, u)).toBe(false);
  });

  it('turns HRTF off on phones and tablets', () => {
    const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)');
    expect(detectHrtf()).toBe(false);
    ua.mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    expect(detectHrtf()).toBe(true);
    ua.mockRestore();
  });
});

describe('voice helpers', () => {
  it('fades with cancelAndHoldAtTime where supported', () => {
    const calls = [];
    const param = { value: 0.7, cancelAndHoldAtTime: (t) => calls.push(['hold', t]), linearRampToValueAtTime: (v, t) => calls.push(['ramp', v, t]) };
    fadeToZero(param, 2, 0.015);
    expect(calls).toEqual([['hold', 2], ['ramp', 0, 2.015]]);
  });

  it('reads minGapMs, then a per-id fallback, then 25 ms', () => {
    expect(MIN_GAP_MS).toBe(25);
    expect(minGapOf({ minGapMs: 120 }, 0.09)).toBeCloseTo(0.12);
    expect(minGapOf({}, 0.09)).toBe(0.09);
    expect(minGapOf({})).toBe(0.025);
  });
});
