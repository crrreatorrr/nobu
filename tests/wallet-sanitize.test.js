// The local wallet is whole Tickets, never below zero (the hub balance it mirrors is the same).
// A damaged or hand-edited save must not show "Tickets -50", "Tickets 12.5" or "Tickets 1e+308".
import { beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_KEY, save } from '../src/core/save.js';
import { resetWorld } from './helpers.js';

beforeEach(() => resetWorld());

describe('local wallet sanitising', () => {
  it.each([
    [-50, 0],
    [12.5, 12],
    [1e308, Number.MAX_SAFE_INTEGER],
    ['7', 0],
    [42, 42],
  ])('a stored wallet of %s loads as %s', (stored, expected) => {
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ tickets: stored, lives: 4 }));
    save.load();
    expect(save.data.tickets).toBe(expected);
  });
});
