// Solid things that pass between the camera and Nobu go see-through while they hide him.
import { damp } from '../core/util.js';

const OPACITY = 0.3;
const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };

// A box is { w, h, d, y } in the entity's own space (turned by its yaw), y being the underside.
function toLocal(entity, v, dy, out) {
  const dx = v.x - entity.pos.x, dz = v.z - entity.pos.z;
  const c = Math.cos(entity.obj.rotation.y), s = Math.sin(entity.obj.rotation.y);
  out.x = c * dx - s * dz; out.z = s * dx + c * dz; out.y = v.y + dy - entity.pos.y;
}
function crosses(box, pad = 0.2) {
  let t0 = 0, t1 = 1;
  for (const [k, lo, hi] of [['x', -box.w / 2, box.w / 2], ['y', box.y, box.y + box.h], ['z', -box.d / 2, box.d / 2]]) {
    const step = b[k] - a[k];
    if (Math.abs(step) < 1e-6) { if (a[k] < lo - pad || a[k] > hi + pad) return false; continue; }
    const p = (lo - pad - a[k]) / step, q = (hi + pad - a[k]) / step;
    t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
  }
  return t0 <= t1;
}

/** Returns step(dt, ...boxes): call it every frame. `shared`: other objects use the same materials, so copy them. */
export function seeThrough(entity, root, { shared = false, opacity = OPACITY } = {}) {
  const mats = new Map();
  const mine = (m) => { if (!mats.has(m)) mats.set(m, shared ? m.clone() : m); return mats.get(m); };
  let shown = 1;
  return (dt, ...boxes) => {
    const cam = entity.game.camera?.cam, p = entity.game.player?.pos;
    if (!cam || !p) return;
    toLocal(entity, cam.position, 0, a); toLocal(entity, p, 0.8, b);
    const hiding = boxes.some((box) => crosses(box));
    if (!hiding && shown === 1) return;
    if (!mats.size) root.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(mine) : mine(o.material); });
    const was = shown;
    shown = damp(shown, hiding ? opacity : 1, 14, dt);
    if (!hiding && shown > 0.98) shown = 1;
    for (const m of mats.values()) {
      m.opacity = shown;
      // `transparent` is part of the shader, so it changes only at the two ends of a fade
      if ((was === 1) !== (shown === 1)) { m.transparent = shown < 1; m.needsUpdate = true; }
    }
  };
}
