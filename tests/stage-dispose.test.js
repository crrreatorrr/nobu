// A stage's sun owns a 2048 x 2048 shadow map (a colour and a depth texture, about 32 MB). Stage.dispose
// freed geometry only, so every level and boss arena entered left one behind on the GPU.
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
vi.mock('../src/art/assets.js', () => ({ Assets: {
  has: () => false, model: () => null, animate: () => null, aspect: () => 1,
  tex: () => new THREE.Texture({ width: 16, height: 16 }),
  tiled: () => new THREE.Texture({ width: 16, height: 16 }), url: () => '',
} }));

import { Stage } from '../src/world/stage.js';

it('frees the sun shadow map with the stage', () => {
  const stage = new Stage({ session: null }, 1);
  expect(stage.sun.castShadow).toBe(true);
  const map = { dispose: vi.fn() };
  stage.sun.shadow.map = map;
  stage.dispose();
  expect(map.dispose).toHaveBeenCalledOnce();
});

it('still frees unshared geometry and keeps shared geometry', () => {
  const stage = new Stage({ session: null }, 1);
  const own = new THREE.BoxGeometry(), shared = new THREE.BoxGeometry();
  shared.userData.shared = true;
  const freedOwn = vi.spyOn(own, 'dispose'), freedShared = vi.spyOn(shared, 'dispose');
  stage.scene.add(new THREE.Mesh(own), new THREE.Mesh(shared));
  stage.dispose();
  expect(freedOwn).toHaveBeenCalledOnce();
  expect(freedShared).not.toHaveBeenCalled();
});
