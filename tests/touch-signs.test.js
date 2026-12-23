// The wooden signs in the levels: a phone has no J, SHIFT or SPACE to press.
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { input } from '../src/core/input.js';
import { TOUCH_SIGNS } from '../src/core/prompts.js';
import { sign } from '../src/entities/props.js';
import { L6_TEXT } from '../src/story/script.js';

afterEach(() => { input.lastDevice = 'keyboard'; vi.restoreAllMocks(); });

function painted(device, lines) {
  const words = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({ fillText: (t) => words.push(t) }, { get: (o, k) => o[k] ?? (() => {}) }));
  input.lastDevice = device;
  sign({ scene: new THREE.Scene() }, 0, 0, 0, lines);
  return words;
}

it('names the on-screen buttons on touch, and the keys otherwise', () => {
  expect(painted('touch', ['BITE', 'J / SHIFT'])).toEqual(['BITE', 'TAP BITE']);
  expect(painted('touch', L6_TEXT.signs.raft)).toEqual(['RAFT', 'STICK STEERS']);
  expect(painted('touch', L6_TEXT.signs.falls)).toEqual(L6_TEXT.signs.falls);
  expect(painted('keyboard', ['BITE', 'J / SHIFT'])).toEqual(['BITE', 'J / SHIFT']);
  expect(painted('pad', L6_TEXT.signs.hop)).toEqual(L6_TEXT.signs.hop);
});

it('covers every sign that shows a key', () => {
  const levels = readdirSync('src/levels', { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => readFileSync(`src/levels/${f}`, 'utf8')).join('\n');
  const inline = [...levels.matchAll(/\.sign\([^[\n]*\[([^\]]+)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((q) => q[1]));
  const lines = [...inline, ...Object.values(L6_TEXT.signs).flat()];
  expect(lines).toContain('J / SHIFT');
  for (const line of lines.filter((l) => /SPACE|SHIFT|CTRL|[◀▶]/.test(l))) expect(TOUCH_SIGNS).toHaveProperty([line]);
});
