// Picture quality: which quality a device starts with, how many pixels each one draws, and when
// 'auto' lowers it. The stage and the particles follow it in tests/graphics-stage.test.js.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { device } from '../src/core/device.js';
import { Graphics, automaticTier } from '../src/core/graphics.js';

const phone = (nav = {}) => {
  vi.stubGlobal('navigator', { maxTouchPoints: 5, ...nav });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
};
const laptop = (nav = {}) => {
  vi.stubGlobal('navigator', { maxTouchPoints: 0, ...nav });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
};
const store = { getItem: () => null, setItem() {} };
const choose = (tier) => device.set('graphics', tier, store);

beforeEach(() => { device.load(store); });
afterEach(() => { vi.unstubAllGlobals(); device.load(store); });

describe('the quality auto starts with', () => {
  it('is high on a computer, however small, also one with a touch screen', () => {
    laptop({ deviceMemory: 2, hardwareConcurrency: 2 });
    expect(automaticTier()).toBe('high');
    laptop({ maxTouchPoints: 10 });
    expect(automaticTier()).toBe('high');
  });

  it('is medium on a phone, and low on one with little memory or few cores', () => {
    phone({ deviceMemory: 8, hardwareConcurrency: 8 });
    expect(automaticTier()).toBe('medium');
    phone({ deviceMemory: 3, hardwareConcurrency: 8 });
    expect(automaticTier()).toBe('low');
    phone({ deviceMemory: 4, hardwareConcurrency: 4 });
    expect(automaticTier()).toBe('low');
  });

  // Safari has no deviceMemory and reports at most 4 cores on every iPhone.
  it('is medium on an iPhone, whose core count says nothing', () => {
    phone({ hardwareConcurrency: 4 });
    expect(automaticTier()).toBe('medium');
    phone();
    expect(automaticTier()).toBe('medium');
  });

  it('gives way to a choice made by the player', () => {
    phone({ deviceMemory: 2 });
    const g = new Graphics();
    expect(g.tier()).toBe('low');
    choose('high');
    expect(g.tier()).toBe('high');
    choose('auto');
    expect(g.tier()).toBe('low');
  });
});

describe('pixels drawn', () => {
  const SCREENS = [[844, 390, 3], [932, 430, 3], [390, 844, 3], [1440, 900, 2]];
  const drawn = (tier, [w, h, dpr], opts = {}) => {
    choose(tier);
    const ratio = new Graphics().pixelRatio(w, h, { dpr, ...opts });
    return { ratio, pixels: w * h * ratio * ratio };
  };

  it('high is the picture the game always had', () => {
    for (const s of SCREENS) expect(drawn('high', s).ratio).toBe(1.5);
    expect(drawn('high', [1440, 900, 1]).ratio).toBe(1);
  });

  it('medium stays within 0.9 million pixels and low within 0.5 million at 1:1 or less', () => {
    for (const s of SCREENS) {
      expect(drawn('medium', s).pixels).toBeLessThanOrEqual(900_001);
      expect(drawn('low', s).pixels).toBeLessThanOrEqual(500_001);
      expect(drawn('low', s).ratio).toBeLessThanOrEqual(1);
    }
    // a phone's medium is still sharper than one pixel per CSS pixel
    expect(drawn('medium', [844, 390, 3]).ratio).toBe(1.5);
    expect(drawn('medium', [932, 430, 3]).ratio).toBeGreaterThan(1.45);
    expect(drawn('low', [844, 390, 3]).ratio).toBe(1);
  });

  it('PS1 pixels are about 900 across in every quality', () => {
    for (const tier of ['high', 'medium', 'low']) {
      expect(drawn(tier, [1440, 900, 2], { pixelated: true }).ratio * 1440).toBeGreaterThan(890);
      expect(drawn(tier, [1440, 900, 2], { pixelated: true }).ratio * 1440).toBeLessThanOrEqual(900);
      expect(drawn(tier, [844, 390, 3], { pixelated: true }).ratio).toBe(1);
    }
  });
});

describe('auto adapts to slow play', () => {
  let g, heard;
  const play = (ms, seconds, playing = true) => {
    for (let t = 0; t < seconds * 1000; t += ms) g.frame(ms, playing);
  };
  beforeEach(() => {
    phone();
    g = new Graphics();
    heard = [];
    g.onChange(() => heard.push([g.tier(), g.stepping]));
    g.pixelRatio(844, 390, { dpr: 3 });
  });

  it('steps down once play stays slow, and keeps a step that helps', () => {
    play(40, 5);
    expect(g.tier()).toBe('medium'); // still measuring
    play(40, 3);
    expect(g.tier()).toBe('low');
    expect(heard).toEqual([['low', true]]);
    play(20, 30);
    play(60, 30);
    expect(g.tier()).toBe('low');
    expect(heard).toHaveLength(1); // nothing lower, and never up again
  });

  it('goes back for good when the step did not help (30 fps in low power mode)', () => {
    play(33.4, 8);
    expect(g.tier()).toBe('low');
    play(33.4, 8);
    expect(g.tier()).toBe('medium');
    play(60, 60);
    expect(g.tier()).toBe('medium');
    expect(heard).toEqual([['low', true], ['medium', true]]);
  });

  it('never touches the picture on a computer, however slow', () => {
    laptop();
    g = new Graphics();
    g.onChange(() => heard.push(g.tier()));
    g.pixelRatio(1920, 1080, { dpr: 1 });
    play(60, 60);
    expect(g.tier()).toBe('high');
    expect(heard).toEqual([]);
  });

  it('leaves smooth play alone, also with a few hitches', () => {
    for (let i = 0; i < 40; i++) { play(16.7, 1); g.frame(900, true); g.frame(120, true); }
    expect(heard).toEqual([]);
  });

  it('ignores stalls, menus and the first seconds of a level', () => {
    play(400, 60);            // hitches only
    play(60, 60, false);      // a menu or a loading screen
    expect(heard).toEqual([]);
    for (let i = 0; i < 20; i++) { play(60, 2.5); play(16, 0.1, false); } // short slow starts
    expect(heard).toEqual([]);
    g.forStage(); play(60, 2.5); g.forStage(); play(60, 2.5); g.forStage(); play(60, 2.5);
    expect(heard).toEqual([]);
  });

  it('never adapts a choice made by the player', () => {
    choose('high');
    heard.length = 0;
    play(60, 60);
    expect(g.tier()).toBe('high');
    expect(heard).toEqual([]);
  });

  // With PS1 pixels on a phone, low draws as many pixels as medium: only its shadows and particles are
  // lighter, and those wait for the next stage.
  it('does not judge a step before it changed anything in the picture', () => {
    g.pixelRatio(844, 390, { dpr: 3, pixelated: true });
    play(40, 8);
    expect(g.tier()).toBe('low');
    play(40, 60);
    expect(g.tier()).toBe('low');
    g.forStage();
    play(25, 8);
    play(40, 30);
    expect(g.tier()).toBe('low');
    expect(heard).toHaveLength(1);
  });
});
