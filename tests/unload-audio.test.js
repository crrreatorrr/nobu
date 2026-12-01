import { describe, expect, it, vi } from 'vitest';
import { Game } from '../src/game/game.js';
import { audio } from '../src/audio/audio.js';

describe('leaving mid-level', () => {
  it('warns before unload while playing or paused, not on menus or a hub exit', () => {
    const game = Object.create(Game.prototype);
    game.hubExit = false;
    for (const [state, warns] of [['play', true], ['pause', true], ['map', false], ['title', false], ['complete', false]]) {
      game.state = state;
      expect(game.unloadWarns(), state).toBe(warns);
    }
    game.state = 'pause';
    game.hubExit = true;
    expect(game.unloadWarns()).toBe(false);
  });
});

describe('hidden tab audio', () => {
  it('suspends a running context while hidden and resumes it on return', () => {
    const ctx = { state: 'running', suspend: vi.fn(() => { ctx.state = 'suspended'; return Promise.resolve(); }), resume: vi.fn(() => { ctx.state = 'running'; return Promise.resolve(); }) };
    const prev = audio.ctx;
    audio.ctx = ctx;
    try {
      audio.setHidden(true);
      expect(ctx.suspend).toHaveBeenCalledTimes(1);
      audio.setHidden(false);
      expect(ctx.resume).toHaveBeenCalledTimes(1);
      // A context that was not running when hidden (never unlocked) is left alone.
      ctx.state = 'suspended';
      audio.setHidden(true);
      audio.setHidden(false);
      expect(ctx.resume).toHaveBeenCalledTimes(1);
    } finally {
      audio.ctx = prev;
    }
  });
});
