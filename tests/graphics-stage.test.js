// What a picture quality changes in a real stage and in its particles, and what it must leave alone.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/art/assets.js', () => ({ Assets: {
  has: () => false, model: () => null, animate: () => null, aspect: () => 1,
  tex: () => new THREE.Texture({ width: 16, height: 16 }),
  tiled: () => new THREE.Texture({ width: 16, height: 16 }), url: () => '',
} }));

import { device } from '../src/core/device.js';
import { graphics } from '../src/core/graphics.js';
import { FX } from '../src/entities/fx.js';
import { Stage } from '../src/world/stage.js';

const store = { getItem: () => null, setItem() {} };
const choose = (tier) => device.set('graphics', tier, store);
beforeEach(() => {
  device.load(store);
  const gradient = { addColorStop() {} };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, { get: (o, k) => o[k] ?? (() => gradient) }));
});
afterEach(() => { vi.restoreAllMocks(); device.load(store); });

describe('the stage', () => {
  const shadow = (stage) => (stage.sun.castShadow ? stage.sun.shadow.mapSize.x : 0);

  it('is built with the shadows of the quality in use', () => {
    for (const [tier, size] of [['high', 2048], ['medium', 1024], ['low', 0]]) {
      choose(tier);
      const stage = new Stage({ session: null }, 1);
      expect(shadow(stage)).toBe(size);
      stage.dispose();
    }
  });

  it('follows the player at once and frees each shadow map it replaces', () => {
    choose('high');
    const game = { session: null }, stage = new Stage(game, 1);
    game.fx = new FX(stage.scene, new THREE.PerspectiveCamera());
    const off = graphics.onChange(() => stage.applyGraphics());
    // three.js makes the map when it draws the next frame
    const drawFrame = () => { if (stage.sun.castShadow) stage.sun.shadow.map ??= { dispose: vi.fn() }; return stage.sun.shadow.map; };
    for (const [tier, size] of [['medium', 1024], ['low', 0], ['high', 2048]]) {
      const old = drawFrame();
      choose(tier);
      expect(shadow(stage)).toBe(size);
      expect(game.fx.fewer).toBe(tier === 'low');
      expect(stage.sun.shadow.map).toBe(null);
      if (old) expect(old.dispose).toHaveBeenCalledOnce();
    }
    const map = drawFrame();
    stage.applyGraphics(); // the same quality again: nothing to rebuild
    expect(map.dispose).not.toHaveBeenCalled();
    off();
    stage.dispose();
    expect(map.dispose).toHaveBeenCalledOnce();
  });

  it('keeps its shadows through a step auto makes in the middle of play', () => {
    const stage = new Stage({ session: null }, 1), map = { dispose: vi.fn() };
    stage.sun.shadow.map = map;
    const tier = vi.spyOn(graphics, 'tier').mockReturnValue('low');
    const off = graphics.onChange(() => stage.applyGraphics());
    graphics._tell(true);
    expect(shadow(stage)).toBe(2048);
    expect(map.dispose).not.toHaveBeenCalled();
    off();
    const next = new Stage({ session: null }, 1);
    expect(shadow(next)).toBe(0);
    tier.mockRestore();
    stage.dispose(); next.dispose();
  });
});

describe('particles', () => {
  const make = (tier) => {
    choose(tier);
    const fx = new FX(new THREE.Scene(), new THREE.PerspectiveCamera());
    const spawned = {};
    for (const name of ['debris', 'smoke', 'confetti', 'sparks', 'flashes', 'shocks', 'ripples', 'rings']) {
      if (!fx[name]) continue;
      spawned[name] = 0;
      const { spawn } = fx[name];
      fx[name].spawn = function (p) { spawned[name]++; return spawn.call(this, p); };
    }
    return { fx, spawned };
  };
  const show = ({ fx }) => {
    fx.burst(0, 0, 0, { count: 12 });
    fx.puff(0, 0, 0, { count: 8 });
    fx.dust(0, 0, 0, { count: 6 });
    fx.explosion(0, 0, 0);
    fx.splash(0, 0, 0);
    fx.confettiBurst(0, 0, 0, 40);
    fx.sparkle(0, 0, 0, { count: 10 });
    for (let i = 0; i < 10; i++) fx.sparkle(0, 0, 0, { count: 1, ambient: true });
  };

  it('are fewer at low, with the same random numbers drawn as at high', () => {
    const random = vi.spyOn(Math, 'random');
    const high = make('high');
    random.mockClear(); show(high);
    const calls = random.mock.calls.length;
    const low = make('low');
    random.mockClear(); show(low);
    expect(random.mock.calls.length).toBe(calls); // gameplay shares Math.random
    for (const pool of ['debris', 'smoke', 'confetti', 'sparks']) {
      expect(low.spawned[pool], pool).toBeGreaterThan(0);
      expect(low.spawned[pool], pool).toBeLessThan(high.spawned[pool] * 0.65);
    }
  });

  // Bosses, vents and gusts warn with single motes, small groups, rings and flashes.
  it('that can be a warning are never left out', () => {
    const high = make('high'), low = make('low');
    for (const { fx } of [high, low]) {
      for (let i = 0; i < 9; i++) {
        fx.sparkle(0, 0, 0, { count: 1 });
        fx.sparkle(0, 0, 0, { count: 3 });
        fx.puff(0, 0, 0, { count: 2 });
        fx.smokeCard(0, 0, 0, {});
        fx.flash(0, 0, 0);
        fx.shock(0, 0, 0);
        fx.ripple(0, 0, 0);
      }
    }
    expect(low.spawned).toEqual(high.spawned);
    expect(low.spawned.sparks).toBe(36);
  });
});
