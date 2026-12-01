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

// three.js r186 uploads a geometry once per frame number and stamps shadow casters with the next
// render's number, so a shared geometry (Nobu's, used by the title screen's Nobu too) disposed right
// after a render was not uploaded again and its mesh stayed invisible. Checked in a browser: the
// title Nobu covered 0 pixels after a finished gauntlet, and about 8400 with this in place.
it('starts a new renderer frame number, so three.js uploads disposed shared geometry again', () => {
  const render = { frame: 41 };
  const stage = new Stage({ session: null, renderer: { info: { render } } }, 1);
  stage.dispose();
  expect(render.frame).toBe(42);
  stage.dispose(); // a second pass after a quit fade (Game retireSession)
  expect(render.frame).toBe(43);
});

it('disposes without a renderer (tests, a failed boot)', () => {
  expect(() => new Stage({ session: null }, 1).dispose()).not.toThrow();
});
