// A ghost is only a picture: it must never cost the player the progress save. Against the browser's real quota.
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GhostRecorder } from '../src/game/ghost.js';
import { decodeGhost, dropGhosts, encodeGhost, GhostStore, GHOST_PREFIX, GHOST_ROOM } from '../src/game/ghostStore.js';
import { PROGRESS_KEY, save } from '../src/core/save.js';
import { resetWorld } from './helpers.js';

const KEY = GHOST_PREFIX + '4', FILL = 'another-game';

/** A run of `secs`, standing in a new place each frame. */
function run(secs) {
  const p = { pos: new THREE.Vector3(), facing: 0, mode: 'normal', body: { grounded: true }, jumpT: 1, landT: 1, barkT: 1, flipT: -1, biteT: -1, skidT: 0 };
  const rec = new GhostRecorder('4', p);
  for (let i = 1; i <= secs * 60; i++) { p.pos.x = i / 10; rec.step(1 / 60, i / 60, p); }
  return rec.finish(secs * 1000, p);
}
/** Another game on this origin takes all storage but `left` characters. */
function fill(left) {
  let size = 0;
  for (let step = 2 ** 23; step >= 1; step /= 2) {
    try { localStorage.setItem(FILL, 'x'.repeat(size + step)); size += step; } catch { /* too much */ }
  }
  localStorage.setItem(FILL, 'x'.repeat(size - left));
}
const ghostKeys = () => Object.keys(localStorage).filter((k) => k.startsWith(GHOST_PREFIX));

beforeEach(() => { localStorage.clear(); resetWorld(); localStorage.clear(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { localStorage.clear(); save.write(); vi.restoreAllMocks(); });

it('gives its space to the save when storage is full', () => {
  localStorage.setItem(KEY, encodeGhost(run(120)));
  localStorage.setItem(GHOST_PREFIX + '1v2', 'damaged, but it takes space');
  fill(0);
  save.data.bossMedals = { bird: { clear: true, noHit: true, speed: false, bestMs: 61000 } };
  save.write();
  expect(save.storageOk()).toBe(true);
  expect(localStorage.getItem(PROGRESS_KEY)).toContain('61000');
  expect(ghostKeys()).toEqual([]);
  expect(localStorage.getItem(FILL)).toBeTruthy(); // nobody else's
});

it('without a ghost to give up, a full storage is reported as before', () => {
  fill(0);
  save.write();
  expect(save.storageOk()).toBe(false);
  expect(dropGhosts()).toBe(false);
});

it('leaves room for the save when it is written, and otherwise stays in memory with the old one untouched', () => {
  const store = new GhostStore(), old = encodeGhost(run(40)), text = encodeGhost(run(30));
  localStorage.setItem(KEY, old);
  fill(text.length + GHOST_ROOM - 1000); // the ghost fits, but not the room as well
  expect(store.save(run(30))).toBe(true);
  expect(localStorage.getItem(KEY)).toBe(old);
  expect(store.load('4').ms).toBe(30000);
  fill(text.length + GHOST_ROOM + 1000);
  expect(new GhostStore().save(run(30))).toBe(true);
  expect(decodeGhost(localStorage.getItem(KEY), '4').ms).toBe(30000);
  expect(ghostKeys()).toEqual([KEY]); // nothing left of the measuring
  save.write();
  expect(save.storageOk()).toBe(true);
});
