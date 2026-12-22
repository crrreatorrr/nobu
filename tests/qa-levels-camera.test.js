// QA fix L-05: a stamper or shelf between the camera and Nobu goes see-through, and only then.
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Assets } from '../src/art/assets.js';
import { Crusher, StaticPlatform } from '../src/entities/props.js';
import { World } from '../src/world/physics.js';
import { seeThrough } from '../src/world/seeThrough.js';

const noop = () => {};
beforeEach(() => {
  const g = { addColorStop: noop };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({ createRadialGradient: () => g, createLinearGradient: () => g }, { get: (o, k) => o[k] || noop, set: () => true }));
  vi.spyOn(Assets, 'tex').mockReturnValue(new THREE.Texture());
  vi.spyOn(Assets, 'tiled').mockReturnValue(new THREE.Texture());
});
afterEach(() => vi.restoreAllMocks());
function fixture() {
  const game = { camera: { cam: new THREE.PerspectiveCamera(), shake: noop }, player: { pos: new THREE.Vector3(0, 0, -5) }, fx: { ring: noop, sparkle: noop } };
  game.camera.cam.position.set(0, 4.3, 3.6);
  return { game, stage: { game, world: new World(), theme: {} } };
}
const materials = (root) => { const s = new Set(); root.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) s.add(m); }); return [...s]; };
const run = (e, n = 60) => { for (let i = 0; i < n; i++) e.update(1 / 60); };

it('L-05: a stamper head fades while it hides Nobu, stays visible, and comes back solid', () => {
  const { game, stage } = fixture(), c = new Crusher(stage, 0, 0, 0, { w: 4, d: 2.4, period: 1e6, top: 1.6, yaw: 0.4 });
  c.t = 0.6e6; // held up, in the line of sight
  run(c);
  for (const m of materials(c.head)) { expect(m.transparent).toBe(true); expect(m.opacity).toBeCloseTo(0.3, 1); }
  expect(materials(c.head)).toContain(c.lampMat); // the warning lamp still flashes
  game.player.pos.z = 2; // through, now in front of it
  run(c);
  for (const m of materials(c.head)) expect([m.transparent, m.opacity]).toEqual([false, 1]);
});
it('L-05: a shelf fades alone and keeps its shape; other platforms never fade', () => {
  const { stage } = fixture();
  const shelf = new StaticPlatform(stage, 0, 2.5, -1, { w: 3, d: 3.4, fades: true }), plain = new StaticPlatform(stage, 0, 2.5, -1, { w: 3, d: 3.4 });
  run(shelf); run(plain);
  for (const m of materials(shelf.mesh)) expect(m.opacity).toBeLessThan(0.4);
  for (const m of materials(plain.mesh)) expect(m.opacity).toBe(1);
});
it('L-05: the Moon podium over the Level 5 catwalk fades with its own very faint setting', () => {
  const { game } = fixture(), mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const step = seeThrough({ game, pos: new THREE.Vector3(), obj: new THREE.Group() }, mesh, { opacity: 0.04 });
  for (let i = 0; i < 60; i++) step(1 / 60, { w: 8, h: 3.2, d: 6, y: 0 });
  expect(mesh.material.opacity).toBeLessThan(0.06);
});
