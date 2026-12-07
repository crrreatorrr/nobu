import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { Stage } from '../src/world/stage.js';

vi.mock('../src/art/assets.js', () => ({ Assets: { tex: () => new THREE.Texture() } }));

it('covers both poles and the horizon from an elevated detour camera', () => {
  const stage = new Stage({ session: null }, 'river');
  const camera = new THREE.PerspectiveCamera(72, 1, 0.1, 800);
  camera.position.set(25, 25, -390);
  camera.updateMatrixWorld();
  stage.sky.onBeforeRender(null, stage.scene, camera);
  for (const direction of [[0, -1, 0], [1, -1, 1], [1, 0, 0], [0, 1, 0]]) {
    const ray = new THREE.Raycaster(camera.position, new THREE.Vector3(...direction).normalize(), camera.near, camera.far);
    expect(ray.intersectObject(stage.sky, false).length).toBeGreaterThan(0);
  }
  stage.dispose();
});
