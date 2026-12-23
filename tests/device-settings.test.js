import { describe, expect, it, vi } from 'vitest';
import { DEVICE_KEY, defaultDevice, device, normalizeDevice } from '../src/core/device.js';

const memory = (text) => ({ text, getItem() { return this.text ?? null; }, setItem(_k, v) { this.text = v; } });

describe('device settings', () => {
  it('gives the defaults for missing, damaged and wrong-typed data', () => {
    for (const text of [undefined, '', '{', 'null', '7', '[]', '{"graphics":"ultra","ghost":"yes","touchSize":3}']) {
      expect(device.load(memory(text))).toEqual(defaultDevice());
    }
  });

  it('keeps valid fields and drops the rest', () => {
    expect(normalizeDevice({ graphics: 'low', ghost: false, touch: 'nope', extra: 1 }))
      .toEqual({ ...defaultDevice(), graphics: 'low', ghost: false });
  });

  it('works when storage throws, and still applies the change for this visit', () => {
    const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    device.load(blocked);
    expect(device.set('ghost', false, blocked)).toBe(true);
    expect(device.get('ghost')).toBe(false);
  });

  it('stores a change, tells listeners once, and refuses a value that is not a choice', () => {
    const store = memory(), seen = vi.fn();
    device.load(store);
    const off = device.onChange(seen);
    expect(device.set('graphics', 'low', store)).toBe(true);
    expect(device.set('graphics', 'low', store)).toBe(true);
    expect(device.set('graphics', 'ultra', store)).toBe(false);
    off();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(JSON.parse(store.text).graphics).toBe('low');
    expect(DEVICE_KEY).not.toMatch(/save|progress|settings|local-v1/);
  });
});
