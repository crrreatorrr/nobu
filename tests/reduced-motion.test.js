// E-16: "Reduce motion" also calms the camera shake, flashes and fast blinking, and keeps every warning visible.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameCamera } from '../src/camera/camera.js';
import { FX } from '../src/entities/fx.js';
import { Boss } from '../src/bosses/common.js';
import { blinkOn, reducedMotion } from '../src/core/motion.js';
import { save } from '../src/core/save.js';
import { resetWorld } from './helpers.js';

const device = (matches) => vi.stubGlobal('matchMedia', () => ({ matches, addEventListener() {} }));
beforeEach(() => {
  resetWorld(); save.data.reduceMotion = 'auto';
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), createLinearGradient: () => gradient, createRadialGradient: () => gradient }, { get: (o, k) => o[k] || (() => {}) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
});
afterEach(() => { save.data.reduceMotion = 'auto'; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('follows the device until the player chooses, and the choice wins', () => {
  device(true); expect(reducedMotion()).toBe(true);
  save.data.reduceMotion = 'off'; expect(reducedMotion()).toBe(false);
  device(false); expect(reducedMotion()).toBe(false);
  save.data.reduceMotion = 'on'; expect(reducedMotion()).toBe(true);
  save.data.reduceMotion = 'auto'; expect(reducedMotion()).toBe(false);
});

describe('camera shake', () => {
  const moved = () => {
    const c = new GameCamera(16 / 9, { random: (a, b) => b });
    c.shake(1, 0.5); c.update(1 / 60, null);
    return c.cam.position.distanceTo(c.pos);
  };
  it('moves the picture by default', () => { device(false); expect(moved()).toBeGreaterThan(0.5); });
  it('does not with reduced motion', () => { device(true); expect(moved()).toBe(0); });
  it('comes back when the player turns it Off against the device', () => { device(true); save.data.reduceMotion = 'off'; expect(moved()).toBeGreaterThan(0.5); });
});

describe('effects', () => {
  const made = (fn) => { const fx = new FX(new THREE.Scene(), new THREE.PerspectiveCamera()); fn(fx); return fx; };
  it('flashes are dimmer, smaller and still; sparks and confetti are fewer; danger rings stay', () => {
    const all = (fx) => { fx.flash(0, 0, 0, { size: 9 }); fx.confettiBurst(0, 0, 0, 40); fx.sparkle(0, 0, 0, { count: 10 }); fx.sparkle(0, 0, 0, { count: 1 }); fx.shock(0, 0, 0, { radius: 3 }); };
    device(false); const full = made(all);
    device(true); const calm = made(all);
    const [a] = full.flashes.items, [b] = calm.flashes.items;
    expect(b.k).toBeLessThan(a.k * 0.5); expect(b.s1).toBeLessThan(a.s1); expect(b.spin).toBe(0);
    expect(calm.confetti.items.length).toBe(16); expect(full.confetti.items.length).toBe(40);
    expect(calm.sparks.items.length).toBe(5); expect(full.sparks.items.length).toBe(11);
    expect(calm.rings.items).toEqual(full.rings.items);
  });
  it('a hit boss glows once instead of flickering white', () => {
    const run = () => {
      const material = { emissive: new THREE.Color(0) }, seen = [];
      const boss = { flashT: 0.5, meshes: [{ material }], baseGlow: new THREE.Color(0), clearGlow() { material.emissive.set(0); } };
      while (boss.flashT > 1 / 60) { Boss.prototype.flash.call(boss, 1 / 60); seen.push(material.emissive.r); }
      return { changes: seen.filter((v, i) => i && v !== seen[i - 1]).length, max: Math.max(...seen), min: Math.min(...seen) };
    };
    device(false); expect(run().changes).toBeGreaterThan(5);
    device(true); const calm = run();
    expect(calm.changes).toBeLessThanOrEqual(1); expect(calm.max).toBeLessThan(0.5); expect(calm.max).toBeGreaterThan(0);
  });
  it('a blinking warning becomes a steady one, never a missing one', () => {
    device(false); expect([blinkOn(true), blinkOn(false)]).toEqual([true, false]);
    device(true); expect([blinkOn(true), blinkOn(false)]).toEqual([true, true]);
  });
});

describe('the saved choice', () => {
  const load = (patch) => {
    const key = Object.keys(localStorage).find((k) => (localStorage.getItem(k) || '').includes('reduceMenuMotion'));
    const raw = JSON.parse(localStorage.getItem(key)), walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if ('reduceMenuMotion' in o) { delete o.reduceMotion; Object.assign(o, patch); }
      Object.values(o).forEach(walk);
    };
    walk(raw); localStorage.setItem(key, JSON.stringify(raw)); save.load();
    return [save.data.reduceMotion, save.data.reduceMenuMotion];
  };
  it('an old save keeps the menu setting it had, and is otherwise left to the device', () => {
    save.write();
    expect(load({ reduceMenuMotion: true })).toEqual(['on', true]);
    expect(load({ reduceMenuMotion: false })).toEqual(['auto', false]);
  });
  it('survives a reload, and a damaged value falls back to the device', () => {
    save.write();
    expect(load({ reduceMotion: 'off' })).toEqual(['off', false]);
    expect(load({ reduceMotion: 'banana' })).toEqual(['auto', false]);
  });
});
