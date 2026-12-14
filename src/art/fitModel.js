// Fit a static manifest GLB into an authored box so a prop's look matches its physics.
import * as THREE from 'three';
import { Assets } from './assets.js';

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

/**
 * Returns a Group holding model `id` stretched to w x h x d metres (x, y, z), centred on x and z with
 * its base at y = 0, or null when the model is not loaded. A null w or d keeps that axis in proportion
 * to the height. `yaw` turns the model about y before it is measured, so the box is in the caller's axes.
 */
export function fitModel(id, w, h, d, { yaw = 0 } = {}) {
  const model = Assets.model(id, 1);
  if (!model) return null;
  model.rotation.y = yaw;
  model.updateMatrixWorld(true);
  _box.setFromObject(model).getSize(_size);
  if (!(_size.x > 0 && _size.y > 0 && _size.z > 0)) return null;
  const sy = h / _size.y;
  // Scale in the caller's axes: a yawed model's x/z scale swaps with a quarter turn.
  const quarter = Math.abs(Math.sin(yaw)) > 0.5;
  const sx = w == null ? sy : w / _size.x, sz = d == null ? sy : d / _size.z;
  model.scale.multiply(quarter ? new THREE.Vector3(sz, sy, sx) : new THREE.Vector3(sx, sy, sz));
  model.updateMatrixWorld(true);
  _box.setFromObject(model).getCenter(_center);
  model.position.set(-_center.x, -_box.min.y, -_center.z);
  const group = new THREE.Group();
  group.add(model);
  return group;
}
